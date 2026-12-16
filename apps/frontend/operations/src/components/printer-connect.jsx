import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BluetoothIcon, UsbConnected01Icon, ComputerIcon, Delete02Icon, PrinterIcon } from 'hugeicons-react';
import { readPrintSettings, kitchenTicketHtml, sampleOrder } from '../lib/kitchen-ticket';
import { printOnPrinter } from '../lib/printing';
import {
  listPrinters, onPrintersChange, connectBluetooth, connectSerial, reconnectWithPicker, reconnectAll,
  removePrinter, updatePrinter, addSystemPrinter, bluetoothSupported, serialSupported,
} from '../lib/direct-printer';

/** This device's printers, kept current */
export function usePrinters() {
  const [printers, setPrinters] = useState(listPrinters);
  useEffect(() => {
    const off = onPrintersChange(setPrinters);
    reconnectAll().then(() => setPrinters(listPrinters()));
    return off;
  }, []);
  return printers;
}

const KIND_ICON = { BLUETOOTH: BluetoothIcon, SERIAL: UsbConnected01Icon, SYSTEM: ComputerIcon };

/**
 * Every printer on this device, each with what it prints. A new order prints on all of them at
 * the same time: each kitchen-ticket printer gets its station's dishes, each bill printer the bill.
 * @param {{ dark?: boolean, stations?: object[], storeName?: string }} props dark = KDS styling
 */
export const PrinterConnect = ({ dark = false, stations = [], storeName = '' }) => {
  const printers = usePrinters();
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const run = (key, fn) => async () => {
    setBusy(key);
    setError('');
    try {
      await fn();
    } catch (err) {
      // Closing the picker isn't an error
      if (err?.name !== 'NotFoundError' && err?.name !== 'AbortError') setError(err?.message || 'Could not connect');
    } finally {
      setBusy('');
    }
  };

  const btn = dark
    ? 'h-9 px-3 rounded-lg border border-zinc-700 text-xs font-bold flex items-center gap-1.5 hover:bg-zinc-800 disabled:opacity-50'
    : 'h-9 px-3 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs font-medium flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-900 disabled:opacity-50';
  const card = dark ? 'rounded-xl border border-zinc-700 bg-zinc-950 p-3' : 'rounded-lg border border-zinc-200 dark:border-zinc-800 p-3';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';
  const select = dark
    ? 'h-8 rounded-md border border-zinc-700 bg-zinc-900 px-2 text-xs text-zinc-100'
    : 'h-8 rounded-md border border-zinc-300 dark:border-zinc-700 bg-transparent px-2 text-xs';
  const seg = (on) => `px-2.5 py-1 rounded-md text-xs font-bold ${on
    ? (dark ? 'bg-zinc-100 text-zinc-900' : 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900')
    : muted}`;

  const cooking = stations.filter(s => s.categoryIds == null || s.categoryIds.length > 0);
  const hasSystem = printers.some(p => p.kind === 'SYSTEM');

  const test = (p) => printOnPrinter(p.id, kitchenTicketHtml(sampleOrder(), {
    storeName, paper: p.paper, test: true, stationName: stations.find(s => s.id === p.stationId)?.name || p.name,
  }));

  return (
    <div className="flex flex-col gap-2">
      {printers.map(p => {
        const Icon = (p.pairedBluetooth ? BluetoothIcon : KIND_ICON[p.kind]) || PrinterIcon;
        return (
          <div key={p.id} className={card}>
            <div className="flex items-center gap-2">
              <span className={`size-2.5 shrink-0 rounded-full ${p.connected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              <Icon size={16} className="shrink-0" />
              <span className="min-w-0 flex-1 truncate text-sm font-bold">{p.name}</span>
              {!p.connected && (
                <button type="button" className={btn} disabled={Boolean(busy)} onClick={run(p.id, () => reconnectWithPicker(p))}>
                  {busy === p.id ? 'Connecting…' : 'Reconnect'}
                </button>
              )}
              <button type="button" className={btn} onClick={() => test(p)} title="Print a test page on this printer">Test</button>
              <button type="button" className={btn} onClick={() => removePrinter(p.id)} aria-label={`Remove ${p.name}`} title="Remove this printer">
                <Delete02Icon size={14} />
              </button>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" className="size-4 accent-emerald-600" checked={Boolean(p.kot)} onChange={e => updatePrinter(p.id, { kot: e.target.checked })} />
                Kitchen tickets
              </label>
              {p.kot && cooking.length > 0 && (
                <select className={select} value={p.stationId || ''} onChange={e => updatePrinter(p.id, { stationId: e.target.value || null })} aria-label="Which dishes">
                  <option value="">Every dish</option>
                  {cooking.map(s => <option key={s.id} value={s.id}>{s.name} only</option>)}
                </select>
              )}
              <label className="flex items-center gap-1.5">
                <input type="checkbox" className="size-4 accent-emerald-600" checked={Boolean(p.bills)} onChange={e => updatePrinter(p.id, { bills: e.target.checked })} />
                Bills
              </label>
              <span className="flex items-center gap-0.5" role="radiogroup" aria-label="Roll size">
                {[80, 58].map(w => (
                  <button key={w} type="button" role="radio" aria-checked={p.paper === w} className={seg(p.paper === w)} onClick={() => updatePrinter(p.id, { paper: w })}>{w} mm</button>
                ))}
              </span>
            </div>
            {!p.kot && !p.bills && <p className="mt-1.5 text-xs text-amber-500">This printer prints nothing. Tick kitchen tickets or bills.</p>}
          </div>
        );
      })}

      <div className="flex flex-wrap gap-2">
        {bluetoothSupported() && (
          <button type="button" className={btn} disabled={Boolean(busy)} onClick={run('bt', () => connectBluetooth())}>
            <BluetoothIcon size={15} /> {busy === 'bt' ? 'Connecting…' : 'Add Bluetooth printer'}
          </button>
        )}
        {serialSupported() && (
          <button type="button" className={btn} disabled={Boolean(busy)} onClick={run('usb', () => connectSerial())}>
            <UsbConnected01Icon size={15} /> {busy === 'usb' ? 'Connecting…' : 'Add USB printer'}
          </button>
        )}
        {!hasSystem && (
          <button type="button" className={btn} onClick={() => addSystemPrinter()}>
            <ComputerIcon size={15} /> Add this computer’s printer
          </button>
        )}
      </div>
      <p className={`text-xs ${muted}`}>
        {printers.length
          ? 'Every printer here prints at the same time: kitchen printers get their dishes, bill printers get the bill.'
          : 'No printers added: prints go to this device’s default printer through the print window.'}
      </p>
      {error && <p role="alert" className="text-xs font-medium text-red-500">{error}</p>}
    </div>
  );
};

/**
 * Tiny header pill: "Set up printer" on a device never set up, printer count when all are
 * connected, and a one-tap reconnect when one dropped.
 */
export const PrinterPill = ({ storeId }) => {
  const printers = usePrinters();
  const [busy, setBusy] = useState(false);
  const direct = printers.filter(p => p.kind !== 'SYSTEM');
  const missing = direct.filter(p => !p.connected);

  if (!printers.length) {
    if (storeId && readPrintSettings(storeId).setupDone) return null;
    return (
      <Link to="/dashboard/printer-setup" className="flex items-center gap-1 whitespace-nowrap rounded-md bg-amber-100 px-2 py-1 font-semibold text-amber-900 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-200">
        <span className="size-2 rounded-full bg-amber-500" /> Set up printer
      </Link>
    );
  }
  if (!missing.length) {
    return (
      <span className="flex items-center gap-1 whitespace-nowrap text-emerald-700 dark:text-emerald-400" title={printers.map(p => p.name).join(', ')}>
        <span className="size-2 rounded-full bg-emerald-500" /> {printers.length > 1 ? `${printers.length} printers` : 'Printer'}
      </span>
    );
  }
  // One picker per tap: browsers allow one printer pick per click
  const again = async () => {
    setBusy(true);
    try { await reconnectWithPicker(missing[0]); } catch { /* picker closed */ } finally { setBusy(false); }
  };
  return (
    <button type="button" onClick={again} disabled={busy}
      className="flex items-center gap-1 whitespace-nowrap rounded-md bg-amber-100 px-2 py-1 font-semibold text-amber-900 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-200"
      title={`Not connected: ${missing.map(p => p.name).join(', ')}. Tap to reconnect.`}>
      <span className="size-2 rounded-full bg-amber-500" /> {busy ? 'Connecting…' : `Reconnect ${missing.length > 1 ? `${missing.length} printers` : missing[0].name}`}
    </button>
  );
};
