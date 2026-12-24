const { getPrismaClient } = require("../../lib/prisma");

/*
 * Auto-serve timer.
 *
 * Waiters often carry the food out without tapping Serve, so Ready orders pile up on every screen.
 * Each store may set Store.autoServeMinutes (default 0 = off). Once a table order has been READY
 * that long it is marked served through the same updateOrderStatus path as a manual "Serve":
 * a paid order becomes SETTLED and leaves the active screens, an unpaid one becomes SERVED and
 * waits for its bill.
 *
 *   - Table orders only (DINE_IN with a table). Takeaway, delivery and counter pickups stay Ready
 *     until someone hands them over: the guest may not have come yet.
 *   - The clock starts at Order.readyAt, which a recall clears, so recalled food gets a new timer.
 *   - Orders whose bill is already settled ARE included: they are most of the pile-up.
 *   - Orders ready for more than MAX_AGE_HOURS are old leftovers and are left alone.
 *   - It is quiet: screens update, but nobody gets a notification for food that was only assumed
 *     to be served. The order history says the timer did it.
 *
 * The change only applies if the order is still READY when it is written, so a manual Serve, a
 * cancel, a recall, or a second server running the same sweep can't clash with it.
 */

const SWEEP_EVERY_MS = 30 * 1000;
// Small on purpose: switching the timer on with a big backlog must not flood the screens
const BATCH_SIZE = 10;
const MAX_AGE_HOURS = 24;

async function findOrdersToServe(prisma, limit = BATCH_SIZE) {
  return prisma.$queryRaw`
    SELECT o.id, o."storeId", s."autoServeMinutes"
    FROM "Store" s
    JOIN "Order" o ON o."storeId" = s.id
    LEFT JOIN "TableSession" ts ON ts.id = o."tableSessionId"
    WHERE s."autoServeMinutes" > 0
      AND o.status = 'READY'
      AND o.type = 'DINE_IN'
      AND o."tableId" IS NOT NULL
      AND o."readyAt" <= (now() AT TIME ZONE 'UTC') - make_interval(mins => s."autoServeMinutes")
      AND o."readyAt" > (now() AT TIME ZONE 'UTC') - make_interval(hours => ${MAX_AGE_HOURS}::int)
      AND (ts.id IS NULL OR ts.status <> 'CANCELLED')
    ORDER BY o."readyAt" ASC
    LIMIT ${limit}
  `;
}

let sweepTimer = null;
let sweeping = false;

/**
 * One pass: marks every due order served. Returns the ids it moved.
 * deps lets tests swap in a fake database and status updater.
 */
async function sweepAutoServe(deps = {}) {
  if (sweeping) return [];
  sweeping = true;
  const moved = [];
  try {
    const prisma = deps.prisma || getPrismaClient();
    // Required lazily: order-service is large and loads a lot of the app
    const updateOrderStatus = deps.updateOrderStatus || require("./order-service").updateOrderStatus;

    for (const row of await findOrdersToServe(prisma)) {
      try {
        await updateOrderStatus(null, row.storeId, row.id, 'SERVED', true, {
          silent: true,
          reason: `Auto (timer): served ${Number(row.autoServeMinutes)} min after it was ready`
        });
        moved.push(row.id);
      } catch (err) {
        // 409 = someone changed it first (manual serve, cancel, recall): nothing to do
        if (err?.status !== 409 && err?.statusCode !== 409) {
          console.error(`[Auto-serve] could not mark order ${row.id} served:`, err.message);
        }
      }
    }
  } catch (err) {
    console.error('[Auto-serve] sweep failed:', err.message);
  } finally {
    sweeping = false;
  }
  return moved;
}

/** Dev machines share the live database: runs only on the production server (AUTO_SERVE_TIMER=on/off overrides). */
function startAutoServeSweeper() {
  if (sweepTimer) return;
  if (!require("../../lib/background-jobs").jobEnabled('AUTO_SERVE_TIMER')) {
    console.log('[Auto-serve] timer is off here (not the production server)');
    return;
  }
  sweepTimer = setInterval(() => { sweepAutoServe().catch(() => {}); }, SWEEP_EVERY_MS);
  sweepTimer.unref?.();
}

function stopAutoServeSweeper() {
  clearInterval(sweepTimer);
  sweepTimer = null;
}

module.exports = { BATCH_SIZE, MAX_AGE_HOURS, findOrdersToServe, sweepAutoServe, startAutoServeSweeper, stopAutoServeSweeper };
