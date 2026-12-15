import { printForRole, devicePaper, browserPrint } from './printing';

// Page and printable width for each roll; the rest is the printer's unprintable margin
const ROLL = {
  80: { page: '80mm', body: '72mm', text: '12.5px' },
  58: { page: '58mm', body: '48mm', text: '11px' },
};

/**
 * A bill as a full HTML page sized for a thermal roll (not A4).
 * @param {HTMLElement} node Rendered <Receipt> element
 * @param {58|80} paper
 */
export function receiptHtml(node, paper = 80) {
  const r = ROLL[paper] || ROLL[80];
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8">
    <title>Receipt</title>
    <style>
      @page { size: ${r.page} auto; margin: 0; }
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; background: #fff; }
      body { width: ${r.body}; margin: 0 auto; padding: 3mm 0 6mm; font-family: 'Courier New', ui-monospace, monospace; font-size: ${r.text}; line-height: 1.3; color: #000; }
      body > div { padding: 0 !important; margin: 0 !important; max-width: none !important; width: 100% !important; }
      img, svg { max-width: 100%; }
      .flex { display: flex; } .justify-between { justify-content: space-between; }
      .text-center { text-align: center; } .text-right { text-align: right; }
      .font-bold { font-weight: bold; } .text-xl { font-size: 1.3em; }
      .text-lg { font-size: 1.15em; } .text-base { font-size: 1.05em; }
      .mb-4 { margin-bottom: 3mm; } .mb-2 { margin-bottom: 1.5mm; } .mb-1 { margin-bottom: 0.75mm; }
      .pb-2 { padding-bottom: 1.5mm; } .pt-2 { padding-top: 1.5mm; } .pt-1 { padding-top: 0.75mm; }
      .pl-2 { padding-left: 2mm; } .pr-2 { padding-right: 2mm; }
      .uppercase { text-transform: uppercase; } .border-b { border-bottom: 1px dashed #000; }
      .border-t { border-top: 1px dashed #000; }
      .flex-1 { flex: 1; min-width: 0; word-break: break-word; } .w-10 { width: 8mm; flex-shrink: 0; } .w-16 { width: 16mm; flex-shrink: 0; }
      .text-xs { font-size: 0.85em; } .mt-1 { margin-top: 0.75mm; }
      .tracking-wider { letter-spacing: 0.05em; }
      .text-zinc-600 { color: #000; }
    </style>
  </head>
  <body>${node.outerHTML}</body>
</html>`;
}

/**
 * Prints a bill on this device's printer: a connected Bluetooth/USB printer, else the browser.
 * @param {HTMLElement|null} node Rendered <Receipt> element
 * @param {{ paper?: 58|80 }} [opts] defaults to this device's roll
 */
export function printReceipt(node, { paper } = {}) {
  if (!node) return;
  // Every bill printer on this device prints it at the same time; none added = the print window
  printForRole('bills', (p) => receiptHtml(node, p?.paper || paper || devicePaper()));
}

/**
 * Prints a full-size document (e.g. a GST invoice) through the browser on A4, never the receipt printer.
 * @param {HTMLElement|null} node
 */
export function printFullPage(node) {
  if (!node) return;
  browserPrint(`<!doctype html><html><head><meta charset="utf-8"><title>Invoice</title>
<style>@page { size: A4; margin: 12mm; } body { margin: 0; font-family: system-ui, sans-serif; color: #000; }</style>
</head><body>${node.outerHTML}</body></html>`);
}
