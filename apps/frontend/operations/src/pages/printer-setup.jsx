import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChefHatIcon, Store01Icon, BluetoothIcon, UsbConnected01Icon, ComputerIcon, PrinterIcon,
  CheckmarkCircle02Icon, ArrowLeft01Icon, Download04Icon, Loading03Icon,
} from 'hugeicons-react';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';
import { readPrintSettings, savePrintSettings, kitchenTicketHtml, sampleOrder } from '../lib/kitchen-ticket';
import { receiptHtml } from '../lib/print-receipt';
import { printOnPrinter } from '../lib/printing';
import { usePrinters } from '../components/printer-connect';
import { loadPrintStations } from '../lib/use-print-stations';
import {
  connectBluetooth, connectSerial, addSystemPrinter, updatePrinter, removePrinter, bluetoothSupported, serialSupported,
} from '../lib/direct-printer';
import { downloadPrintShortcut } from '../lib/print-shortcut';

/* ---------- small building blocks ---------- */

const Choice = ({ icon: Icon, title, hint, onClick, selected, disabled }) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    className={`w-full flex items-center gap-4 rounded-2xl border-2 p-5 text-left transition active:scale-[0.99] disabled:opacity-40 ${selected
      ? 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40'
      : 'border-zinc-200 bg-white hover:border-zinc-400 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-600'}`}
  >
    {Icon && (
      <span className="flex size-14 shrink-0 items-center justify-center rounded-xl bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-100">
        <Icon size={28} />
      </span>
    )}
    <span className="min-w-0">
      <span className="block text-lg font-bold text-zinc-900 dark:text-zinc-50">{title}</span>
      {hint && <span className="mt-0.5 block text-sm text-zinc-500">{hint}</span>}
    </span>
  </button>
);

const Big = ({ children, onClick, disabled, variant = 'primary', type = 'button' }) => (
  <button
    type={type}
    onClick={onClick}
    disabled={disabled}
    className={`h-14 w-full rounded-2xl px-6 text-lg font-bold transition active:scale-[0.99] disabled:opacity-50 flex items-center justify-center gap-2 ${variant === 'primary'
      ? 'bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400'
      : 'border-2 border-zinc-300 text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-100 dark:hover:bg-zinc-800'}`}
  >
    {children}
  </button>
);

const STEPS = ['place', 'connect', 'paper', 'test', 'done'];

/** A short sample bill for the counter's test print */
function sampleBillNode(storeName) {
  const node = document.createElement('div');
  node.innerHTML = `<div class="text-center mb-4"><div class="text-xl font-bold uppercase">${(storeName || 'Your store').replace(/</g, '')}</div><div>*** TEST PRINT ***</div></div>
<div class="border-b pb-2 mb-2"><div class="flex justify-between"><span>Order #TEST01</span><span>${new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: 'numeric', minute: '2-digit' })}</span></div></div>
<div class="border-b pb-2 mb-2"><div class="flex justify-between font-bold mb-1"><span class="flex-1">Item</span><span class="w-10 text-center">Qty</span><span class="w-16 text-right">Amt</span></div>
<div class="flex justify-between"><span class="flex-1 pr-2">Masala Chai</span><span class="w-10 text-center">2</span><span class="w-16 text-right">60.00</span></div>
<div class="flex justify-between"><span class="flex-1 pr-2">Veg Sandwich</span><span class="w-10 text-center">1</span><span class="w-16 text-right">120.00</span></div></div>
<div class="flex justify-between font-bold text-base mb-2"><span>Total</span><span>₹180.00</span></div>
<div class="text-center">If you can read this, the printer works.</div>`;
  return node;
}

/* ---------- the page ---------- */

/**
 * Printer setup, step by step: what the printer is for (a kitchen station / bills), how it is
 * connected, the roll size, and a test print. Each pass adds one printer to this device; a device
 * can have several, and every one prints at the same time.
 */
export const PrinterSetup = () => {
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const [stores, setStores] = useState(user?.store ? [user.store] : null);
  const [storeId, setStoreId] = useState(user?.store?.id || '');
  const [stations, setStations] = useState([]);
  const [step, setStep] = useState('place');

  // Answers
  const [place, setPlace] = useState(null); // { kind: 'KITCHEN'|'COUNTER', stationId, name }
  const [kitchenHasPrinter, setKitchenHasPrinter] = useState(null); // bills printer: false = it prints kitchen tickets too
  const [via, setVia] = useState(null); // 'BLUETOOTH' | 'USB' | 'SYSTEM'
  const [paper, setPaper] = useState(80);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const printers = usePrinters();
  const [printerId, setPrinterId] = useState(null); // the printer this pass added
  const printer = printers.find(p => p.id === printerId) || { connected: false, kind: null };
  const [testState, setTestState] = useState('idle'); // idle | sent | failed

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
    loadPrintStations(storeId, { fresh: true }).then(setStations);
    setPaper(readPrintSettings(storeId).paper === 58 ? 58 : 80);
  }, [storeId]);

  const storeName = stores?.find(s => s.id === storeId)?.name || user?.store?.name || '';

  // Kitchen choices: each station that prints dishes, or one "Kitchen" when there are no stations
  const kitchenChoices = useMemo(() => {
    const cooking = stations.filter(s => s.categoryIds == null || s.categoryIds.length > 0);
    return cooking.length
      ? cooking.map(s => ({ kind: 'KITCHEN', stationId: s.id, name: s.name }))
      : [{ kind: 'KITCHEN', stationId: null, name: 'Kitchen' }];
  }, [stations]);
  const billsOnlyStation = stations.find(s => Array.isArray(s.categoryIds) && s.categoryIds.length === 0);

  const go = (next) => { setError(''); setStep(next); window.scrollTo({ top: 0 }); };
  const back = () => go(STEPS[Math.max(0, STEPS.indexOf(step) - 1)]);

  // What this printer prints, from the first answer
  const roles = () => (place?.kind === 'KITCHEN'
    ? { kot: true, stationId: place.stationId, bills: false }
    : { bills: true, kot: kitchenHasPrinter === false, stationId: null });

  /** Turns on auto-printing for what this device's printers do (never turns any off) */
  const saveAll = () => {
    const prev = readPrintSettings(storeId);
    const r = roles();
    const kitchenRole = place?.kind === 'KITCHEN';
    savePrintSettings(storeId, {
      ...prev,
      setupDone: true,
      paper,
      // Kitchen tickets print by themselves on the kitchen screen and on the POS, whichever is open
      autoPrint: Boolean(prev.autoPrint || kitchenRole),
      posAutoKot: Boolean(prev.posAutoKot || r.kot),
      // Bills when QR orders are paid
      posAutoBill: Boolean(prev.posAutoBill || r.bills),
      // Print window only (no printers added): which station this device prints for
      stationId: kitchenRole ? place.stationId : (r.kot ? null : (prev.stationId ?? billsOnlyStation?.id ?? null)),
    });
    if (printerId) updatePrinter(printerId, { ...r, paper });
  };

  const connect = async (kind) => {
    setBusy(true);
    setError('');
    try {
      // A printer picked again in the next pass keeps one entry, with the new job
      const id = await (kind === 'BLUETOOTH' ? connectBluetooth(undefined, roles()) : connectSerial(undefined, roles()));
      setPrinterId(id);
      return id;
    } catch (err) {
      if (err?.name === 'NotFoundError' || err?.name === 'AbortError') {
        setError(kind === 'BLUETOOTH'
          ? 'No printer picked. Turn the printer on, keep it close, and try again.'
          : 'No printer picked.');
      } else {
        setError(err?.message || 'Could not connect');
      }
      return null;
    } finally {
      setBusy(false);
    }
  };

  /** The computer's own printer (Windows driver / network), through the print window */
  const chooseSystem = () => {
    setPrinterId(addSystemPrinter(roles()));
    setVia('SYSTEM');
  };

  const testPrint = () => {
    saveAll();
    setTestState('sent');
    const r = roles();
    const html = r.bills
      ? receiptHtml(sampleBillNode(storeName), paper)
      : kitchenTicketHtml(sampleOrder(), { storeName, paper, test: true, stationName: place?.name || '' });
    printOnPrinter(printerId, html);
  };

  /** Starts again for one more printer; the ones added stay */
  const addAnother = () => {
    setPlace(null);
    setKitchenHasPrinter(null);
    setVia(null);
    setPrinterId(null);
    setTestState('idle');
    go('place');
  };

  const finish = () => {
    saveAll();
    go('done');
  };

  const openScreen = () => navigate(place?.kind === 'KITCHEN' ? '/dashboard/kds' : '/dashboard/pos');
  const KIND_LABEL = { BLUETOOTH: 'Bluetooth', SERIAL: 'USB', SYSTEM: 'Computer printer' };
  const jobOf = (p) => [p.kot && (stations.find(st => st.id === p.stationId)?.name ? `${stations.find(st => st.id === p.stationId).name} tickets` : 'Kitchen tickets'), p.bills && 'Bills'].filter(Boolean).join(' + ') || 'Nothing';

  const stepNo = Math.min(STEPS.indexOf(step) + 1, 4);

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6 px-4 pb-16 pt-2">
      {/* Header */}
      <div className="flex items-center gap-3">
        {step !== 'place' && step !== 'done' && (
          <button type="button" onClick={back} aria-label="Back" className="flex size-11 items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-100 dark:hover:bg-zinc-900">
            <ArrowLeft01Icon size={20} />
          </button>
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-black tracking-tight text-zinc-900 dark:text-zinc-50">Printer setup</h1>
          {step !== 'done' && <p className="text-sm text-zinc-500">Step {stepNo} of 4 · for this device only</p>}
        </div>
        <PrinterIcon size={28} className="text-zinc-400" />
      </div>

      {step !== 'done' && (
        <div className="flex gap-1.5" aria-hidden="true">
          {[1, 2, 3, 4].map(n => <span key={n} className={`h-1.5 flex-1 rounded-full ${n <= stepNo ? 'bg-emerald-500' : 'bg-zinc-200 dark:bg-zinc-800'}`} />)}
        </div>
      )}

      {stores && stores.length > 1 && step === 'place' && (
        <label className="flex flex-col gap-1 text-sm font-medium">
          Store
          <select value={storeId} onChange={e => setStoreId(e.target.value)} className="h-12 rounded-xl border border-zinc-300 bg-transparent px-3 text-base dark:border-zinc-700">
            {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}

      {/* 1. Where is this screen? */}
      {step === 'place' && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">What will this printer print?</h2>
          {printers.length > 0 && <p className="-mt-1 text-sm text-zinc-500">This device already has {printers.length} printer{printers.length > 1 ? 's' : ''}. This adds one more; all of them print at the same time.</p>}
          {kitchenChoices.map(c => (
            <Choice key={c.stationId || 'kitchen'} icon={ChefHatIcon} title={c.name}
              hint={c.stationId ? `Kitchen tickets with ${c.name} dishes` : 'Kitchen tickets (KOT) for new orders'}
              selected={place?.kind === 'KITCHEN' && place.stationId === c.stationId}
              onClick={() => { setPlace(c); go('connect'); }} />
          ))}
          <Choice icon={Store01Icon} title="Bills (counter)"
            hint="Prints bills for guests"
            selected={place?.kind === 'COUNTER'}
            onClick={() => { setPlace({ kind: 'COUNTER', stationId: null, name: 'Counter' }); setKitchenHasPrinter(null); }} />

          {place?.kind === 'COUNTER' && (
            <div className="rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
              <p className="mb-3 text-base font-bold">Should it print kitchen tickets (KOT) too?</p>
              <div className="grid grid-cols-2 gap-2">
                <Big variant="secondary" onClick={() => { setKitchenHasPrinter(true); go('connect'); }}>No, bills only</Big>
                <Big variant="secondary" onClick={() => { setKitchenHasPrinter(false); go('connect'); }}>Yes, KOT too</Big>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 2. How is the printer connected? */}
      {step === 'connect' && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">How is the printer connected?</h2>

          {!via && (
            <>
              <Choice icon={BluetoothIcon} title="Bluetooth" hint="Wireless printer, paired by Bluetooth"
                disabled={!bluetoothSupported()} onClick={() => setVia('BLUETOOTH')} />
              <Choice icon={UsbConnected01Icon} title="USB cable" hint="Plugged into this computer"
                onClick={() => setVia('USB')} />
              <Choice icon={ComputerIcon} title="Already works from this computer" hint="Wi-Fi / network printer, or it already prints other things"
                onClick={chooseSystem} />
              {!bluetoothSupported() && (
                <p className="text-sm text-zinc-500">Bluetooth needs Google Chrome on Android or Windows. Open this page in Chrome to use it.</p>
              )}
            </>
          )}

          {via === 'BLUETOOTH' && (
            <div className="flex flex-col gap-4 rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
              <ol className="list-decimal space-y-1.5 pl-5 text-base">
                <li>Turn the printer <strong>on</strong> and keep it near this device.</li>
                <li>Press the button below and pick the printer from the list.</li>
              </ol>
              {printer.connected ? (
                <div className="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                  <CheckmarkCircle02Icon size={22} /> <span className="font-bold">Connected to {printer.name}</span>
                </div>
              ) : (
                <Big onClick={() => connect('BLUETOOTH')} disabled={busy}>
                  {busy ? <><Loading03Icon size={20} className="animate-spin" /> Connecting…</> : <><BluetoothIcon size={20} /> Find my printer</>}
                </Big>
              )}
              {printer.connected && <Big onClick={() => go('paper')}>Next</Big>}

              {/* Classic Bluetooth printers never appear in Chrome's list; on a computer they work as a COM port */}
              {!printer.connected && (
                <details className="rounded-xl bg-zinc-50 p-4 dark:bg-zinc-900" open={Boolean(error)}>
                  <summary className="cursor-pointer text-base font-bold">Printer not in the list?</summary>
                  <div className="mt-3 flex flex-col gap-3 text-base">
                    <p>Many Bluetooth printers only connect through the computer’s own Bluetooth settings.</p>
                    {serialSupported() ? (
                      <>
                        <ol className="list-decimal space-y-1.5 pl-5">
                          <li>
                            <a href="ms-settings:bluetooth" className="font-semibold underline">Open Bluetooth settings</a>
                            {' '}→ “Add device” → Bluetooth → pick the printer. If it asks for a PIN, try <strong>0000</strong> or <strong>1234</strong>.
                          </li>
                          <li>Come back here and press the button below. Pick the line that says <strong>Bluetooth</strong> or <strong>COM</strong>.</li>
                        </ol>
                        <Big variant="secondary" disabled={busy} onClick={() => connect('USB').then((id) => {
                          if (!id) return;
                          updatePrinter(id, { name: 'Bluetooth printer', pairedBluetooth: true });
                          go('paper');
                        })}>
                          {busy ? <><Loading03Icon size={20} className="animate-spin" /> Connecting…</> : 'Connect paired printer'}
                        </Big>
                        <p className="text-sm text-zinc-500">Nothing prints? Install the printer’s Windows driver from the maker’s website, make it the default printer, then go back and choose “Already works from this computer”.</p>
                      </>
                    ) : (
                      <ul className="list-disc space-y-1.5 pl-5">
                        <li>Turn the printer off and on, keep it close, and press “Find my printer” again.</li>
                        <li>Unpair it from any other phone or tablet first.</li>
                        <li>Still missing? This printer may not work with this tablet’s browser. Connect it to a Windows computer instead, or send the printer’s model name to support.</li>
                      </ul>
                    )}
                  </div>
                </details>
              )}

              <button type="button" onClick={() => setVia(null)} className="text-sm text-zinc-500 underline">Choose another way</button>
            </div>
          )}

          {via === 'USB' && (
            <div className="flex flex-col gap-4 rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
              <p className="text-base">Most USB receipt printers work through Windows:</p>
              <ol className="list-decimal space-y-2 pl-5 text-base">
                <li>Install the printer’s driver from the CD or the maker’s website (for HP: search “HP receipt printer driver”).</li>
                <li>
                  Make it the <strong>default printer</strong>:{' '}
                  <a href="ms-settings:printers" className="font-semibold underline">open Windows printer settings</a>, click the printer, then “Set as default”.
                </li>
              </ol>
              <Big onClick={() => { chooseSystem(); go('paper'); }}>Done, next</Big>
              {serialSupported() && (
                <button type="button" onClick={() => connect('USB').then((id) => { if (id) go('paper'); })} className="text-sm text-zinc-500 underline">
                  No driver? Connect directly (works with printers that show as a COM port)
                </button>
              )}
              <button type="button" onClick={() => setVia(null)} className="text-sm text-zinc-500 underline">Choose another way</button>
            </div>
          )}

          {via === 'SYSTEM' && (
            <div className="flex flex-col gap-4 rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
              <p className="text-base">
                Make sure the printer is this computer’s <strong>default printer</strong>{' '}
                (<a href="ms-settings:printers" className="font-semibold underline">Windows printer settings</a> → click it → “Set as default”).
              </p>
              <Big onClick={() => go('paper')}>Next</Big>
              <button type="button" onClick={() => setVia(null)} className="text-sm text-zinc-500 underline">Choose another way</button>
            </div>
          )}

          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700 dark:bg-red-950/40 dark:text-red-300">{error}</p>}
        </section>
      )}

      {/* 3. Paper */}
      {step === 'paper' && (
        <section className="flex flex-col gap-3">
          <h2 className="text-xl font-bold">How wide is the paper roll?</h2>
          <Choice title="Big roll · 3 inch (80 mm)" hint="Most counter and kitchen printers"
            selected={paper === 80} onClick={() => { setPaper(80); go('test'); }} />
          <Choice title="Small roll · 2 inch (58 mm)" hint="Small and Bluetooth printers"
            selected={paper === 58} onClick={() => { setPaper(58); go('test'); }} />
        </section>
      )}

      {/* 4. Test */}
      {step === 'test' && (
        <section className="flex flex-col gap-4">
          <h2 className="text-xl font-bold">Let’s print a test</h2>
          {printer.kind === 'SYSTEM' && (
            <p className="text-base text-zinc-600 dark:text-zinc-400">A print window will open. Check your printer is selected and press <strong>Print</strong>.</p>
          )}
          <Big onClick={testPrint}><PrinterIcon size={20} /> Print a test</Big>

          {testState === 'sent' && (
            <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
              <p className="text-lg font-bold">Did it print clearly?</p>
              <div className="grid grid-cols-2 gap-2">
                <Big onClick={finish}>Yes 🎉</Big>
                <Big variant="secondary" onClick={() => setTestState('failed')}>No</Big>
              </div>
            </div>
          )}

          {testState === 'failed' && (
            <div className="flex flex-col gap-2 rounded-2xl bg-amber-50 p-5 text-amber-950 dark:bg-amber-950/40 dark:text-amber-100">
              <p className="text-lg font-bold">Try this:</p>
              <ul className="list-disc space-y-1.5 pl-5 text-base">
                <li>Is the printer on, with paper in it, and the lid closed?</li>
                {printer.kind === 'BLUETOOTH' && <li>Turn the printer off and on, then go back and press “Find my printer” again.</li>}
                {printer.kind === 'BLUETOOTH' && <li>Still nothing? The printer may be paired to another phone. Unpair it there.</li>}
                {printer.kind === 'SYSTEM' && <li>In the print window, pick your receipt printer instead of PDF or another printer.</li>}
                {printer.kind === 'SYSTEM' && <li>Printed very small or on a long blank page? Set the roll size in the printer’s “Printing preferences” in Windows.</li>}
                <li>Printed but cut off at the side? Go back and pick the other roll size.</li>
              </ul>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Big variant="secondary" onClick={() => { if (printerId) removePrinter(printerId); setPrinterId(null); setTestState('idle'); go('connect'); setVia(null); }}>Change printer</Big>
                <Big variant="secondary" onClick={testPrint}>Print again</Big>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Done */}
      {step === 'done' && (
        <section className="flex flex-col gap-5">
          <div className="flex flex-col items-center gap-2 rounded-2xl bg-emerald-50 p-6 text-center dark:bg-emerald-950/40">
            <CheckmarkCircle02Icon size={48} className="text-emerald-600" />
            <p className="text-2xl font-black text-emerald-900 dark:text-emerald-200">Printer ready</p>
            <p className="text-base text-emerald-900/80 dark:text-emerald-200/80">
              New orders print by themselves on every printer below, at the same time. Keep the POS or kitchen screen open.
            </p>
          </div>

          {/* Every printer on this device */}
          <div className="flex flex-col gap-2">
            <p className="text-lg font-bold">Printers on this device</p>
            {printers.map(p => (
              <div key={p.id} className="flex items-center gap-3 rounded-2xl border border-zinc-200 p-4 dark:border-zinc-800">
                <span className={`size-3 shrink-0 rounded-full ${p.connected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-base font-bold">{p.name}</span>
                  <span className="block text-sm text-zinc-500">{jobOf(p)} · {p.pairedBluetooth ? 'Bluetooth' : KIND_LABEL[p.kind]} · {p.paper} mm</span>
                </span>
              </div>
            ))}
            <Big variant="secondary" onClick={addAnother}><PrinterIcon size={20} /> Add another printer</Big>
          </div>

          {/* Windows printing without the dialog */}
          {printers.some(p => p.kind === 'SYSTEM') && (
            <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 p-5 dark:border-zinc-800">
              <p className="text-lg font-bold">Print without pressing “Print” every time</p>
              <p className="text-base text-zinc-600 dark:text-zinc-400">
                Download this shortcut, put it on the desktop, and open Scan My Order from it every day. Sign in once the first time.
              </p>
              <Big onClick={() => downloadPrintShortcut(place?.kind === 'KITCHEN' ? 'kitchen' : 'counter')}>
                <Download04Icon size={20} /> Download desktop shortcut
              </Big>
              <p className="text-xs text-zinc-500">For Windows. If Windows shows “protected your PC”, click “More info” → “Run anyway”.</p>
            </div>
          )}

          <Big onClick={openScreen}>{place?.kind === 'KITCHEN' ? 'Open the kitchen screen' : 'Open the POS'}</Big>
        </section>
      )}
    </div>
  );
};
