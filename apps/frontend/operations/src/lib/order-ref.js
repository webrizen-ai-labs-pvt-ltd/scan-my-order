/**
 * How staff call an order out loud: its daily number "#27".
 * Orders from before numbering started keep their short code "#A3F9C2".
 * @param {{ id?: string, orderNo?: number|null }|null|undefined} order
 */
export function orderRef(order) {
  if (!order) return '';
  if (order.orderNo != null) return `#${order.orderNo}`;
  return order.id ? `#${String(order.id).slice(-6).toUpperCase()}` : '';
}

/**
 * The number with its business day, for history lists where several days mix: "21 Dec · #27".
 * Falls back to orderRef when the order has no day.
 */
export function orderRefWithDay(order) {
  if (!order?.orderDay || order.orderNo == null) return orderRef(order);
  const [y, m, d] = order.orderDay.split('-').map(Number);
  const day = new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  return `${day} · #${order.orderNo}`;
}
