import React, { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@smo/ui';
import { PrinterIcon } from 'hugeicons-react';
import { MENU_CHANGED_EVENT } from '../../lib/live-menu';

const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

/**
 * Asked when staff order at a table whose bill was already printed and isn't paid:
 * are these the same guests (add to that bill) or new guests (start a new bill)?
 *
 * @param {{ table?: string, amountDue: number, onChoose: (choice: 'SAME'|'NEW') => void, onCancel: Function }} props
 */
export const BillPrintedChoice = ({ table, amountDue, onChoose, onCancel }) => {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const amount = rupees(amountDue);
  return (
    <div className="fixed inset-0 z-[80] bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="bill-printed-title" onClick={onCancel}>
      <div className="w-full sm:max-w-md bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-t-3xl sm:rounded-2xl p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <span className="shrink-0 size-9 rounded-full bg-amber-100 dark:bg-amber-500/15 text-amber-600 flex items-center justify-center"><PrinterIcon size={18} /></span>
          <div>
            <h2 id="bill-printed-title" className="text-base font-bold text-zinc-900 dark:text-zinc-50">Bill already printed</h2>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              {table ? `${table}'s` : "This table's"} bill ({amount}) was printed and isn't paid yet. Who is this order for?
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <Button type="button" className="w-full" autoFocus onClick={() => onChoose('NEW')}>
            New guests – start a new bill
          </Button>
          <Button type="button" variant="outline" className="w-full" onClick={() => onChoose('SAME')}>
            Same guests – add to the {amount} bill
          </Button>
          <button type="button" className="text-xs font-semibold text-zinc-500 hover:underline py-1" onClick={onCancel}>Don't place the order</button>
        </div>
      </div>
    </div>
  );
};

/** The server's "bill printed, same or new guests?" answer, or null */
export function billPrintedConflict(err) {
  const details = err?.response?.status === 409 ? err.response.data?.error?.details : null;
  return details?.code === 'BILL_PRINTED' ? details : null;
}

/** Shows the choice and resolves 'SAME' | 'NEW', or null when staff back out */
export function askBillChoice(details) {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const done = (choice) => {
      root.unmount();
      host.remove();
      resolve(choice);
    };
    root.render(<BillPrintedChoice table={details.table} amountDue={details.amountDue} onChoose={done} onCancel={() => done(null)} />);
  });
}

/**
 * Places a staff order, asking "same or new guests?" when the table's bill was already printed.
 * `send(extra)` must post the order with `extra` merged into the body ({} first, then { billChoice }).
 * If staff back out, rejects with an API-shaped error whose message says the order wasn't placed.
 * @template T
 * @param {(extra: { billChoice?: 'SAME'|'NEW' }) => Promise<T>} send
 * @returns {Promise<T>}
 */
export async function withBillChoice(send) {
  try {
    return await send({});
  } catch (err) {
    // A special menu started or ended meanwhile: the order screens load the new prices
    if (err?.response?.data?.error?.details?.code === 'PRICES_CHANGED') window.dispatchEvent(new Event(MENU_CHANGED_EVENT));
    const details = billPrintedConflict(err);
    if (!details) throw err;
    const choice = await askBillChoice(details);
    if (!choice) {
      const cancelled = new Error('Order not placed');
      cancelled.billChoiceCancelled = true;
      cancelled.response = { status: 409, data: { error: { message: 'Order not placed. Choose same or new guests to send it.' } } };
      throw cancelled;
    }
    return send({ billChoice: choice });
  }
}
