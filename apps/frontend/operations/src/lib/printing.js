/**
 * One way out for every printed page (kitchen tickets and bills):
 *  - a printer connected on this device (Bluetooth / USB) prints directly, no dialog;
 *  - otherwise the browser prints to the device's default printer (silently with --kiosk-printing).
 * If a direct print fails, it falls back to the browser and tells the screen why.
 */
import { printHtmlDirect, status as directStatus } from './direct-printer';

const PAPER_KEY = 'smo_device_paper';

/** Paper width (mm) of this device's printer; KDS/Settings save it, bills read it */
export function devicePaper() {
  const v = Number(localStorage.getItem(PAPER_KEY));
  return v === 58 ? 58 : 80;
}
export function setDevicePaper(paper) {
  try { localStorage.setItem(PAPER_KEY, String(paper === 58 ? 58 : 80)); } catch { /* ignore */ }
}

/** Lets screens show a message when printing fails */
function reportError(message) {
  window.dispatchEvent(new CustomEvent('smo-print-error', { detail: { message } }));
}

/* ---------- browser printing, one page at a time ---------- */

const queue = [];
let busy = false;

function browserPrintNow(html) {
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    // Off screen but full size: hidden or 0-size frames print blank in some browsers
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:400px;height:600px;border:0;';
    document.body.appendChild(frame);
    const win = frame.contentWindow;
    const doc = win.document;
    doc.open();
    doc.write(html);
    doc.close();

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      // Leave the frame a moment: on tablets print() returns before the page is sent
      setTimeout(() => { frame.remove(); resolve(); }, 1500);
    };
    win.addEventListener('afterprint', finish);

    const images = Array.from(doc.images || []);
    Promise.race([
      Promise.all(images.map(img => (img.complete ? null : new Promise(r => { img.onload = r; img.onerror = r; })))),
      new Promise(r => setTimeout(r, 4000)),
    ]).then(() => setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch {
        reportError('This browser could not open printing.');
      }
      // Desktop Chrome blocks in print() and fires afterprint; give everything else time
      setTimeout(finish, 60000);
    }, 250));
  });
}

async function drain() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const html = queue.shift();
    try { await browserPrintNow(html); } catch { /* one bad page must not stop the rest */ }
  }
  busy = false;
}

/** Always the browser's print dialog (A4 documents such as invoices) */
export function browserPrint(html) {
  queue.push(html);
  drain();
}

/**
 * Prints a full HTML document on this device's printer.
 * @param {string} html
 * @param {{ paper?: 58|80 }} [opts]
 */
export function printDocument(html, { paper } = {}) {
  const width = paper || devicePaper();
  if (directStatus().kind) {
    printHtmlDirect(html, width).catch((err) => {
      reportError(`${directStatus().name || 'Printer'}: ${err?.message || 'print failed'}. Printing with the browser instead.`);
      browserPrint(html);
    });
    return;
  }
  browserPrint(html);
}
