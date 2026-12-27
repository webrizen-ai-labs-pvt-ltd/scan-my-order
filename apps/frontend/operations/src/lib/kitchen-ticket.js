/**
 * Kitchen order tickets (KOT) for thermal printers.
 *
 * Printing goes through the browser: a hidden frame holding the ticket calls print(). In normal
 * Chrome that shows the print dialog; started with --kiosk-printing it prints straight to the
 * default printer with no dialog, which is how the kitchen PC prints automatically.
 */

import { printForRole, setDevicePaper, devicePaper } from './printing';
import { listPrinters } from './direct-printer';
import { orderRef } from './order-ref';

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TYPE_LABEL = { DINE_IN: 'Dine-in', TAKEAWAY: 'Takeaway', DELIVERY: 'Delivery' };
const SOURCE_LABEL = { POS: 'Counter', QR_MENU: 'QR menu' };

/** Paper widths and the printable area inside them */
export const PAPER = {
  80: { page: '80mm', body: '72mm', title: '30px', item: '17px', text: '13px' },
  58: { page: '58mm', body: '50mm', title: '24px', item: '15px', text: '12px' },
};

function timeLabel(date) {
  return new Date(date).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' });
}

/** "TABLE TERRACE 4" for a table in an area, "TABLE 4" otherwise */
const tableName = (t) => `TABLE ${t.area ? `${t.area} ` : ''}${t.tableNumber}`.toUpperCase();

/** The dish lines of a ticket */
function itemRows(items) {
  return items.map(i => {
    const name = i.customName || i.menuItem?.name || 'Item';
    // Black-and-white paper: say it in words
    const mark = i.menuItem?.dietary === 'NON_VEG' ? '(NV)' : i.menuItem?.dietary === 'EGG' ? '(EGG)' : '';
    const mods = (i.modifiers || []).map(m => m.modifierOption?.name).filter(Boolean);
    const ingredients = (i.customIngredients || []).map(g => `${g.name} ${g.quantity}${g.unit || ''}`);
    return `
      <div class="item">
        <div class="line"><span class="qty">${esc(i.quantity)}×</span><span class="name">${esc(name)}${mark ? ` <span class="mark">${mark}</span>` : ''}</span></div>
        ${mods.map(m => `<div class="sub">+ ${esc(m)}</div>`).join('')}
        ${ingredients.length ? `<div class="sub">Recipe: ${esc(ingredients.join(', '))}</div>` : ''}
        ${i.kitchenNotes ? `<div class="note">NOTE: ${esc(i.kitchenNotes)}</div>` : ''}
      </div>`;
  }).join('');
}

/** A whole printable page around a ticket's contents */
function ticketPage(title, p, body) {
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
  @page { size: ${p.page} auto; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body { width: ${p.body}; margin: 0 auto; padding: 3mm 0 6mm; font-family: 'Courier New', ui-monospace, monospace; color: #000; font-size: ${p.text}; line-height: 1.25; }
  .center { text-align: center; }
  .banner { border: 2px solid #000; text-align: center; font-weight: 700; padding: 1mm 0; margin-bottom: 2mm; letter-spacing: 1px; }
  .kicker { font-size: ${p.text}; font-weight: 700; letter-spacing: 2px; }
  .where { font-size: ${p.title}; font-weight: 800; line-height: 1.1; margin: 1mm 0; }
  .orderno { font-size: ${p.title}; font-weight: 800; line-height: 1.1; margin: 1mm 0; border: 2px solid #000; padding: 0.5mm 0; }
  .meta { display: flex; justify-content: space-between; gap: 2mm; }
  .rule { border-top: 1px dashed #000; margin: 2mm 0; }
  .rule.solid { border-top: 2px solid #000; }
  .item { margin: 0 0 2.5mm; break-inside: avoid; }
  .line { display: flex; gap: 2mm; font-size: ${p.item}; font-weight: 800; }
  .qty { min-width: 8mm; }
  .name { flex: 1; word-break: break-word; }
  .mark { font-size: ${p.text}; }
  .sub { padding-left: 10mm; }
  .note { margin: 1mm 0 0 10mm; font-weight: 800; }
  .foot { display: flex; justify-content: space-between; font-weight: 700; }
  .move { border: 2px solid #000; text-align: center; padding: 1mm 0; margin-top: 2mm; }
  .old { font-size: ${p.item}; font-weight: 800; }
</style></head>
<body>
${body}
</body></html>`;
}

/**
 * Full HTML document for one ticket.
 * @param {object} order KDS order (items, table, type, origin, staff, createdAt)
 * @param {{ storeName?: string, paper?: 58|80, reprint?: boolean, test?: boolean, stationName?: string }} opts
 */
export function kitchenTicketHtml(order, { storeName = '', paper = 80, reprint = false, test = false, stationName = '' } = {}) {
  const p = PAPER[paper] || PAPER[80];
  const where = order.table
    ? tableName(order.table)
    : order.pickupNumber != null ? `PICKUP #${order.pickupNumber}` : (TYPE_LABEL[order.type] || 'Order').toUpperCase();
  // Packaged items (water, cans, dips) need no cooking, so they stay off the kitchen ticket
  const items = (order.items || []).filter(i => i.status !== 'REJECTED' && !i.menuItem?.isPackaged);
  const count = items.reduce((s, i) => s + i.quantity, 0);
  // "#27": the daily number staff call out (old orders: their short code)
  const ref = orderRef(order);

  const rows = itemRows(items);

  return ticketPage(`KOT ${ref}`, p, `  ${test ? '<div class="banner">TEST PRINT</div>' : reprint ? '<div class="banner">REPRINT</div>' : ''}
  ${order.complimentaryOfId ? `<div class="banner">COMPLIMENTARY${order.complimentaryReason ? `<br>${esc(order.complimentaryReason)}` : ''}</div>` : ''}
  <div class="center">
    <div class="kicker">${stationName ? esc(stationName.toUpperCase()) : 'KITCHEN ORDER'}</div>
    <div class="where">${esc(where)}</div>
    <div class="orderno">ORDER ${esc(ref)}</div>
    ${storeName ? `<div>${esc(storeName)}</div>` : ''}
  </div>
  <div class="rule solid"></div>
  <div class="meta"><span>${esc(TYPE_LABEL[order.type] || order.type || '')}</span><span>${esc(SOURCE_LABEL[order.origin] || '')}</span></div>
  <div class="meta"><span>${esc(timeLabel(order.createdAt))}</span><span>${order.staff?.name ? esc(order.staff.name) : ''}</span></div>
  <div class="rule"></div>
  ${rows || '<div class="center">No items</div>'}
  <div class="rule solid"></div>
  <div class="foot"><span>${count} item${count === 1 ? '' : 's'}</span><span>${order.paidAt ? 'PAID' : ''}</span></div>`);
}

/**
 * The "Table shifted" slip: tells the kitchen where food it already has a ticket for must go now.
 * @param {{ from: object, to: object, movedAt: string, orders: object[] }} move from the TABLE_MOVED event
 */
export function tableShiftHtml(move, { storeName = '', paper = 80, stationName = '' } = {}) {
  const p = PAPER[paper] || PAPER[80];
  const refs = move.orders.map(orderRef).join(', ');
  return ticketPage('Table shifted', p, `
  <div class="banner">TABLE SHIFTED</div>
  <div class="center">
    ${stationName ? `<div class="kicker">${esc(stationName.toUpperCase())}</div>` : ''}
    <div class="old">WAS ${esc(tableName(move.from))}</div>
    <div class="kicker">NOW AT</div>
    <div class="where">${esc(tableName(move.to))}</div>
    <div class="line center" style="display:block">ORDER ${esc(refs)}</div>
    ${storeName ? `<div>${esc(storeName)}</div>` : ''}
    <div>${esc(timeLabel(move.movedAt))}</div>
  </div>
  <div class="rule solid"></div>
  ${itemRows(move.orders.flatMap(o => o.items))}
  <div class="move"><b>DO NOT COOK AGAIN</b><br>Only the table changed.</div>`);
}

/* ---------- printing ---------- */

/** Prints one ticket on this device's printer (direct printer if connected, else the browser) */
/** Prints the whole ticket on every kitchen-ticket printer of this device (test prints, reprints) */
export function printKitchenTicket(order, opts = {}) {
  printForRole('kot', (p) => kitchenTicketHtml(order, { ...opts, paper: p?.paper || opts.paper || devicePaper() }));
}

/* ---------- print stations ---------- */

/**
 * The browser can only print to this device's default printer, so each device picks a print
 * station (Hot kitchen, Bar...) and prints only that station's share of every order.
 * A station's categoryIds: null = every dish, [] = no kitchen tickets (e.g. a billing counter).
 */
export function findStation(stations, stationId) {
  if (!stationId) return null;
  return (Array.isArray(stations) ? stations : []).find(s => s.id === stationId) || null;
}

/** The part of an order this station prints, or null when none of its dishes are on it */
export function ticketForStation(order, station) {
  const cooked = (order.items || []).filter(i => i.status !== 'REJECTED' && !i.menuItem?.isPackaged);
  if (!station || station.categoryIds == null) return cooked.length ? order : null;
  if (station.categoryIds.length === 0) return null; // a bills-only station prints no kitchen tickets
  const mine = new Set(station.categoryIds);
  // An item without a known category still prints: a doubled ticket beats a missed dish
  const items = cooked.filter(i => !i.menuItem?.categoryId || mine.has(i.menuItem.categoryId));
  return items.length ? { ...order, items } : null;
}

/**
 * Prints this device's share of an order (all of it when no station is picked).
 * @returns {boolean} whether a ticket was sent to the printer
 */
export function printStationTicket(order, { stations, settings, storeName, reprint = false }) {
  // Each kitchen-ticket printer on this device prints its own station's share, at the same time.
  // With no printers added, the device's station decides and the print window prints it.
  const sent = printForRole('kot', (p) => {
    const station = findStation(stations, p ? p.stationId : settings?.stationId);
    const ticket = ticketForStation(order, station);
    return ticket
      ? kitchenTicketHtml(ticket, { storeName, paper: p?.paper || settings?.paper || 80, reprint, stationName: station?.name })
      : null;
  });
  return sent > 0;
}

/**
 * Prints the "Table shifted" slip where the old tickets came out: on devices that print kitchen
 * tickets by themselves (`auto`), and otherwise for the orders this device printed (Save & Print).
 * Each printer gets only its own station's dishes; one slip per shift on a device.
 */
export function printTableShift(storeId, move, { auto, stations, settings, storeName }) {
  if (!move?.id || !move.orders?.length || wasPrinted(storeId, move.id)) return false;
  const reprint = auto ? move.orders : move.orders.filter(o => wasPrinted(storeId, o.id));
  if (!reprint.length) return false;
  markPrinted(storeId, move.id);
  const sent = printForRole('kot', (p) => {
    const station = findStation(stations, p ? p.stationId : settings?.stationId);
    const orders = reprint.map(o => ticketForStation(o, station)).filter(Boolean);
    return orders.length
      ? tableShiftHtml({ ...move, orders }, { storeName, paper: p?.paper || settings?.paper || 80, stationName: station?.name })
      : null;
  });
  return sent > 0;
}

/** Whether any printer on this device would print part of this order (for "not printed yet" counts) */
export function printsHere(order, { stations, settings }) {
  const printers = listPrinters().filter(p => p.kot);
  if (!printers.length) return Boolean(ticketForStation(order, findStation(stations, settings?.stationId)));
  return printers.some(p => ticketForStation(order, findStation(stations, p.stationId)));
}

/* ---------- what this device has already printed ---------- */

const printedKey = (storeId) => `smo_kot_printed_${storeId}`;
const KEEP_MS = 3 * 24 * 60 * 60 * 1000;

function readPrinted(storeId) {
  try {
    const map = JSON.parse(localStorage.getItem(printedKey(storeId)) || '{}');
    const now = Date.now();
    // Forget tickets older than a few days so this never grows without bound
    return Object.fromEntries(Object.entries(map).filter(([, at]) => now - at < KEEP_MS));
  } catch {
    return {};
  }
}

export function wasPrinted(storeId, orderId) {
  return Boolean(readPrinted(storeId)[orderId]);
}

export function markPrinted(storeId, orderIds) {
  const map = readPrinted(storeId);
  for (const id of [].concat(orderIds)) map[id] = Date.now();
  try { localStorage.setItem(printedKey(storeId), JSON.stringify(map)); } catch { /* storage full or blocked */ }
}

/* ---------- per-device settings ---------- */

const settingsKey = (storeId) => `smo_kot_settings_${storeId}`;

export function readPrintSettings(storeId) {
  try {
    return { autoPrint: false, paper: 80, stationId: null, ...JSON.parse(localStorage.getItem(settingsKey(storeId)) || '{}') };
  } catch {
    return { autoPrint: false, paper: 80, stationId: null };
  }
}

export function savePrintSettings(storeId, settings) {
  try { localStorage.setItem(settingsKey(storeId), JSON.stringify(settings)); } catch { /* ignore */ }
  // Bills printed on this device use the same roll
  if (settings?.paper) setDevicePaper(settings.paper);
}

/** A sample order for "Test print" */
export function sampleOrder() {
  return {
    id: 'TEST0000TEST',
    type: 'DINE_IN',
    origin: 'POS',
    table: { tableNumber: 7 },
    staff: { name: 'Test' },
    createdAt: new Date().toISOString(),
    items: [
      { quantity: 2, menuItem: { name: 'Paneer Tikka', dietary: 'VEG' }, modifiers: [{ modifierOption: { name: 'Extra mint chutney' } }] },
      { quantity: 1, menuItem: { name: 'Chicken Biryani', dietary: 'NON_VEG' }, modifiers: [], kitchenNotes: 'Less spicy, no onion' },
      { quantity: 3, menuItem: { name: 'Butter Naan', dietary: 'VEG' }, modifiers: [] },
    ],
  };
}
