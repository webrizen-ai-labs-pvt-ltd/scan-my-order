/**
 * Daily order numbers: #1, #2, ... per store per business day.
 * The business day is India time and starts at 4 AM, so orders after midnight keep the night's count.
 */

const DAY_STARTS_AT_HOUR = 4;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** "2026-12-22": the store's business day for a moment (India time, starting 4 AM) */
function businessDay(date = new Date()) {
  return new Date(date.getTime() + IST_OFFSET_MS - DAY_STARTS_AT_HOUR * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/**
 * The next number for this store today. One atomic statement, so two tills ordering at the same
 * moment can never get the same number. A failed order after this leaves a gap, never a duplicate.
 * @returns {Promise<{ orderNo: number, orderDay: string }>}
 */
async function nextOrderNumber(prisma, storeId, date = new Date()) {
  const day = businessDay(date);
  const rows = await prisma.$queryRaw`
    INSERT INTO "OrderCounter" ("storeId", "day", "last") VALUES (${storeId}, ${day}, 1)
    ON CONFLICT ("storeId", "day") DO UPDATE SET "last" = "OrderCounter"."last" + 1
    RETURNING "last"`;
  return { orderNo: Number(rows[0].last), orderDay: day };
}

/** How an order is called out: "#27", or the old short code for orders from before numbering */
function orderRef(order) {
  if (!order) return '';
  if (order.orderNo != null) return `#${order.orderNo}`;
  return order.id ? `#${String(order.id).slice(-6).toUpperCase()}` : '';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** For lists that span days: "#27 (21 Dec)"; old orders keep their short code */
function orderRefWithDay(order) {
  const ref = orderRef(order);
  if (!order?.orderDay || order.orderNo == null) return ref;
  const [, m, d] = order.orderDay.split('-').map(Number);
  return `${ref} (${d} ${MONTHS[m - 1]})`;
}

module.exports = { businessDay, nextOrderNumber, orderRef, orderRefWithDay, DAY_STARTS_AT_HOUR };
