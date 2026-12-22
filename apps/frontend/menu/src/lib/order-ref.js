/**
 * How an order is called out: its daily number "#27".
 * Orders from before numbering started keep their short code "#A3F9C2".
 * @param {{ id?: string, orderNo?: number|null }|null|undefined} order
 */
export function orderRef(order) {
  if (!order) return '';
  if (order.orderNo != null) return `#${order.orderNo}`;
  return order.id ? `#${String(order.id).slice(-6).toUpperCase()}` : '';
}

/** The code guests show at the counter or put in the UPI note: "SMO-27" (same as the server's) */
export function payCode(order) {
  return `SMO-${orderRef(order).slice(1)}`;
}
