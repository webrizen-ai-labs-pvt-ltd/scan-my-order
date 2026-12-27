import React, { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import api from '../../lib/api';
import { Receipt } from '../receipt';
import { printReceipt } from '../../lib/print-receipt';
import { sessionBillToReceipt } from '../../lib/session-receipt';
import { printStationTicket, printTableShift, wasPrinted, markPrinted, readPrintSettings } from '../../lib/kitchen-ticket';
import { loadPrintStations } from '../../lib/use-print-stations';

// Bills this device already printed by itself (so a reconnect or a second payment event doesn't reprint)
const billKey = (storeId) => `smo_bill_autoprinted_${storeId}`;
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;
function billPrinted(storeId, id) {
  try {
    const map = JSON.parse(localStorage.getItem(billKey(storeId)) || '{}');
    return Boolean(map[id]);
  } catch { return false; }
}
function markBill(storeId, id) {
  try {
    const now = Date.now();
    const map = Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(billKey(storeId)) || '{}')).filter(([, at]) => now - at < KEEP_MS));
    map[id] = now;
    localStorage.setItem(billKey(storeId), JSON.stringify(map));
  } catch { /* ignore */ }
}

/** Renders a <Receipt> off screen and prints it */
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
 * Counter auto-print, switched on per device under Settings → Printing:
 *  - posAutoKot: this station's kitchen ticket when any order reaches the kitchen;
 *  - posAutoBill: the guest's bill when a QR order is fully paid (not payments this cashier took).
 * A shifted table prints a "Table shifted" slip wherever its kitchen tickets were printed.
 */
export function usePosAutoPrint({ storeId, store, subscribe, userId }) {
  const storeRef = useRef(store);
  storeRef.current = store;

  useEffect(() => {
    if (!storeId) return undefined;

    const printKot = async (orderId) => {
      const settings = readPrintSettings(storeId);
      if (!settings.posAutoKot) return;
      // Let this POS's own "Save & Print" go first, so the ticket isn't printed twice
      await new Promise(r => setTimeout(r, 2500));
      if (wasPrinted(storeId, orderId)) return;
      const [kds, stations] = await Promise.all([api.get(`/stores/${storeId}/orders/kds`), loadPrintStations(storeId)]);
      const order = (kds.data.data || []).find(o => o.id === orderId);
      if (!order || wasPrinted(storeId, orderId)) return;
      markPrinted(storeId, orderId);
      printStationTicket(order, { stations, settings: readPrintSettings(storeId), storeName: storeRef.current?.name });
    };

    const printShift = async (move) => {
      const stations = await loadPrintStations(storeId);
      // A kitchen screen open on this same device goes first, so the slip isn't printed twice
      await new Promise(r => setTimeout(r, 2500));
      const settings = readPrintSettings(storeId);
      printTableShift(storeId, move, { auto: settings.posAutoKot, stations, settings, storeName: storeRef.current?.name });
    };

    const printBill = async (summary) => {
      if (!readPrintSettings(storeId).posAutoBill) return;
      if (!summary?.id || summary.isCancelled || summary.dueAmount > 0 || !(summary.paidAmount > 0)) return;
      const paid = (summary.payments || []).filter(p => p.status === 'PAID');
      // Payments this cashier took here: they print the bill themselves
      if (paid.length && paid.every(p => p.collectedBy?.id === userId)) return;
      if (billPrinted(storeId, summary.id)) return;
      markBill(storeId, summary.id);

      let doc;
      if (summary.kind === 'TABLE_SESSION') {
        const ref = { tableSessionId: summary.id };
        const [billRes, sumRes] = await Promise.all([
          api.get(`/stores/${storeId}/orders/sessions/${summary.id}`),
          api.get(`/stores/${storeId}/payments/summary`, { params: ref }),
        ]);
        doc = sessionBillToReceipt(billRes.data.data, sumRes.data.data.payments);
      } else {
        doc = (await api.get(`/stores/${storeId}/orders/${summary.id}`)).data.data;
        // Bills here are for guests who ordered from the QR menu
        if (doc?.origin && doc.origin !== 'QR_MENU') return;
      }
      if (doc && storeRef.current) printBillDoc(doc, storeRef.current);
    };

    return subscribe((msg) => {
      if (msg.type === 'ORDER_PROCESSING' && msg.data?.id) printKot(msg.data.id).catch(() => {});
      if (msg.type === 'TABLE_MOVED') printShift(msg.data).catch(() => {});
      if (msg.type === 'PAYMENT_UPDATED') printBill(msg.data).catch(() => {});
    });
  }, [storeId, subscribe, userId]);
}
