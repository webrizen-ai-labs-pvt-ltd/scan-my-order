import React, { useEffect, useState } from 'react';
import { Button } from '@smo/ui';
import { PrinterIcon } from 'hugeicons-react';
import api from '../lib/api';
import { readPrintSettings, savePrintSettings, printKitchenTicket, sampleOrder, findStation } from '../lib/kitchen-ticket';
import { loadPrintStations } from '../lib/use-print-stations';
import { Panel, Row } from './settings-layout';
import { PrinterConnect, usePrinters } from './printer-connect';
import { Link } from 'react-router-dom';

/** On/off switch row */
const Toggle = ({ checked, onChange, title, hint }) => (
  <label className="flex items-start justify-between gap-4 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-2.5 max-w-xl cursor-pointer">
    <span>
      <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">{title}</span>
      <span className="block text-xs text-zinc-500">{hint}</span>
    </span>
    <input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-emerald-600" checked={checked} onChange={e => onChange(e.target.checked)} />
  </label>
);

const selectCls = 'h-9 w-full max-w-sm rounded-md border border-zinc-300 dark:border-zinc-700 bg-transparent px-2.5 text-sm';

/**
 * Printing settings for this device (POS counter, kitchen PC...): which print station it is and
 * the paper in its printer. Saved in this browser only; the KDS edits the same settings.
 */
export const DevicePrintSettings = ({ user }) => {
  const [stores, setStores] = useState(user?.store ? [user.store] : null);
  const [storeId, setStoreId] = useState(user?.store?.id || '');
  const [stations, setStations] = useState(null);
  const [settings, setSettings] = useState(() => readPrintSettings(user?.store?.id || ''));

  // Brand owners and platform admins aren't tied to one store: pick which store this device is in
  useEffect(() => {
    if (user?.store) return;
    api.get('/stores').then(res => {
      const list = res.data.data || [];
      setStores(list);
      setStoreId(prev => prev || list[0]?.id || '');
    }).catch(() => setStores([]));
  }, [user]);

  useEffect(() => {
    if (!storeId) return;
    setSettings(readPrintSettings(storeId));
    setStations(null);
    loadPrintStations(storeId, { fresh: true }).then(setStations);
  }, [storeId]);

  const change = (changes) => setSettings(prev => {
    const next = { ...prev, ...changes };
    savePrintSettings(storeId, next);
    return next;
  });

  const printers = usePrinters();
  const station = findStation(stations, settings.stationId);
  const storeName = stores?.find(s => s.id === storeId)?.name || '';

  return (
    <Panel title="Printing on this device" description="Saved in this browser only. Set it up once on each POS counter and kitchen screen that has a printer.">
      {stores && stores.length > 1 && (
        <Row label="Store" hint="The store this device is in.">
          <select value={storeId} onChange={(e) => setStoreId(e.target.value)} className={selectCls} aria-label="Store">
            {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Row>
      )}

      <Row label="Easy setup" hint="Answer 4 simple questions and print a test. Best for first-time setup.">
        <Link to="/dashboard/printer-setup" className="inline-flex h-11 items-center gap-2 rounded-lg bg-zinc-900 px-5 text-sm font-bold text-white hover:bg-zinc-700 dark:bg-amber-500 dark:text-zinc-950">
          <PrinterIcon size={16} /> Set up printer, step by step
        </Link>
      </Row>

      <Row label="Printers" hint="Add every printer this device uses. They all print at the same time; tick what each one prints.">
        <PrinterConnect stations={stations || []} storeName={storeName} />
      </Row>

      {/* With no printers added, the print window prints: these say what and on which roll */}
      {!printers.length && <Row label="Print station" hint="Which kitchen tickets this device's printer gets. Managers add stations under Store settings → Printers.">
        {stations == null ? <p className="text-sm text-zinc-500">Loading…</p>
          : stations.length === 0 ? <p className="text-sm text-zinc-500">This store has no print stations, so kitchen tickets list every dish.</p>
          : (
            <div className="flex flex-col gap-1.5">
              <select value={station ? station.id : ''} onChange={(e) => change({ stationId: e.target.value || null })} className={selectCls} aria-label="Print station">
                <option value="">Every dish (no station)</option>
                {stations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
              {settings.stationId && !station && (
                <p className="text-xs text-amber-700 dark:text-amber-400">The station this device used was removed, so it prints every dish. Pick a station.</p>
              )}
              {station?.categoryIds?.length === 0 && (
                <p className="text-xs text-zinc-500">This station prints no kitchen tickets; bills still print here.</p>
              )}
            </div>
          )}
      </Row>}

      <Row label="Auto-print on this POS" hint="For the counter: prints by itself, no button press. Keep the POS open.">
        <div className="flex flex-col gap-2">
          <Toggle
            checked={Boolean(settings.posAutoKot)}
            onChange={(v) => change({ posAutoKot: v })}
            title="Kitchen tickets when an order is confirmed"
            hint="This station’s dishes, as soon as an order reaches the kitchen (QR, waiter and other counters). A slip also prints when a table is shifted."
          />
          <Toggle
            checked={Boolean(settings.posAutoBill)}
            onChange={(v) => change({ posAutoBill: v })}
            title="Bill when a QR order is paid"
            hint="Prints the guest’s bill once their online or UPI payment is confirmed."
          />
        </div>
      </Row>

      {!printers.length && <>
      <Row label="Paper width" hint="The roll in this device's thermal printer.">
        <div className="flex items-center gap-1" role="radiogroup" aria-label="Paper width">
          {[80, 58].map(w => (
            <button key={w} type="button" role="radio" aria-checked={settings.paper === w} onClick={() => change({ paper: w })}
              className={`px-3 py-1.5 rounded-md border text-xs font-medium ${settings.paper === w
                ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900'
                : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'}`}>
              {w} mm
            </button>
          ))}
        </div>
      </Row>

      <Row label="Test" hint="Prints a sample kitchen ticket on this device's default printer.">
        <Button type="button" variant="outline" size="sm" disabled={!storeId}
          onClick={() => printKitchenTicket(sampleOrder(), { storeName, paper: settings.paper, test: true, stationName: station?.name })}>
          <PrinterIcon size={14} className="mr-1.5" /> Test print
        </Button>
      </Row>
      </>}
    </Panel>
  );
};
