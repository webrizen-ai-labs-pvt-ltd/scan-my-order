const { getPrismaClient } = require("../../lib/prisma");

/*
 * Kitchen auto-ready timer.
 *
 * Each store sets Store.autoReadyMinutes (default 10, 0 = off). Once an order has been in the
 * kitchen that long it turns READY by itself, through the same updateOrderStatus path as a manual
 * "Ready" (waiter + guest notifications, live updates on every screen).
 *
 * When the clock starts:
 *   - normally when the order reached the kitchen (Order.kitchenAt);
 *   - after a recall (kitchen took a Ready order back), from the moment of the recall, so a
 *     recalled order gets a full new timer instead of bouncing straight back to Ready.
 * Delays the kitchen announced (Order.delayMinutes) are added on top.
 *
 * Old leftovers are never touched (the live database has many orders stuck at PROCESSING on bills
 * settled long ago, and waking every waiter for them would only be noise):
 *   - the order must have reached the kitchen within the last MAX_AGE_MS (3 hours),
 *   - its deadline must have passed within the last STALE_AFTER_MS (30 min). The sweep runs every
 *     20 s, so a live order is caught seconds after its timer runs out; one whose timer ran out
 *     long ago was missed while the sweeper wasn't running (e.g. right after a deploy) and is
 *     most likely already handled at the table, so it is left for staff,
 *   - its table bill (if any) must still be open: SETTLED / CANCELLED sessions are skipped.
 * At most BATCH_SIZE orders are moved per sweep.
 *
 * The status change only applies if the order is still PROCESSING when it is written, so a
 * manual Ready, a cancel, or a second server running the same sweep can't clash with it.
 */

const SWEEP_EVERY_MS = 20 * 1000;
const BATCH_SIZE = 25;
// Orders that reached the kitchen longer ago than this are leftovers, never auto-readied
const MAX_AGE_MS = 3 * 60 * 60 * 1000;
// ...and neither are orders whose timer ran out longer ago than this (see above)
const STALE_AFTER_MS = 30 * 60 * 1000;
const MAX_MINUTES = 120;

/** When the order should turn ready on its own, or null when the timer doesn't apply. */
function autoReadyDeadline({ kitchenAt, recalledAt, delayMinutes, autoReadyMinutes }) {
  const minutes = Number(autoReadyMinutes) || 0;
  if (minutes <= 0 || !kitchenAt) return null;
  const started = Math.max(new Date(kitchenAt).getTime(), recalledAt ? new Date(recalledAt).getTime() : 0);
  if (!Number.isFinite(started)) return null;
  return new Date(started + (minutes + Math.max(0, Number(delayMinutes) || 0)) * 60000);
}

/** True when the timer has run out, but not so long ago that the ticket is a stale leftover. */
function isDue(deadline, now = Date.now(), kitchenAt = null) {
  if (!deadline) return false;
  if (kitchenAt && now - new Date(kitchenAt).getTime() > MAX_AGE_MS) return false;
  const t = deadline.getTime();
  return t <= now && now - t <= STALE_AFTER_MS;
}

// Candidates straight from the database: cooking orders at stores with the timer on, whose
// timer (restarted by the latest recall, plus announced delays) has run out, but not hours ago.
async function findDueOrders(prisma, limit = BATCH_SIZE) {
  const staleMinutes = Math.round(STALE_AFTER_MS / 60000);
  const maxAgeMinutes = Math.round(MAX_AGE_MS / 60000);
  return prisma.$queryRaw`
    SELECT d.id, d."storeId", d."kitchenAt", d."delayMinutes", d."autoReadyMinutes", d."recalledAt"
    FROM (
      SELECT o.id, o."storeId", o."kitchenAt", o."delayMinutes", s."autoReadyMinutes", r."recalledAt",
             GREATEST(o."kitchenAt", COALESCE(r."recalledAt", o."kitchenAt"))
               + make_interval(mins => s."autoReadyMinutes" + GREATEST(o."delayMinutes", 0)) AS deadline
      FROM "Order" o
      JOIN "Store" s ON s.id = o."storeId"
      LEFT JOIN "TableSession" ts ON ts.id = o."tableSessionId"
      LEFT JOIN LATERAL (
        SELECT max(e."createdAt") AS "recalledAt"
        FROM "OrderEvent" e
        WHERE e."orderId" = o.id AND e.type = 'ORDER_RECALLED'
      ) r ON true
      WHERE o.status = 'PROCESSING'
        AND o."kitchenAt" IS NOT NULL
        AND o."readyAt" IS NULL
        AND s."autoReadyMinutes" > 0
        AND o."kitchenAt" > now() - make_interval(mins => ${maxAgeMinutes}::int)
        AND (ts.id IS NULL OR ts.status = 'ACTIVE')
    ) d
    WHERE d.deadline <= now()
      AND d.deadline > now() - make_interval(mins => ${staleMinutes}::int)
    ORDER BY d.deadline ASC
    LIMIT ${limit}
  `;
}

let sweepTimer = null;
let sweeping = false;

/**
 * One pass: marks every due order ready. Returns the ids it moved.
 * deps lets tests swap in a fake database and status updater.
 */
async function sweepAutoReady(deps = {}) {
  if (sweeping) return [];
  sweeping = true;
  const moved = [];
  try {
    const prisma = deps.prisma || getPrismaClient();
    // Required lazily: order-service is large and loads a lot of the app
    const updateOrderStatus = deps.updateOrderStatus || require("./order-service").updateOrderStatus;
    const now = deps.now ? deps.now() : Date.now();

    const rows = await findDueOrders(prisma);
    for (const row of rows) {
      const deadline = autoReadyDeadline(row);
      if (!isDue(deadline, now, row.kitchenAt)) continue;
      const minutes = Number(row.autoReadyMinutes);
      const delay = Number(row.delayMinutes) || 0;
      try {
        await updateOrderStatus(null, row.storeId, row.id, 'READY', true, {
          reason: `Auto (timer): ready after ${minutes} min in the kitchen${delay ? ` + ${delay} min delay` : ''}${row.recalledAt ? ', counted from the recall' : ''}`
        });
        moved.push(row.id);
      } catch (err) {
        // 409 = someone changed it first (manual ready, cancel, recall): nothing to do
        if (err?.status !== 409 && err?.statusCode !== 409) {
          console.error(`[Auto-ready] could not mark order ${row.id} ready:`, err.message);
        }
      }
    }
  } catch (err) {
    console.error('[Auto-ready] sweep failed:', err.message);
  } finally {
    sweeping = false;
  }
  return moved;
}

/**
 * Dev machines share the live database, so the timer must never run there by accident:
 * it runs in production (NODE_ENV=production) unless AUTO_READY_TIMER=off,
 * and anywhere else only with AUTO_READY_TIMER=on.
 */
function autoReadyEnabled() {
  const flag = String(process.env.AUTO_READY_TIMER || '').toLowerCase();
  if (flag === 'off') return false;
  if (flag === 'on') return true;
  return process.env.NODE_ENV === 'production';
}

function startAutoReadySweeper() {
  if (sweepTimer) return;
  if (!autoReadyEnabled()) {
    console.log('[Auto-ready] timer is off here (NODE_ENV is not production; set AUTO_READY_TIMER=on to run it)');
    return;
  }
  sweepTimer = setInterval(() => { sweepAutoReady().catch(() => {}); }, SWEEP_EVERY_MS);
  sweepTimer.unref?.();
}

function stopAutoReadySweeper() {
  clearInterval(sweepTimer);
  sweepTimer = null;
}

module.exports = {
  MAX_MINUTES,
  MAX_AGE_MS,
  STALE_AFTER_MS,
  BATCH_SIZE,
  autoReadyDeadline,
  isDue,
  findDueOrders,
  sweepAutoReady,
  startAutoReadySweeper,
  stopAutoReadySweeper
};
