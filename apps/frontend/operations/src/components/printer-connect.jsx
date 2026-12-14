import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { readPrintSettings } from '../lib/kitchen-ticket';
import { BluetoothIcon, UsbConnected01Icon, Cancel01Icon } from 'hugeicons-react';
import {
  status as printerStatus, onStatusChange, connectBluetooth, connectSerial, disconnect, reconnect,
  bluetoothSupported, serialSupported,
} from '../lib/direct-printer';

/**
 * Connects this device straight to a thermal printer (Bluetooth or USB serial). Once connected,
 * every kitchen ticket and bill on this device prints there with no print dialog.
 * @param {{ dark?: boolean }} props dark = KDS styling
 */
export const PrinterConnect = ({ dark = false }) => {
  const [st, setSt] = useState(printerStatus);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const off = onStatusChange(setSt);
    reconnect().then(() => setSt(printerStatus()));
    return off;
  }, []);

  const run = (kind, fn) => async () => {
    setBusy(kind);
    setError('');
    try {
      await fn();
    } catch (err) {
      // Closing the picker isn't an error
      if (err?.name !== 'NotFoundError' && err?.name !== 'AbortError') setError(err?.message || 'Could not connect');
    } finally {
      setBusy('');
      setSt(printerStatus());
    }
  };

  const btn = dark
    ? 'h-9 px-3 rounded-lg border border-zinc-700 text-xs font-bold flex items-center gap-1.5 hover:bg-zinc-800 disabled:opacity-50'
    : 'h-9 px-3 rounded-md border border-zinc-300 dark:border-zinc-700 text-xs font-medium flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-900 disabled:opacity-50';
  const muted = dark ? 'text-zinc-400' : 'text-zinc-500';

  const bt = bluetoothSupported();
  const usb = serialSupported();

  return (
    <div className="flex flex-col gap-2">
      {st.kind ? (
        <div className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm ${st.connected
          ? (dark ? 'bg-green-950 border border-green-800 text-green-200' : 'bg-emerald-50 border border-emerald-200 text-emerald-900 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-200')
          : (dark ? 'bg-amber-950/50 border border-amber-800 text-amber-200' : 'bg-amber-50 border border-amber-200 text-amber-900 dark:bg-amber-950/30 dark:border-amber-900 dark:text-amber-200')}`}>
          <span className="min-w-0">
            <span className="font-bold">{st.name}</span>
            <span className="block text-xs opacity-80">{st.connected ? 'Connected. Tickets and bills print here, no dialog.' : 'Not connected. Turn the printer on and press Reconnect.'}</span>
          </span>
          <span className="flex shrink-0 gap-1">
            {!st.connected && (
              <button type="button" className={btn} disabled={Boolean(busy)}
                onClick={run('re', st.kind === 'SERIAL' ? connectSerial : connectBluetooth)}>
                {busy === 're' ? 'Connecting…' : 'Reconnect'}
              </button>
            )}
            <button type="button" className={btn} onClick={run('off', disconnect)} aria-label="Forget this printer" title="Forget this printer">
              <Cancel01Icon size={14} />
            </button>
          </span>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {bt && (
              <button type="button" className={btn} disabled={Boolean(busy)} onClick={run('bt', connectBluetooth)}>
                <BluetoothIcon size={15} /> {busy === 'bt' ? 'Connecting…' : 'Connect Bluetooth printer'}
              </button>
            )}
            {usb && (
              <button type="button" className={btn} disabled={Boolean(busy)} onClick={run('usb', connectSerial)}>
                <UsbConnected01Icon size={15} /> {busy === 'usb' ? 'Connecting…' : 'Connect USB printer'}
              </button>
            )}
          </div>
          <p className={`text-xs ${muted}`}>
            {bt || usb
              ? 'Not connected: prints go to this device’s default printer through the print dialog.'
              : 'This browser can’t connect to printers directly. Use Chrome. Prints go through the print dialog.'}
          </p>
        </>
      )}
      {error && <p role="alert" className="text-xs font-medium text-red-500">{error}</p>}
    </div>
  );
};

/**
 * Tiny header pill: shows the direct printer and reconnects it in one tap after a reload.
 * Renders nothing when this device has no direct printer.
 */
export const PrinterPill = ({ storeId }) => {
  const [st, setSt] = useState(printerStatus);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const off = onStatusChange(setSt);
    reconnect().then(() => setSt(printerStatus()));
    return off;
  }, []);
  if (!st.kind) {
    if (storeId && readPrintSettings(storeId).setupDone) return null;
    return (
      <Link to="/dashboard/printer-setup" className="flex items-center gap-1 whitespace-nowrap rounded-md bg-amber-100 px-2 py-1 font-semibold text-amber-900 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-200">
        <span className="size-2 rounded-full bg-amber-500" /> Set up printer
      </Link>
    );
  }
  const again = async () => {
    setBusy(true);
    try {
      if (!(await reconnect())) await (st.kind === 'SERIAL' ? connectSerial() : connectBluetooth());
    } catch { /* picker closed */ } finally {
      setBusy(false);
      setSt(printerStatus());
    }
  };
  return st.connected ? (
    <span className="flex items-center gap-1 whitespace-nowrap text-emerald-700 dark:text-emerald-400" title={`${st.name} connected`}>
      <span className="size-2 rounded-full bg-emerald-500" /> Printer
    </span>
  ) : (
    <button type="button" onClick={again} disabled={busy}
      className="flex items-center gap-1 whitespace-nowrap rounded-md bg-amber-100 px-2 py-1 font-semibold text-amber-900 hover:bg-amber-200 dark:bg-amber-950 dark:text-amber-200"
      title={`${st.name} is not connected: tap to reconnect`}>
      <span className="size-2 rounded-full bg-amber-500" /> {busy ? 'Connecting…' : 'Reconnect printer'}
    </button>
  );
};
