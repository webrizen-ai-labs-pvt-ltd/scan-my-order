/**
 * Pure helpers for the Active orders screen: grouping orders into table bills, a stable sort
 * (tables by floor and number, then counter orders oldest first) and per-card summaries.
 * No React and no API here, so it can be tested with plain node.
 */
import { groupTablesByArea, tableLabel } from '../../lib/tables.js';
import { orderRef } from '../../lib/order-ref.js';

const time = (d) => (d ? new Date(d).getTime() : 0);

/** How an order is called out: "#27" (daily number), or the old short code for older orders */
export function orderRefLabel(order) {
  return orderRef(order);
}

/**
 * Orders grouped into one entry per table bill (tableSessionId), or per order when it has none.
 * Batches inside a group run oldest first, so "Batch 1" is the first thing the table ordered.
 */
export function groupActiveOrders(orders = []) {
  const map = new Map();
  for (const o of orders) {
    const key = o.tableSessionId || `ord_${o.id}`;
    if (!map.has(key)) map.set(key, { key, tableSessionId: o.tableSessionId || null, tableSession: o.tableSession || null, table: o.table || null, orders: [] });
    map.get(key).orders.push(o);
  }
  const groups = [...map.values()];
  for (const g of groups) {
    g.orders.sort((a, b) => time(a.createdAt) - time(b.createdAt) || String(a.id).localeCompare(String(b.id)));
    g.firstAt = g.orders[0]?.createdAt || null;
  }
  return groups;
}

/** Whether a search term finds this group (any of its orders) */
export function groupMatches(group, rawTerm) {
  const term = String(rawTerm || '').trim().toLowerCase();
  if (!term) return true;
  const bare = term.replace('#', '');
  return group.orders.some(o => String(o.table?.tableNumber ?? '').includes(term)
    || (o.table && tableLabel(o.table).toLowerCase().includes(term))
    || String(o.pickupNumber ?? '') === bare
    || (o.orderNo != null && String(o.orderNo) === bare)
    || String(o.customerPhone ?? '').includes(term)
    || String(o.customerName ?? '').toLowerCase().includes(term)
    || String(o.tableSession?.pin ?? '').includes(term)
    || String(o.id).toLowerCase().includes(bare));
}

/** Fully paid: nothing to collect, nothing to approve, no refund owed */
export const isSettledGroup = (g) => g.orders.every(o => o.paidAt && o.status !== 'PENDING_VERIFICATION' && !(o.refundDue > 0));

/**
 * Cards in a fixed order that new orders never reshuffle:
 *  1. dine-in tables, by area in floor order (as groupTablesByArea), then table number;
 *  2. takeaway / counter / pickup orders, oldest first.
 * @param {object[]} groups from groupActiveOrders
 * @param {object[]} [tables] every table of the store (gives the floor order of areas)
 * @returns {{ key: string, title: string, groups: object[] }[]} sections, empty ones left out
 */
export function arrangeActiveGroups(groups = [], tables = []) {
  const live = new Map(tables.map(t => [t.id, t]));
  const tableOf = (g) => (g.table ? { ...g.table, ...(live.get(g.table.id) || {}) } : null);

  // Floor order of areas, from every table (not just the busy ones) so it never shifts
  const rank = new Map();
  const floor = groupTablesByArea(tables);
  floor.forEach((s, i) => { if (s.area && s.area !== 'Other') rank.set(s.area, i); });
  const usesAreas = rank.size > 0 || groups.some(g => tableOf(g)?.area);
  const UNKNOWN = 1000; // an area not on the floor plan (tables not loaded yet)
  const NO_AREA = 2000;
  const areaRank = (area) => (!area ? NO_AREA : rank.has(area) ? rank.get(area) : UNKNOWN);

  const dineIn = [];
  const counter = [];
  for (const g of groups) (tableOf(g) ? dineIn : counter).push(g);

  dineIn.sort((a, b) => {
    const ta = tableOf(a);
    const tb = tableOf(b);
    return areaRank(ta.area) - areaRank(tb.area)
      || String(ta.area || '').localeCompare(String(tb.area || ''))
      || Number(ta.tableNumber) - Number(tb.tableNumber)
      || time(a.firstAt) - time(b.firstAt)
      || a.key.localeCompare(b.key);
  });
  counter.sort((a, b) => time(a.firstAt) - time(b.firstAt)
    || (a.orders[0]?.pickupNumber ?? 0) - (b.orders[0]?.pickupNumber ?? 0)
    || a.key.localeCompare(b.key));

  const sections = [];
  if (usesAreas) {
    for (const g of dineIn) {
      const area = tableOf(g).area || 'Other';
      const last = sections[sections.length - 1];
      if (last && last.title === area) last.groups.push(g);
      else sections.push({ key: `area_${area}`, title: area, groups: [g] });
    }
  } else if (dineIn.length) {
    sections.push({ key: 'tables', title: 'Tables', groups: dineIn });
  }
  if (counter.length) sections.push({ key: 'counter', title: 'Takeaway & counter', groups: counter });
  return sections;
}

/** What a card and the panel show about a group (money, statuses, links) */
export function summarizeGroup(group) {
  const unpaid = group.orders.filter(o => !o.paidAt);
  const dueTotal = unpaid.reduce((s, o) => s + (o.totalAmount || 0), 0);
  const billTotal = group.orders.reduce((s, o) => s + (o.totalAmount || 0), 0);
  const counts = {};
  for (const o of group.orders) counts[o.status] = (counts[o.status] || 0) + 1;
  const tableBillOpen = Boolean(group.tableSessionId) && group.tableSession?.status !== 'SETTLED' && group.tableSession?.status !== 'CANCELLED';
  const first = group.orders[0];
  return {
    dueTotal,
    billTotal,
    paidTotal: billTotal - dueTotal,
    subTotal: group.orders.reduce((s, o) => s + (o.subTotal || 0), 0),
    discount: group.orders.reduce((s, o) => s + (o.discountAmount || 0) + (o.walletDiscount || 0), 0),
    tax: group.orders.reduce((s, o) => s + (o.taxAmount || 0), 0),
    refundDue: group.orders.reduce((s, o) => s + (o.refundDue > 0 ? o.refundDue : 0), 0),
    counts,
    pendingApproval: counts.PENDING_VERIFICATION || 0,
    settled: isSettledGroup(group),
    tableBillOpen,
    billPrintedAt: group.tableSession?.billPrintedAt || null,
    // A bill that was already closed can't take payments: collect on the order itself
    collectHref: tableBillOpen
      ? `/dashboard/pos/checkout/table/${group.tableSessionId}`
      : `/dashboard/pos/checkout/order/${first?.id}`,
    phoneOrder: group.orders.find(o => o.customerPhone) || null,
    // Orders the kitchen has (a KOT reprint makes sense for these)
    kitchenOrders: group.orders.filter(o => ['PROCESSING', 'READY', 'SERVED'].includes(o.status)),
  };
}

/** "Now", "12m", "1h 05m" since a moment */
export function elapsedLabel(since, now = Date.now()) {
  if (!since) return '';
  const mins = Math.max(0, Math.floor((now - time(since)) / 60000));
  if (mins < 1) return 'Now';
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h ${String(mins % 60).padStart(2, '0')}m`;
}
