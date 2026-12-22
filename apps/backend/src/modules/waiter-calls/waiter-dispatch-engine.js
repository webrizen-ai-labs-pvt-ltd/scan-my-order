const { getPrismaClient } = require("../../lib/prisma");
const { broadcastToStore } = require("../orders/sse-service");
const { sendNotification } = require("../notifications/notification-service");
const { callTypeLabel } = require("./call-types");
const { tableLabel } = require("../../lib/table-label");

/**
 * Waiter call dispatch. Everything lives on the WaiterCall row (assigned waiter, who was already
 * tried, escalation level, when it moves on), and waiter availability in WaiterPresence, so a
 * restart or a deploy never drops a call.
 *
 * Escalation: the process remembers when the next call's 60 s run out (escalateAt) and sweeps
 * right then, instead of asking the database every few seconds. A safety sweep still runs every
 * minute (calls paged by another server during a deploy, or anything this process missed), and
 * one runs at start-up, so a restart never drops a call. Each escalation is claimed with a
 * conditional update, so it happens once even if two servers run during a deploy.
 */

const ANSWER_WITHIN_MS = 60 * 1000;
// Longest gap between two sweeps when nothing is known to be due
const SAFETY_SWEEP_MS = 60 * 1000;
// After a failed sweep (database unreachable), try again this soon
const RETRY_AFTER_ERROR_MS = 5 * 1000;
// Sweep this long after a deadline, so the call is surely due by then
const DUE_GRACE_MS = 250;
const SWEEP_BATCH = 50;
// escalationLevel: 0 = first waiter, 1 = passed on to another waiter (however many times), 2 = manager.
// Re-pages stop at 1, so 2 always means the manager has it (no waiter assigned, nobody left to try).
const REPAGED_LEVEL = 1;
const MANAGER_LEVEL = 2;

/* ---------- waiter availability ---------- */

function presenceView(row) {
  return { status: row?.status || 'AVAILABLE', lastResolvedAt: row?.lastResolvedAt || new Date(0) };
}

/** Set a waiter's availability (Busy waiters aren't paged) */
async function setWaiterAvailability(storeId, waiterId, status) {
  const prisma = getPrismaClient();
  const value = status === 'BUSY' ? 'BUSY' : 'AVAILABLE';
  const row = await prisma.waiterPresence.upsert({
    where: { storeId_userId: { storeId, userId: waiterId } },
    create: { storeId, userId: waiterId, status: value },
    update: { status: value }
  });
  broadcastToStore(storeId, "WAITER_AVAILABILITY_CHANGED", { waiterId, status: row.status });

  // Going on a break: calls paged to them that they haven't taken move on to the next waiter now
  if (value === 'BUSY') {
    const paged = await prisma.waiterCall.findMany({
      where: { storeId, assignedWaiterId: waiterId, status: 'PENDING', escalateAt: { not: null } },
      include: { table: { select: { tableNumber: true, area: true } } }
    });
    for (const call of paged) {
      await escalateCall(call).catch(err => console.error(`[Waiter calls] re-dispatch failed for ${call.id}:`, err.message));
    }
  }

  return presenceView(row);
}

/** A waiter's availability (Available unless they marked themselves Busy) */
async function getWaiterAvailability(storeId, waiterId) {
  const row = await getPrismaClient().waiterPresence.findUnique({
    where: { storeId_userId: { storeId, userId: waiterId } }
  });
  return presenceView(row);
}

/** A waiter finished a call: they've been idle since now */
async function recordWaiterCompleted(storeId, waiterId) {
  const now = new Date();
  await getPrismaClient().waiterPresence.upsert({
    where: { storeId_userId: { storeId, userId: waiterId } },
    create: { storeId, userId: waiterId, lastResolvedAt: now },
    update: { lastResolvedAt: now }
  });
}

/* ---------- choosing a waiter ---------- */

/**
 * The best available waiter for a table call (lowest score wins):
 * Score = (PendingCalls * 40) + (ActiveOrders * 20) - (TableAffinity 30) - (IdleMinutes * 2)
 */
async function findBestWaiter(storeId, tableId, excludedWaiterIds = []) {
  const prisma = getPrismaClient();

  const [activeWaiters, presence] = await Promise.all([
    prisma.user.findMany({
      where: { storeId, role: 'WAITER', status: 'ACTIVE' },
      select: { id: true, name: true, lastLoginAt: true }
    }),
    prisma.waiterPresence.findMany({ where: { storeId } })
  ]);
  const presenceByWaiter = new Map(presence.map(p => [p.userId, p]));

  const candidates = activeWaiters.filter(w =>
    !excludedWaiterIds.includes(w.id) && presenceByWaiter.get(w.id)?.status !== 'BUSY'
  );
  if (candidates.length === 0) return null;
  const candidateIds = candidates.map(w => w.id);

  const [recentTableOrder, pendingCalls, activeOrders] = await Promise.all([
    // Table affinity: whoever is already serving this table
    prisma.order.findFirst({
      where: { storeId, tableId, status: { in: ['PROCESSING', 'READY', 'SERVED'] } },
      orderBy: { createdAt: 'desc' },
      select: { staffId: true }
    }).catch(() => null),
    prisma.waiterCall.groupBy({
      by: ['assignedWaiterId'],
      where: { storeId, status: 'PENDING', assignedWaiterId: { in: candidateIds } },
      _count: { _all: true }
    }),
    prisma.order.groupBy({
      by: ['staffId'],
      where: { storeId, staffId: { in: candidateIds }, status: { in: ['PROCESSING', 'READY'] } },
      _count: { _all: true }
    })
  ]);
  const pendingByWaiter = new Map(pendingCalls.map(r => [r.assignedWaiterId, r._count._all]));
  const ordersByWaiter = new Map(activeOrders.map(r => [r.staffId, r._count._all]));
  const affinityWaiterId = recentTableOrder?.staffId || null;

  const scored = candidates.map((waiter) => {
    const lastActive = presenceByWaiter.get(waiter.id)?.lastResolvedAt || waiter.lastLoginAt || new Date(0);
    const idleMinutes = Math.min(Math.max(Math.floor((Date.now() - new Date(lastActive).getTime()) / 60000), 0), 120);
    const score = ((pendingByWaiter.get(waiter.id) || 0) * 40)
      + ((ordersByWaiter.get(waiter.id) || 0) * 20)
      - (affinityWaiterId === waiter.id ? 30 : 0)
      - (idleMinutes * 2);
    return { waiter, score };
  });
  scored.sort((a, b) => a.score - b.score);
  return scored[0]?.waiter || null;
}

/* ---------- dispatch and escalation ---------- */

/**
 * Page the best waiter for a new call (they have 60 s to answer), or put it straight in the
 * manager queue when nobody is available.
 */
async function dispatchCall(call, tableNumber, note = '') {
  const prisma = getPrismaClient();
  const best = await findBestWaiter(call.storeId, call.tableId, []);
  const now = new Date();
  const place = tableLabel(call.table || tableNumber);
  const tableArea = call.table?.area ?? null;

  const data = best
    ? { assignedWaiterId: best.id, assignedAt: now, escalationLevel: 0, attemptedWaiterIds: [best.id], escalateAt: new Date(now.getTime() + ANSWER_WITHIN_MS) }
    : { assignedWaiterId: null, assignedAt: now, escalationLevel: MANAGER_LEVEL, attemptedWaiterIds: [], escalateAt: null };
  const claim = await prisma.waiterCall.updateMany({ where: { id: call.id, status: 'PENDING' }, data });
  if (claim.count > 0 && data.escalateAt) noteEscalationDue(data.escalateAt);

  const state = {
    assignedWaiterId: data.assignedWaiterId,
    assignedWaiterName: best ? best.name : null,
    escalationLevel: data.escalationLevel,
    note: note || '',
    assignedAt: now,
    status: 'PENDING'
  };

  broadcastToStore(call.storeId, "WAITER_CALL_DISPATCHED", {
    callId: call.id,
    tableId: call.tableId,
    tableNumber,
    tableArea,
    type: call.type,
    note,
    assignedWaiterId: state.assignedWaiterId,
    assignedWaiterName: state.assignedWaiterName,
    escalationLevel: state.escalationLevel,
    isManagerEscalation: !best,
    assignedAt: now
  });
  // Nobody free: the manager is alerted straight away, the same as a call nobody answered
  if (!best && claim.count > 0) {
    notifyManager({ callId: call.id, storeId: call.storeId, tableId: call.tableId, tableNumber, tableArea, place, type: call.type, note });
  }

  return state;
}

/** Nobody answered in time: page the next waiter, or the manager once everyone was tried */
async function escalateCall(call) {
  const prisma = getPrismaClient();
  const { id: callId, storeId, tableId, type } = call;
  const tableNumber = call.table?.tableNumber;
  const tableArea = call.table?.area ?? null;
  const place = tableLabel(call.table);
  const note = call.note || '';
  const attempted = call.attemptedWaiterIds || [];

  const next = await findBestWaiter(storeId, tableId, attempted);
  const now = new Date();
  const data = next
    ? { assignedWaiterId: next.id, assignedAt: now, escalationLevel: REPAGED_LEVEL, attemptedWaiterIds: [...attempted, next.id], escalateAt: new Date(now.getTime() + ANSWER_WITHIN_MS) }
    : { assignedWaiterId: null, escalationLevel: MANAGER_LEVEL, escalateAt: null };

  // Only if nobody acknowledged it, and no other server escalated it, since we read it
  const claim = await prisma.waiterCall.updateMany({
    where: { id: callId, status: 'PENDING', escalateAt: call.escalateAt },
    data
  });
  if (claim.count === 0) return;
  if (data.escalateAt) noteEscalationDue(data.escalateAt);

  if (next) {
    broadcastToStore(storeId, "WAITER_CALL_ESCALATED", {
      callId,
      tableId,
      tableNumber,
      tableArea,
      type,
      note,
      previousWaiterId: call.assignedWaiterId,
      assignedWaiterId: next.id,
      assignedWaiterName: next.name,
      escalationLevel: data.escalationLevel,
      assignedAt: now
    });
    sendNotification({
      storeId,
      type: 'WAITER_CALL',
      title: `${place} Request`,
      body: `Customer requested: ${callTypeLabel(type)}${note ? ` (${note})` : ''}`,
      data: { callId, tableId, tableNumber, sound: 'notification.mp3', url: '/waiter' },
      target: { userId: next.id, role: 'WAITER', storeId }
    }).catch(() => {});
    return;
  }

  notifyManager({ callId, storeId, tableId, tableNumber, tableArea, place, type, note });
}

/** The call is now the manager's: tell the store screens and push the managers */
function notifyManager({ callId, storeId, tableId, tableNumber, tableArea = null, place = tableLabel(tableNumber), type, note }) {
  broadcastToStore(storeId, "WAITER_CALL_ESCALATED_MANAGER", {
    callId,
    tableId,
    tableNumber,
    tableArea,
    type,
    note,
    escalationLevel: MANAGER_LEVEL,
    message: `Urgent: ${place} has called for ${callTypeLabel(type)} with no waiter response. Manager attention required.`
  });
  sendNotification({
    storeId,
    type: 'WAITER_CALL_ESCALATED_MANAGER',
    title: `Urgent: ${place} Unanswered`,
    body: `${place} has been waiting for ${callTypeLabel(type)} without response. Immediate manager intervention needed.`,
    data: { callId, tableId, tableNumber, sound: 'notification.mp3', url: '/waiter' },
    target: { role: 'STORE_MANAGER', storeId }
  }).catch(() => {});
}

/* ---------- escalation timing ---------- */

let sweepTimer = null;
let sweeperRunning = false;
let sweeping = false;
let sweepAgain = false;
// Earliest escalateAt this process knows of (ms), Infinity when none
let nextDueAt = Infinity;

function clock() { return Date.now(); }

/** Arms the single timer: at the next known deadline, or the safety sweep, whichever is first */
function scheduleNextSweep() {
  if (!sweeperRunning) return;
  clearTimeout(sweepTimer);
  const now = clock();
  const safetyAt = now + SAFETY_SWEEP_MS;
  const delay = nextDueAt <= safetyAt ? Math.max(0, nextDueAt - now) + DUE_GRACE_MS : SAFETY_SWEEP_MS;
  sweepTimer = setTimeout(runScheduledSweep, delay);
  sweepTimer.unref?.();
}

/** A call now has until `at` to be answered: make sure we sweep then */
function noteEscalationDue(at) {
  const t = new Date(at).getTime();
  if (!Number.isFinite(t) || t >= nextDueAt) return;
  nextDueAt = t;
  if (!sweeping) scheduleNextSweep(); // a running sweep re-arms the timer when it finishes
}

async function runScheduledSweep() {
  sweepTimer = null;
  await sweepDueEscalations();
}

/**
 * Escalates every call whose waiter didn't answer in time, and learns when the next one is due.
 * One query: the earliest PENDING calls with a deadline, due or not.
 */
async function sweepDueEscalations() {
  if (sweeping) { sweepAgain = true; return; }
  sweeping = true;
  // Deadlines noted from here on (new calls, re-pages below) are kept; the rest come from the query
  nextDueAt = Infinity;
  try {
    const now = clock();
    const calls = await getPrismaClient().waiterCall.findMany({
      where: { status: 'PENDING', escalateAt: { not: null } },
      include: { table: { select: { tableNumber: true, area: true } } },
      orderBy: { escalateAt: 'asc' },
      take: SWEEP_BATCH
    });
    let upcoming = Infinity;
    let dueCount = 0;
    for (const call of calls) {
      const at = new Date(call.escalateAt).getTime();
      if (at > now) { upcoming = at; break; } // sorted, so this is the next deadline
      dueCount++;
      await escalateCall(call).catch(err => console.error(`[Waiter calls] escalation failed for ${call.id}:`, err.message));
    }
    // A full batch of due calls: there may be more, sweep again straight away
    if (dueCount === SWEEP_BATCH) upcoming = clock();
    nextDueAt = Math.min(nextDueAt, upcoming);
  } catch (err) {
    console.error('[Waiter calls] escalation sweep failed:', err.message);
    nextDueAt = Math.min(nextDueAt, clock() + RETRY_AFTER_ERROR_MS);
  } finally {
    sweeping = false;
  }
  if (sweepAgain) {
    sweepAgain = false;
    nextDueAt = Math.min(nextDueAt, clock());
  }
  scheduleNextSweep();
}

function startDispatchSweeper() {
  if (sweeperRunning) return;
  if (!require("../../lib/background-jobs").backgroundJobsEnabled()) {
    console.log('[Waiter calls] escalation sweeper is off here (not the production server; set BACKGROUND_JOBS=on to run it)');
    return;
  }
  sweeperRunning = true;
  // Calls whose time ran out while the server was down are escalated now
  sweepDueEscalations();
}

function stopDispatchSweeper() {
  sweeperRunning = false;
  clearTimeout(sweepTimer);
  sweepTimer = null;
  nextDueAt = Infinity;
}

module.exports = {
  findBestWaiter,
  dispatchCall,
  escalateCall,
  sweepDueEscalations,
  noteEscalationDue,
  startDispatchSweeper,
  stopDispatchSweeper,
  recordWaiterCompleted,
  setWaiterAvailability,
  getWaiterAvailability,
  // for tests
  _sweeperState: () => ({ nextDueAt, running: sweeperRunning, armed: Boolean(sweepTimer) }),
  SAFETY_SWEEP_MS,
  ANSWER_WITHIN_MS
};
