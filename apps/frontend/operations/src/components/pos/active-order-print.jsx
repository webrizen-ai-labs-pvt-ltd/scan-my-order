import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import api from '../../lib/api';
import { Receipt } from '../receipt';
import { printReceipt } from '../../lib/print-receipt';
import { sessionBillToReceipt } from '../../lib/session-receipt';
import { printStationTicket, markPrinted, readPrintSettings } from '../../lib/kitchen-ticket';
import { loadPrintStations } from '../../lib/use-print-stations';
import { markBillPrinted } from '../../lib/bill-printed';

/**
 * Reprints kitchen tickets (KOT) on this device's kitchen printers, each station getting its share,
 * marked REPRINT. Several batches of one table print as one ticket listing everything.
 * @param {object[]} orders active orders (items with menuItem + modifiers)
 * @returns {Promise<boolean>} whether anything was sent to a printer
 */
export async function reprintKot({ storeId, storeName, orders }) {
  const list = (orders || []).filter(Boolean);
  if (!list.length) return false;
  const stations = await loadPrintStations(storeId);
  const settings = readPrintSettings(storeId);
  const latest = list[list.length - 1];
  const ticket = list.length === 1 ? list[0] : {
    ...latest,
    // One ticket for the whole table: every batch's dishes
    complimentaryOfId: null,
    paidAt: list.every(o => o.paidAt) ? latest.paidAt : null,
    items: list.flatMap(o => o.items || []),
  };
  const sent = printStationTicket(ticket, { stations, settings, storeName, reprint: true });
  if (sent) markPrinted(storeId, list.map(o => o.id));
  return sent;
}

/** Renders a <Receipt> off screen and prints it on this device's bill printers */
function printBillDoc(doc, store) {
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:400px;';
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(<Receipt order={doc} storeData={store} />));
    printReceipt(host.firstElementChild);
  } finally {
    setTimeout(() => { root.unmount(); host.remove(); }, 0);
  }
}

/**
 * Prints the guest bill: the whole table bill for a table, else the one order.
 * A printed open table bill is recorded, so a new party at that table gets asked "same or new guests".
 * @param {{ storeId: string, store: object, group: object, tableBillOpen: boolean }} args
 */
export async function printGuestBill({ storeId, store, group, tableBillOpen }) {
  let doc;
  if (group.tableSessionId) {
    const ref = { tableSessionId: group.tableSessionId };
    const [billRes, sumRes] = await Promise.all([
      api.get(`/stores/${storeId}/orders/sessions/${group.tableSessionId}`),
      api.get(`/stores/${storeId}/payments/summary`, { params: ref }),
    ]);
    doc = sessionBillToReceipt(billRes.data.data, sumRes.data.data?.payments);
  } else {
    const orderId = group.orders[group.orders.length - 1]?.id;
    doc = (await api.get(`/stores/${storeId}/orders/${orderId}`)).data.data;
  }
  if (!doc) throw new Error('Bill not found');
  printBillDoc(doc, store);
  if (tableBillOpen && group.tableSessionId) await markBillPrinted(storeId, group.tableSessionId);
}
