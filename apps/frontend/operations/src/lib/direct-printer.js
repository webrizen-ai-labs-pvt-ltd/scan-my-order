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

/** Printable width inside the roll, in mm; matches PAPER in kitchen-ticket.js */
export const PAPER_BODY_MM = { 58: 48, 80: 72 };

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

const SAVED_KEY = 'smo_direct_printer';

export const bluetoothSupported = () => typeof navigator !== 'undefined' && Boolean(navigator.bluetooth);
export const serialSupported = () => typeof navigator !== 'undefined' && Boolean(navigator.serial);

/* ---------- connection state (one printer per device) ---------- */

let link = null; // { kind: 'BLUETOOTH'|'SERIAL', name, write(bytes) }
const listeners = new Set();
const emit = () => listeners.forEach(fn => { try { fn(status()); } catch { /* ignore */ } });

/** { connected, kind, name } */
export function status() {
  const saved = readSaved();
  return { connected: Boolean(link), kind: link?.kind || saved?.kind || null, name: link?.name || saved?.name || null };
}

export function onStatusChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function readSaved() {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY) || 'null'); } catch { return null; }
}
function save(info) {
  try { info ? localStorage.setItem(SAVED_KEY, JSON.stringify(info)) : localStorage.removeItem(SAVED_KEY); } catch { /* ignore */ }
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

async function openBluetooth(device) {
  const server = await device.gatt.connect();
  const ch = await findWritable(server);
  if (!ch) {
    device.gatt.disconnect();
    throw new Error("This Bluetooth device doesn't accept print data. Is it a receipt printer?");
  }
  const noResponse = ch.properties.writeWithoutResponse;
  device.addEventListener('gattserverdisconnected', () => { if (link?.device === device) { link = null; emit(); } }, { once: true });
  link = {
    kind: 'BLUETOOTH',
    name: device.name || 'Bluetooth printer',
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
  };
  save({ kind: 'BLUETOOTH', id: device.id, name: link.name });
  emit();
}

/** Asks the user to pick a Bluetooth printer (must run from a click) */
export async function connectBluetooth() {
  if (!bluetoothSupported()) throw new Error('This browser has no Bluetooth printing. Use Chrome on Android or Windows.');
  const device = await navigator.bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: BLE_SERVICES });
  await openBluetooth(device);
}

/* ---------- USB serial ---------- */

async function openSerial(port) {
  if (!port.readable) await port.open({ baudRate: 9600 });
  const info = port.getInfo?.() || {};
  link = {
    kind: 'SERIAL',
    name: 'USB printer',
    port,
    async write(bytes) {
      const writer = port.writable.getWriter();
      try { await writer.write(bytes); } finally { writer.releaseLock(); }
    },
  };
  save({ kind: 'SERIAL', vendor: info.usbVendorId, product: info.usbProductId, name: link.name });
  emit();
}

/** Asks the user to pick a USB serial printer (must run from a click) */
export async function connectSerial() {
  if (!serialSupported()) throw new Error('This browser has no USB printing. Use Chrome or Edge on a computer.');
  const port = await navigator.serial.requestPort();
  await openSerial(port);
}

/* ---------- reconnect after a reload, forget ---------- */

let reconnecting = null;

/** Reconnects to the printer this device used before, without asking, where the browser allows it */
export function reconnect() {
  if (link) return Promise.resolve(true);
  if (reconnecting) return reconnecting;
  const saved = readSaved();
  if (!saved) return Promise.resolve(false);
  reconnecting = (async () => {
    try {
      if (saved.kind === 'BLUETOOTH' && navigator.bluetooth?.getDevices) {
        const device = (await navigator.bluetooth.getDevices()).find(d => d.id === saved.id);
        if (!device) return false;
        await openBluetooth(device);
        return true;
      }
      if (saved.kind === 'SERIAL' && navigator.serial?.getPorts) {
        const ports = await navigator.serial.getPorts();
        const port = ports.find(p => {
          const i = p.getInfo?.() || {};
          return i.usbVendorId === saved.vendor && i.usbProductId === saved.product;
        }) || ports[0];
        if (!port) return false;
        await openSerial(port);
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      reconnecting = null;
    }
  })();
  return reconnecting;
}

export async function disconnect() {
  const current = link;
  link = null;
  save(null);
  try {
    if (current?.kind === 'BLUETOOTH') current.device.gatt.disconnect();
    if (current?.kind === 'SERIAL') await current.port.close();
  } catch { /* already gone */ }
  emit();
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

/* ---------- printing, one job at a time ---------- */

let chain = Promise.resolve();

/**
 * Prints an HTML document straight to the connected printer.
 * Rejects when no printer is connected or the print fails, so callers can fall back.
 */
export function printHtmlDirect(html, paper = 80) {
  const job = chain.then(async () => {
    if (!link && !(await reconnect())) throw new Error('No printer connected');
    const canvas = await renderHtmlToCanvas(html, paper);
    await link.write(canvasToEscPos(canvas));
  });
  chain = job.catch(() => {});
  return job;
}
