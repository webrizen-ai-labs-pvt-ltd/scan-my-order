/**
 * Direct printing to thermal (ESC/POS) printers without the browser's print dialog or a driver.
 *
 *  - Bluetooth: Chrome's Web Bluetooth (Android, Windows, Mac). Works with Bluetooth Low Energy
 *    receipt printers, which is most cheap 58/80 mm Bluetooth printers.
 *  - USB serial: Chrome's Web Serial, for USB printers that show up as a COM port.
 *
 * Every ticket is drawn as a black-and-white picture and sent as an ESC/POS raster image, so ₹,
 * Hindi dish names and the payment QR print exactly as they look on screen.
 */
import html2canvas from 'html2canvas';

/** Printable dots across the roll at 203 dpi */
export const PAPER_DOTS = { 58: 384, 80: 576 };

// Services cheap Bluetooth receipt printers expose (the write characteristic is found inside)
const BLE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '0000ffb0-0000-1000-8000-00805f9b34fb',
];

const SAVED_KEY = 'smo_printers';
const LEGACY_KEY = 'smo_direct_printer';

export const bluetoothSupported = () => typeof navigator !== 'undefined' && Boolean(navigator.bluetooth);
export const serialSupported = () => typeof navigator !== 'undefined' && Boolean(navigator.serial);

/* ---------- this device's printers ---------- */

/**
 * Every printer this device prints to, saved in this browser:
 * { id, kind: 'BLUETOOTH'|'SERIAL'|'SYSTEM', name, paper: 58|80,
 *   kot: boolean, stationId: string|null (null = every dish), bills: boolean,
 *   btId?, vendor?, product? }
 * SYSTEM is the computer's default printer, through the browser's print window.
 * When a job comes, every printer whose role matches prints it at the same time.
 */
const links = new Map(); // printer id -> { write(bytes), close() }
const listeners = new Set();
const emit = () => listeners.forEach(fn => { try { fn(listPrinters()); } catch { /* ignore */ } });

const newId = () => `p_${Math.random().toString(36).slice(2, 10)}`;

function readSaved() {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_KEY) || 'null');
    if (Array.isArray(list)) return list;
    // One printer saved by the earlier version: keep it, printing everything
    const legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || 'null');
    if (legacy?.kind) {
      const migrated = [{
        id: newId(), kind: legacy.kind, name: legacy.name || 'Printer', btId: legacy.id, vendor: legacy.vendor, product: legacy.product,
        paper: Number(localStorage.getItem('smo_device_paper')) === 58 ? 58 : 80, kot: true, stationId: null, bills: true,
      }];
      localStorage.setItem(SAVED_KEY, JSON.stringify(migrated));
      localStorage.removeItem(LEGACY_KEY);
      return migrated;
    }
  } catch { /* fall through */ }
  return [];
}
function writeSaved(list) {
  try { localStorage.setItem(SAVED_KEY, JSON.stringify(list)); } catch { /* ignore */ }
  emit();
}

/** This device's printers, each with `connected` (SYSTEM is always ready) */
export function listPrinters() {
  return readSaved().map(p => ({ ...p, connected: p.kind === 'SYSTEM' || links.has(p.id) }));
}

export function onPrintersChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Changes a printer's name, paper or what it prints */
export function updatePrinter(id, changes) {
  writeSaved(readSaved().map(p => (p.id === id ? { ...p, ...changes, id: p.id, kind: p.kind } : p)));
}

/** Forgets a printer (and disconnects it) */
export async function removePrinter(id) {
  const link = links.get(id);
  links.delete(id);
  writeSaved(readSaved().filter(p => p.id !== id));
  try { await link?.close(); } catch { /* already gone */ }
}

/** Adds the computer's default printer (print window) to the list, once */
export function addSystemPrinter(roles = {}) {
  const list = readSaved();
  const existing = list.find(p => p.kind === 'SYSTEM');
  if (existing) {
    updatePrinter(existing.id, roles);
    return existing.id;
  }
  const p = { id: newId(), kind: 'SYSTEM', name: 'This computer’s printer', paper: 80, kot: true, stationId: null, bills: true, ...roles };
  writeSaved([...list, p]);
  return p.id;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/* ---------- Bluetooth ---------- */

async function findWritable(server) {
  const services = await server.getPrimaryServices().catch(() => []);
  for (const service of services) {
    const chars = await service.getCharacteristics().catch(() => []);
    const c = chars.find(ch => ch.properties.writeWithoutResponse) || chars.find(ch => ch.properties.write);
    if (c) return c;
  }
  return null;
}

async function openBluetooth(printerId, device) {
  const server = await device.gatt.connect();
  const ch = await findWritable(server);
  if (!ch) {
    device.gatt.disconnect();
    throw new Error("This Bluetooth device doesn't accept print data. Is it a receipt printer?");
  }
  const noResponse = ch.properties.writeWithoutResponse;
  device.addEventListener('gattserverdisconnected', () => {
    if (links.get(printerId)?.device === device) { links.delete(printerId); emit(); }
  }, { once: true });
  links.set(printerId, {
    device,
    async write(bytes) {
      // Small chunks with short pauses: cheap printers have tiny buffers and drop data sent too fast
      const size = noResponse ? 100 : 180;
      for (let i = 0; i < bytes.length; i += size) {
        const part = bytes.subarray(i, i + size);
        if (noResponse) await ch.writeValueWithoutResponse(part); else await ch.writeValueWithResponse(part);
        if (noResponse && (i / size) % 20 === 19) await sleep(30);
      }
    },
    close: async () => device.gatt.disconnect(),
  });
  emit();
}

/**
 * Asks the user to pick a Bluetooth printer (must run from a click) and adds it to this device.
 * @param {string} [printerId] reconnect this saved printer instead of adding a new one
 * @returns {Promise<string>} the printer's id
 */
export async function connectBluetooth(printerId, roles = {}) {
  if (!bluetoothSupported()) throw new Error('This browser has no Bluetooth printing. Use Chrome on Android or Windows.');
  const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
  const list = readSaved();
  // The same printer picked again: reuse its entry and settings
  const existing = list.find(p => p.id === printerId) || list.find(p => p.kind === 'BLUETOOTH' && p.btId === device.id);
  const id = existing?.id || newId();
  await openBluetooth(id, device);
  if (existing) updatePrinter(id, { btId: device.id, name: device.name || existing.name, ...roles });
  else writeSaved([...readSaved(), { id, kind: 'BLUETOOTH', name: device.name || 'Bluetooth printer', btId: device.id, paper: 58, kot: true, stationId: null, bills: true, ...roles }]);
  return id;
}

/* ---------- USB serial ---------- */

async function openSerial(printerId, port) {
  if (!port.readable) await port.open({ baudRate: 9600 });
  links.set(printerId, {
    port,
    async write(bytes) {
      const writer = port.writable.getWriter();
      try { await writer.write(bytes); } finally { writer.releaseLock(); }
    },
    close: async () => port.close(),
  });
  emit();
}

/** Asks the user to pick a USB serial printer (must run from a click) and adds it to this device */
export async function connectSerial(printerId, roles = {}) {
  if (!serialSupported()) throw new Error('This browser has no USB printing. Use Chrome or Edge on a computer.');
  const port = await navigator.serial.requestPort();
  const info = port.getInfo?.() || {};
  const list = readSaved();
  const existing = list.find(p => p.id === printerId)
    || list.find(p => p.kind === 'SERIAL' && p.vendor === info.usbVendorId && p.product === info.usbProductId && !links.has(p.id));
  const id = existing?.id || newId();
  await openSerial(id, port);
  if (existing) updatePrinter(id, { vendor: info.usbVendorId, product: info.usbProductId, ...roles });
  else writeSaved([...readSaved(), { id, kind: 'SERIAL', name: `USB printer${list.some(p => p.kind === 'SERIAL') ? ` ${list.filter(p => p.kind === 'SERIAL').length + 1}` : ''}`, vendor: info.usbVendorId, product: info.usbProductId, paper: 80, kot: true, stationId: null, bills: true, ...roles }]);
  return id;
}

/** Asks again for a saved printer that lost its connection (must run from a click) */
export function reconnectWithPicker(printer) {
  return printer.kind === 'SERIAL' ? connectSerial(printer.id) : connectBluetooth(printer.id);
}

/* ---------- reconnect after a reload, without asking ---------- */

const reconnecting = new Map();

/** Reconnects one saved printer where the browser allows it without a picker */
function reconnectOne(p) {
  if (p.kind === 'SYSTEM' || links.has(p.id)) return Promise.resolve(true);
  if (reconnecting.has(p.id)) return reconnecting.get(p.id);
  const job = (async () => {
    try {
      if (p.kind === 'BLUETOOTH' && navigator.bluetooth?.getDevices) {
        const device = (await navigator.bluetooth.getDevices()).find(d => d.id === p.btId);
        if (!device) return false;
        await openBluetooth(p.id, device);
        return true;
      }
      if (p.kind === 'SERIAL' && navigator.serial?.getPorts) {
        const taken = new Set([...links.values()].map(l => l.port).filter(Boolean));
        const ports = (await navigator.serial.getPorts()).filter(x => !taken.has(x));
        const port = ports.find(x => {
          const i = x.getInfo?.() || {};
          return i.usbVendorId === p.vendor && i.usbProductId === p.product;
        }) || ports[0];
        if (!port) return false;
        await openSerial(p.id, port);
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      reconnecting.delete(p.id);
    }
  })();
  reconnecting.set(p.id, job);
  return job;
}

/** Reconnects every saved printer it can; resolves to the printers still not connected */
export async function reconnectAll() {
  await Promise.all(readSaved().map(reconnectOne));
  return listPrinters().filter(p => !p.connected);
}

/* ---------- drawing a ticket ---------- */

/** Draws a full HTML document at the roll's printable width; returns a canvas exactly `dots` wide */
export async function renderHtmlToCanvas(html, paper = 80) {
  const dots = PAPER_DOTS[paper] || PAPER_DOTS[80];
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  // Off screen but laid out: a hidden or 0-size frame would draw blank
  frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:400px;height:2000px;border:0;background:#fff;';
  document.body.appendChild(frame);
  try {
    const doc = frame.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    const images = Array.from(doc.images || []);
    await Promise.race([
      Promise.all(images.map(img => (img.complete ? null : new Promise(r => { img.onload = r; img.onerror = r; })))),
      sleep(4000),
    ]);
    if (doc.fonts?.ready) await doc.fonts.ready;
    await sleep(50);
    const body = doc.body;
    const scale = dots / body.getBoundingClientRect().width;
    const canvas = await html2canvas(body, { backgroundColor: '#ffffff', scale, useCORS: true, logging: false, windowWidth: 400 });
    // Force the exact roll width, and cut the blank paper under the last printed line
    const height = Math.round(canvas.height * (dots / canvas.width));
    const full = document.createElement('canvas');
    full.width = dots;
    full.height = height;
    const fctx = full.getContext('2d');
    fctx.fillStyle = '#fff';
    fctx.fillRect(0, 0, dots, height);
    fctx.drawImage(canvas, 0, 0, dots, height);
    const px = fctx.getImageData(0, 0, dots, height).data;
    let last = 0;
    for (let y = height - 1; y >= 0 && !last; y--) {
      for (let x = 0; x < dots; x++) {
        const i = (y * dots + x) * 4;
        if (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2] < 160) { last = y; break; }
      }
    }
    const out = document.createElement('canvas');
    out.width = dots;
    out.height = Math.min(height, last + 24);
    out.getContext('2d').drawImage(full, 0, 0);
    return out;
  } finally {
    frame.remove();
  }
}

/** ESC/POS bytes for a canvas: init, raster image in bands, feed and cut */
export function canvasToEscPos(canvas) {
  const { width, height } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const bytesPerRow = Math.ceil(width / 8);
  const BAND = 128; // rows per GS v 0 command: some printers can't take one huge image
  const parts = [Uint8Array.of(0x1b, 0x40)]; // ESC @ initialise

  for (let y0 = 0; y0 < height; y0 += BAND) {
    const rows = Math.min(BAND, height - y0);
    const band = new Uint8Array(8 + bytesPerRow * rows);
    band.set([0x1d, 0x76, 0x30, 0x00, bytesPerRow & 0xff, bytesPerRow >> 8, rows & 0xff, rows >> 8]);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < width; x++) {
        const i = ((y0 + y) * width + x) * 4;
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (data[i + 3] > 0 && lum < 160) band[8 + y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
    parts.push(band);
  }
  parts.push(Uint8Array.of(0x1b, 0x64, 0x04)); // feed 4 lines past the cutter
  parts.push(Uint8Array.of(0x1d, 0x56, 0x42, 0x00)); // partial cut (printers without a cutter ignore it)

  const total = parts.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/* ---------- printing: each printer has its own queue, so printers work at the same time ---------- */

const chains = new Map(); // printer id -> Promise

/**
 * Prints an HTML document on one connected printer (not SYSTEM).
 * Rejects when it can't connect or the print fails, so callers can fall back.
 */
export function printHtmlTo(printerId, html, paper = 80) {
  const prev = chains.get(printerId) || Promise.resolve();
  const job = prev.then(async () => {
    const p = readSaved().find(x => x.id === printerId);
    if (!p) throw new Error('Printer removed');
    if (!links.has(printerId) && !(await reconnectOne(p))) throw new Error('Not connected');
    const canvas = await renderHtmlToCanvas(html, paper);
    await links.get(printerId).write(canvasToEscPos(canvas));
  });
  chains.set(printerId, job.catch(() => {}));
  return job;
}
