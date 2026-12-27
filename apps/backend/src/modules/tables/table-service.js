const crypto = require("crypto");
const { getPrismaClient } = require("../../lib/prisma");
const { createHttpError } = require("../../middleware/error-handler");
const { verifyStoreAccess } = require("../menu/menu-service");
const { broadcastToStore } = require("../orders/sse-service");
const { tablesStatusCache, invalidateTablesCache } = require("../../lib/cache");

const OPEN_STATUSES = ['DRAFT', 'PENDING_PAYMENT', 'PENDING_VERIFICATION', 'PROCESSING', 'READY', 'SERVED'];

/**
 * Orders that keep a table engaged: the table's bill is still open, or the order was never paid.
 * A paid order left at "Cooking"/"Ready" after the bill was closed does not hold the table.
 */
const ENGAGING_ORDERS = {
  status: { in: OPEN_STATUSES },
  OR: [{ tableSession: { status: 'ACTIVE' } }, { paidAt: null }]
};

/**
 * Closes a table's open guest calls (e.g. "bring the bill" once it is paid, or everything when the table is freed).
 * @param {string[]} [types] only these call types; all when omitted
 */
async function closeTableCalls(storeId, tableId, types, resolvedById = null) {
  const prisma = getPrismaClient();
  const where = { storeId, tableId, status: { in: ['PENDING', 'ACKNOWLEDGED'] }, ...(types ? { type: { in: types } } : {}) };
  const calls = await prisma.waiterCall.findMany({ where, select: { id: true } });
  if (calls.length === 0) return 0;
  await prisma.waiterCall.updateMany({ where: { id: { in: calls.map(c => c.id) } }, data: { status: 'RESOLVED', escalateAt: null, ...(resolvedById ? { resolvedById } : {}) } });
  for (const c of calls) {
    broadcastToStore(storeId, 'WAITER_CALL_RESOLVED', { callId: c.id, tableId, status: 'RESOLVED', resolvedById });
  }
  return calls.length;
}

/** "  terrace " → "terrace"; empty → null. Areas are free text, at most 40 characters. */
function cleanArea(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const area = String(value).replace(/\s+/g, ' ').trim().slice(0, 40);
  return area || null;
}

async function getTables(actor, storeId) {
  await verifyStoreAccess(actor, storeId);
  
  const cached = tablesStatusCache.get(storeId);
  if (cached) {
    return cached;
  }

  const prisma = getPrismaClient();
  
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  // 1. Fetch tables with core relations
  const rawTables = await prisma.table.findMany({
    where: { storeId },
    include: {
      orders: {
        where: ENGAGING_ORDERS,
        orderBy: { createdAt: 'desc' },
        take: 1
      },
      // Newest first: after a printed bill, a table can have that bill plus a newer one
      sessions: {
        where: { status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' }
      },
      waiterCalls: {
        where: {
          status: { in: ['PENDING', 'ACKNOWLEDGED'] }
        },
        orderBy: { createdAt: 'desc' },
        take: 1
      }
    },
    orderBy: { tableNumber: 'asc' }
  });

  // Unpaid running bill per table (drives the POS table board)
  const unpaidByTable = new Map();
  const unpaidGroups = await prisma.order.groupBy({
    by: ['tableId'],
    where: {
      storeId,
      tableId: { not: null },
      status: { in: ['PENDING_VERIFICATION', 'PENDING_PAYMENT', 'PROCESSING', 'READY', 'SERVED'] },
      paidAt: null
    },
    _sum: { totalAmount: true },
    _count: { _all: true }
  });
  for (const g of unpaidGroups) {
    unpaidByTable.set(g.tableId, { amount: g._sum.totalAmount || 0, count: g._count._all });
  }

  // 2. Safely look up reservations for today if model exists in Prisma client
  const reservationsByTable = new Map();
  if (prisma.tableReservation) {
    try {
      const activeReservations = await prisma.tableReservation.findMany({
        where: {
          storeId,
          status: { in: ['CONFIRMED', 'SEATED'] },
          startsAt: { lte: todayEnd },
          endsAt: { gte: todayStart }
        },
        orderBy: { startsAt: 'asc' }
      });
      for (const res of activeReservations) {
        if (!reservationsByTable.has(res.tableId)) {
          reservationsByTable.set(res.tableId, []);
        }
        reservationsByTable.get(res.tableId).push(res);
      }
    } catch (e) {
      console.warn('[Table Service] Reservations lookup skipped:', e.message || e);
    }
  }

  const result = rawTables.map(tbl => {
    const activeOrder = tbl.orders[0] || null;
    const activeSession = tbl.sessions?.[0] || null;
    const isOccupied = Boolean(activeOrder || activeSession);
    const unpaid = unpaidByTable.get(tbl.id);
    // Guests still seated but nothing left to pay: staff can free the table
    const isPaid = isOccupied && !(unpaid?.amount > 0);

    // Check if table is currently reserved (within 45 min buffer or right now)
    const tableReservations = reservationsByTable.get(tbl.id) || [];
    const currentOrNextReservation = tableReservations.find(r => new Date(r.endsAt).getTime() >= now.getTime()) || null;
    const isReserved = Boolean(
      currentOrNextReservation &&
      new Date(currentOrNextReservation.startsAt).getTime() <= (now.getTime() + 45 * 60 * 1000) &&
      new Date(currentOrNextReservation.endsAt).getTime() >= now.getTime()
    );

    let status = 'AVAILABLE';
    if (isOccupied) {
      status = 'OCCUPIED';
    } else if (isReserved) {
      status = 'RESERVED';
    }

    return {
      id: tbl.id,
      storeId: tbl.storeId,
      tableNumber: tbl.tableNumber,
      capacity: tbl.capacity,
      area: tbl.area || null,
      isActive: tbl.isActive,
      status,
      isOccupied,
      isReserved,
      isAvailable: status === 'AVAILABLE',
      activeReservation: isReserved ? currentOrNextReservation : null,
      nextReservation: currentOrNextReservation,
      currentOrder: activeOrder ? {
        id: activeOrder.id,
        status: activeOrder.status,
        totalAmount: activeOrder.totalAmount
      } : null,
      unpaidTotal: unpaidByTable.get(tbl.id)?.amount || 0,
      unpaidOrderCount: unpaidByTable.get(tbl.id)?.count || 0,
      isPaid,
      activePin: activeSession?.pin || null,
      activeSessionId: activeSession?.id || null,
      activeSessionCreatedAt: activeSession?.createdAt || null,
      billPrintedAt: activeSession?.billPrintedAt || null,
      openBills: tbl.sessions?.length || 0,
      createdAt: tbl.createdAt,
      updatedAt: tbl.updatedAt
    };
  });

  tablesStatusCache.set(storeId, result);
  return result;
}

async function createTable(actor, storeId, input) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const { tableNumber, capacity } = input;
  
  if (typeof tableNumber !== "number") {
    throw createHttpError(400, "tableNumber is required and must be a number");
  }
  
  // Check if tableNumber already exists for this store
  const existing = await prisma.table.findUnique({
    where: {
      storeId_tableNumber: {
        storeId,
        tableNumber
      }
    }
  });
  
  if (existing) {
    throw createHttpError(409, `Table number ${tableNumber} already exists`);
  }
  
  const created = await prisma.table.create({
    data: {
      storeId,
      tableNumber,
      capacity: capacity ? parseInt(capacity, 10) : 4,
      area: cleanArea(input.area) ?? null
    }
  });
  invalidateTablesCache(storeId);
  return created;
}

async function updateTable(actor, storeId, tableId, input) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  const table = await prisma.table.findUnique({ where: { id: tableId } });
  if (!table || table.storeId !== storeId) {
    throw createHttpError(404, "Table not found");
  }

  const updateData = {};
  if (input.tableNumber !== undefined) {
    const num = parseInt(input.tableNumber, 10);
    if (isNaN(num)) throw createHttpError(400, "tableNumber must be a valid number");
    if (num !== table.tableNumber) {
      const existing = await prisma.table.findUnique({
        where: { storeId_tableNumber: { storeId, tableNumber: num } }
      });
      if (existing) throw createHttpError(409, `Table number ${num} already exists`);
      updateData.tableNumber = num;
    }
  }

  if (input.capacity !== undefined) {
    const cap = parseInt(input.capacity, 10);
    if (isNaN(cap) || cap < 1) throw createHttpError(400, "capacity must be at least 1");
    updateData.capacity = cap;
  }

  if (input.isActive !== undefined) {
    updateData.isActive = Boolean(input.isActive);
  }

  if (input.area !== undefined) {
    updateData.area = cleanArea(input.area);
  }

  const updated = await prisma.table.update({
    where: { id: tableId },
    data: updateData
  });
  invalidateTablesCache(storeId);
  return updated;
}

/**
 * Adds a run of tables in one area, e.g. Terrace 11 to 20 with 4 seats each.
 * Numbers already used in the store are skipped and reported.
 * @param {{ from: number, to?: number, capacity?: number, area?: string }} input
 * @returns {Promise<{ created: number[], skipped: number[] }>}
 */
async function createTables(actor, storeId, input = {}) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const from = parseInt(input.from, 10);
  const to = input.to === undefined || input.to === null || input.to === '' ? from : parseInt(input.to, 10);
  if (!Number.isInteger(from) || from < 1) throw createHttpError(400, "Start table number must be 1 or more");
  if (!Number.isInteger(to) || to < from) throw createHttpError(400, "End table number must be the same or bigger than the start");
  if (to - from + 1 > 100) throw createHttpError(400, "Add at most 100 tables at a time");
  const capacity = parseInt(input.capacity, 10) || 4;
  if (capacity < 1 || capacity > 40) throw createHttpError(400, "Seats must be between 1 and 40");
  const area = cleanArea(input.area) ?? null;

  const numbers = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const taken = new Set((await prisma.table.findMany({
    where: { storeId, tableNumber: { in: numbers } },
    select: { tableNumber: true }
  })).map(t => t.tableNumber));
  const fresh = numbers.filter(n => !taken.has(n));

  if (fresh.length) {
    await prisma.table.createMany({
      data: fresh.map(tableNumber => ({ storeId, tableNumber, capacity, area })),
      skipDuplicates: true
    });
  }
  invalidateTablesCache(storeId);
  return { created: fresh, skipped: numbers.filter(n => taken.has(n)) };
}

/** Renames an area on every table in it (to = "" removes the area) */
async function renameArea(actor, storeId, input = {}) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const from = cleanArea(input.from) ?? null;
  const to = cleanArea(input.to) ?? null;
  const res = await prisma.table.updateMany({ where: { storeId, area: from }, data: { area: to } });
  invalidateTablesCache(storeId);
  return { updated: res.count };
}

async function deleteTable(actor, storeId, tableId) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  
  const table = await prisma.table.findUnique({ where: { id: tableId } });
  if (!table || table.storeId !== storeId) {
    throw createHttpError(404, "Table not found");
  }
  
  // Alternatively, just mark isActive = false if you want soft delete
  const res = await prisma.table.delete({
    where: { id: tableId }
  });
  invalidateTablesCache(storeId);
  return res;
}

async function terminateTableSession(actor, storeId, tableId) {
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();

  const activeSession = await prisma.tableSession.findFirst({
    where: {
      storeId,
      tableId,
      status: 'ACTIVE'
    }
  });

  if (!activeSession) {
    throw createHttpError(404, "No active dining session found for this table");
  }

  // Releasing a table must never record money that wasn't collected
  const unpaid = await prisma.order.findMany({
    where: {
      tableSessionId: activeSession.id,
      status: { notIn: ['SETTLED', 'CANCELLED'] },
      paidAt: null
    },
    select: { id: true, totalAmount: true }
  });
  if (unpaid.length > 0) {
    const due = unpaid.reduce((sum, o) => sum + o.totalAmount, 0);
    throw createHttpError(409, `Table has ${unpaid.length} unpaid order(s) worth ₹${due}. Collect payment or cancel them before releasing the table.`);
  }

  const session = await prisma.tableSession.update({
    where: { id: activeSession.id },
    data: { status: 'SETTLED' }
  });
  broadcastToStore(storeId, 'TABLE_UPDATED', { tableId, tableSessionId: session.id });
  invalidateTablesCache(storeId);
  return { success: true, message: "Table session terminated and table released successfully", session };
}

const RELEASE_ROLES = ['STORE_MANAGER', 'TENANT_ADMIN', 'SUPER_ADMIN'];
const OPEN_ORDER_STATUSES = OPEN_STATUSES;

/**
 * A manager frees one or more tables no matter what state they are stuck in, so service can go on.
 * - the table's open bill is closed and its PIN reset
 * - unpaid orders still on the table are cancelled with the manager's reason (they show under
 *   Leakages); paid orders and recorded payments are left exactly as they are
 * - half-finished payment attempts (an open QR) are withdrawn
 * A reason is required whenever something unpaid would be cancelled.
 *
 * @param {object} input
 * @param {string[]} input.tableIds
 * @param {string} [input.reason]
 * @returns {Promise<{ released: Array<{ tableId: string, tableNumber: number, cancelledOrders: number, cancelledAmount: number }> }>}
 */
async function releaseTables(actor, storeId, input = {}) {
  if (!actor || !RELEASE_ROLES.includes(actor.role)) throw createHttpError(403, "Only managers can release tables");
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();

  const tableIds = [...new Set(Array.isArray(input.tableIds) ? input.tableIds.map(String) : [])].slice(0, 200);
  if (tableIds.length === 0) throw createHttpError(400, "Choose at least one table to release");
  const reason = typeof input.reason === 'string' ? input.reason.trim().slice(0, 160) : '';

  const [tables, sessions, unpaid] = await Promise.all([
    prisma.table.findMany({ where: { storeId, id: { in: tableIds } }, select: { id: true, tableNumber: true, area: true } }),
    prisma.tableSession.findMany({ where: { storeId, tableId: { in: tableIds }, status: 'ACTIVE' }, select: { id: true, tableId: true } }),
    // Every unpaid open order at these tables, including ones left behind on a bill that was already closed
    prisma.order.findMany({
      where: { storeId, tableId: { in: tableIds }, paidAt: null, status: { in: OPEN_ORDER_STATUSES } },
      select: { id: true, tableId: true, totalAmount: true }
    })
  ]);
  if (tables.length === 0) throw createHttpError(404, "Those tables aren't in this store");
  if (unpaid.length > 0 && reason.length < 3) {
    const due = unpaid.reduce((sum, o) => sum + o.totalAmount, 0);
    throw createHttpError(400, `${unpaid.length} unpaid ${unpaid.length === 1 ? 'order' : 'orders'} worth ₹${due} would be cancelled. Give a reason to release anyway.`, { code: "REASON_REQUIRED" });
  }

  const { updateOrderStatus } = require("../orders/order-service");
  const { cancelPendingPaymentsFor } = require("../payments/payment-service");
  const { logOrderEvent } = require("../audit/audit-service");

  const released = [];
  for (const table of tables) {
    const mine = unpaid.filter(o => o.tableId === table.id);
    let cancelledOrders = 0;
    let cancelledAmount = 0;
    for (const order of mine) {
      // As the system, so an order in any state can be closed; the manager is still recorded as who did it
      await updateOrderStatus(actor, storeId, order.id, 'CANCELLED', true, { reason: `Table released: ${reason}` });
      await prisma.order.updateMany({ where: { id: order.id, cancelledById: null }, data: { cancelledById: actor.id } });
      cancelledOrders += 1;
      cancelledAmount += order.totalAmount;
    }

    const tableSessions = sessions.filter(s => s.tableId === table.id);
    for (const session of tableSessions) {
      await cancelPendingPaymentsFor(storeId, { tableSessionId: session.id }).catch(() => {});
      await prisma.tableSession.updateMany({ where: { id: session.id, status: 'ACTIVE' }, data: { status: 'SETTLED' } });
      await logOrderEvent({
        storeId,
        tableSessionId: session.id,
        type: 'TABLE_RELEASED',
        actor,
        reason: reason || null,
        amountBefore: cancelledAmount,
        amountAfter: 0,
        data: { table: table.tableNumber, tableArea: table.area ?? null, cancelledOrders }
      });
    }

    if (tableSessions.length > 0 || cancelledOrders > 0) {
      released.push({ tableId: table.id, tableNumber: table.tableNumber, area: table.area, cancelledOrders, cancelledAmount });
      broadcastToStore(storeId, 'TABLE_UPDATED', { tableId: table.id });
    }
  }
  invalidateTablesCache(storeId);
  return { released };
}


// Floor staff who may free a paid table or move a bill
const TABLE_STAFF_ROLES = ['WAITER', 'CASHIER', 'STORE_MANAGER', 'TENANT_ADMIN', 'SUPER_ADMIN'];
const money = (n) => `₹${Math.round((Number(n) || 0) * 100) / 100}`;

/**
 * Frees a table once the guests have left: closes its bill, clears its guest calls, and resets the PIN.
 * Anything unpaid blocks it for floor staff; a manager can free it anyway with a reason
 * (the unpaid orders are then cancelled, see releaseTables).
 * @param {{ reason?: string }} input
 */
async function freeTable(actor, storeId, tableId, input = {}) {
  if (!actor || !TABLE_STAFF_ROLES.includes(actor.role)) throw createHttpError(403, "Only staff can free a table");
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const table = await prisma.table.findFirst({ where: { id: tableId, storeId }, select: { id: true, tableNumber: true, area: true } });
  if (!table) throw createHttpError(404, "Table not found");

  const unpaid = await prisma.order.findMany({
    where: { storeId, tableId, paidAt: null, status: { in: OPEN_STATUSES } },
    select: { id: true, totalAmount: true }
  });
  if (unpaid.length > 0) {
    const due = unpaid.reduce((sum, o) => sum + o.totalAmount, 0);
    if (!RELEASE_ROLES.includes(actor.role)) {
      throw createHttpError(409, `${money(due)} is still unpaid on this table. Take the payment first, or move the bill to another table. A manager can free it and cancel what's unpaid.`, { code: "TABLE_HAS_UNPAID", due });
    }
    const out = await releaseTables(actor, storeId, { tableIds: [tableId], reason: input.reason });
    await closeTableCalls(storeId, tableId, null, actor.id);
    return { freed: true, cancelledOrders: out.released[0]?.cancelledOrders || 0, cancelledAmount: out.released[0]?.cancelledAmount || 0 };
  }

  const { cancelPendingPaymentsFor } = require("../payments/payment-service");
  const { logOrderEvent } = require("../audit/audit-service");
  const sessions = await prisma.tableSession.findMany({ where: { storeId, tableId, status: 'ACTIVE' }, select: { id: true } });
  for (const session of sessions) {
    await cancelPendingPaymentsFor(storeId, { tableSessionId: session.id }).catch(() => {});
    await prisma.tableSession.updateMany({ where: { id: session.id, status: 'ACTIVE' }, data: { status: 'SETTLED' } });
    await logOrderEvent({ storeId, tableSessionId: session.id, type: 'TABLE_FREED', actor, reason: input.reason || null, data: { table: table.tableNumber, tableArea: table.area ?? null } });
  }
  const callsClosed = await closeTableCalls(storeId, tableId, null, actor.id);

  invalidateTablesCache(storeId);
  broadcastToStore(storeId, 'TABLE_UPDATED', { tableId });
  return { freed: sessions.length > 0 || callsClosed > 0, cancelledOrders: 0, cancelledAmount: 0 };
}

/**
 * What the kitchen still has to send out after a table shift, for the printed "Table shifted" slip:
 * dishes on orders the kitchen has, not yet carried to the guest. Null when nothing is left.
 * @param {object[]} orders the moved orders, as getOrderById returns them
 */
function tableShiftSlip(from, to, orders) {
  const pending = orders
    .filter(o => ['PROCESSING', 'READY'].includes(o.status))
    .map(o => ({
      id: o.id,
      orderNo: o.orderNo,
      createdAt: o.createdAt,
      items: o.items
        .filter(i => i.status !== 'REJECTED' && !i.servedAt && !i.menuItem?.isPackaged)
        .map(i => ({
          quantity: i.quantity,
          customName: i.customName,
          customIngredients: i.customIngredients,
          kitchenNotes: i.kitchenNotes,
          menuItem: i.menuItem && { name: i.menuItem.name, dietary: i.menuItem.dietary, categoryId: i.menuItem.categoryId },
          modifiers: (i.modifiers || []).map(m => ({ modifierOption: { name: m.modifierOption?.name } }))
        }))
    }))
    .filter(o => o.items.length > 0)
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  if (pending.length === 0) return null;
  const place = (t) => ({ tableNumber: t.tableNumber, area: t.area });
  // The id lets a device with two screens open print the slip only once
  return { id: crypto.randomUUID(), from: place(from), to: place(to), movedAt: new Date().toISOString(), orders: pending };
}

/**
 * Moves a table's open bill to another table without cancelling or re-ordering anything.
 * - target table free: the whole bill (orders, payments, PIN) moves there
 * - target table already has a bill: the two bills are joined into the target's bill
 *   (only before any payment has started on either, and without promo codes on them)
 * @param {{ toTableId: string }} input
 */
async function moveTableBill(actor, storeId, fromTableId, input = {}) {
  if (!actor || !TABLE_STAFF_ROLES.includes(actor.role)) throw createHttpError(403, "Only staff can move a bill");
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const toTableId = String(input.toTableId || '');
  if (!toTableId || toTableId === fromTableId) throw createHttpError(400, "Choose the table to move the bill to");

  const tables = await prisma.table.findMany({ where: { storeId, id: { in: [fromTableId, toTableId] } }, select: { id: true, tableNumber: true, area: true, isActive: true } });
  const from = tables.find(t => t.id === fromTableId);
  const to = tables.find(t => t.id === toTableId);
  if (!from || !to) throw createHttpError(404, "Table not found");
  if (!to.isActive) throw createHttpError(409, "That table is switched off. Turn it on under Tables first.");

  const result = await prisma.$transaction(async (tx) => {
    // Same lock new orders take, so a guest ordering at either table can't slip in mid-move
    for (const id of [fromTableId, toTableId].sort()) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`table_session:${id}`}))`;
    }
    // A table holding a printed bill plus a newer one (new guests): which bill moves is unclear, so refuse
    const openBills = await tx.tableSession.groupBy({ by: ['tableId'], where: { storeId, tableId: { in: [fromTableId, toTableId] }, status: 'ACTIVE' }, _count: { _all: true } });
    const busy = openBills.find(g => g._count._all > 1);
    if (busy) {
      const t = busy.tableId === fromTableId ? from : to;
      const { tableLabel } = require("../../lib/table-label");
      throw createHttpError(409, `${tableLabel(t)} has two open bills: a printed one still to be paid, and a newer one. Collect the printed bill first, then move.`, { code: "TABLE_HAS_TWO_BILLS" });
    }
    const fromSession = await tx.tableSession.findFirst({ where: { storeId, tableId: fromTableId, status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } });
    const fromOrders = await tx.order.findMany({ where: { storeId, tableId: fromTableId, ...ENGAGING_ORDERS }, select: { id: true } });
    if (!fromSession && fromOrders.length === 0) throw createHttpError(409, "This table has no open bill to move.");

    const toSession = await tx.tableSession.findFirst({ where: { storeId, tableId: toTableId, status: 'ACTIVE' }, orderBy: { createdAt: 'desc' } });
    const toOrders = await tx.order.count({ where: { storeId, tableId: toTableId, ...ENGAGING_ORDERS } });

    // Every order of the moving bill, plus open ones sitting on the table outside a bill
    const movingIds = new Set(fromOrders.map(o => o.id));
    if (fromSession) {
      (await tx.order.findMany({ where: { tableSessionId: fromSession.id }, select: { id: true } })).forEach(o => movingIds.add(o.id));
    }
    const ids = [...movingIds];

    if (!toSession && toOrders === 0) {
      if (fromSession) await tx.tableSession.update({ where: { id: fromSession.id }, data: { tableId: toTableId } });
      if (ids.length) await tx.order.updateMany({ where: { id: { in: ids } }, data: { tableId: toTableId } });
      return { mode: 'MOVED', sessionId: fromSession?.id || null, orderIds: ids };
    }

    // Joining two bills
    if (!toSession) throw createHttpError(409, "The other table has orders that aren't on a bill yet. Settle or free it first.");
    const started = await tx.payment.count({
      where: { tableSessionId: { in: [toSession.id, fromSession?.id].filter(Boolean) }, status: { in: ['PAID', 'PENDING'] } }
    });
    if (started > 0) throw createHttpError(409, "A payment has already started on one of these bills. Finish or cancel it, then join the tables.");
    if (fromSession?.promoCodeId || toSession.promoCodeId) throw createHttpError(409, "Remove the promo code from the bill first, join the tables, then add it again.");

    if (ids.length) await tx.order.updateMany({ where: { id: { in: ids } }, data: { tableId: toTableId, tableSessionId: toSession.id } });
    if (fromSession) await tx.tableSession.update({ where: { id: fromSession.id }, data: { status: 'CANCELLED' } });
    await tx.tableSession.update({ where: { id: toSession.id }, data: { lastOrderAt: new Date() } });
    return { mode: 'JOINED', sessionId: toSession.id, orderIds: ids };
  });

  // Guest calls follow the guests
  await prisma.waiterCall.updateMany({ where: { storeId, tableId: fromTableId, status: { in: ['PENDING', 'ACKNOWLEDGED'] } }, data: { tableId: toTableId } });

  const { logOrderEvent } = require("../audit/audit-service");
  await logOrderEvent({
    storeId,
    tableSessionId: result.sessionId,
    type: 'TABLE_MOVED',
    actor,
    data: { from: from.tableNumber, fromArea: from.area, to: to.tableNumber, toArea: to.area, mode: result.mode, orders: result.orderIds.length }
  });

  invalidateTablesCache(storeId);
  broadcastToStore(storeId, 'TABLE_UPDATED', { tableId: fromTableId });
  broadcastToStore(storeId, 'TABLE_UPDATED', { tableId: toTableId });
  // Kitchen and waiter screens show the new table on tickets that are still open
  try {
    const { getOrderById } = require("../orders/order-service");
    const open = await prisma.order.findMany({ where: { id: { in: result.orderIds }, status: { in: OPEN_STATUSES } }, select: { id: true } });
    const moved = [];
    for (const o of open) {
      const order = await getOrderById(storeId, o.id);
      moved.push(order);
      broadcastToStore(storeId, 'ORDER_UPDATED', order);
    }
    // Screens that print kitchen tickets print a "Table shifted" slip, so the old paper isn't followed
    const slip = tableShiftSlip(from, to, moved);
    if (slip) broadcastToStore(storeId, 'TABLE_MOVED', slip);
  } catch (err) {
    console.error('[Tables] move broadcast failed:', err.message);
  }

  return {
    mode: result.mode,
    from: { id: from.id, tableNumber: from.tableNumber, area: from.area },
    to: { id: to.id, tableNumber: to.tableNumber, area: to.area },
    orders: result.orderIds.length
  };
}

module.exports = {
  releaseTables,
  freeTable,
  moveTableBill,
  tableShiftSlip,
  closeTableCalls,
  ENGAGING_ORDERS,
  getTables,
  createTable,
  createTables,
  renameArea,
  updateTable,
  deleteTable,
  terminateTableSession
};
