const { getPrismaClient } = require("../../lib/prisma");
const { createHttpError } = require("../../middleware/error-handler");
const { userRoles } = require("../../constants/roles");
const { DEFAULT_IMAGES } = require("@smo/shared");
const { storeMetadataCache, invalidateStoreCache, authUserCache } = require("../../lib/cache");

// Helper to format store and provide default images
function serializeStore(store) {
  if (!store) return store;
  
  return {
    ...store,
    logo: store.tenant?.logo || store.logo || DEFAULT_IMAGES.storeLogo,
    banner: store.banner || DEFAULT_IMAGES.storeBanner
  };
}

async function createStore(actor, input) {
  const prisma = getPrismaClient();
  const { name, slug, banner, adminUser, adminUserId, address, contactPhone, contactEmail, operatingHours, taxRules } = input;

  if (!name || !slug) {
    throw createHttpError(400, "Store name and slug are required");
  }

  // Determine tenantId based on actor's role
  let tenantId;
  if (actor.role === userRoles.superAdmin) {
    tenantId = input.tenantId;
    if (!tenantId) {
      throw createHttpError(400, "tenantId is required for Super Admins creating a store");
    }
  } else if (actor.role === userRoles.tenantAdmin) {
    tenantId = actor.tenantId;
  } else {
    throw createHttpError(403, "Only Super Admins or Tenant Admins can create stores");
  }

  // The plan sets how many stores a brand may have (the platform can raise it per brand)
  const { getEntitlements } = require("../billing/entitlements-service");
  const entitlements = await getEntitlements(tenantId);
  if (entitlements.maxStores !== null) {
    const storeCount = await prisma.store.count({ where: { tenantId } });
    if (storeCount >= entitlements.maxStores) {
      const limit = `${entitlements.maxStores} ${entitlements.maxStores === 1 ? "store" : "stores"}`;
      throw createHttpError(403, `${entitlements.plan?.name || "This plan"} allows ${limit}, and this brand already has ${storeCount}. Upgrade the plan to add another.`, { code: "STORE_LIMIT_REACHED", maxStores: entitlements.maxStores });
    }
  }

  // Check if store slug is already used in this tenant
  const existingStore = await prisma.store.findUnique({
    where: {
      tenantId_slug: { tenantId, slug }
    }
  });

  if (existingStore) {
    throw createHttpError(409, "A store with this slug already exists for this tenant");
  }

  // Ensure at least one active TENANT_ADMIN exists for this tenant, OR we are creating one now
  if (!adminUser) {
    const tenantAdminCount = await prisma.user.count({
      where: {
        tenantId,
        role: userRoles.tenantAdmin,
        status: "ACTIVE"
      }
    });

    if (tenantAdminCount === 0) {
      throw createHttpError(400, "Cannot create a store for a tenant without an active TENANT_ADMIN. Please provide adminUser details.");
    }
  }

  const store = await prisma.$transaction(async (tx) => {
    const newStore = await tx.store.create({
      data: {
        tenantId,
        name,
        slug,
        banner,
        address,
        contactPhone,
        contactEmail,
        operatingHours,
        taxRules
      },
      include: { tenant: true }
    });

    // If adminUser is provided, create the store manager
    if (adminUser) {
      if (!adminUser.name || !adminUser.email || !adminUser.password) {
        throw createHttpError(400, "Name, email, and password are required for the new manager user");
      }
      
      const existingUser = await tx.user.findFirst({
        where: { email: adminUser.email, tenantId }
      });
      
      if (existingUser) {
         throw createHttpError(409, "User with this email already exists in the tenant");
      }
      
      const bcrypt = require("bcryptjs");
      const passwordHash = await bcrypt.hash(adminUser.password, 12);
      
      await tx.user.create({
        data: {
          tenantId,
          storeId: newStore.id,
          name: adminUser.name,
          email: adminUser.email,
          phone: adminUser.phone,
          passwordHash,
          role: userRoles.storeManager,
          status: "ACTIVE"
        }
      });
    } else if (adminUserId) {
      const existingUser = await tx.user.findUnique({ where: { id: adminUserId } });
      if (!existingUser || existingUser.tenantId !== tenantId) {
        throw createHttpError(404, "User not found in this tenant");
      }
      await tx.user.update({
        where: { id: adminUserId },
        data: {
          storeId: newStore.id,
          role: existingUser.role === userRoles.tenantAdmin ? existingUser.role : userRoles.storeManager
        }
      });
    }

    return newStore;
  });

  // Send welcome email asynchronously AFTER transaction commits successfully
  if (adminUser?.email) {
    (async () => {
      try {
        const { getWelcomeEmailTemplate } = require("../../lib/templates/welcome-email");
        const { sendMail } = require("../../lib/mailer");
        const { env } = require("../../config/env");
        
        const html = getWelcomeEmailTemplate(
          adminUser.name, 
          adminUser.email, 
          adminUser.password, 
          userRoles.storeManager, 
          env.apps.operationsUrl || 'http://localhost:5176'
        );
        await sendMail({
          to: adminUser.email,
          subject: "Welcome to Scan My Order",
          html
        });
      } catch (err) {
        console.error("Failed to send welcome email:", err.message || err);
      }
    })();
  }

  return serializeStore(store);
}

async function getStores(actor, query = {}) {
  const prisma = getPrismaClient();
  let where = {};

  if (actor.role === userRoles.tenantAdmin) {
    where.tenantId = actor.tenantId;
  } else if (actor.role === userRoles.storeManager || actor.role === userRoles.waiter || actor.role === userRoles.cashier || actor.role === userRoles.kitchenStaff) {
    where.id = actor.storeId;
  } else if (actor.role === userRoles.superAdmin && query.tenantId) {
    where.tenantId = query.tenantId;
  } else if (actor.role !== userRoles.superAdmin) {
    throw createHttpError(403, "Forbidden");
  }

  const stores = await prisma.store.findMany({ 
    where,
    include: { 
      tenant: true,
      _count: {
        select: { tables: true }
      }
    }
  });
  return stores.map(serializeStore);
}

const MAX_PRINT_STATIONS = 20;

/**
 * Print stations: [{ id, name, categoryIds }]. categoryIds null means every dish, [] means none
 * (a counter that only prints bills). Category ids must belong to this store; unknown ones are dropped.
 */
async function cleanPrintStations(prisma, storeId, list) {
  if (!Array.isArray(list)) throw createHttpError(400, "printStations must be a list");
  if (list.length > MAX_PRINT_STATIONS) throw createHttpError(400, `Add up to ${MAX_PRINT_STATIONS} print stations`);
  const categories = await prisma.menuCategory.findMany({ where: { storeId }, select: { id: true } });
  const known = new Set(categories.map(c => c.id));
  const names = new Set();
  const ids = new Set();
  return list.map((raw) => {
    const name = String(raw?.name || '').trim().slice(0, 40);
    if (!name) throw createHttpError(400, "Every print station needs a name");
    if (names.has(name.toLowerCase())) throw createHttpError(400, `Two print stations are called "${name}"`);
    names.add(name.toLowerCase());
    let id = String(raw?.id || '').trim().slice(0, 40);
    if (!/^[\w-]+$/.test(id) || ids.has(id)) id = `st_${Math.random().toString(36).slice(2, 10)}`;
    ids.add(id);
    const categoryIds = raw?.categoryIds == null
      ? null
      : Array.isArray(raw.categoryIds) ? [...new Set(raw.categoryIds.map(String))].filter(c => known.has(c)) : null;
    return { id, name, categoryIds };
  });
}

const MAX_EXTRA_PHONES = 4;

/** Up to 4 extra numbers: digits with + - ( ) and spaces, 6–15 digits each, no repeats of the main one */
function cleanExtraPhones(list, mainPhone) {
  if (!Array.isArray(list)) throw createHttpError(400, "extraPhones must be a list of phone numbers");
  const digitsOf = (p) => String(p || '').replace(/\D/g, '');
  const seen = new Set(mainPhone ? [digitsOf(mainPhone)] : []);
  const out = [];
  for (const raw of list) {
    const phone = String(raw || '').trim();
    if (!phone) continue;
    if (!/^[+\d][\d\s\-()]*$/.test(phone) || digitsOf(phone).length < 6 || digitsOf(phone).length > 15) {
      throw createHttpError(400, `"${phone.slice(0, 20)}" isn't a valid phone number`);
    }
    if (seen.has(digitsOf(phone))) continue; // same number twice
    seen.add(digitsOf(phone));
    out.push(phone.slice(0, 20));
  }
  if (out.length > MAX_EXTRA_PHONES) throw createHttpError(400, `Add up to ${MAX_EXTRA_PHONES} extra numbers`);
  return out;
}

async function getStoreById(actor, storeId) {
  let store = storeMetadataCache.get(storeId);
  if (!store) {
    const prisma = getPrismaClient();
    store = await prisma.store.findUnique({
      where: { id: storeId },
      include: { tenant: true }
    });

    if (!store) {
      throw createHttpError(404, "Store not found");
    }
    storeMetadataCache.set(storeId, store);
  }

  // Scope check
  if (actor.role !== userRoles.superAdmin) {
    if (actor.role === userRoles.tenantAdmin && actor.tenantId !== store.tenantId) {
      throw createHttpError(403, "Forbidden");
    }
    if (actor.role === userRoles.storeManager) {
      if (actor.storeId ? actor.storeId !== store.id : actor.tenantId !== store.tenantId) {
        throw createHttpError(403, "Forbidden");
      }
    } else if ([userRoles.waiter, userRoles.cashier, userRoles.kitchenStaff].includes(actor.role)) {
      if (actor.storeId !== store.id && (!actor.tenantId || actor.tenantId !== store.tenantId)) {
        throw createHttpError(403, "Forbidden");
      }
    }
  }

  return serializeStore(store);
}

async function updateStore(actor, storeId, input) {
  const prisma = getPrismaClient();
  
  // Verify access first
  const existingStore = await getStoreById(actor, storeId);

  // Determine if the actor can update. Only SUPER_ADMIN, TENANT_ADMIN, and STORE_MANAGER can update.
  if (
    actor.role !== userRoles.superAdmin &&
    actor.role !== userRoles.tenantAdmin &&
    actor.role !== userRoles.storeManager
  ) {
    throw createHttpError(403, "You do not have permission to update store details");
  }

  const { name, banner, status, adminUser, adminUserId, address, contactPhone, contactEmail, operatingHours, tenantId, taxRules } = input;

  // Who manages a store is the brand owner's call, not the store's own manager
  if ((adminUser || adminUserId) && actor.role !== userRoles.superAdmin && actor.role !== userRoles.tenantAdmin) {
    throw createHttpError(403, "Only the brand owner can add store managers");
  }

  // Contact numbers beyond the main one, and an optional registration number (e.g. FSSAI)
  const contactExtras = {};
  if (input.extraPhones !== undefined) contactExtras.extraPhones = cleanExtraPhones(input.extraPhones, contactPhone);
  // Guest ordering: cook before a UPI payment is confirmed; pay-at-counter orders (counter stores)
  for (const key of ["startBeforeUpiConfirmed", "payAtCounter"]) {
    if (input[key] !== undefined) contactExtras[key] = Boolean(input[key]);
  }
  // Which inventory system the store runs: BASIC (stock and recipes) or ADVANCED (also lots, suppliers, wastage)
  if (input.inventoryMode !== undefined && input.inventoryMode !== existingStore.inventoryMode) {
    if (!["BASIC", "ADVANCED"].includes(input.inventoryMode)) throw createHttpError(400, "inventoryMode must be BASIC or ADVANCED");
    if (input.inventoryMode === "ADVANCED") {
      await require("../billing/entitlements-service").assertStoreFeature(storeId, "ADVANCED_INVENTORY");
    }
    contactExtras.inventoryMode = input.inventoryMode;
    // Stock already on the shelves is wrapped in opening lots; switching back loses nothing
    await require("../inventory/advanced-inventory-service").onModeChanged(storeId, input.inventoryMode);
  }
  // Reviews: this store's own Google review link, and whether guests see dish ratings
  if (input.googleReviewUrl !== undefined) {
    contactExtras.googleReviewUrl = require("../reviews/review-service").cleanGoogleReviewUrl(input.googleReviewUrl);
  }
  if (input.showRatings !== undefined) {
    contactExtras.showRatings = Boolean(input.showRatings);
    // The guest menu is cached; the switch should show straight away
    require("../../lib/cache").invalidateMenuCache(storeId);
  }
  // The sound staff screens play for this store's notifications
  if (input.notificationSound !== undefined) {
    const { isNotificationSound } = require("@smo/shared/sounds");
    if (!isNotificationSound(input.notificationSound)) throw createHttpError(400, "That notification sound doesn't exist");
    contactExtras.notificationSound = input.notificationSound;
  }
  // Which POS billing screen this store uses
  if (input.posLayout !== undefined) {
    if (!["CLASSIC", "MODERN"].includes(input.posLayout)) throw createHttpError(400, "posLayout must be CLASSIC or MODERN");
    contactExtras.posLayout = input.posLayout;
  }
  // Kitchen timer: minutes until a cooking order turns Ready by itself (0 = off)
  if (input.autoReadyMinutes !== undefined) {
    const minutes = Number(input.autoReadyMinutes);
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 120) {
      throw createHttpError(400, "Auto-ready time must be a whole number of minutes from 0 (off) to 120");
    }
    contactExtras.autoReadyMinutes = minutes;
  }
  // Serve timer: minutes until a Ready table order counts as served by itself (0 = off)
  if (input.autoServeMinutes !== undefined) {
    const minutes = Number(input.autoServeMinutes);
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 120) {
      throw createHttpError(400, "Auto-serve time must be a whole number of minutes from 0 (off) to 120");
    }
    contactExtras.autoServeMinutes = minutes;
  }
  // Print stations (kitchen, bar, counter...): which kitchen tickets each device prints
  if (input.printStations !== undefined) {
    contactExtras.printStations = await cleanPrintStations(prisma, storeId, input.printStations);
  }
  if (input.registrationNumber !== undefined) {
    contactExtras.registrationNumber = String(input.registrationNumber || '').trim().slice(0, 50) || null;
  }

  // Per-store UPI override: only brand owners decide where money is paid
  const upiOverride = {};
  if (input.offlineUpiId !== undefined) {
    if (actor.role !== userRoles.superAdmin && actor.role !== userRoles.tenantAdmin) {
      throw createHttpError(403, "Only the brand owner can change the store's UPI ID");
    }
    const { normalizeUpiId } = require("../tenants/tenant-service");
    upiOverride.offlineUpiId = normalizeUpiId(input.offlineUpiId);
    upiOverride.offlineUpiPayeeName = input.offlineUpiPayeeName ? String(input.offlineUpiPayeeName).trim().slice(0, 50) : null;
  }

  const store = await prisma.$transaction(async (tx) => {
    // Determine the target tenant ID based on whether we are moving the store or keeping it
    const targetTenantId = (actor.role === userRoles.superAdmin && tenantId) ? tenantId : existingStore.tenantId;

    const updatedStore = await tx.store.update({
      where: { id: storeId },
      data: { name, banner, status, address, contactPhone, contactEmail, operatingHours, tenantId: targetTenantId, taxRules, ...contactExtras, ...upiOverride },
      include: { tenant: true }
    });

    // If adminUser is provided, create the store manager
    if (adminUser) {
      if (!adminUser.name || !adminUser.email || !adminUser.password) {
        throw createHttpError(400, "Name, email, and password are required for the new manager user");
      }
      
      const existingUser = await tx.user.findFirst({
        where: { email: adminUser.email, tenantId: existingStore.tenantId }
      });
      
      if (existingUser) {
         throw createHttpError(409, "User with this email already exists in the tenant");
      }
      
      const bcrypt = require("bcryptjs");
      const passwordHash = await bcrypt.hash(adminUser.password, 12);
      
      await tx.user.create({
        data: {
          tenantId: updatedStore.tenantId,
          storeId: updatedStore.id,
          name: adminUser.name,
          email: adminUser.email,
          phone: adminUser.phone,
          passwordHash,
          role: userRoles.storeManager,
          status: "ACTIVE"
        }
      });
    } else if (adminUserId) {
      const existingUser = await tx.user.findUnique({ where: { id: adminUserId } });
      if (!existingUser || existingUser.tenantId !== updatedStore.tenantId) {
        throw createHttpError(404, "User not found in this tenant");
      }
      // Owners stay brand-wide; tying one to a single store would cut off their other stores
      if (existingUser.role === userRoles.tenantAdmin || existingUser.role === userRoles.superAdmin) {
        throw createHttpError(409, "Brand owners already manage every store and can't be assigned to one");
      }
      if (existingUser.role === userRoles.customer) {
        throw createHttpError(409, "Customers can't be made store managers");
      }
      await tx.user.update({
        where: { id: adminUserId },
        data: { storeId: updatedStore.id, role: userRoles.storeManager }
      });
      authUserCache.del(adminUserId);
    }

    return updatedStore;
  });

  // Send welcome email asynchronously AFTER transaction commits successfully
  if (adminUser?.email) {
    (async () => {
      try {
        const { getWelcomeEmailTemplate } = require("../../lib/templates/welcome-email");
        const { sendMail } = require("../../lib/mailer");
        const { env } = require("../../config/env");
        
        const html = getWelcomeEmailTemplate(
          adminUser.name, 
          adminUser.email, 
          adminUser.password, 
          userRoles.storeManager, 
          env.apps.operationsUrl || 'http://localhost:5176'
        );
        await sendMail({
          to: adminUser.email,
          subject: "Welcome to Scan My Order",
          html
        });
      } catch (err) {
        console.error("Failed to send welcome email:", err.message || err);
      }
    })();
  }

  invalidateStoreCache(storeId);
  return serializeStore(store);
}

async function deleteStore(actor, storeId) {
  const prisma = getPrismaClient();
  
  // Verify access first
  const existingStore = await getStoreById(actor, storeId);

  if (actor.role !== userRoles.superAdmin && actor.role !== userRoles.tenantAdmin) {
    throw createHttpError(403, "Only Super Admins or Tenant Admins can delete a store");
  }

  await prisma.store.delete({
    where: { id: storeId }
  });

  invalidateStoreCache(storeId);
  return { success: true };
}

async function getStoreFloorStatus(actor, storeId) {
  const prisma = getPrismaClient();
  
  // Verify access first
  await getStoreById(actor, storeId);

  const orders = await prisma.order.findMany({
    where: {
      storeId,
      status: {
        in: ['DRAFT', 'PENDING_PAYMENT', 'PENDING_VERIFICATION', 'PROCESSING', 'READY', 'SERVED']
      }
    },
    select: {
      id: true,
      origin: true,
      status: true
    }
  });

  const activeTables = await prisma.table.count({
    where: {
      storeId,
      orders: {
        some: {
          status: { in: ['PROCESSING', 'READY', 'SERVED'] }
        }
      }
    }
  });

  const waiterCalls = await prisma.waiterCall.count({
    where: {
      storeId,
      status: { in: ['PENDING', 'ACKNOWLEDGED'] }
    }
  });

  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const todayEnd = new Date(now);
  todayEnd.setHours(23, 59, 59, 999);

  const activeReservations = await prisma.tableReservation.count({
    where: {
      storeId,
      status: { in: ['CONFIRMED', 'SEATED'] },
      startsAt: { lte: todayEnd },
      endsAt: { gte: todayStart }
    }
  });

  // Fetch all tables with their active orders, unresolved waiter calls, and upcoming reservations
  const rawTables = await prisma.table.findMany({
    relationLoadStrategy: "join",
    where: {
      storeId,
      isActive: true
    },
    orderBy: { tableNumber: 'asc' },
    include: {
      orders: {
        // Only orders that still hold the table: its bill is open, or they were never paid
        where: require('../tables/table-service').ENGAGING_ORDERS,
        orderBy: { createdAt: 'desc' },
        take: 1,
        include: {
          items: {
            include: {
              menuItem: { select: { name: true } }
            }
          }
        }
      },
      waiterCalls: {
        where: {
          status: { in: ['PENDING', 'ACKNOWLEDGED'] }
        },
        orderBy: { createdAt: 'desc' }
      },
      // Newest first: after a printed bill, a table can have that bill plus a newer one
      sessions: {
        where: { status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' }
      },
      reservations: {
        where: {
          status: { in: ['CONFIRMED', 'SEATED'] },
          startsAt: { lte: todayEnd },
          endsAt: { gte: todayStart }
        },
        orderBy: { startsAt: 'asc' }
      }
    }
  });

  // Money still owed per table: a seated table with nothing owed can be freed
  const unpaidRows = await prisma.order.groupBy({
    by: ['tableId'],
    where: { storeId, tableId: { not: null }, paidAt: null, status: { in: ['PENDING_VERIFICATION', 'PENDING_PAYMENT', 'PROCESSING', 'READY', 'SERVED'] } },
    _sum: { totalAmount: true }
  });
  const unpaidByTable = new Map(unpaidRows.map(r => [r.tableId, r._sum.totalAmount || 0]));

  const tables = rawTables.map((tbl) => {
    const activeOrder = tbl.orders[0] || null;
    const activeSession = tbl.sessions?.[0] || null;
    const unpaidTotal = unpaidByTable.get(tbl.id) || 0;
    const activeCalls = tbl.waiterCalls || [];
    const hasWaiterCall = activeCalls.length > 0;
    const billCall = activeCalls.find(c => c.type === 'BILL');

    const allTodayReservations = (tbl.reservations || []).map(r => ({
      id: r.id,
      guestName: r.guestName,
      guestPhone: r.guestPhone,
      partySize: r.partySize || tbl.capacity || 2,
      startsAt: r.startsAt,
      endsAt: r.endsAt,
      status: r.status,
      notes: r.notes
    }));

    // Current or next upcoming reservation (ends in future)
    const currentOrNextReservation = allTodayReservations.find(r => new Date(r.endsAt).getTime() >= now.getTime()) || null;

    const isReservedNow = currentOrNextReservation &&
      new Date(currentOrNextReservation.startsAt).getTime() <= (now.getTime() + 45 * 60 * 1000) &&
      new Date(currentOrNextReservation.endsAt).getTime() >= now.getTime();

    let status = 'AVAILABLE';
    // A "bring the bill" call on a bill that's already paid is stale; it doesn't hold the table
    if (billCall && unpaidTotal > 0) {
      status = 'BILL_REQUESTED';
    } else if (hasWaiterCall) {
      status = 'ATTENTION';
    } else if (activeOrder) {
      if (activeOrder.status === 'READY') {
        status = 'READY';
      } else if (activeOrder.status === 'PROCESSING') {
        status = 'PROCESSING';
      } else if (activeOrder.status === 'SERVED') {
        status = 'SERVED';
      } else {
        status = 'OCCUPIED'; // DRAFT, PENDING_PAYMENT, PENDING_VERIFICATION
      }
    } else if (isReservedNow) {
      status = 'RESERVED';
    }

    return {
      id: tbl.id,
      tableNumber: tbl.tableNumber,
      capacity: tbl.capacity || 4,
      area: tbl.area || null,
      isActive: tbl.isActive,
      status,
      activePin: activeSession?.pin || null,
      activeSessionId: activeSession?.id || null,
      billPrintedAt: activeSession?.billPrintedAt || null,
      openBills: tbl.sessions?.length || 0,
      unpaidTotal,
      // Guests still seated but the bill is paid: show it, so staff free the table
      isPaid: Boolean(activeSession || activeOrder) && unpaidTotal === 0,
      activeReservation: isReservedNow ? currentOrNextReservation : null,
      nextReservation: currentOrNextReservation,
      upcomingReservations: allTodayReservations,
      hasWaiterCall,
      activeWaiterCalls: activeCalls.map(c => ({
        id: c.id,
        type: c.type,
        status: c.status,
        createdAt: c.createdAt
      })),
      currentOrder: activeOrder ? {
        id: activeOrder.id,
        status: activeOrder.status,
        origin: activeOrder.origin,
        paymentModel: activeOrder.paymentModel,
        totalAmount: activeOrder.totalAmount,
        createdAt: activeOrder.createdAt,
        itemsCount: activeOrder.items.reduce((sum, item) => sum + item.quantity, 0),
        items: activeOrder.items.map(i => ({
          name: i.menuItem?.name || 'Item',
          quantity: i.quantity,
          priceAtOrder: i.priceAtOrder
        }))
      } : null
    };
  });

  return {
    orders,
    activeTables,
    waiterCalls,
    activeReservations,
    tables
  };
}

module.exports = {
  createStore,
  getStores,
  getStoreById,
  updateStore,
  deleteStore,
  getStoreFloorStatus
};
