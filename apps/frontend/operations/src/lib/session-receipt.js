const CHANNEL_LABELS = { CASH: 'Cash', CARD: 'Card', UPI_OFFLINE: 'UPI', RAZORPAY: 'Online (UPI/Card)' };

/** Printed name of a payment channel */
export function paymentChannelLabel(channel, duesAccountName) {
  if (channel === 'DUES') return `Dues (${duesAccountName || 'account'})`;
  return CHANNEL_LABELS[channel] || 'Online (UPI/Card)';
}

/**
 * "Paid by" lines for a receipt: one per payment row, else from the order's settled split
 * (an order paid through its table bill has no rows of its own; `tableBillPayment` names the channels).
 * @returns {Array<{ key: string, label: string, amount: number, cashTendered?: number, changeDue?: number }>}
 */
export function receiptPaymentLines(order) {
  if (order.payments?.length > 0) {
    return order.payments.map(p => ({
      key: p.id,
      label: paymentChannelLabel(p.channel, p.duesAccount?.name),
      amount: p.amount || 0,
      cashTendered: p.channel === 'CASH' ? p.cashTendered : undefined,
      changeDue: p.channel === 'CASH' ? p.changeDue : undefined,
    }));
  }
  const method = order.paymentMethod;
  if (!method) return [];
  const via = order.tableBillPayment || {};
  const online = [...new Set((via.channels || []).filter(c => c !== 'CASH' && c !== 'DUES').map(c => paymentChannelLabel(c)))];
  const onlineLabel = online.length > 0 ? online.join(' / ') : 'Online (UPI/Card)';
  const duesLabel = paymentChannelLabel('DUES', (via.duesAccounts || []).join(', '));
  const total = order.totalAmount || 0;
  if (method === 'CASH') return [{ key: 'cash', label: 'Cash', amount: order.cashAmount || total }];
  if (method === 'ONLINE') return [{ key: 'online', label: onlineLabel, amount: order.onlineAmount || total }];
  if (method === 'DUES') return [{ key: 'dues', label: duesLabel, amount: order.duesAmount || total }];
  // SPLIT
  return [
    { key: 'cash', label: 'Cash', amount: order.cashAmount || 0 },
    { key: 'online', label: onlineLabel, amount: order.onlineAmount || 0 },
    { key: 'dues', label: duesLabel, amount: order.duesAmount || 0 },
  ].filter(l => l.amount > 0);
}

/**
 * Shapes a table-session bill (GET /orders/sessions/:id) like an order so <Receipt> can print it.
 * @param {object} bill
 * @param {Array} [payments] Payment rows from the payment summary (may be newer than the bill)
 */
export function sessionBillToReceipt(bill, payments) {
  // The bill lists every PAID payment (its own and any made on its orders); the summary may hold one paid since
  const paid = new Map();
  for (const p of [...(bill.payments || []), ...(payments || [])]) {
    if (p && p.status === 'PAID' && !paid.has(p.id)) paid.set(p.id, p);
  }
  return {
    id: bill.session.id,
    createdAt: bill.session.createdAt,
    type: 'DINE_IN',
    status: bill.session.status,
    paidAt: bill.session.status === 'SETTLED' ? new Date().toISOString() : null,
    table: { tableNumber: bill.session.tableNumber, area: bill.session.tableArea ?? null },
    subTotal: bill.subTotal,
    discountAmount: bill.discountAmount,
    walletDiscount: 0,
    taxAmount: bill.taxAmount,
    totalAmount: bill.totalAmount,
    payments: [...paid.values()],
    // Used only when no payment rows came back
    paymentMethod: bill.session.paymentMethod || null,
    cashAmount: bill.session.cashAmount || 0,
    onlineAmount: bill.session.onlineAmount || 0,
    duesAmount: bill.session.duesAmount || 0,
    invoice: bill.invoice || null,
    reviewUrl: bill.reviewUrl || null,
    items: bill.aggregatedItems.map(i => ({
      quantity: i.quantity,
      priceAtOrder: i.price,
      customName: i.name,
      complimentary: Boolean(i.complimentary),
      modifiers: (i.modifiers || []).map(m => ({ id: m, modifierOption: { name: m } })),
    })),
  };
}
