const crypto = require("crypto");
const { getPrismaClient } = require("../../lib/prisma");
const { createHttpError } = require("../../middleware/error-handler");
const { verifyStoreAccess } = require("../menu/menu-service");
const { computeOrderTotals } = require("@smo/shared/pricing");
const { logOrderEvent, describeItems, sourceFor } = require("../audit/audit-service");
const { broadcastToStore, broadcastToCustomer } = require("./sse-service");
const { sendNotification } = require("../notifications/notification-service");
const { evaluateMenuItemAvailability } = require("../inventory/inventory-service");
const { syncTablePromo } = require("./bill-promo-service");
const { SYSTEM_OPEN_ITEM_NAME, SYSTEM_OPEN_CATEGORY_NAME } = require("../menu/system-items");
const { dishOn, optionPrice } = require("../menu/special-menu-rules");
const { checkIndianMobile } = require("../../lib/phone");
const { estimatePrepMinutes } = require("./eta-service");
const { tableLabel } = require("../../lib/table-label");
const { orderRef } = require("../../lib/order-ref");
const {
  openItemRecordCache, 
  invalidateMaterialsCache, 
  invalidateMenuCache, 
  invalidateTablesCache 
} = require("../../lib/cache");

// Helper: Decode custom metadata stored in kitchenNotes
function decodeKitchenNotes(rawNotes) {
  if (!rawNotes) {
    return { customName: null, customIngredients: [], kitchenNotes: null, readableNotes: null };
  }
  if (typeof rawNotes === 'string' && rawNotes.startsWith('__CUSTOM__:')) {
    try {
      const jsonStr = rawNotes.slice('__CUSTOM__:'.length);
      const meta = JSON.parse(jsonStr);
      const ingList = (meta.customIngredients || []).map(i => `+${i.quantity}${i.unit} ${i.name}`).join(', ');
      const readable = [meta.customName, ingList ? `[${ingList}]` : '', meta.userNote].filter(Boolean).join(' | ');
      return {
        customName: meta.customName || null,
        customIngredients: meta.customIngredients || [],
        kitchenNotes: meta.userNote || null,
        readableNotes: readable
      };
    } catch (e) {
      return { customName: null, customIngredients: [], kitchenNotes: rawNotes, readableNotes: rawNotes };
    }
  }
  return { customName: null, customIngredients: [], kitchenNotes: rawNotes, readableNotes: rawNotes };
}

// Helper: Encode custom metadata into kitchenNotes string
function encodeKitchenNotes(customName, customIngredients, userNote) {
  if (!customName && (!customIngredients || customIngredients.length === 0)) {
    return userNote || null;
  }
  const meta = {
    customName: customName || null,
    customIngredients: customIngredients || [],
    userNote: userNote || ""
  };
  return `__CUSTOM__:${JSON.stringify(meta)}`;
}

// Helper: Serialize order item with first-class custom fields
function serializeOrderItem(item) {
  if (!item) return item;
  const decoded = decodeKitchenNotes(item.kitchenNotes);
  return {
    ...item,
    customName: decoded.customName,
    customIngredients: decoded.customIngredients,
    kitchenNotes: decoded.kitchenNotes,
    readableNotes: decoded.readableNotes,
    displayName: decoded.customName || item.menuItem?.name || 'Item'
  };
}

// Helper: Serialize full order with items
function serializeOrder(order) {
  if (!order) return order;
  return {
    ...order,
    invoiceRequest: publicInvoiceRequest(order.invoiceRequest),
    items: (order.items || []).map(serializeOrderItem)
  };
}

// Helper: Corporate details chosen for an unpaid bill, without who entered them
function publicInvoiceRequest(request) {
  return request?.billTo ? { billTo: request.billTo, sendEmail: Boolean(request.sendEmail) } : null;
}

// Helper: What a printed receipt needs from the bill's GST invoice
function receiptInvoice(inv) {
  const snap = inv.snapshot || {};
  return {
    id: inv.id,
    number: inv.number,
    kind: inv.kind,
    isTaxInvoice: Boolean(snap.supplier?.gstinValid),
    company: inv.billTo?.name || null,
    companyGstin: inv.billTo?.gstin || null,
    taxes: (snap.taxes || []).map(t => ({ name: t.name, rate: t.rate, amount: t.amount }))
  };
}

// Helper: Adds each order's current invoice (its own, else its table bill's) as `invoice`
async function attachInvoices(prisma, storeId, orders) {
  const ids = orders.map(o => o.id);
  if (ids.length === 0) return orders;
  const sessionIds = [...new Set(orders.map(o => o.tableSessionId).filter(Boolean))];
  const invoices = await prisma.invoice.findMany({
    where: {
      storeId,
      status: 'ISSUED',
      kind: { in: ['STANDARD', 'CORPORATE'] },
      OR: [{ orderId: { in: ids } }, ...(sessionIds.length ? [{ tableSessionId: { in: sessionIds } }] : [])]
    },
    orderBy: { issuedAt: 'desc' },
    select: { id: true, number: true, kind: true, orderId: true, tableSessionId: true, snapshot: true, billTo: true }
  });
  const byOrder = new Map();
  const bySession = new Map();
  for (const inv of invoices) {
    if (inv.orderId && !byOrder.has(inv.orderId)) byOrder.set(inv.orderId, receiptInvoice(inv));
    if (inv.tableSessionId && !bySession.has(inv.tableSessionId)) bySession.set(inv.tableSessionId, receiptInvoice(inv));
  }
  return orders.map(o => ({
    ...o,
    invoice: byOrder.get(o.id) || (o.tableSessionId ? bySession.get(o.tableSessionId) : null) || null
  }));
}

// Helper: Get or automatically provision a store's system "Open Custom Dish" MenuItem
async function getOrCreateSystemOpenItem(prisma, storeId) {
  const cached = openItemRecordCache.get(storeId);
  if (cached) return cached;

  let openItem = await prisma.menuItem.findFirst({
    where: {
      storeId,
      name: SYSTEM_OPEN_ITEM_NAME
    }
  });

  if (!openItem) {
    let category = await prisma.menuCategory.findFirst({
      where: {
        storeId,
        name: SYSTEM_OPEN_CATEGORY_NAME
      }
    });

    if (!category) {
      category = await prisma.menuCategory.create({
        data: {
          storeId,
          name: SYSTEM_OPEN_CATEGORY_NAME,
          description: "System category for bespoke open items and dynamic custom creations",
          sortOrder: 999
        }
      });
    }

    openItem = await prisma.menuItem.create({
      data: {
        storeId,
        categoryId: category.id,
        name: SYSTEM_OPEN_ITEM_NAME,
        description: "Bespoke dish created with custom ingredients on the fly",
        price: 0,
        dietary: "VEG",
        isManuallyDisabled: false,
        isSystemDisabled: false
      }
    });
  }

  if (openItem) {
    openItemRecordCache.set(storeId, openItem);
  }

  return openItem;
}

const MAX_CART_LINES = 100;
const MAX_LINE_QUANTITY = 99;

// Rejects malformed carts before any pricing happens. Custom/open dishes and
// priced ingredients are staff-only: customers could otherwise set their own prices.
function validateCartInput(itemsInput, { allowCustom }) {
  if (!Array.isArray(itemsInput) || itemsInput.length === 0) {
    throw createHttpError(400, "Order must contain at least one item");
  }
  if (itemsInput.length > MAX_CART_LINES) {
    throw createHttpError(400, `An order can have at most ${MAX_CART_LINES} lines`);
  }

  for (const item of itemsInput) {
    const quantity = item.quantity === undefined ? 1 : Number(item.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_LINE_QUANTITY) {
      throw createHttpError(400, `Quantity must be a whole number between 1 and ${MAX_LINE_QUANTITY}`);
    }

    const isCustom = Boolean(item.isCustom || !item.menuItemId);
    const hasIngredients = Array.isArray(item.customIngredients) && item.customIngredients.length > 0;
    if (!allowCustom && (isCustom || item.customPrice !== undefined || hasIngredients)) {
      throw createHttpError(400, "Custom dishes and ingredient changes can only be added by staff");
    }

    if (isCustom) {
      const price = Number(item.customPrice);
      if (!Number.isInteger(price) || price < 0) {
        throw createHttpError(400, "Custom dish price must be a whole number of rupees (0 or more)");
      }
    }

    if (hasIngredients) {
      for (const ing of item.customIngredients) {
        const price = ing.price === undefined || ing.price === null || ing.price === '' ? 0 : Number(ing.price);
        const qty = Number(ing.quantity);
        if (!Number.isFinite(price) || price < 0 || !Number.isFinite(qty) || qty < 0) {
          throw createHttpError(400, "Ingredient price and quantity must be 0 or more");
        }
      }
    }
  }
}

// Helper to deduce price from menu and calculate totals
// alreadyOrderedIds: menu items already on the order being edited — they stay even if now sold out
async function buildCartItems(prisma, storeId, itemsInput, { allowCustom = false, alreadyOrderedIds = new Set() } = {}) {
  validateCartInput(itemsInput, { allowCustom });
  let totalAmount = 0;
  const items = [];

  // Identify open / custom dishes that lack a menuItemId
  let openItemRecord = null;
  const hasCustomDishes = itemsInput.some(i => i.isCustom || !i.menuItemId);
  if (hasCustomDishes) {
    openItemRecord = await getOrCreateSystemOpenItem(prisma, storeId);
  }

  // Batch fetch all required menu items and modifier options in 1 round trip
  const menuItemIds = [...new Set(itemsInput.map(i => (i.isCustom || !i.menuItemId) ? openItemRecord?.id : i.menuItemId).filter(Boolean))];
  const allModIds = [...new Set(itemsInput.flatMap(i => i.modifiers || []).filter(Boolean))];

  const [menuItemsList, modifierOptionsList, specialMenu] = await Promise.all([
    menuItemIds.length > 0
      ? prisma.menuItem.findMany({
          where: { id: { in: menuItemIds } }
        })
      : [],
    allModIds.length > 0
      ? prisma.menuModifierOption.findMany({
          where: { id: { in: allModIds } },
          include: { group: true }
        })
      : [],
    // New Year menu, happy hour…: its prices count while it's on
    require("../menu/special-menu-service").currentMenu(storeId)
  ]);

  const menuItemsMap = new Map(menuItemsList.map(m => [m.id, m]));
  const modifierOptionsMap = new Map(modifierOptionsList.map(o => [o.id, o]));
  
  for (const item of itemsInput) {
    const isCustom = Boolean(item.isCustom || !item.menuItemId);
    const targetMenuItemId = isCustom ? openItemRecord?.id : item.menuItemId;
    const menuItem = menuItemsMap.get(targetMenuItemId);
    
    const soldOut = menuItem && (menuItem.isManuallyDisabled || menuItem.isSystemDisabled) && !alreadyOrderedIds.has(menuItem.id);
    if (!menuItem || menuItem.storeId !== storeId || (!isCustom && soldOut)) {
      throw createHttpError(400, menuItem?.storeId === storeId ? `${menuItem.name} is sold out` : `MenuItem ${targetMenuItemId} is not available`);
    }
    const dish = isCustom ? menuItem : dishOn(specialMenu, menuItem);
    if (!dish && !alreadyOrderedIds.has(menuItem.id)) {
      throw createHttpError(400, `${menuItem.name} isn't on the menu right now`, { code: 'PRICES_CHANGED' });
    }
    const special = isCustom ? null : specialMenu?.items.find(i => i.menuItemId === menuItem.id);
    // The open dish is only for staff custom dishes (priced at the counter), never ordered as-is
    if (menuItem.name === SYSTEM_OPEN_ITEM_NAME && (!allowCustom || !isCustom)) {
      throw createHttpError(400, "This item can't be ordered from the menu");
    }
    
    let itemPrice = isCustom && item.customPrice !== undefined ? Number(item.customPrice) : (dish || menuItem).price;
    const modifiers = [];
    
    if (item.modifiers && item.modifiers.length > 0) {
      for (const modId of item.modifiers) {
        const option = modifierOptionsMap.get(modId);
        
        if (!option || option.group.menuItemId !== menuItem.id) {
          throw createHttpError(400, `Invalid modifier ${modId} for item ${menuItem.id}`);
        }
        
        const price = optionPrice(special, option);
        itemPrice += price;
        modifiers.push({
          modifierOptionId: modId,
          priceAtOrder: price
        });
      }
    }

    // A menu switched on or off since this screen loaded: nobody pays a price they weren't shown
    if (!isCustom && item.shownPrice != null && Number(item.shownPrice) !== itemPrice) {
      throw createHttpError(409, "Prices have just changed. Please check the new total and order again.", { code: 'PRICES_CHANGED' });
    }

    // Add extra charges from custom ingredients if any
    if (item.customIngredients && Array.isArray(item.customIngredients)) {
      for (const ing of item.customIngredients) {
        if (ing.price && Number(ing.price) > 0) {
          itemPrice += Number(ing.price);
        }
      }
    }
    
    const quantity = item.quantity === undefined ? 1 : Number(item.quantity);
    totalAmount += itemPrice * quantity;

    // POS sends `notes`; older clients send `kitchenNotes`
    const lineNote = String(item.kitchenNotes || item.notes || '').slice(0, 300);
    const encodedNotes = encodeKitchenNotes(
      isCustom ? (item.customName || 'Open Custom Dish') : item.customName,
      item.customIngredients || [],
      lineNote
    );
    
    items.push({
      menuItemId: menuItem.id,
      quantity,
      kitchenNotes: encodedNotes,
      priceAtOrder: itemPrice, // Base price snapshot + ingredients
      modifiers: {
        create: modifiers
      }
    });
  }
  
  return { items, totalAmount };
}

// Table sessions expire after this much inactivity — but only once every order on them is closed
const SESSION_IDLE_MS = 2 * 60 * 60 * 1000;
const OPEN_ORDER_STATUSES = ['DRAFT', 'PENDING_VERIFICATION', 'PENDING_PAYMENT', 'PROCESSING', 'READY', 'SERVED'];
const STAFF_ROLES = ['SUPER_ADMIN', 'TENANT_ADMIN', 'STORE_MANAGER', 'CASHIER', 'WAITER'];

function generateSessionPin() {
  return String(crypto.randomInt(1000, 10000));
}

/**
 * Closes an idle session only when nothing on it is still open or unpaid.
 * Returns the session if it is still usable, otherwise null.
 */
async function expireIdleSession(db, session) {
  if (!session) return null;
  const lastActive = session.lastOrderAt || session.updatedAt || session.createdAt;
  if (Date.now() - lastActive.getTime() < SESSION_IDLE_MS) return session;

  const openOrders = await db.order.count({
    where: { tableSessionId: session.id, status: { in: OPEN_ORDER_STATUSES } }
  });
  if (openOrders > 0) return session;

  await db.tableSession.update({ where: { id: session.id }, data: { status: 'SETTLED' } });
  return null;
}

// Orders still waiting for money (same rule as the table board's unpaid total)
const UNPAID_ORDER_STATUSES = ['PENDING_VERIFICATION', 'PENDING_PAYMENT', 'PROCESSING', 'READY', 'SERVED'];

const rupees = (n) => `₹${Math.round((Number(n) || 0) * 100) / 100}`;

/** What is still owed on a table bill: its unpaid orders, less what was already paid on the bill itself */
async function sessionAmountDue(db, sessionId) {
  const [orders, paid] = await Promise.all([
    db.order.aggregate({
      where: { tableSessionId: sessionId, paidAt: null, status: { in: UNPAID_ORDER_STATUSES } },
      _sum: { totalAmount: true }
    }),
    db.payment.aggregate({ where: { tableSessionId: sessionId, status: 'PAID' }, _sum: { amount: true } })
  ]);
  return Math.max(0, (orders._sum.totalAmount || 0) - (paid._sum.amount || 0));
}

/** True when a QR guest's saved token or typed PIN belongs to this session */
function guestHoldsSession(session, input = {}) {
  const token = input.sessionToken ? String(input.sessionToken).trim() : null;
  const pin = input.pin ? String(input.pin).trim() : null;
  return Boolean((token && session.sessionToken && token === session.sessionToken) || (pin && pin === session.pin));
}

/** A new bill on the table, with a PIN the table's other open bills don't use */
async function openTableSession(tx, storeId, tableId, takenPins = []) {
  let pin = generateSessionPin();
  for (let i = 0; i < 10 && takenPins.includes(pin); i++) pin = generateSessionPin();
  return tx.tableSession.create({
    data: {
      storeId,
      tableId,
      pin,
      sessionToken: crypto.randomBytes(24).toString('hex'),
      status: 'ACTIVE',
      lastOrderAt: new Date()
    }
  });
}

/**
 * Finds or creates the table bill an order joins, under a per-table advisory lock,
 * so two simultaneous first orders can't open two sessions.
 *
 * After a bill is printed (billPrintedAt) and while it still has money owed:
 * - staff must say who is ordering: input.billChoice 'SAME' adds to that bill, 'NEW' opens a new
 *   bill on the table (the printed one stays open to be collected); without a choice → 409 BILL_PRINTED
 * - QR guests holding that bill's token/PIN add to it; anyone else starts a new bill (never an error)
 * A table can then have more than one ACTIVE session; the newest is the one in use.
 * Adding to a printed bill clears billPrintedAt (the printed copy is out of date; print it again).
 */
async function resolveTableSession(prisma, storeId, tableId, origin, input = {}, joinSessionId = null) {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`table_session:${tableId}`}))`;

    const openSessions = await tx.tableSession.findMany({
      where: { storeId, tableId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' }
    });
    const takenPins = openSessions.map(s => s.pin);
    const isGuest = origin === 'QR_MENU';

    const join = (s, { keepPrinted = false } = {}) => tx.tableSession.update({
      where: { id: s.id },
      data: {
        sessionToken: s.sessionToken || crypto.randomBytes(24).toString('hex'),
        lastOrderAt: new Date(),
        ...(s.billPrintedAt && !keepPrinted ? { billPrintedAt: null } : {})
      }
    });

    // Complimentary food joins the bill of the order it makes up for, whichever bill that is
    // (it's free, so a printed bill stays as printed)
    const named = joinSessionId && !isGuest ? openSessions.find(s => s.id === joinSessionId) : null;
    if (named) return join(named, { keepPrinted: true });

    const session = await expireIdleSession(tx, openSessions[0] || null);
    const stillOpen = session ? openSessions : openSessions.slice(1);

    // A guest whose phone already belongs to one of the table's open bills keeps ordering on it
    if (isGuest) {
      const mine = stillOpen.find(s => guestHoldsSession(s, input));
      if (mine) return join(mine);
    }

    if (!session) return openTableSession(tx, storeId, tableId, takenPins);

    if (session.billPrintedAt) {
      const amountDue = await sessionAmountDue(tx, session.id);
      // A printed bill that's fully paid doesn't hold anyone up: carry on as before
      if (amountDue > 0) {
        if (isGuest) return openTableSession(tx, storeId, tableId, takenPins); // new guests
        const choice = String(input.billChoice || '').toUpperCase();
        if (choice === 'NEW') return openTableSession(tx, storeId, tableId, takenPins);
        if (choice !== 'SAME') {
          const table = await tx.table.findUnique({ where: { id: tableId }, select: { tableNumber: true, area: true } });
          throw createHttpError(
            409,
            `${tableLabel(table)}'s bill (${rupees(amountDue)}) was printed and isn't paid yet. Same guests or new guests?`,
            { code: 'BILL_PRINTED', tableSessionId: session.id, amountDue, printedAt: session.billPrintedAt, table: tableLabel(table) }
          );
        }
        return join(session);
      }
    }

    // Guests joining an occupied table must prove they belong to it; staff don't need the PIN
    if (isGuest) {
      throw createHttpError(403, "Invalid Table PIN. An active dining session is in progress for this table. Please enter the 4-digit table PIN.");
    }

    return join(session);
  });
}

/**
 * Staff printed a table's bill for the guests. Orders placed at the table after this ask
 * "same guests or new guests?" (see resolveTableSession). Safe to call repeatedly.
 */
async function markBillPrinted(actor, storeId, tableSessionId) {
  await verifyStoreAccess(actor, storeId);
  if (!actor || !STAFF_ROLES.includes(actor.role)) throw createHttpError(403, "Only staff can print bills");
  const prisma = getPrismaClient();
  const session = await prisma.tableSession.findUnique({
    where: { id: tableSessionId },
    select: { id: true, storeId: true, tableId: true, status: true, billPrintedAt: true, table: { select: { tableNumber: true, area: true } } }
  });
  if (!session || session.storeId !== storeId) throw createHttpError(404, "Table bill not found");
  // A closed bill can be reprinted as a receipt; there's nothing to mark
  if (session.status !== 'ACTIVE') return { billPrintedAt: session.billPrintedAt };
  if (session.billPrintedAt) return { billPrintedAt: session.billPrintedAt };

  const now = new Date();
  const claimed = await prisma.tableSession.updateMany({
    where: { id: session.id, status: 'ACTIVE', billPrintedAt: null },
    data: { billPrintedAt: now }
  });
  if (claimed.count === 0) {
    const fresh = await prisma.tableSession.findUnique({ where: { id: session.id }, select: { billPrintedAt: true } });
    return { billPrintedAt: fresh?.billPrintedAt || null };
  }

  const amountDue = await sessionAmountDue(prisma, session.id);
  await logOrderEvent({
    storeId,
    tableSessionId: session.id,
    type: 'BILL_PRINTED',
    actor,
    amountAfter: amountDue,
    data: { table: session.table?.tableNumber ?? null, tableArea: session.table?.area ?? null }
  });
  invalidateTablesCache(storeId);
  broadcastToStore(storeId, 'TABLE_UPDATED', { tableId: session.tableId, tableSessionId: session.id, billPrintedAt: now });
  return { billPrintedAt: now };
}

/** Where an order is: "Table 4", "Pickup #23" or "Order #AB12CD" (for notifications) */
function orderPlace(order) {
  if (order.table?.tableNumber != null) return tableLabel(order.table);
  if (order.pickupNumber != null) return `Pickup #${order.pickupNumber}`;
  return `Order ${orderRef(order)}`;
}

/** Today's date in India, the day pickup numbers restart on */
const pickupDay = (date = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);

/** Next pickup number for the store today (atomic, so two counters never get the same number) */
async function nextPickupNumber(db, storeId) {
  const rows = await db.$queryRaw`
    INSERT INTO "StorePickupCounter" ("storeId", "day", "last") VALUES (${storeId}, ${pickupDay()}, 1)
    ON CONFLICT ("storeId", "day") DO UPDATE SET "last" = "StorePickupCounter"."last" + 1
    RETURNING "last"`;
  return Number(rows[0].last);
}

/**
 * An order just reached the kitchen: note when, promise a ready time, and give counter
 * orders their pickup number. Runs once per order (a recall from Ready doesn't restart it).
 * @returns {Promise<object|null>} the fields set, or null if it was already in the kitchen
 */
async function enterKitchen(db, order) {
  if (order.kitchenAt) return null;
  const store = await db.store.findUnique({ where: { id: order.storeId }, select: { serviceMode: true } });
  const now = new Date();
  const minutes = await estimatePrepMinutes(db, order);
  const data = { kitchenAt: now, estimatedReadyAt: new Date(now.getTime() + minutes * 60000) };
  if (store?.serviceMode === 'COUNTER' && order.pickupNumber == null && !order.tableId) {
    data.pickupNumber = await nextPickupNumber(db, order.storeId);
  }
  const claim = await db.order.updateMany({ where: { id: order.id, kitchenAt: null }, data });
  return claim.count > 0 ? data : null;
}

/**
 * Packaged lines (bottled water, cans, dips) need no cooking: they're ready to hand over the
 * moment the order reaches the kitchen. Updates `items` (the order's loaded lines) in place.
 * @returns {Promise<boolean>} true when the order holds only packaged items (nothing to cook)
 */
async function readyPackagedLines(db, orderId, items = null) {
  const lines = await db.orderItem.findMany({
    where: { orderId, status: 'ACTIVE' },
    select: { id: true, readyAt: true, menuItem: { select: { isPackaged: true } } }
  });
  const toStamp = lines.filter(l => l.menuItem?.isPackaged && !l.readyAt).map(l => l.id);
  if (toStamp.length > 0) {
    const now = new Date();
    await db.orderItem.updateMany({ where: { id: { in: toStamp }, readyAt: null }, data: { readyAt: now } });
    for (const item of items || []) if (toStamp.includes(item.id)) item.readyAt = now;
  }
  return lines.length > 0 && lines.every(l => l.menuItem?.isPackaged);
}

/**
 * Counter (mall / food court) guests order without an account: a real-looking Indian mobile
 * number is required so the counter can reach them. One row per number (GuestContact).
 */
async function resolveCounterGuest(prisma, input) {
  const checked = checkIndianMobile(input.customerPhone);
  if (checked.error) throw createHttpError(400, checked.error);
  const phone = checked.phone;
  const name = typeof input.customerName === 'string' ? input.customerName.trim().replace(/\s+/g, ' ').slice(0, 60) : '';

  // One device cycling through numbers is someone typing fake ones
  if (input.sessionId) {
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const used = await prisma.order.findMany({
      where: { sessionId: input.sessionId, createdAt: { gte: since }, customerPhone: { not: null } },
      distinct: ['customerPhone'],
      select: { customerPhone: true }
    });
    if (used.filter(o => o.customerPhone !== phone).length >= 3) {
      throw createHttpError(429, "This phone has already used several different numbers today. Please use your own number.");
    }
  }

  const guest = await prisma.guestContact.upsert({
    where: { phone },
    create: { phone, name: name || null, ordersCount: 1 },
    update: { lastSeenAt: new Date(), ordersCount: { increment: 1 }, ...(name ? { name } : {}) }
  });
  return { phone, name: name || guest.name || null, guestContactId: guest.id };
}

// 1. ORDER CREATION
// Complimentary food: who may give it, and how long after the original order
const COMPLIMENTARY_ROLES = ['CASHIER', 'STORE_MANAGER', 'TENANT_ADMIN', 'SUPER_ADMIN'];
const COMPLIMENTARY_WINDOW_MS = 24 * 60 * 60 * 1000;

/**
 * Checks a request to send free food in place of something that went wrong on an earlier order
 * (out of stock, dropped, bad quality...). The free food is its own order, linked to the original:
 * it follows the original's type and, while that table's bill is still open, joins the same bill.
 *
 * @param {object} input
 * @param {string} input.orderId The order something went wrong with
 * @param {string} input.reason What went wrong
 * @param {string[]} [input.itemIds] The lines of that order being made up for
 */
async function resolveComplimentary(prisma, storeId, actor, origin, input = {}) {
  if (origin !== 'POS' || !actor || !COMPLIMENTARY_ROLES.includes(actor.role)) {
    throw createHttpError(403, "Only cashiers and managers can give complimentary food");
  }
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 200) : '';
  if (reason.length < 3) throw createHttpError(400, "Please say what went wrong with the order");

  const original = input.orderId ? await prisma.order.findUnique({
    where: { id: String(input.orderId) },
    include: { tableSession: { select: { status: true } }, items: { include: { menuItem: true } } }
  }) : null;
  if (!original || original.storeId !== storeId) throw createHttpError(404, "Order not found");
  if (original.complimentaryOfId) {
    throw createHttpError(400, "This order is already complimentary. Choose the order the guest first placed.");
  }
  if (['DRAFT', 'PENDING_VERIFICATION', 'PENDING_PAYMENT'].includes(original.status)) {
    throw createHttpError(409, "This order hasn't reached the kitchen yet. Edit or cancel it instead.");
  }
  if (Date.now() - original.createdAt.getTime() > COMPLIMENTARY_WINDOW_MS) {
    throw createHttpError(409, "Complimentary food can only be given within a day of the order");
  }

  // The lines being made up for may sit on other KOTs of the same table bill
  const wanted = Array.isArray(input.itemIds) ? input.itemIds.map(String).slice(0, 50) : [];
  const replacedLines = wanted.length === 0 ? [] : await prisma.orderItem.findMany({
    where: {
      id: { in: wanted },
      order: { storeId, OR: [{ id: original.id }, ...(original.tableSessionId ? [{ tableSessionId: original.tableSessionId }] : [])] }
    },
    include: { menuItem: true }
  });
  const replaced = replacedLines.map(i => `${i.quantity}× ${serializeOrderItem(i).displayName}`);
  const joinTable = Boolean(original.tableId) && original.tableSession?.status === 'ACTIVE';

  return {
    original,
    reason,
    replaced,
    type: original.type,
    tableId: joinTable ? original.tableId : null,
    paymentModel: joinTable ? 'POSTPAID' : 'PREPAID'
  };
}

async function createOrder(storeId, actor, origin, input) {
  const prisma = getPrismaClient();
  const { items: itemsInput, promoCode } = input;
  let { type, paymentModel } = input;
  let tableId = input.tableId || null;

  const store = await prisma.store.findUnique({ where: { id: storeId } });
  if (!store) throw createHttpError(404, "Store not found");
  // Counter stores (malls, food courts): guest orders are takeaway, paid upfront, no table
  const isCounterGuest = origin === 'QR_MENU' && store.serviceMode === 'COUNTER';
  if (isCounterGuest) {
    type = 'TAKEAWAY';
    paymentModel = 'PREPAID';
    tableId = null;
  }

  const comp = input.complimentary ? await resolveComplimentary(prisma, storeId, actor, origin, input.complimentary) : null;
  if (comp) {
    type = comp.type;
    paymentModel = comp.paymentModel;
    tableId = comp.tableId;
  }

  if (!['PREPAID', 'POSTPAID'].includes(paymentModel)) {
    throw createHttpError(400, "paymentModel must be PREPAID or POSTPAID");
  }
  if (!['DINE_IN', 'TAKEAWAY', 'DELIVERY'].includes(type)) {
    throw createHttpError(400, "type must be DINE_IN, TAKEAWAY or DELIVERY");
  }
  if (origin === 'QR_MENU' && !tableId && !isCounterGuest) {
    throw createHttpError(400, "tableId is required for QR_MENU orders");
  }

  const isStaff = origin === 'POS' && actor && STAFF_ROLES.includes(actor.role);
  if (origin === 'POS' && !isStaff) {
    throw createHttpError(403, "Only store staff can place POS orders");
  }
  const { assertStoreFeature } = require("../billing/entitlements-service");
  if (isStaff && actor.role === 'WAITER') await assertStoreFeature(storeId, 'WAITER_PANEL');
  if (comp) await assertStoreFeature(storeId, 'COMPLIMENTARY');

  if (tableId) {
    const table = await prisma.table.findUnique({ where: { id: tableId }, select: { storeId: true, isActive: true } });
    if (!table || table.storeId !== storeId || !table.isActive) {
      throw createHttpError(400, "Table not found for this store");
    }
  }

  const built = await buildCartItems(prisma, storeId, itemsInput, { allowCustom: isStaff });
  const items = built.items;
  let subTotal = built.totalAmount;
  // Complimentary lines are billed at 0; what they would have cost is kept for the leakage report
  let complimentaryValue = 0;
  if (comp) {
    complimentaryValue = subTotal;
    for (const item of items) {
      item.compValue = item.priceAtOrder;
      item.priceAtOrder = 0;
      for (const mod of item.modifiers.create) mod.priceAtOrder = 0;
    }
    subTotal = 0;
  }
  // Guests can't order from a suspended or disabled store (staff at the counter still can)
  if (origin === 'QR_MENU' && store?.status !== 'ACTIVE') {
    throw createHttpError(403, "This store isn't taking orders right now. Please ask the staff.");
  }
  const guest = isCounterGuest ? await resolveCounterGuest(prisma, input) : null;

  // How a QR-menu guest pays upfront: Razorpay (ONLINE), the store's own UPI ID (UPI, staff confirm
  // it on the POS) or at the counter (COUNTER, counter stores that allow it)
  let guestPayMethod = null;
  if (origin === 'QR_MENU' && paymentModel === 'PREPAID') {
    guestPayMethod = ['UPI', 'COUNTER'].includes(input.payWith) ? input.payWith : 'ONLINE';
    if (guestPayMethod === 'COUNTER' && !(isCounterGuest && store.payAtCounter)) {
      throw createHttpError(400, "This store doesn't take pay-at-counter orders. Please pay online.");
    }
    if (guestPayMethod === 'UPI') {
      const { storeTakesGuestUpi } = require("../payments/payment-service");
      if (!(await storeTakesGuestUpi(storeId))) {
        throw createHttpError(400, "This store hasn't set up UPI payments yet.");
      }
    }
  }
  const posCustomerName = origin === 'POS' && typeof input.customerName === 'string' ? input.customerName.trim().slice(0, 60) || null : null;
  // The cashier may note the guest's mobile number too (optional)
  let posCustomerPhone = null;
  if (origin === 'POS' && typeof input.customerPhone === 'string' && input.customerPhone.trim()) {
    const checked = checkIndianMobile(input.customerPhone);
    // The shared check words its errors for guests; staff get a plain one
    if (checked.error) throw createHttpError(400, "The customer's mobile number isn't valid. Enter a 10-digit number, or leave it empty.");
    posCustomerPhone = checked.phone;
  }

  let promo = null;
  if (promoCode && !comp) {
    promo = await prisma.promoCode.findUnique({
      where: { storeId_code: { storeId, code: String(promoCode).toUpperCase() } }
    });
    if (!promo || !promo.isActive || (promo.validUntil && promo.validUntil <= new Date())) {
      throw createHttpError(400, "Invalid or expired promo code");
    }
    if (subTotal < promo.minOrderValue) {
      throw createHttpError(400, `Promo code requires minimum order value of ₹${promo.minOrderValue}`);
    }
  }

  // Store Loyalty Credit Wallet Redemption
  // Only the signed-in customer ordering from the QR menu spends their own credits. At the POS the
  // actor is staff and the customer isn't verified (a typed phone number proves nothing), so no wallet is used.
  const walletOwnerId = origin === 'QR_MENU' && actor ? actor.id : null;
  let walletCredits = 0;
  if (input.applyWalletCredits && !comp) {
    if (origin === 'POS') {
      throw createHttpError(400, "Store credits can only be redeemed by the customer from their own phone, on the QR menu.");
    }
    if (!walletOwnerId) {
      throw createHttpError(401, "Please log in to redeem store credits.");
    }
    const { previewWalletRedemption } = require("../loyalty/loyalty-service");
    const preview = await previewWalletRedemption(walletOwnerId, storeId, subTotal, Number(input.walletCredits || 0));
    if (!preview.eligible) {
      throw createHttpError(400, preview.reason || "Unable to redeem store credits.");
    }
    if (preview.appliedCredits > 0) {
      if (promo && !preview.allowPromoStacking) {
        throw createHttpError(400, "Store credits cannot be combined with promo codes at this store.");
      }
      walletCredits = preview.appliedCredits;
    }
  }

  const totals = computeOrderTotals({
    subTotal,
    promo,
    walletDiscount: walletCredits,
    taxRules: store.taxRules
  });

  // Payment is never taken here — it is recorded as Payment rows (see payments module).
  let status;
  if (origin === 'QR_MENU' && paymentModel === 'POSTPAID') {
    status = 'PENDING_VERIFICATION';
  } else if (paymentModel === 'POSTPAID') {
    status = 'PROCESSING'; // A cashier punching a postpaid ticket sends it straight to the kitchen
  } else if (totals.totalAmount === 0) {
    status = 'PROCESSING';
  } else {
    // UPI to the store's own ID: some stores start cooking while staff check the money arrived
    status = guestPayMethod === 'UPI' && store.startBeforeUpiConfirmed ? 'PROCESSING' : 'PENDING_PAYMENT';
  }

  const tableSession = tableId ? await resolveTableSession(prisma, storeId, tableId, origin, input, comp?.original.tableSessionId || null) : null;
  if (promo && tableSession?.promoCodeId) {
    throw createHttpError(400, "This table's bill already has a promo code, and it covers new orders too. Please order without a code.");
  }

  // #1, #2, ... for today: what staff and guests call the order
  const { nextOrderNumber } = require("../../lib/order-ref");
  const number = await nextOrderNumber(prisma, storeId);

  const order = await prisma.order.create({
    data: {
      storeId,
      orderNo: number.orderNo,
      orderDay: number.orderDay,
      origin,
      type,
      tableId,
      tableSessionId: tableSession ? tableSession.id : null,
      staffId: origin === 'POS' && actor ? actor.id : null,
      // A complimentary order belongs to the same guest, so it shows on their phone too
      customerId: comp ? comp.original.customerId : (origin === 'QR_MENU' && actor ? actor.id : null),
      sessionId: comp ? comp.original.sessionId : (input.sessionId || null),
      customerName: guest ? guest.name : (posCustomerName || comp?.original.customerName || null),
      customerPhone: guest ? guest.phone : (posCustomerPhone || comp?.original.customerPhone || null),
      complimentaryOfId: comp ? comp.original.id : null,
      complimentaryReason: comp ? comp.reason : null,
      complimentaryValue,
      guestPayMethod,
      guestContactId: guest ? guest.guestContactId : null,
      paymentModel,
      status,
      paidAt: paymentModel === 'PREPAID' && totals.totalAmount === 0 ? new Date() : null,
      subTotal: totals.subTotal,
      discountAmount: totals.discountAmount,
      walletDiscount: totals.walletDiscount,
      taxAmount: totals.taxAmount,
      promoCodeId: promo ? promo.id : null,
      totalAmount: totals.totalAmount,
      taxRules: Array.isArray(store.taxRules) ? store.taxRules : [],
      items: {
        create: items
      }
    },
    include: {
      table: true,
      tableSession: true,
      items: {
        include: {
          menuItem: true,
          modifiers: {
            include: { modifierOption: true }
          }
        }
      }
    }
  });

  await logOrderEvent({
    storeId,
    orderId: order.id,
    tableSessionId: tableSession ? tableSession.id : null,
    type: 'ORDER_CREATED',
    actor,
    source: origin === 'QR_MENU' ? 'QR_MENU' : sourceFor(actor),
    amountAfter: order.totalAmount,
    data: {
      origin,
      orderType: type,
      paymentModel,
      status,
      table: order.table?.tableNumber ?? null,
      tableArea: order.table?.area ?? null,
      items: describeItems(order.items.map(serializeOrderItem)),
      promo: promo?.code || null,
      walletDiscount: totals.walletDiscount || 0
    }
  });

  if (comp) {
    await logOrderEvent({
      storeId,
      orderId: order.id,
      tableSessionId: tableSession ? tableSession.id : null,
      type: 'COMPLIMENTARY_GIVEN',
      actor,
      reason: comp.reason,
      amountBefore: complimentaryValue,
      amountAfter: 0,
      data: {
        forOrderId: comp.original.id,
        table: order.table?.tableNumber ?? null,
        tableArea: order.table?.area ?? null,
        replaced: comp.replaced,
        items: order.items.map(i => ({ name: serializeOrderItem(i).displayName, quantity: i.quantity, price: i.compValue }))
      }
    });
  }

  // Deduct applied wallet credits from customer balance
  if (totals.walletDiscount > 0 && walletOwnerId) {
    try {
      const { applyWalletCreditsOnOrder } = require("../loyalty/loyalty-service");
      await applyWalletCreditsOnOrder(prisma, walletOwnerId, storeId, order.id, totals.walletDiscount, order.orderNo);
    } catch (err) {
      console.error("[Loyalty Debit Error]", err.message);
    }
  }

  let onlyPackaged = false;
  if (status === 'PENDING_VERIFICATION') {
    broadcastToStore(storeId, 'ORDER_PENDING_VERIFICATION', order);
    if (order.customerId) broadcastToCustomer(order.customerId, 'ORDER_PENDING_VERIFICATION', order);
    if (order.sessionId) broadcastToCustomer(order.sessionId, 'ORDER_PENDING_VERIFICATION', order);
    sendNotification({
      storeId,
      type: 'ORDER_PENDING_VERIFICATION',
      title: 'Order Pending Verification',
      body: `${orderPlace(order)}: Order ${orderRef(order)} is waiting to be accepted, on the waiter panel or the POS.`,
      data: { orderId: order.id, tableNumber: order.table?.tableNumber, sound: 'notification.mp3', url: '/waiter' },
      // The counter can accept these too, so cashiers and owners are told as well
      target: { roles: ['WAITER', 'CASHIER', 'STORE_MANAGER', 'TENANT_ADMIN'], storeId }
    }).catch(() => {});
  } else if (status === 'PROCESSING') {
    await prisma.$transaction((tx) => deductInventory(tx, order), { timeout: 20000 });
    Object.assign(order, await enterKitchen(prisma, order));
    onlyPackaged = await readyPackagedLines(prisma, order.id, order.items);
  }
  if (onlyPackaged) {
    // Nothing to cook (only water, cans, dips…): skip the kitchen, it's ready to hand over
    await updateOrderStatus(actor, storeId, order.id, 'READY', true);
  } else if (status === 'PROCESSING') {
    broadcastToStore(storeId, 'ORDER_PROCESSING', order);
    if (order.customerId) broadcastToCustomer(order.customerId, 'ORDER_PROCESSING', order);
    if (order.sessionId) broadcastToCustomer(order.sessionId, 'ORDER_PROCESSING', order);
    sendNotification({
      storeId,
      type: 'ORDER_PROCESSING',
      title: 'New Kitchen Order',
      body: `${orderPlace(order)}: Order ${orderRef(order)} received in kitchen.`,
      data: { orderId: order.id, tableNumber: order.table?.tableNumber, sound: 'notification.mp3', url: '/kds' },
      target: { roles: ['KITCHEN_STAFF', 'STORE_MANAGER'], storeId }
    }).catch(() => {});
    if (order.customerId || order.sessionId) {
      sendNotification({
        storeId,
        type: 'ORDER_PROCESSING',
        title: 'Order Confirmed',
        body: `Your order ${orderRef(order)} is confirmed and being prepared!`,
        data: { orderId: order.id, sound: 'notification.mp3' },
        target: { customerId: order.customerId, sessionId: order.sessionId }
      }).catch(() => {});
    }
  } else if (status === 'PENDING_PAYMENT') {
    broadcastToStore(storeId, 'ORDER_PENDING_PAYMENT', order);
  }

  if (tableId) {
    invalidateTablesCache(storeId);
  }

  // Customers pay prepaid QR orders through Razorpay Checkout, or by UPI to the store's own ID;
  // staff collect POS (and pay-at-counter) payments on the checkout screen
  let paymentIntent = null;
  let upiPayment = null;
  if (guestPayMethod === 'UPI' && totals.totalAmount > 0) {
    const { createGuestUpiPayment } = require("../payments/payment-service");
    try {
      upiPayment = await createGuestUpiPayment(order);
    } catch (error) {
      await updateOrderStatus(null, storeId, order.id, 'CANCELLED', true, { reason: 'UPI payment could not be started' }).catch(() => {});
      throw error;
    }
  } else if (status === 'PENDING_PAYMENT' && origin === 'QR_MENU' && guestPayMethod === 'ONLINE') {
    const { createCheckoutForOrder } = require("../payments/payment-service");
    try {
      paymentIntent = await createCheckoutForOrder(order);
    } catch (error) {
      await prisma.order.update({ where: { id: order.id }, data: { status: 'CANCELLED' } });
      throw error;
    }
  }

  // Optional one-step cash settle for POS "Quick Cash"
  let payNowSummary = null;
  if (status === 'PENDING_PAYMENT' && origin === 'POS' && input.payNow?.channel === 'CASH') {
    const { createPayment } = require("../payments/payment-service");
    try {
      const result = await createPayment(actor, storeId, {
        orderId: order.id,
        channel: 'CASH',
        amount: order.totalAmount,
        cashTendered: input.payNow.cashTendered
      });
      payNowSummary = result.summary;
    } catch (error) {
      await updateOrderStatus(actor, storeId, order.id, 'CANCELLED', true, { reason: 'Cash payment could not be recorded' });
      throw error;
    }
  }

  // Joining a table whose bill has a promo: re-split the discount to include this order
  if (tableSession?.promoCodeId) await syncTablePromo(tableSession.id);

  const finalOrder = payNowSummary || tableSession?.promoCodeId || onlyPackaged ? await getOrderById(storeId, order.id) : serializeOrder(order);
  // Receipts printed straight from this response (the waiter's quick receipt) carry the rating QR too
  if (origin === 'POS' && finalOrder.reviewUrl === undefined) {
    finalOrder.reviewUrl = await require("../reviews/review-service").billReviewUrl(storeId, 'o', order.id);
  }

  return {
    order: finalOrder,
    paymentIntent,
    upiPayment,
    paymentSummary: payNowSummary,
    tableSessionId: tableSession ? tableSession.id : null,
    sessionToken: tableSession ? tableSession.sessionToken : null,
    sessionPin: tableSession ? tableSession.pin : null
  };
}


// 3. LIFECYCLE MANAGEMENT
/**
 * Takes the order's ingredients from stock, once: the order's stockDeductedAt marker is claimed
 * first, so a repeated call (double tap, retried request) does nothing. Run it in a transaction.
 */
async function deductInventory(prisma, order) {
  const claim = await prisma.order.updateMany({ where: { id: order.id, stockDeductedAt: null }, data: { stockDeductedAt: new Date() } });
  if (claim.count === 0) return;

  const items = await prisma.orderItem.findMany({
    where: { orderId: order.id, status: 'ACTIVE' },
    include: {
      menuItem: { include: { recipe: true } },
      modifiers: {
        include: { modifierOption: { include: { recipe: true } } }
      }
    }
  });

  const transactions = [];
  const materialDeltas = new Map(); // materialId -> total consumed quantity

  for (const item of items) {
    // Deduct base item recipe if any
    if (item.menuItem?.recipe) {
      for (const rec of item.menuItem.recipe) {
        const consumeQty = rec.quantity * item.quantity;
        transactions.push({
          materialId: rec.rawMaterialId,
          type: 'CONSUME',
          quantity: consumeQty,
          reference: `Order ${order.id}`
        });
        materialDeltas.set(rec.rawMaterialId, (materialDeltas.get(rec.rawMaterialId) || 0) + consumeQty);
      }
    }

    // Deduct modifiers
    for (const mod of item.modifiers) {
      if (mod.modifierOption?.recipe) {
        for (const rec of mod.modifierOption.recipe) {
          const consumeQty = rec.quantity * item.quantity;
          transactions.push({
            materialId: rec.rawMaterialId,
            type: 'CONSUME',
            quantity: consumeQty,
            reference: `Order ${order.id} Mod`
          });
          materialDeltas.set(rec.rawMaterialId, (materialDeltas.get(rec.rawMaterialId) || 0) + consumeQty);
        }
      }
    }

    // Deduct custom ingredients
    const decoded = decodeKitchenNotes(item.kitchenNotes);
    if (decoded.customIngredients && Array.isArray(decoded.customIngredients)) {
      for (const ing of decoded.customIngredients) {
        if (ing.rawMaterialId && Number(ing.quantity) > 0) {
          const consumeQty = Number(ing.quantity) * item.quantity;
          transactions.push({
            materialId: ing.rawMaterialId,
            type: 'CONSUME',
            quantity: consumeQty,
            reference: `Order ${order.id} Ingredient: ${ing.name || 'Custom'}`
          });
          materialDeltas.set(ing.rawMaterialId, (materialDeltas.get(ing.rawMaterialId) || 0) + consumeQty);
        }
      }
    }
  }

  if (transactions.length > 0) {
    // 1. Batch insert stock transactions in single query
    await prisma.stockTransaction.createMany({ data: transactions });

    // 2. Decrement raw material stock in parallel
    await Promise.all(
      Array.from(materialDeltas.entries()).map(([materialId, qty]) =>
        prisma.rawMaterial.update({
          where: { id: materialId },
          data: { currentStock: { decrement: qty } }
        })
      )
    );

    // 3. Batch evaluate availability once per unique raw material
    await Promise.all(
      Array.from(materialDeltas.keys()).map(materialId =>
        evaluateMenuItemAvailability(prisma, materialId)
      )
    );

    // Invalidate caches
    const storeId = order.storeId || (await prisma.order.findUnique({ where: { id: order.id }, select: { storeId: true } }))?.storeId;
    if (storeId) {
      invalidateMaterialsCache(storeId);
      invalidateMenuCache(storeId);
    }
  }
}

// Helper: Revert inventory deductions when items are updated, rejected or cancelled.
// Rejected items were already restocked when they were rejected, so they're skipped.
// Only returns stock that was taken (see stockDeductedAt): a whole-order revert releases the marker,
// so it runs once; returning a few items needs the marker to be set.
async function revertInventoryDeduction(prisma, orderId, { itemIds = null } = {}) {
  if (itemIds) {
    const marker = await prisma.order.findUnique({ where: { id: orderId }, select: { stockDeductedAt: true } });
    if (!marker?.stockDeductedAt) return;
  } else {
    const claim = await prisma.order.updateMany({ where: { id: orderId, stockDeductedAt: { not: null } }, data: { stockDeductedAt: null } });
    if (claim.count === 0) return;
  }

  const [order, items] = await Promise.all([
    prisma.order.findUnique({ where: { id: orderId }, select: { storeId: true } }),
    prisma.orderItem.findMany({
      where: { orderId, status: 'ACTIVE', ...(itemIds ? { id: { in: itemIds } } : {}) },
      include: {
        menuItem: { include: { recipe: true } },
        modifiers: {
          include: { modifierOption: { include: { recipe: true } } }
        }
      }
    })
  ]);

  const transactions = [];
  const materialDeltas = new Map(); // materialId -> total restocked quantity

  for (const item of items) {
    if (item.menuItem?.recipe) {
      for (const rec of item.menuItem.recipe) {
        const restoreQty = rec.quantity * item.quantity;
        transactions.push({
          materialId: rec.rawMaterialId,
          type: 'RESTOCK',
          quantity: restoreQty,
          reference: `Revert Order ${orderId} (Manager Item Edit)`
        });
        materialDeltas.set(rec.rawMaterialId, (materialDeltas.get(rec.rawMaterialId) || 0) + restoreQty);
      }
    }

    for (const mod of item.modifiers) {
      if (mod.modifierOption?.recipe) {
        for (const rec of mod.modifierOption.recipe) {
          const restoreQty = rec.quantity * item.quantity;
          transactions.push({
            materialId: rec.rawMaterialId,
            type: 'RESTOCK',
            quantity: restoreQty,
            reference: `Revert Order ${orderId} Mod (Manager Item Edit)`
          });
          materialDeltas.set(rec.rawMaterialId, (materialDeltas.get(rec.rawMaterialId) || 0) + restoreQty);
        }
      }
    }

    const decoded = decodeKitchenNotes(item.kitchenNotes);
    if (decoded.customIngredients && Array.isArray(decoded.customIngredients)) {
      for (const ing of decoded.customIngredients) {
        if (ing.rawMaterialId && Number(ing.quantity) > 0) {
          const restoreQty = Number(ing.quantity) * item.quantity;
          transactions.push({
            materialId: ing.rawMaterialId,
            type: 'RESTOCK',
            quantity: restoreQty,
            reference: `Revert Order ${orderId} Ingredient: ${ing.name || 'Custom'}`
          });
          materialDeltas.set(ing.rawMaterialId, (materialDeltas.get(ing.rawMaterialId) || 0) + restoreQty);
        }
      }
    }
  }

  if (transactions.length > 0) {
    // 1. Batch insert restock transactions in single query
    await prisma.stockTransaction.createMany({ data: transactions });

    // 2. Increment raw material stock in parallel
    await Promise.all(
      Array.from(materialDeltas.entries()).map(([materialId, qty]) =>
        prisma.rawMaterial.update({
          where: { id: materialId },
          data: { currentStock: { increment: qty } }
        })
      )
    );

    // 3. Batch evaluate availability once per unique material
    await Promise.all(
      Array.from(materialDeltas.keys()).map(materialId =>
        evaluateMenuItemAvailability(prisma, materialId)
      )
    );

    if (order?.storeId) {
      invalidateMaterialsCache(order.storeId);
      invalidateMenuCache(order.storeId);
    }
  }
}

/**
 * Re-prices a placed order for a new subtotal (after an edit or a kitchen rejection):
 * - tax at the rates in force when the order was placed (older orders fall back to the store's rules)
 * - a promo that no longer meets its minimum is dropped
 * - store credits that no longer fit the smaller bill are returned (walletRefund)
 * @param {object} order Order incl. promoCode
 */
function recalculateOrderTotals(order, store, subTotal) {
  const taxRules = Array.isArray(order.taxRules) ? order.taxRules : (Array.isArray(store.taxRules) ? store.taxRules : []);
  const promo = order.promoCode && subTotal >= (order.promoCode.minOrderValue || 0) ? order.promoCode : null;
  const totals = computeOrderTotals({ subTotal, promo, walletDiscount: order.walletDiscount, taxRules });
  const walletRefund = Math.max(0, (order.walletDiscount || 0) - totals.walletDiscount);
  return { totals, promo, taxRules, walletRefund };
}

// 4. MANAGER UPDATE ORDER ITEMS (POST-PLACEMENT EDITING)
async function updateOrderItems(actor, storeId, orderId, input) {
  const allowedRoles = ['SUPER_ADMIN', 'TENANT_ADMIN', 'STORE_MANAGER'];
  if (!allowedRoles.includes(actor.role)) {
    throw createHttpError(403, "Access denied. Only Store Managers and Administrators can modify items in placed orders.");
  }
  await verifyStoreAccess(actor, storeId);

  const prisma = getPrismaClient();
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      promoCode: true
    }
  });

  if (!order || order.storeId !== storeId) {
    throw createHttpError(404, "Order not found");
  }

  if (['CANCELLED', 'SETTLED'].includes(order.status)) {
    throw createHttpError(400, `Cannot modify items in a ${order.status.toLowerCase()} order`);
  }
  // Editing would re-price the free lines
  if (order.complimentaryOfId) {
    throw createHttpError(400, "A complimentary order can't be edited. Cancel it and send a new one.");
  }
  // Once money has been taken against an order its total is locked
  const takenPayments = await prisma.payment.count({
    where: { orderId: order.id, status: { in: ['PAID', 'PENDING'] } }
  });
  if (order.paidAt || takenPayments > 0) {
    throw createHttpError(409, "This order already has payments against it. Cancel pending payments or place a new order for extra items.");
  }
  if (order.tableSessionId) {
    const sessionPayments = await prisma.payment.count({
      where: { tableSessionId: order.tableSessionId, status: { in: ['PAID', 'PENDING'] } }
    });
    if (sessionPayments > 0) {
      throw createHttpError(409, "The table bill is being paid. Cancel pending payments before editing orders.");
    }
  }

  const { items: itemsInput } = input;
  const editReason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 200) : '';
  if (editReason.length < 3) {
    throw createHttpError(400, "Please give a reason for changing this order");
  }
  const orderBeforeEdit = await getOrderById(storeId, order.id);

  // Lines already on the order keep the price they were sold at; only new lines use today's menu
  const existingItems = await prisma.orderItem.findMany({
    where: { orderId: order.id, status: 'ACTIVE' },
    include: { modifiers: true }
  });
  const { items: builtItems } = await buildCartItems(prisma, storeId, itemsInput, {
    allowCustom: true,
    alreadyOrderedIds: new Set(existingItems.map(i => i.menuItemId))
  });
  const existingById = new Map(existingItems.map(i => [i.id, i]));
  const ingredientExtras = (ings) => (Array.isArray(ings) ? ings : [])
    .reduce((sum, ing) => sum + (Number(ing.price) > 0 ? Number(ing.price) : 0), 0);

  const newItemsData = builtItems.map((built, idx) => {
    const input = itemsInput[idx];
    const source = input.orderItemId ? existingById.get(input.orderItemId) : null;
    const isCustom = Boolean(input.isCustom || !input.menuItemId);
    if (!source || isCustom || source.menuItemId !== built.menuItemId) return built;

    const oldModIds = source.modifiers.map(m => m.modifierOptionId).sort().join(',');
    const newModIds = [...(input.modifiers || [])].sort().join(',');
    if (oldModIds !== newModIds) return built;

    const oldExtras = ingredientExtras(decodeKitchenNotes(source.kitchenNotes).customIngredients);
    return {
      ...built,
      priceAtOrder: source.priceAtOrder - oldExtras + ingredientExtras(input.customIngredients),
      modifiers: {
        create: source.modifiers.map(m => ({ modifierOptionId: m.modifierOptionId, priceAtOrder: m.priceAtOrder }))
      }
    };
  });
  const newSubTotal = newItemsData.reduce((sum, itm) => sum + itm.priceAtOrder * itm.quantity, 0);

  const store = await prisma.store.findUnique({ where: { id: storeId } });
  const { totals, promo, taxRules, walletRefund } = recalculateOrderTotals(order, store, newSubTotal);
  const { discountAmount, taxAmount, totalAmount: newTotalAmount } = totals;

  // Inventory reconciliation: return the old items' stock, then take the new items' (below)
  const wasDeducted = Boolean(order.stockDeductedAt);
  if (wasDeducted) {
    await prisma.$transaction((tx) => revertInventoryDeduction(tx, order.id), { timeout: 20000 });
  }

  // Replace order items atomically in transaction
  await prisma.$transaction(async (tx) => {
    // Replace active items (modifiers cascade delete); kitchen-rejected lines stay as history
    await tx.orderItem.deleteMany({
      where: { orderId: order.id, status: 'ACTIVE' }
    });

    // Create new items
    for (const itm of newItemsData) {
      await tx.orderItem.create({
        data: {
          orderId: order.id,
          menuItemId: itm.menuItemId,
          quantity: itm.quantity,
          kitchenNotes: itm.kitchenNotes,
          priceAtOrder: itm.priceAtOrder,
          modifiers: itm.modifiers
        }
      });
    }

    // Update order totals
    await tx.order.update({
      where: { id: order.id },
      data: {
        subTotal: newSubTotal,
        taxAmount,
        discountAmount,
        walletDiscount: totals.walletDiscount,
        promoCodeId: promo ? promo.id : null,
        taxRules,
        totalAmount: newTotalAmount,
        updatedAt: new Date()
      }
    });
  });

  // Re-deduct inventory with updated items if order was already in processing
  if (wasDeducted) {
    await prisma.$transaction((tx) => deductInventory(tx, { id: order.id }), { timeout: 20000 });
  }

  // Lines were re-created, so packaged ones (water, cans…) are marked ready again; if only those
  // are left on an order the kitchen is working on, it no longer needs the kitchen
  if (['PROCESSING', 'READY'].includes(order.status)) {
    const onlyPackaged = await readyPackagedLines(prisma, order.id);
    if (onlyPackaged && order.status === 'PROCESSING') {
      await updateOrderStatus(actor, storeId, order.id, 'READY', true);
    }
  }

  if (walletRefund > 0 && order.customerId) {
    const { refundWalletCredits } = require("../loyalty/loyalty-service");
    await refundWalletCredits(prisma, {
      customerId: order.customerId,
      storeId,
      orderId: order.id,
      amount: walletRefund,
      description: `Credits returned after Order ${orderRef(order)} was edited`
    }).catch(err => console.error("[Loyalty Refund Error on Edit]", err.message));
  }

  const updatedOrder = await getOrderById(storeId, order.id);

  await logOrderEvent({
    storeId,
    orderId: order.id,
    tableSessionId: order.tableSessionId,
    type: 'ITEMS_EDITED',
    actor,
    reason: editReason,
    amountBefore: order.totalAmount,
    amountAfter: newTotalAmount,
    data: {
      before: describeItems(orderBeforeEdit.items),
      after: describeItems(updatedOrder.items),
      promoRemoved: Boolean(order.promoCodeId && !promo),
      walletRefund
    }
  });

  // Broadcast real-time SSE updates to POS, KDS, Waiter, and Customer
  broadcastToStore(storeId, 'ORDER_UPDATED', updatedOrder);
  // A table-wide promo is re-split over the new amounts
  await syncTablePromo(order.tableSessionId);
  if (order.customerId) {
    broadcastToCustomer(order.customerId, 'ORDER_UPDATED', updatedOrder);
  }

  return updatedOrder;
}

// Which status changes staff may make by hand. Payment-driven moves (→ PROCESSING after
// a prepaid payment, → SETTLED once paid) go through the payments module as system updates.
const STATUS_TRANSITIONS = {
  DRAFT: ['PROCESSING', 'CANCELLED'],
  PENDING_VERIFICATION: ['PROCESSING', 'CANCELLED'],
  PENDING_PAYMENT: ['CANCELLED'],
  PROCESSING: ['READY', 'CANCELLED'],
  READY: ['SERVED', 'CANCELLED'],
  SERVED: ['SETTLED', 'CANCELLED'],
  SETTLED: [],
  CANCELLED: []
};

// Extra role limits on top of STATUS_TRANSITIONS
const ROLE_ALLOWED_TARGETS = {
  KITCHEN_STAFF: ['READY'],
  // Waiters may also mark food ready: in some restaurants they run the kitchen display
  WAITER: ['PROCESSING', 'READY', 'SERVED', 'CANCELLED'],
  CASHIER: ['PROCESSING', 'READY', 'SERVED', 'SETTLED', 'CANCELLED']
};

function assertStaffTransition(actor, order, newStatus) {
  const allowed = STATUS_TRANSITIONS[order.status] || [];
  if (!allowed.includes(newStatus)) {
    throw createHttpError(409, `Cannot move an order from ${order.status} to ${newStatus}`);
  }

  const roleTargets = ROLE_ALLOWED_TARGETS[actor.role];
  if (actor.role === 'CUSTOMER' || (roleTargets && !roleTargets.includes(newStatus))) {
    throw createHttpError(403, `Your role cannot mark orders as ${newStatus}`);
  }
  // Food that was served and never paid for is a loss: only a manager may write it off
  if (order.status === 'SERVED' && newStatus === 'CANCELLED' && !['STORE_MANAGER', 'TENANT_ADMIN', 'SUPER_ADMIN'].includes(actor.role)) {
    throw createHttpError(403, "Only a manager can cancel an order that was already served");
  }
  // Waiters may only reject orders that haven't been accepted yet
  if (actor.role === 'WAITER' && newStatus === 'CANCELLED' && order.status !== 'PENDING_VERIFICATION') {
    throw createHttpError(403, "Only managers and cashiers can cancel accepted orders");
  }
  if (newStatus === 'SETTLED' && !order.paidAt) {
    throw createHttpError(409, "Collect payment from the checkout screen before settling this order");
  }
}

/**
 * @param {object} [options]
 * @param {string} [options.reason] Required when staff cancel an order
 */
async function updateOrderStatus(actor, storeId, orderId, newStatus, isSystem = false, options = {}) {
  if (!isSystem) {
    if (!actor) throw createHttpError(401, "Authentication required");
    await verifyStoreAccess(actor, storeId);
  }

  const prisma = getPrismaClient();
  const order = await prisma.order.findUnique({ where: { id: orderId } });

  if (!order || order.storeId !== storeId) {
    throw createHttpError(404, "Order not found");
  }

  const validStatuses = Object.keys(STATUS_TRANSITIONS);
  if (!validStatuses.includes(newStatus)) {
    throw createHttpError(400, `Invalid order status: ${newStatus}`);
  }
  if (order.status === newStatus) {
    return getOrderById(storeId, orderId);
  }

  const cancelReason = typeof options.reason === 'string' ? options.reason.trim().slice(0, 200) : '';

  if (!isSystem) {
    assertStaffTransition(actor, order, newStatus);
    if (newStatus === 'CANCELLED') {
      if (cancelReason.length < 3) {
        throw createHttpError(400, "Please give a reason for cancelling this order");
      }
      const paid = await prisma.payment.count({ where: { orderId, status: 'PAID' } });
      if (paid > 0 || order.paidAt) {
        throw createHttpError(409, "This order has been paid. Refund the customer before cancelling it.");
      }
    }
  }

  const servingAll = newStatus === 'SERVED';
  // A paid order is finished once it has been served
  if (newStatus === 'SERVED' && order.paidAt) {
    newStatus = 'SETTLED';
  }

  // Stock is taken when an order reaches the kitchen and returned if it's cancelled from there
  const STOCK_TAKEN = ['PROCESSING', 'READY', 'SERVED', 'SETTLED'];
  const willBeDeducted = STOCK_TAKEN.includes(newStatus);

  const updateData = { status: newStatus };
  if (newStatus === 'READY') updateData.readyAt = new Date();
  if (newStatus === 'PROCESSING' && order.status === 'READY') updateData.readyAt = null; // recall

  if (newStatus === 'CANCELLED') {
    updateData.cancelReason = cancelReason || 'Cancelled by system';
    updateData.cancelledAt = new Date();
    updateData.cancelledById = !isSystem && actor ? actor.id : null;
  }

  // Only change the order if nobody else changed it since it was read, and move stock in the same
  // transaction: a double tap can't deduct twice, and "Ready" can't overwrite a cancel.
  const changed = await prisma.$transaction(async (tx) => {
    const claim = await tx.order.updateMany({ where: { id: orderId, status: order.status }, data: updateData });
    if (claim.count === 0) return false;
    if (servingAll) {
      await tx.orderItem.updateMany({
        where: { orderId, status: 'ACTIVE', servedAt: null },
        data: { servedAt: new Date(), servedById: !isSystem && actor ? actor.id : null }
      });
    }
    // Both only act if the stock marker allows it (see deductInventory)
    if (newStatus === 'CANCELLED' && order.status === 'SERVED') {
      // Served food was eaten: its ingredients stay used
    } else if (newStatus === 'CANCELLED') {
      await revertInventoryDeduction(tx, order.id);
    } else if (willBeDeducted) {
      await deductInventory(tx, order);
    }
    return true;
  }, { timeout: 20000 });

  if (!changed) {
    const current = await prisma.order.findUnique({ where: { id: orderId }, select: { status: true } });
    // Someone already made the same change (e.g. two waiters accepting at once): nothing to do
    if (current?.status === newStatus) return getOrderById(storeId, orderId);
    throw createHttpError(409, `This order was just changed by someone else (it's now ${String(current?.status || 'gone').replace('_', ' ').toLowerCase()}). Refresh and try again.`);
  }

  if (newStatus === 'CANCELLED') {
    const { cancelPendingPaymentsFor } = require("../payments/payment-service");
    await cancelPendingPaymentsFor(storeId, { orderId }).catch(err => console.warn("[Cancel] pending payments:", err.message));
  }

  const updatedOrder = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      table: true,
      items: {
        include: {
          menuItem: true,
          modifiers: {
            include: { modifierOption: true }
          }
        }
      }
    }
  });

  await logOrderEvent({
    storeId,
    orderId,
    tableSessionId: order.tableSessionId,
    type: options.auditType || (newStatus === 'CANCELLED' ? 'ORDER_CANCELLED' : 'STATUS_CHANGED'),
    actor: actor || null,
    source: actor ? sourceFor(actor) : 'SYSTEM',
    reason: newStatus === 'CANCELLED' ? updateData.cancelReason : options.reason,
    amountBefore: order.totalAmount,
    amountAfter: updatedOrder.totalAmount,
    data: { from: order.status, to: newStatus }
  });
  // A cancelled order leaves the table bill: re-split (or drop) a table-wide promo
  if (newStatus === 'CANCELLED') await syncTablePromo(order.tableSessionId);
  // Reached the kitchen: ready-time promise, and a pickup number at counter stores
  if (newStatus === 'PROCESSING') {
    const entered = await enterKitchen(prisma, order).catch(err => { console.error('[Kitchen] entry details failed:', err.message); return null; });
    if (entered) Object.assign(updatedOrder, entered);
    // A recall from READY keeps its packaged lines ready (see recallOrder)
    if (order.status !== 'READY') {
      const onlyPackaged = await readyPackagedLines(prisma, orderId, updatedOrder.items);
      // Nothing to cook (only water, cans, dips…): skip the kitchen, it's ready to hand over
      if (onlyPackaged) return updateOrderStatus(actor, storeId, orderId, 'READY', true, { silent: options.silent });
    }
  }

  // Award cashback if transitioning to SETTLED, or refund wallet credits if cancelled
  if (newStatus === 'SETTLED') {
    try {
      const { creditOrderCashback } = require("../loyalty/loyalty-service");
      await creditOrderCashback(orderId);
    } catch (e) {
      console.error("[Loyalty Cashback Error on Status]", e.message);
    }
  } else if (newStatus === 'CANCELLED' && order.walletDiscount > 0 && order.customerId) {
    const { refundWalletCredits } = require("../loyalty/loyalty-service");
    await refundWalletCredits(prisma, {
      customerId: order.customerId,
      storeId,
      orderId: order.id,
      amount: order.walletDiscount,
      description: `Refund of credits for cancelled Order ${orderRef(order)}`
    }).catch(err => console.error("[Loyalty Refund Error on Cancel]", err.message));
  }
  
  // Broadcast updates across the store (KDS, POS, Waiter, Customer)
  broadcastToStore(storeId, `ORDER_${newStatus}`, updatedOrder);
  broadcastToStore(storeId, 'ORDER_UPDATED', updatedOrder);
  if (updatedOrder.customerId) {
    broadcastToCustomer(updatedOrder.customerId, `ORDER_${newStatus}`, updatedOrder);
    broadcastToCustomer(updatedOrder.customerId, 'ORDER_UPDATED', updatedOrder);
  }
  if (updatedOrder.sessionId) {
    broadcastToCustomer(updatedOrder.sessionId, `ORDER_${newStatus}`, updatedOrder);
    broadcastToCustomer(updatedOrder.sessionId, 'ORDER_UPDATED', updatedOrder);
  }

  // Centralized Quantum Notification dispatch on status changes (skipped for quiet corrections like a recall)
  if (!options.silent) try {
    const tableNum = updatedOrder.table?.tableNumber || 'N/A';
    const shortId = orderRef(updatedOrder).slice(1); // "27" (or an old order's short code)
    
    if (newStatus === 'PROCESSING') {
      sendNotification({
        storeId,
        type: 'ORDER_PROCESSING',
        title: 'Order Cooking',
        body: `${orderPlace(updatedOrder)}: Order #${shortId} is being prepared in the kitchen.`,
        data: { orderId: updatedOrder.id, tableNumber: tableNum, sound: 'notification.mp3', url: '/kds' },
        target: { roles: ['KITCHEN_STAFF', 'STORE_MANAGER'], storeId }
      }).catch(() => {});
      if (updatedOrder.customerId || updatedOrder.sessionId) {
        sendNotification({
          storeId,
          type: 'ORDER_PROCESSING',
          title: 'Food is Cooking',
          body: `The kitchen has started preparing your order #${shortId}!`,
          data: { orderId: updatedOrder.id, sound: 'notification.mp3' },
          target: { customerId: updatedOrder.customerId, sessionId: updatedOrder.sessionId }
        }).catch(() => {});
      }
    } else if (newStatus === 'READY') {
      sendNotification({
        storeId,
        type: 'ORDER_READY',
        title: 'Order Ready for Pickup',
        body: `${orderPlace(updatedOrder)}: Order #${shortId} is hot and ready to serve!`,
        data: { orderId: updatedOrder.id, tableNumber: tableNum, sound: 'notification.mp3', url: '/waiter' },
        target: { roles: ['WAITER', 'STORE_MANAGER'], storeId }
      }).catch(() => {});
      if (updatedOrder.customerId || updatedOrder.sessionId) {
        sendNotification({
          storeId,
          type: 'ORDER_READY',
          title: 'Your Order is Ready!',
          body: updatedOrder.pickupNumber != null
            ? `Pickup #${updatedOrder.pickupNumber} is ready! Collect it at the counter.`
            : `Order #${shortId} is ready and will be served to your table shortly!`,
          data: { orderId: updatedOrder.id, sound: 'notification.mp3' },
          target: { customerId: updatedOrder.customerId, sessionId: updatedOrder.sessionId }
        }).catch(() => {});
      }
    } else if (newStatus === 'SERVED') {
      if (updatedOrder.customerId || updatedOrder.sessionId) {
        sendNotification({
          storeId,
          type: 'ORDER_SERVED',
          title: 'Enjoy Your Meal!',
          body: `Order #${shortId} has been served. Have a wonderful dining experience!`,
          data: { orderId: updatedOrder.id, sound: 'notification.mp3' },
          target: { customerId: updatedOrder.customerId, sessionId: updatedOrder.sessionId }
        }).catch(() => {});
      }
    } else if (newStatus === 'SETTLED') {
      sendNotification({
        storeId,
        type: 'ORDER_SETTLED',
        title: 'Order Settled',
        body: `${orderPlace(updatedOrder)}: Order #${shortId} settled for ₹${updatedOrder.totalAmount}.`,
        data: { orderId: updatedOrder.id, tableNumber: tableNum, sound: 'notification.mp3', url: '/pos' },
        target: { roles: ['STORE_MANAGER', 'WAITER'], storeId }
      }).catch(() => {});
      if (updatedOrder.customerId || updatedOrder.sessionId) {
        sendNotification({
          storeId,
          type: 'ORDER_SETTLED',
          title: 'Payment Received',
          body: `Thank you for dining with us! Order #${shortId} has been paid and settled.`,
          data: { orderId: updatedOrder.id, sound: 'notification.mp3' },
          target: { customerId: updatedOrder.customerId, sessionId: updatedOrder.sessionId }
        }).catch(() => {});
      }
    } else if (newStatus === 'CANCELLED') {
      sendNotification({
        storeId,
        type: 'ORDER_CANCELLED',
        title: 'Order Cancelled',
        body: `${orderPlace(updatedOrder)}: Order #${shortId} was cancelled — ${updatedOrder.cancelReason}.`,
        data: { orderId: updatedOrder.id, tableNumber: tableNum, sound: 'notification.mp3' },
        target: { storeId }
      }).catch(() => {});
      if (updatedOrder.customerId || updatedOrder.sessionId) {
        sendNotification({
          storeId,
          type: 'ORDER_CANCELLED',
          title: 'Order Cancelled',
          body: `Order #${shortId} has been cancelled.`,
          data: { orderId: updatedOrder.id, sound: 'notification.mp3' },
          target: { customerId: updatedOrder.customerId, sessionId: updatedOrder.sessionId }
        }).catch(() => {});
      }
    }
  } catch (notifErr) {
    console.warn('[OrderStatus Notification Error]', notifErr.message);
  }

  // Invalidate table status cache on relevant status transitions
  invalidateTablesCache(storeId);

  // Same shape as every other order response (custom dish details decoded from kitchenNotes)
  return serializeOrder(updatedOrder);
}

// 3b. KITCHEN REJECTIONS
// Who may run the kitchen display: tick items ready, can't make, delay, recall.
// Waiters are included because in some restaurants they handle the KDS.
const KITCHEN_REJECT_ROLES = ['KITCHEN_STAFF', 'WAITER', 'STORE_MANAGER', 'TENANT_ADMIN', 'SUPER_ADMIN'];

/**
 * Kitchen can't make some (or all) items of an order.
 * - Rejected lines are kept for the record, restocked, and dropped from the bill.
 * - Unpaid orders are re-priced (and any open QR withdrawn); paid orders get `refundDue` instead.
 * - If nothing is left, the order is cancelled.
 * - Staff and the guest are notified with the reason.
 *
 * @param {object} input
 * @param {string[]} [input.itemIds] Lines to reject (ignored when `all` is true)
 * @param {boolean} [input.all] Reject the whole order
 * @param {string} input.reason Why the kitchen can't make it
 * @param {boolean} [input.markSoldOut] Also hide these dishes from the menu until re-enabled
 */
async function rejectOrderItems(actor, storeId, orderId, input = {}) {
  if (!KITCHEN_REJECT_ROLES.includes(actor.role)) {
    throw createHttpError(403, "Only kitchen staff, waiters and managers can reject items");
  }
  await verifyStoreAccess(actor, storeId);

  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 200) : '';
  if (reason.length < 3) {
    throw createHttpError(400, "Please give the reason the kitchen can't make this");
  }

  const prisma = getPrismaClient();
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: {
      table: true,
      promoCode: true,
      items: { include: { menuItem: true, modifiers: true } }
    }
  });
  if (!order || order.storeId !== storeId) throw createHttpError(404, "Order not found");
  if (!['PROCESSING', 'READY'].includes(order.status)) {
    throw createHttpError(409, "Only orders that are in the kitchen can be rejected");
  }

  const active = order.items.filter(i => i.status === 'ACTIVE');
  const wanted = new Set(Array.isArray(input.itemIds) ? input.itemIds : []);
  const targets = input.all ? active : active.filter(i => wanted.has(i.id));
  if (targets.length === 0) throw createHttpError(400, "Choose at least one item to reject");

  const targetIds = targets.map(i => i.id);
  const remaining = active.filter(i => !wanted.has(i.id) && !input.all);
  const wholeOrder = remaining.length === 0;
  const paidPayments = await prisma.payment.findMany({ where: { orderId, status: 'PAID' }, select: { amount: true } });
  const paidAmount = paidPayments.reduce((s, p) => s + p.amount, 0);
  const isPaid = Boolean(order.paidAt) || paidAmount > 0;
  const rejectedAt = new Date();
  const itemLabels = targets.map(i => `${i.quantity}× ${serializeOrderItem(i).displayName}`);

  let refundDue = order.refundDue || 0;

  if (wholeOrder) {
    // Normal cancel path: restocks everything, returns store credits, withdraws open QRs
    await updateOrderStatus(actor, storeId, orderId, 'CANCELLED', true, { reason: `Rejected by kitchen: ${reason}` });
    // Everything the guest paid comes back (order-level payments, or its share of a paid table bill)
    refundDue = isPaid ? Math.max(paidAmount, order.paidAt ? order.totalAmount + (order.refundDue || 0) : 0) : 0;
    await prisma.$transaction([
      prisma.orderItem.updateMany({
        where: { id: { in: targetIds } },
        data: { status: 'REJECTED', rejectReason: reason, rejectedAt, rejectedById: actor.id }
      }),
      prisma.order.update({ where: { id: orderId }, data: { cancelledById: actor.id, refundDue } })
    ]);
  } else {
    await prisma.$transaction((tx) => revertInventoryDeduction(tx, orderId, { itemIds: targetIds }), { timeout: 20000 });

    const store = await prisma.store.findUnique({ where: { id: storeId } });
    const newSubTotal = remaining.reduce((s, i) => s + i.priceAtOrder * i.quantity, 0);
    const { totals, promo, taxRules, walletRefund } = recalculateOrderTotals(order, store, newSubTotal);
    if (isPaid) refundDue += Math.max(0, order.totalAmount - totals.totalAmount);

    await prisma.$transaction([
      prisma.orderItem.updateMany({
        where: { id: { in: targetIds } },
        data: { status: 'REJECTED', rejectReason: reason, rejectedAt, rejectedById: actor.id }
      }),
      prisma.order.update({
        where: { id: orderId },
        data: {
          subTotal: totals.subTotal,
          discountAmount: totals.discountAmount,
          walletDiscount: totals.walletDiscount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          promoCodeId: promo ? promo.id : null,
          taxRules,
          refundDue
        }
      })
    ]);

    if (walletRefund > 0 && order.customerId) {
      const { refundWalletCredits } = require("../loyalty/loyalty-service");
      await refundWalletCredits(prisma, {
        customerId: order.customerId,
        storeId,
        orderId,
        amount: walletRefund,
        description: `Credits returned: kitchen couldn't make items on Order ${orderRef(order)}`
      }).catch(err => console.error("[Loyalty Refund Error on Reject]", err.message));
    }

    // A QR generated for the old amount would overcharge the guest
    if (!isPaid) {
      const { cancelPendingPaymentsFor } = require("../payments/payment-service");
      await cancelPendingPaymentsFor(storeId, { orderId }).catch(() => {});
      if (order.tableSessionId) await cancelPendingPaymentsFor(storeId, { tableSessionId: order.tableSessionId }).catch(() => {});
    }
  }

  // Stop the same dish being ordered again until a manager turns it back on
  const soldOutIds = input.markSoldOut
    ? [...new Set(targets.filter(i => !serializeOrderItem(i).customName).map(i => i.menuItemId))]
    : [];
  if (soldOutIds.length > 0) {
    await prisma.menuItem.updateMany({ where: { id: { in: soldOutIds }, storeId }, data: { isManuallyDisabled: true } });
    invalidateMenuCache(storeId);
    for (const id of soldOutIds) broadcastToStore(storeId, 'MENU_ITEM_AVAILABILITY', { id, isManuallyDisabled: true });
  }

  // Only packaged items (water, cans…) left to give: the kitchen has nothing more to cook
  if (!wholeOrder && order.status === 'PROCESSING' && remaining.every(i => i.menuItem?.isPackaged)) {
    await updateOrderStatus(actor, storeId, orderId, 'READY', true);
  }

  invalidateTablesCache(storeId);
  const updatedOrder = await getOrderById(storeId, orderId);
  const tableNumber = order.table?.tableNumber;
  const where = tableNumber ? tableLabel(order.table) : `Order ${orderRef(order)}`;
  const itemsText = itemLabels.join(', ');
  const event = {
    orderId,
    orderNo: order.orderNo ?? null,
    tableNumber: tableNumber ?? null,
    tableArea: order.table?.area ?? null,
    items: itemLabels,
    reason,
    wholeOrder,
    refundDue,
    soldOut: soldOutIds.length > 0,
    order: updatedOrder
  };

  await logOrderEvent({
    storeId,
    orderId,
    tableSessionId: order.tableSessionId,
    type: 'ITEMS_REJECTED',
    actor,
    reason,
    amountBefore: order.totalAmount,
    amountAfter: updatedOrder.totalAmount,
    data: { items: itemLabels, wholeOrder, markedSoldOut: soldOutIds.length > 0, refundDue }
  });

  broadcastToStore(storeId, 'ORDER_ITEMS_REJECTED', event);
  broadcastToStore(storeId, 'ORDER_UPDATED', updatedOrder);
  if (!wholeOrder) await syncTablePromo(order.tableSessionId);
  sendNotification({
    storeId,
    type: 'KITCHEN_REJECTED',
    title: wholeOrder ? `${where}: order rejected by kitchen` : `${where}: item rejected by kitchen`,
    body: `${itemsText} — ${reason}. ${isPaid ? `Refund due ₹${refundDue}.` : wholeOrder ? 'Order cancelled.' : 'Bill updated.'} Please inform the guest.`,
    data: { orderId, tableNumber, sound: 'notification.mp3', url: '/dashboard/pos/orders' },
    target: { roles: ['WAITER', 'CASHIER', 'STORE_MANAGER'], storeId }
  }).catch(() => {});

  if (order.customerId || order.sessionId) {
    const guestMessage = `Sorry, the kitchen can't prepare ${itemsText} (${reason}). `
      + (isPaid
        ? `You'll get ₹${refundDue} back.`
        : wholeOrder ? 'Your order has been cancelled and you won’t be charged.' : 'Your bill has been updated.')
      + ' A staff member will help you choose something else.';
    if (order.customerId) broadcastToCustomer(order.customerId, 'ORDER_ITEMS_REJECTED', { ...event, message: guestMessage });
    if (order.sessionId) broadcastToCustomer(order.sessionId, 'ORDER_ITEMS_REJECTED', { ...event, message: guestMessage });
    sendNotification({
      storeId,
      type: 'KITCHEN_REJECTED',
      title: 'Update on your order',
      body: guestMessage,
      data: { orderId, sound: 'notification.mp3' },
      target: { customerId: order.customerId, sessionId: order.sessionId }
    }).catch(() => {});
  }

  return updatedOrder;
}

/**
 * Orders where the kitchen rejected paid items and the guest is owed money.
 */
async function getRefundsDue(actor, storeId) {
  if (!['CASHIER', 'STORE_MANAGER', 'TENANT_ADMIN', 'SUPER_ADMIN'].includes(actor.role)) {
    throw createHttpError(403, "Only cashiers and managers can view refunds due");
  }
  await verifyStoreAccess(actor, storeId);
  const orders = await getPrismaClient().order.findMany({
    where: { storeId, refundDue: { gt: 0 } },
    orderBy: { updatedAt: 'desc' },
    take: 50,
    include: {
      table: true,
      items: { where: { status: 'REJECTED' }, include: { menuItem: true } }
    }
  });
  return orders.map(serializeOrder);
}

// 3c. KITCHEN TIMING: per-item ready, recall, delay notices
const RECALL_WINDOW_MS = 5 * 60 * 1000;
const DELAY_OPTIONS = [5, 10, 15, 20, 30];

function assertKitchenActor(actor) {
  if (!KITCHEN_REJECT_ROLES.includes(actor.role)) {
    throw createHttpError(403, "Only kitchen staff, waiters and managers can do this");
  }
}

async function loadKitchenOrder(prisma, storeId, orderId) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { table: true, items: { include: { menuItem: true } } }
  });
  if (!order || order.storeId !== storeId) throw createHttpError(404, "Order not found");
  return order;
}


/**
 * Kitchen marks one line ready (e.g. starters before mains). When every remaining line
 * is ready the whole order moves to READY.
 */
async function setOrderItemReady(actor, storeId, orderId, itemId, ready = true) {
  assertKitchenActor(actor);
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const order = await loadKitchenOrder(prisma, storeId, orderId);
  if (order.status !== 'PROCESSING') throw createHttpError(409, "Only orders being cooked can have items marked ready");

  const item = order.items.find(i => i.id === itemId);
  if (!item || item.status !== 'ACTIVE') throw createHttpError(404, "Item not found on this order");
  if (item.menuItem?.isPackaged && !ready) throw createHttpError(409, "Packaged items are always ready; there's nothing to cook");

  await prisma.orderItem.update({ where: { id: itemId }, data: { readyAt: ready ? new Date() : null } });
  await logOrderEvent({
    storeId,
    orderId,
    tableSessionId: order.tableSessionId,
    type: ready ? 'ITEM_READY' : 'ITEM_UNREADY',
    actor,
    data: { item: `${item.quantity}× ${serializeOrderItem(item).displayName}` }
  });

  const label = `${item.quantity}× ${serializeOrderItem(item).displayName}`;
  broadcastToStore(storeId, 'ORDER_ITEM_READY', { orderId, itemId, ready, label, tableNumber: order.table?.tableNumber ?? null, tableArea: order.table?.area ?? null });
  if (ready) {
    sendNotification({
      storeId,
      type: 'ITEM_READY',
      title: `${orderPlace(order)}: ready to serve`,
      body: `${label} is ready at the pass.`,
      data: { orderId, tableNumber: order.table?.tableNumber, sound: 'notification.mp3', url: '/waiter' },
      target: { roles: ['WAITER', 'CASHIER', 'STORE_MANAGER'], storeId }
    }).catch(() => {});
  }

  const stillCooking = order.items.filter(i => i.status === 'ACTIVE' && i.id !== itemId && !i.readyAt);
  if (ready && stillCooking.length === 0) {
    return updateOrderStatus(actor, storeId, orderId, 'READY');
  }

  const updated = await getOrderById(storeId, orderId);
  broadcastToStore(storeId, 'ORDER_UPDATED', updated);
  return updated;
}

const SERVE_ROLES = ['WAITER', 'CASHIER', 'STORE_MANAGER', 'TENANT_ADMIN', 'SUPER_ADMIN'];

/**
 * A waiter or cashier carries one ready line to the guest while the rest of the order is still
 * cooking (starters before mains). When the last line of a ready order is served this way, the
 * order itself becomes served, exactly as if "Mark as served" had been pressed.
 */
async function serveOrderItem(actor, storeId, orderId, itemId) {
  if (!actor || !SERVE_ROLES.includes(actor.role)) throw createHttpError(403, "Only waiters, cashiers and managers can mark items served");
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const order = await loadKitchenOrder(prisma, storeId, orderId);
  if (!['PROCESSING', 'READY'].includes(order.status)) throw createHttpError(409, "This order isn't waiting to be served");

  const item = order.items.find(i => i.id === itemId);
  if (!item || item.status !== 'ACTIVE') throw createHttpError(404, "Item not found on this order");
  if (!item.readyAt && order.status !== 'READY') throw createHttpError(409, "The kitchen hasn't marked this item ready yet");

  const label = `${item.quantity}× ${serializeOrderItem(item).displayName}`;
  // Only the first tap counts: a double tap or two people serving the same line changes nothing
  const claim = await prisma.orderItem.updateMany({ where: { id: itemId, servedAt: null }, data: { servedAt: new Date(), servedById: actor.id } });
  if (claim.count > 0) {
    await logOrderEvent({ storeId, orderId, tableSessionId: order.tableSessionId, type: 'ITEM_SERVED', actor, data: { item: label } });
    broadcastToStore(storeId, 'ORDER_ITEM_SERVED', { orderId, itemId, label, tableNumber: order.table?.tableNumber ?? null, tableArea: order.table?.area ?? null });
  }

  const unserved = order.items.filter(i => i.status === 'ACTIVE' && i.id !== itemId && !i.servedAt);
  if (order.status === 'READY' && unserved.length === 0) {
    return updateOrderStatus(actor, storeId, orderId, 'SERVED');
  }

  const updated = await getOrderById(storeId, orderId);
  broadcastToStore(storeId, 'ORDER_UPDATED', updated);
  if (order.customerId) broadcastToCustomer(order.customerId, 'ORDER_UPDATED', updated);
  if (order.sessionId) broadcastToCustomer(order.sessionId, 'ORDER_UPDATED', updated);
  return updated;
}

/**
 * Undo an accidental "Mark ready" within a few minutes; the ticket goes back on the KDS.
 */
async function recallOrder(actor, storeId, orderId) {
  assertKitchenActor(actor);
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const order = await loadKitchenOrder(prisma, storeId, orderId);
  if (order.status !== 'READY') throw createHttpError(409, "Only orders marked ready can be recalled");
  if (!order.readyAt || Date.now() - order.readyAt.getTime() > RECALL_WINDOW_MS) {
    throw createHttpError(409, "Too late to recall — it was marked ready more than 5 minutes ago");
  }
  const activeLines = order.items.filter(i => i.status === 'ACTIVE');
  if (activeLines.length > 0 && activeLines.every(i => i.menuItem?.isPackaged)) {
    throw createHttpError(409, "This order has only packaged items, so there's nothing for the kitchen to redo");
  }

  // Packaged lines (water, cans…) stay ready: there's nothing to cook again
  await prisma.orderItem.updateMany({ where: { orderId, status: 'ACTIVE', menuItem: { isPackaged: false } }, data: { readyAt: null } });
  const updated = await updateOrderStatus(actor, storeId, orderId, 'PROCESSING', true, { silent: true, auditType: 'ORDER_RECALLED' });

  broadcastToStore(storeId, 'ORDER_RECALLED', { orderId, orderNo: order.orderNo ?? null, tableNumber: order.table?.tableNumber ?? null, tableArea: order.table?.area ?? null });
  sendNotification({
    storeId,
    type: 'ORDER_RECALLED',
    title: `${orderPlace(order)}: back in the kitchen`,
    body: `The kitchen recalled Order ${orderRef(order)} — don't serve it yet.`,
    data: { orderId, tableNumber: order.table?.tableNumber, sound: 'notification.mp3', url: '/waiter' },
    target: { roles: ['WAITER', 'STORE_MANAGER'], storeId }
  }).catch(() => {});
  return updated;
}

/**
 * Kitchen tells the waiter and guest the order is running late.
 */
async function announceOrderDelay(actor, storeId, orderId, minutes) {
  assertKitchenActor(actor);
  await verifyStoreAccess(actor, storeId);
  const mins = Number(minutes);
  if (!DELAY_OPTIONS.includes(mins)) throw createHttpError(400, `Delay must be one of ${DELAY_OPTIONS.join(', ')} minutes`);

  const prisma = getPrismaClient();
  const order = await loadKitchenOrder(prisma, storeId, orderId);
  if (order.status !== 'PROCESSING') throw createHttpError(409, "Only orders being cooked can be delayed");

  const promisedAt = order.estimatedReadyAt ? Math.max(Date.now(), new Date(order.estimatedReadyAt).getTime()) : null;
  await prisma.order.update({
    where: { id: orderId },
    data: {
      delayMinutes: { increment: mins },
      ...(promisedAt ? { estimatedReadyAt: new Date(promisedAt + mins * 60000) } : {})
    }
  });
  const updated = await getOrderById(storeId, orderId);
  const event = { orderId, orderNo: order.orderNo ?? null, tableNumber: order.table?.tableNumber ?? null, tableArea: order.table?.area ?? null, minutes: mins, totalDelay: updated.delayMinutes };
  await logOrderEvent({
    storeId,
    orderId,
    tableSessionId: order.tableSessionId,
    type: 'DELAY_ANNOUNCED',
    actor,
    data: { minutes: mins, totalDelay: updated.delayMinutes }
  });

  broadcastToStore(storeId, 'ORDER_DELAYED', event);
  broadcastToStore(storeId, 'ORDER_UPDATED', updated);
  sendNotification({
    storeId,
    type: 'ORDER_DELAYED',
    title: `${orderPlace(order)}: running ${mins} min late`,
    body: `Kitchen needs about ${mins} more minutes for Order ${orderRef(order)}.`,
    data: { orderId, tableNumber: order.table?.tableNumber, sound: 'notification.mp3', url: '/waiter' },
    target: { roles: ['WAITER', 'STORE_MANAGER'], storeId }
  }).catch(() => {});

  if (order.customerId || order.sessionId) {
    // Guests aren't promised a time: just that it's coming
    const message = "Your order needs a little more time. Sorry for the wait — it's being freshly prepared!";
    if (order.customerId) broadcastToCustomer(order.customerId, 'ORDER_DELAYED', { ...event, message, order: updated });
    if (order.sessionId) broadcastToCustomer(order.sessionId, 'ORDER_DELAYED', { ...event, message, order: updated });
    sendNotification({
      storeId,
      type: 'ORDER_DELAYED',
      title: 'Your order is running a little late',
      body: message,
      data: { orderId, sound: 'notification.mp3' },
      target: { customerId: order.customerId, sessionId: order.sessionId }
    }).catch(() => {});
  }
  return updated;
}

// 4. KDS FETCH
async function getKdsOrders(actor, storeId) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  const orders = await prisma.order.findMany({
    relationLoadStrategy: "join",
    where: {
      storeId,
      status: { in: ['PROCESSING'] }
    },
    select: {
      id: true,
      // The daily number (#27) shown big on each ticket
      orderNo: true,
      type: true,
      // For printed kitchen tickets: where it came from and who placed it
      origin: true,
      staff: { select: { name: true } },
      table: {
        select: { tableNumber: true, area: true }
      },
      // Counter orders: the number called at pickup, and who to call
      pickupNumber: true,
      customerName: true,
      customerPhone: true,
      estimatedReadyAt: true,
      guestPayMethod: true,
      complimentaryOfId: true,
      complimentaryReason: true,
      paidAt: true,
      readyAt: true,
      delayMinutes: true,
      items: {
        select: {
          id: true,
          status: true,
          rejectReason: true,
          readyAt: true,
          servedAt: true,
          quantity: true,
          kitchenNotes: true,
          menuItem: { select: { name: true, dietary: true, isPackaged: true, categoryId: true } },
          modifiers: {
            select: { modifierOption: { select: { name: true } } }
          }
        }
      },
      createdAt: true
    },
    orderBy: { createdAt: 'asc' }
  });
  
  return orders.map(serializeOrder);
}

/**
 * Customer directory for the POS: people who ordered before at any of this brand's stores,
 * found by part of their mobile number or name. Built from past orders, newest visitors first.
 *
 * @param {string} q At least 2 characters of a name, or 3 digits of a mobile number
 * @returns {Promise<Array<{ phone: string, name: string | null, visits: number, lastVisitAt: Date }>>}
 */
async function searchCustomers(actor, storeId, q) {
  if (!STAFF_ROLES.includes(actor.role)) throw createHttpError(403, "Only store staff can look up customers");
  await verifyStoreAccess(actor, storeId);
  const term = String(q || '').trim().slice(0, 40);
  const digits = term.replace(/\D/g, '');
  const byPhone = digits.length >= 3 && /^[\d\s+-]+$/.test(term);
  if (!byPhone && term.length < 2) return [];

  const prisma = getPrismaClient();
  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { tenantId: true } });
  if (!store) throw createHttpError(404, "Store not found");
  const scope = { store: { tenantId: store.tenantId }, status: { not: 'CANCELLED' } };

  const found = await prisma.order.groupBy({
    by: ['customerPhone'],
    where: {
      ...scope,
      ...(byPhone
        ? { customerPhone: { contains: (term.startsWith('+91') ? digits.slice(2) : digits).slice(-10) } }
        : { customerPhone: { not: null }, customerName: { contains: term, mode: 'insensitive' } })
    },
    _max: { createdAt: true },
    orderBy: { _max: { createdAt: 'desc' } },
    take: 8
  });
  const phones = found.map(f => f.customerPhone).filter(Boolean);
  if (phones.length === 0) return [];

  const [visits, named] = await Promise.all([
    prisma.order.groupBy({ by: ['customerPhone'], where: { ...scope, customerPhone: { in: phones } }, _count: { _all: true }, _max: { createdAt: true } }),
    prisma.order.findMany({
      where: { ...scope, customerPhone: { in: phones }, customerName: { not: null } },
      orderBy: { createdAt: 'desc' },
      distinct: ['customerPhone'],
      select: { customerPhone: true, customerName: true }
    })
  ]);
  const visitsByPhone = new Map(visits.map(v => [v.customerPhone, v]));
  const nameByPhone = new Map(named.map(n => [n.customerPhone, n.customerName]));
  return phones.map(phone => ({
    phone,
    name: nameByPhone.get(phone) || null,
    visits: visitsByPhone.get(phone)?._count._all || 1,
    lastVisitAt: visitsByPhone.get(phone)?._max.createdAt || null
  }));
}

const CUSTOMER_LIST_ROLES = ['CASHIER', 'STORE_MANAGER', 'TENANT_ADMIN', 'SUPER_ADMIN'];
const CUSTOMER_SOURCES = ['COUNTER', 'QR_MENU', 'WAITER'];
const CUSTOMER_SORTS = {
  recent: (a, b) => b.lastVisitAt - a.lastVisitAt,
  visits: (a, b) => b.visits - a.visits || b.lastVisitAt - a.lastVisitAt,
  spend: (a, b) => b.totalSpent - a.totalSpent || b.lastVisitAt - a.lastVisitAt,
  // Least happy first, so they can be won back; customers who never rated go last
  rating: (a, b) => (a.averageRating ?? 99) - (b.averageRating ?? 99) || b.lastVisitAt - a.lastVisitAt
};

/**
 * The customer directory page: everyone this brand can recognise again, from every way of ordering.
 * - a mobile number written on a bill (counter POS or a waiter's order), or given by a QR-menu guest
 * - a signed-in QR-menu customer (Google login), even without a number
 * One person is one row: a signed-in customer who also gave a number is merged with that number.
 * Only orders that went ahead count (not cancelled, not still waiting for payment).
 *
 * @param {object} query q (name, number or email), source (COUNTER | QR_MENU | WAITER),
 *                       notifications (OFFERS | ALERTS | NONE), sort (recent | visits | spend | rating), page, limit
 */
async function listCustomers(actor, storeId, query = {}) {
  if (!CUSTOMER_LIST_ROLES.includes(actor.role)) throw createHttpError(403, "Only cashiers and managers can open the customer directory");
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const store = await prisma.store.findUnique({ where: { id: storeId }, select: { tenantId: true } });
  if (!store) throw createHttpError(404, "Store not found");

  const scope = {
    store: { tenantId: store.tenantId },
    status: { in: ['PROCESSING', 'READY', 'SERVED', 'SETTLED'] },
    OR: [{ customerPhone: { not: null } }, { customerId: { not: null } }]
  };
  const figures = { _count: { _all: true }, _sum: { totalAmount: true }, _max: { createdAt: true }, _min: { createdAt: true } };
  const [groups, waiterGroups, named] = await Promise.all([
    prisma.order.groupBy({ by: ['customerPhone', 'customerId', 'origin'], where: scope, ...figures }),
    // Orders punched by a waiter are POS orders too; these are told apart by who placed them
    prisma.order.groupBy({ by: ['customerPhone', 'customerId'], where: { ...scope, origin: 'POS', staff: { role: 'WAITER' } }, _count: { _all: true } }),
    prisma.order.findMany({
      where: { ...scope, customerPhone: { not: null }, customerName: { not: null } },
      orderBy: { createdAt: 'desc' },
      distinct: ['customerPhone'],
      select: { customerPhone: true, customerName: true }
    })
  ]);

  // A signed-in customer who gave a number on any order is the same person as that number
  const phoneOfUser = new Map();
  for (const g of groups) if (g.customerId && g.customerPhone && !phoneOfUser.has(g.customerId)) phoneOfUser.set(g.customerId, g.customerPhone);
  const keyFor = (g) => {
    const phone = g.customerPhone || (g.customerId ? phoneOfUser.get(g.customerId) : null);
    return phone ? `p:${phone}` : `u:${g.customerId}`;
  };

  const people = new Map();
  const personFor = (g) => {
    const key = keyFor(g);
    if (!people.has(key)) {
      people.set(key, { key, phone: key.startsWith('p:') ? key.slice(2) : null, userId: null, devices: 0, offerDevices: 0, ratingSum: 0, ratingCount: 0, visits: 0, totalSpent: 0, firstVisitAt: null, lastVisitAt: null, counts: { COUNTER: 0, QR_MENU: 0, WAITER: 0 } });
    }
    const person = people.get(key);
    if (g.customerId && !person.userId) person.userId = g.customerId;
    return person;
  };
  for (const g of groups) {
    const person = personFor(g);
    person.visits += g._count._all;
    person.totalSpent += g._sum.totalAmount || 0;
    if (!person.firstVisitAt || g._min.createdAt < person.firstVisitAt) person.firstVisitAt = g._min.createdAt;
    if (!person.lastVisitAt || g._max.createdAt > person.lastVisitAt) person.lastVisitAt = g._max.createdAt;
    person.counts[g.origin === 'QR_MENU' ? 'QR_MENU' : 'COUNTER'] += g._count._all;
  }
  for (const g of waiterGroups) {
    const person = personFor(g);
    person.counts.WAITER += g._count._all;
    person.counts.COUNTER -= g._count._all;
  }

  // Phones that allowed notifications at this brand's stores, matched to their owner by sign-in
  // or by the browser session they ordered with
  const devices = await prisma.pushSubscription.findMany({
    where: { userType: 'CUSTOMER', store: { tenantId: store.tenantId } },
    select: { userId: true, sessionId: true, marketingOptIn: true }
  });
  const deviceSessions = [...new Set(devices.map(d => d.sessionId).filter(Boolean))];
  const sessionOrders = deviceSessions.length === 0 ? [] : await prisma.order.findMany({
    where: { ...scope, sessionId: { in: deviceSessions } },
    distinct: ['sessionId'],
    select: { sessionId: true, customerPhone: true, customerId: true }
  });
  const keyOfSession = new Map(sessionOrders.map(o => [o.sessionId, keyFor(o)]));
  const keyOfUser = new Map([...people.values()].filter(p => p.userId).map(p => [p.userId, p.key]));
  for (const device of devices) {
    const person = people.get(keyOfUser.get(device.userId)) || people.get(keyOfSession.get(device.sessionId));
    if (!person) continue;
    person.devices += 1;
    if (device.marketingOptIn) person.offerDevices += 1;
  }

  // What each customer thought: the reviews that cover their orders (one review can cover several orders)
  const ratedOrders = await prisma.order.findMany({
    where: { ...scope, reviewId: { not: null } },
    select: { reviewId: true, customerPhone: true, customerId: true, review: { select: { rating: true } } }
  });
  const countedReviews = new Set();
  for (const order of ratedOrders) {
    const person = people.get(keyFor(order));
    if (!person || !order.review || countedReviews.has(`${person.key}|${order.reviewId}`)) continue;
    countedReviews.add(`${person.key}|${order.reviewId}`);
    person.ratingSum += order.review.rating;
    person.ratingCount += 1;
  }

  const userIds = [...people.values()].map(p => p.userId).filter(Boolean);
  const users = userIds.length === 0 ? [] : await prisma.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, name: true, email: true, phone: true, profilePhoto: true }
  });
  const userById = new Map(users.map(u => [u.id, u]));
  const nameByPhone = new Map(named.map(n => [n.customerPhone, n.customerName]));

  let list = [...people.values()].map(p => {
    const user = p.userId ? userById.get(p.userId) : null;
    return {
      key: p.key,
      name: (p.phone && nameByPhone.get(p.phone)) || user?.name || null,
      phone: p.phone || user?.phone || null,
      email: user?.email || null,
      photo: user?.profilePhoto || null,
      signedIn: Boolean(user),
      // OFFERS: agreed to offers; ALERTS: order alerts only; NONE: no phone has allowed notifications
      notifications: p.offerDevices > 0 ? 'OFFERS' : p.devices > 0 ? 'ALERTS' : 'NONE',
      // Average of the stars they gave across their visits; null when they never rated
      averageRating: p.ratingCount > 0 ? Math.round((p.ratingSum / p.ratingCount) * 10) / 10 : null,
      ratingCount: p.ratingCount,
      visits: p.visits,
      totalSpent: p.totalSpent,
      firstVisitAt: p.firstVisitAt,
      lastVisitAt: p.lastVisitAt,
      sources: CUSTOMER_SOURCES.filter(s => p.counts[s] > 0)
    };
  });

  const bySource = Object.fromEntries(CUSTOMER_SOURCES.map(s => [s, list.filter(c => c.sources.includes(s)).length]));
  const everyone = list.length;
  const byNotifications = { OFFERS: 0, ALERTS: 0, NONE: 0 };
  for (const c of list) byNotifications[c.notifications] += 1;
  if (CUSTOMER_SOURCES.includes(query.source)) list = list.filter(c => c.sources.includes(query.source));
  if (byNotifications[query.notifications] !== undefined) list = list.filter(c => c.notifications === query.notifications);

  const term = String(query.q || '').trim().toLowerCase().slice(0, 40);
  if (term) {
    const digits = term.replace(/\D/g, '');
    const asPhone = digits.length >= 3 && /^[\d\s+-]+$/.test(term) ? (term.startsWith('+91') ? digits.slice(2) : digits).slice(-10) : null;
    list = list.filter(c => (asPhone
      ? (c.phone || '').includes(asPhone)
      : (c.name || '').toLowerCase().includes(term) || (c.email || '').toLowerCase().includes(term)));
  }

  list.sort(CUSTOMER_SORTS[query.sort] || CUSTOMER_SORTS.recent);
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(10, parseInt(query.limit, 10) || 25));
  return {
    customers: list.slice((page - 1) * limit, page * limit),
    counts: { all: everyone, ...bySource, notifications: byNotifications },
    pagination: { total: list.length, page, limit, pages: Math.max(1, Math.ceil(list.length / limit)) }
  };
}

// 5. STAFF INBOX & POS ACTIVE ORDERS
async function getActiveOrders(actor, storeId, statuses = []) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  const where = { storeId };
  if (statuses && statuses.length > 0) {
    where.status = { in: statuses };
  } else {
    where.status = { notIn: ['SETTLED', 'CANCELLED'] }; // default to all active
  }
  
  const orders = await prisma.order.findMany({
    relationLoadStrategy: "join",
    where,
    // Polled by every POS / waiter screen: leave out what no list shows (the guest's session
    // token is a credential and never belongs on staff screens; dish videos and rating totals)
    include: {
      table: true,
      tableSession: { omit: { sessionToken: true } },
      items: {
        include: {
          menuItem: { omit: { videoUrl: true, ratingSum: true, ratingCount: true } },
          modifiers: {
            include: { modifierOption: true }
          }
        }
      }
    },
    orderBy: { createdAt: 'desc' }
  });

  return orders.map(serializeOrder);
}

async function getOrderHistory(actor, storeId, filters = {}) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  const { page = 1, limit = 20, search, status, paymentModel, origin, startDate, endDate } = filters;
  
  const where = { storeId };
  
  if (search) {
    const term = String(search).trim().replace(/^#/, '');
    // "27" / "#27": today's order number 27 (any day in the chosen dates), or an id containing it
    if (/^\d{1,6}$/.test(term)) {
      const { businessDay } = require("../../lib/order-ref");
      const byNumber = startDate || endDate ? { orderNo: Number(term) } : { orderNo: Number(term), orderDay: businessDay() };
      where.OR = [byNumber, { id: { contains: term, mode: 'insensitive' } }];
    } else {
      where.id = { contains: term, mode: 'insensitive' };
    }
  }
  
  if (status) {
    where.status = status;
  }

  // Archived (old cancelled) orders only show when looking for cancelled orders or a specific order
  if (status !== 'CANCELLED' && !search) {
    where.archivedAt = null;
  }

  if (paymentModel) {
    where.paymentModel = paymentModel;
  }
  
  if (origin) {
    where.origin = origin;
  }
  
  if (startDate || endDate) {
    where.createdAt = {};
    if (startDate) where.createdAt.gte = new Date(startDate);
    if (endDate) where.createdAt.lte = new Date(endDate);
  }
  
  const skip = (page - 1) * limit;
  
  const [total, orders] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      relationLoadStrategy: "join",
      where,
      include: {
        table: true,
        staff: { select: { name: true } },
        cancelledBy: { select: { name: true } },
        items: {
          include: {
            menuItem: true,
            modifiers: {
              include: { modifierOption: true }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: parseInt(limit, 10)
    })
  ]);
  
  return {
    orders: (await attachInvoices(prisma, storeId, orders)).map(serializeOrder),
    pagination: {
      total,
      pages: Math.ceil(total / limit),
      current: parseInt(page, 10),
      limit: parseInt(limit, 10)
    }
  };
}

async function getOrderById(storeId, orderId) {
  const prisma = getPrismaClient();
  const order = await prisma.order.findUnique({
    relationLoadStrategy: "join",
    where: { id: orderId },
    include: {
      table: true,
      promoCode: { select: { code: true } },
      tableSession: {
        select: {
          promoCodeId: true,
          // An order settled through its table bill has no payments of its own: these say how the bill was paid
          payments: {
            where: { status: 'PAID' },
            select: { channel: true, duesAccount: { select: { name: true } } }
          }
        }
      },
      cancelledBy: { select: { name: true } },
      refunds: {
        where: { status: { in: ['PENDING', 'PROCESSED'] } },
        orderBy: { createdAt: 'asc' },
        select: { id: true, method: true, status: true, amount: true, createdAt: true }
      },
      payments: {
        where: { status: 'PAID' },
        orderBy: { paidAt: 'asc' },
        select: {
          id: true, channel: true, amount: true, cashTendered: true, changeDue: true, paidAt: true,
          duesSettled: true, duesReduced: true, duesGuest: true, duesNote: true,
          duesAccount: { select: { id: true, name: true } }
        }
      },
      items: {
        include: {
          menuItem: true,
          modifiers: {
            include: { modifierOption: true }
          }
        }
      }
    }
  });
  if (!order || order.storeId !== storeId) {
    throw createHttpError(404, "Order not found");
  }
  const tableBillPayments = order.tableSession?.payments || [];
  const orderOut = {
    ...order,
    tableSession: order.tableSession ? { promoCodeId: order.tableSession.promoCodeId } : null,
    // Paid through the table bill: which channels paid it, so the receipt can name the mode for this order's share
    tableBillPayment: order.payments.length === 0 && tableBillPayments.length > 0 ? {
      channels: [...new Set(tableBillPayments.map(p => p.channel))],
      duesAccounts: [...new Set(tableBillPayments.map(p => p.duesAccount?.name).filter(Boolean))]
    } : null
  };
  const [withInvoice] = await attachInvoices(prisma, storeId, [orderOut]);
  // Printed on the bill as a small "rate your order" QR, until the order has been rated
  const reviewUrl = order.reviewId || order.status === 'CANCELLED' ? null : await require("../reviews/review-service").billReviewUrl(storeId, 'o', order.id);
  return { ...serializeOrder(withInvoice), reviewUrl };
}

// 6. TABLE SESSION BILLING
// Payment for a whole table goes through the payments module (Payment rows with tableSessionId).

/**
 * @param {object} [options]
 * @param {boolean} [options.includePin] Only staff callers may see the table PIN
 */
async function getTableSessionBill(storeId, tableSessionId, { includePin = false } = {}) {
  const prisma = getPrismaClient();
  const session = await prisma.tableSession.findUnique({
    relationLoadStrategy: "join",
    where: { id: tableSessionId },
    include: {
      table: true,
      promoCode: { select: { code: true } },
      store: {
        include: {
          tenant: true
        }
      },
      orders: {
        include: {
          promoCode: { select: { code: true } },
          items: {
            include: {
              menuItem: true,
              modifiers: {
                include: { modifierOption: true }
              }
            }
          }
        },
        orderBy: { createdAt: 'asc' }
      }
    }
  });

  if (!session || session.storeId !== storeId) {
    throw createHttpError(404, "Table session not found");
  }

  const validOrders = session.orders.filter(o => o.status !== 'CANCELLED');
  const itemsMap = new Map();

  let subTotal = 0;
  let totalTax = 0;
  let totalDiscount = 0;
  let grandTotal = 0;

  for (const order of validOrders) {
    subTotal += order.subTotal;
    totalTax += order.taxAmount;
    totalDiscount += order.discountAmount + (order.walletDiscount || 0);
    grandTotal += order.totalAmount;

    for (const rawItem of order.items) {
      if (rawItem.status === 'REJECTED') continue;
      const item = serializeOrderItem(rawItem);
      const modifierNames = item.modifiers.map(m => m.modifierOption?.name).filter(Boolean);
      const key = `${item.menuItemId}_${item.priceAtOrder}_${item.compValue ?? ''}_${item.displayName}_${modifierNames.join(',')}`;
      if (itemsMap.has(key)) {
        itemsMap.get(key).quantity += item.quantity;
      } else {
        itemsMap.set(key, {
          name: item.displayName,
          price: item.priceAtOrder,
          quantity: item.quantity,
          dietary: item.menuItem?.dietary || 'VEG',
          complimentary: item.compValue !== null && item.compValue !== undefined,
          modifiers: modifierNames
        });
      }
    }
  }

  const [invoice, payments] = await Promise.all([
    prisma.invoice.findFirst({
      where: { storeId, tableSessionId, status: 'ISSUED', kind: { in: ['STANDARD', 'CORPORATE'] } },
      orderBy: { issuedAt: 'desc' },
      select: { id: true, number: true, kind: true, snapshot: true, billTo: true }
    }),
    // How the bill was paid: the table bill's own payments plus any paid on its orders (e.g. prepaid by QR)
    prisma.payment.findMany({
      where: {
        storeId,
        status: 'PAID',
        OR: [{ tableSessionId }, ...(validOrders.length ? [{ orderId: { in: validOrders.map(o => o.id) } }] : [])]
      },
      orderBy: { paidAt: 'asc' },
      select: {
        id: true, orderId: true, tableSessionId: true, channel: true, status: true, amount: true,
        cashTendered: true, changeDue: true, paidAt: true,
        duesAccount: { select: { id: true, name: true } }
      }
    })
  ]);

  return {
    invoice: invoice ? receiptInvoice(invoice) : null,
    invoiceRequest: publicInvoiceRequest(session.invoiceRequest),
    session: {
      id: session.id,
      ...(includePin ? { pin: session.pin } : {}),
      status: session.status,
      paymentMethod: session.paymentMethod,
      cashAmount: session.cashAmount || 0,
      onlineAmount: session.onlineAmount || 0,
      duesAmount: session.duesAmount || 0,
      tableNumber: session.table.tableNumber,
      tableArea: session.table.area ?? null,
      billPrintedAt: session.billPrintedAt || null,
      createdAt: session.createdAt
    },
    store: {
      name: session.store.name,
      address: session.store.address,
      contactPhone: session.store.contactPhone,
      extraPhones: session.store.extraPhones || [],
      registrationNumber: session.store.registrationNumber || null,
      gstin: session.store.tenant?.gstin,
      companyLegalName: session.store.tenant?.companyLegalName || session.store.tenant?.name,
      taxRules: session.store.taxRules || []
    },
    ordersCount: validOrders.length,
    orders: validOrders.map(o => ({
      id: o.id,
      paymentModel: o.paymentModel,
      status: o.status,
      totalAmount: o.totalAmount,
      paidAt: o.paidAt,
      createdAt: o.createdAt
    })),
    aggregatedItems: Array.from(itemsMap.values()),
    payments,
    // Printed on the bill as a small "rate your order" QR
    reviewUrl: await require("../reviews/review-service").billReviewUrl(session.storeId, 't', session.id),
    // A code on the whole table bill, or codes guests used on their own orders
    tablePromo: session.promoCode ? { code: session.promoCode.code } : null,
    orderPromoCodes: [...new Set(validOrders.filter(o => o.promoCode).map(o => o.promoCode.code))],
    promoDiscount: validOrders.reduce((sum, o) => sum + (o.discountAmount || 0), 0),
    subTotal,
    discountAmount: totalDiscount,
    taxAmount: totalTax,
    totalAmount: grandTotal
  };
}

async function findTableByNumber(prisma, storeId, tableNumber) {
  const num = parseInt(tableNumber, 10);
  if (!Number.isInteger(num)) throw createHttpError(400, "Invalid table number");
  const table = await prisma.table.findUnique({
    where: { storeId_tableNumber: { storeId, tableNumber: num } }
  });
  if (!table || !table.isActive) throw createHttpError(404, "Table not found");
  return table;
}

/**
 * Public: tells a guest whether the table is in use and whether their saved token belongs to it.
 * Never reveals the PIN and never accepts a PIN guess (use joinTableSession, which is rate limited).
 */
async function getTableSessionStatus(storeId, tableNumber, clientToken = null) {
  const prisma = getPrismaClient();
  const table = await findTableByNumber(prisma, storeId, tableNumber);

  const openSessions = await prisma.tableSession.findMany({
    where: { storeId, tableId: table.id, status: 'ACTIVE' },
    orderBy: { createdAt: 'desc' }
  });
  const newest = await expireIdleSession(prisma, openSessions[0] || null);
  const stillOpen = newest ? openSessions : openSessions.slice(1);
  // The bill this guest's phone belongs to, if any (a table can have a printed bill and a newer one)
  const joined = clientToken ? stillOpen.find(s => s.sessionToken && s.sessionToken === clientToken) : null;
  let activeSession = joined || newest;

  // The newest bill was printed and is waiting to be paid: a guest not on it is a new guest and
  // orders freely (their first order starts a new bill), so don't ask them for that bill's PIN
  if (activeSession && !joined && activeSession.billPrintedAt && (await sessionAmountDue(prisma, activeSession.id)) > 0) {
    activeSession = null;
  }

  if (!activeSession) {
    return {
      tableNumber: table.tableNumber,
      tableArea: table.area ?? null,
      tableId: table.id,
      hasActiveSession: false,
      tableSessionId: null,
      isJoined: false,
      expiresAt: null
    };
  }

  const isJoined = Boolean(joined);
  const lastActive = activeSession.lastOrderAt || activeSession.updatedAt || activeSession.createdAt;

  return {
    tableNumber: table.tableNumber,
    tableArea: table.area ?? null,
    tableId: table.id,
    hasActiveSession: true,
    // The session id unlocks the bill, so only guests already in the session get it
    tableSessionId: isJoined ? activeSession.id : null,
    isJoined,
    expiresAt: new Date(lastActive.getTime() + SESSION_IDLE_MS).toISOString()
  };
}

async function joinTableSession(storeId, tableNumber, pin) {
  const prisma = getPrismaClient();
  const table = await findTableByNumber(prisma, storeId, tableNumber);

  const openSessions = await prisma.tableSession.findMany({
    where: { storeId, tableId: table.id, status: 'ACTIVE' },
    orderBy: { createdAt: 'desc' }
  });
  const newest = await expireIdleSession(prisma, openSessions[0] || null);
  const stillOpen = newest ? openSessions : openSessions.slice(1);

  if (stillOpen.length === 0) {
    throw createHttpError(404, "No active dining session found on this table.");
  }

  // A table may have a printed bill still to pay plus a newer one: the PIN says which
  const inputPin = String(pin || '').trim();
  const activeSession = stillOpen.find(s => s.pin === inputPin);
  if (!activeSession) {
    throw createHttpError(403, "Invalid Table PIN. Please enter the 4-digit PIN displayed on your companion's device or ask a waiter.");
  }

  let sessionToken = activeSession.sessionToken;
  if (!sessionToken) {
    sessionToken = crypto.randomBytes(24).toString('hex');
    await prisma.tableSession.update({
      where: { id: activeSession.id },
      data: { sessionToken }
    });
  }

  return {
    success: true,
    tableNumber: table.tableNumber,
    tableArea: table.area ?? null,
    tableSessionId: activeSession.id,
    sessionToken,
    sessionPin: activeSession.pin
  };
}

/**
 * Staff: the active session for a table (used by POS to add items to an occupied table).
 */
async function getActiveTableSession(actor, storeId, tableId) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const session = await prisma.tableSession.findFirst({
    where: { storeId, tableId, status: 'ACTIVE' },
    orderBy: { createdAt: 'desc' },
    include: {
      table: true,
      orders: {
        where: { status: { not: 'CANCELLED' } },
        orderBy: { createdAt: 'asc' },
        include: { items: { include: { menuItem: true, modifiers: { include: { modifierOption: true } } } } }
      }
    }
  });
  if (!session) return null;
  return {
    id: session.id,
    pin: session.pin,
    tableId: session.tableId,
    tableNumber: session.table.tableNumber,
    tableArea: session.table.area ?? null,
    createdAt: session.createdAt,
    orders: session.orders.map(serializeOrder),
    totalAmount: session.orders.reduce((s, o) => s + o.totalAmount, 0)
  };
}

// 6. FAST ORDER STATS (INDEXED COUNTS FOR REALTIME POS DASHBOARD)
async function getOrderStats(actor, storeId) {
  if (actor) {
    await verifyStoreAccess(actor, storeId);
  }
  const prisma = getPrismaClient();

  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  const [totalToday, activeCount] = await Promise.all([
    prisma.order.count({
      where: {
        storeId,
        createdAt: { gte: startOfDay }
      }
    }),
    // Orders still waiting for money: paid ones leave the POS "Active orders" list
    prisma.order.count({
      where: {
        storeId,
        status: { notIn: ['SETTLED', 'CANCELLED'] },
        paidAt: null
      }
    })
  ]);

  return { totalToday, activeCount };
}

module.exports = {
  createOrder,
  updateOrderStatus,
  updateOrderItems,
  getKdsOrders,
  searchCustomers,
  listCustomers,
  getActiveOrders,
  getOrderStats,
  getOrderById,
  getOrderHistory,
  getTableSessionBill,
  getTableSessionStatus,
  joinTableSession,
  getActiveTableSession,
  rejectOrderItems,
  getRefundsDue,
  setOrderItemReady,
  serveOrderItem,
  recallOrder,
  announceOrderDelay,
  markBillPrinted,
  resolveTableSession,
  serializeOrder
};
