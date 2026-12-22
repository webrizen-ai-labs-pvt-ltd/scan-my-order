import React, { useEffect, useRef } from 'react';
import { Button } from '@smo/ui';
import {
  Cancel01Icon, PrinterIcon, Invoice01Icon, Tick02Icon, Edit02Icon, GiftIcon, PlusSignIcon, Money01Icon,
  ArrowDataTransferHorizontalIcon, CheckmarkCircle02Icon, LockKeyIcon,
} from 'hugeicons-react';
import { CallCustomer } from '../call-customer';
import { tableLabel } from '../../lib/tables';
import { orderPlaceLabel, orderGuestLabel } from '../../lib/order-place';
import { Chip } from './active-order-card';
import { orderRefLabel, elapsedLabel } from './active-orders-arrange';

export const STATUS_DISPLAY = {
  PENDING_VERIFICATION: { label: 'Awaiting approval', tone: 'amber' },
  PENDING_PAYMENT: { label: 'Awaiting payment', tone: 'orange' },
  PROCESSING: { label: 'In kitchen', tone: 'blue' },
  READY: { label: 'Ready', tone: 'purple' },
  SERVED: { label: 'Served', tone: 'emerald' },
};

const PAY_LABEL = { CASH: 'Cash', ONLINE: 'Online', SPLIT: 'Split', DUES: 'Dues' };
const clock = (d) => (d ? new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');

const Row = ({ label, value, strong, tone = '' }) => (
  <div className={`flex justify-between gap-2 ${strong ? 'font-black text-base' : 'text-sm'} ${tone}`}>
    <span className={strong ? '' : 'text-zinc-500'}>{label}</span>
    <span className="tabular-nums">{value}</span>
  </div>
);

const Section = ({ title, children, right }) => (
  <section className="px-4 py-3 border-b border-zinc-100 dark:border-zinc-800">
    {(title || right) && (
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[10px] uppercase tracking-wider font-bold text-zinc-400">{title}</h3>
        {right}
      </div>
    )}
    {children}
  </section>
);

/**
 * Right-hand details of one table bill (or counter order) on Active orders: every batch with its
 * items, the money, and every action. A full-screen sheet on phones.
 */
export function ActiveOrderPanel({
  group, summary, table, now, busyId, printing, perms, escEnabled,
  onClose, onApprove, onMarkServed, onServeItem, onCancel, onComp, onEdit,
  onAddItems, onMove, onFree, onCollect, onPrintKot, onPrintBill,
}) {
  const closeRef = useRef(null);
  const headingId = `aop-${group.key}`;

  // Focus lands in the panel when it opens or switches table, so the keyboard follows along
  useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, [group.key]);
  useEffect(() => {
    if (!escEnabled) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [escEnabled, onClose]);

  const first = group.orders[0];
  const title = group.table ? tableLabel(group.table) : orderPlaceLabel(first);
  const guest = !group.table ? orderGuestLabel(first) : '';
  const lastAt = group.orders[group.orders.length - 1]?.createdAt;
  const { dueTotal, pendingApproval } = summary;
  const staffCanBill = perms.role !== 'KITCHEN_STAFF';

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-labelledby={headingId}
      className="fixed inset-0 z-40 flex flex-col bg-white dark:bg-zinc-950 animate-in slide-in-from-right duration-200
        lg:static lg:inset-auto lg:z-auto lg:w-[440px] xl:w-[480px] lg:shrink-0 lg:border-l lg:border-zinc-200 lg:dark:border-zinc-800 lg:shadow-[-8px_0_24px_-16px_rgba(0,0,0,0.25)]"
    >
      {/* Header */}
      <div className="shrink-0 px-4 pt-3 pb-3 border-b border-zinc-200 dark:border-zinc-800">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 id={headingId} className="text-xl font-black leading-tight truncate">{title}</h2>
            <div className="mt-0.5 text-xs text-zinc-500">
              {group.table ? (table?.area ? `${table.area} · table ${table.tableNumber}` : 'Dine-in') : (guest || 'Counter order')}
              {' · '}since {clock(first?.createdAt)} ({elapsedLabel(first?.createdAt, now)})
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label="Close details"
            title="Close (Esc)"
            className="h-9 w-9 shrink-0 inline-flex items-center justify-center rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <Cancel01Icon size={18} />
          </button>
        </div>
        <div className="mt-2 flex items-center gap-1.5 flex-wrap">
          {group.tableSession?.pin && <Chip tone="indigo"><LockKeyIcon size={10} /> PIN {group.tableSession.pin}</Chip>}
          {summary.billPrintedAt && <Chip tone="zinc" title="The bill was printed for the guests">Bill printed {clock(summary.billPrintedAt)}</Chip>}
          {group.tableSessionId && !summary.tableBillOpen && <Chip tone="zinc">Bill closed</Chip>}
          {summary.settled && <Chip tone="emerald">Paid</Chip>}
          <CallCustomer phone={summary.phoneOrder?.customerPhone} name={summary.phoneOrder?.customerName} />
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button variant="outline" className="h-9 text-xs font-semibold" disabled={!summary.kitchenOrders.length || printing === 'kot'}
            title={summary.kitchenOrders.length ? 'Print the kitchen ticket again (marked REPRINT)' : 'Nothing has gone to the kitchen yet'}
            onClick={() => onPrintKot(summary.kitchenOrders)}>
            <PrinterIcon size={15} className="mr-1.5" /> {printing === 'kot' ? 'Printing…' : 'Print KOT'}
          </Button>
          <Button variant="outline" className="h-9 text-xs font-semibold" disabled={!staffCanBill || printing === 'bill'}
            title="Print the guest bill on the bill printer"
            onClick={onPrintBill}>
            <Invoice01Icon size={15} className="mr-1.5" /> {printing === 'bill' ? 'Printing…' : 'Print bill'}
          </Button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto overscroll-contain">
        {summary.refundDue > 0 && (
          <div className="mx-4 mt-3 rounded-lg border border-rose-300 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30 px-3 py-2 text-xs text-rose-800 dark:text-rose-200">
            <strong>Refund due ₹{summary.refundDue}.</strong> The kitchen couldn’t make items already paid for. Refund from the banner above the list.
          </div>
        )}

        {group.orders.map((order, idx) => {
          const status = STATUS_DISPLAY[order.status] || { label: order.status, tone: 'zinc' };
          const cooking = ['PROCESSING', 'READY'].includes(order.status);
          return (
            <Section
              key={order.id}
              title={`${group.orders.length > 1 ? `Batch ${idx + 1} · ` : ''}${orderRefLabel(order)} · ${clock(order.createdAt)}`}
              right={(
                <span className="flex items-center gap-1 flex-wrap justify-end">
                  {order.complimentaryOfId && <Chip tone="amber" title={order.complimentaryReason || ''}>Complimentary</Chip>}
                  {order.refundDue > 0 && <Chip tone="rose">Refund ₹{order.refundDue}</Chip>}
                  {order.paidAt && <Chip tone="emerald">Paid{order.paymentMethod ? ` · ${PAY_LABEL[order.paymentMethod] || order.paymentMethod}` : ''}</Chip>}
                  <Chip tone={status.tone}>{status.label}</Chip>
                  {['PROCESSING', 'READY', 'SERVED'].includes(order.status) && (
                    <button type="button" title="Print this batch's KOT again" aria-label={`Print KOT for ${orderRefLabel(order)}`}
                      onClick={() => onPrintKot([order])}
                      className="ml-0.5 h-6 w-6 inline-flex items-center justify-center rounded-md border border-zinc-200 dark:border-zinc-700 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800">
                      <PrinterIcon size={12} />
                    </button>
                  )}
                </span>
              )}
            >
              <ul className="space-y-1.5">
                {order.items.map((item, i) => {
                  const name = item.displayName || item.customName || item.menuItem?.name;
                  const mods = (item.modifiers || []).map(m => m.modifierOption?.name).filter(Boolean);
                  if (item.status === 'REJECTED') {
                    return (
                      <li key={item.id || i} className="text-sm">
                        <div className="flex justify-between text-zinc-400 line-through">
                          <span><span className="font-semibold inline-block w-7">{item.quantity}×</span>{name}</span>
                          <span className="tabular-nums">₹{item.priceAtOrder * item.quantity}</span>
                        </div>
                        <span className="ml-7 inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">Kitchen: {item.rejectReason}</span>
                      </li>
                    );
                  }
                  return (
                    <li key={item.id || i} className="text-sm">
                      <div className="flex justify-between items-start gap-2">
                        <span className={`leading-tight ${item.servedAt && order.status !== 'SERVED' ? 'text-zinc-400' : ''}`}>
                          <span className="font-semibold text-zinc-500 inline-block w-7">{item.quantity}×</span>{name}
                        </span>
                        <span className="text-zinc-500 tabular-nums shrink-0">{item.compValue != null ? 'Free' : `₹${item.priceAtOrder * item.quantity}`}</span>
                      </div>
                      {(mods.length > 0 || item.kitchenNotes) && (
                        <div className="ml-7 text-[11px] text-zinc-500 leading-snug">
                          {mods.length > 0 && <div>+ {mods.join(', ')}</div>}
                          {item.kitchenNotes && <div className="italic">Note: {item.kitchenNotes}</div>}
                        </div>
                      )}
                      {cooking && (
                        <div className="ml-7 mt-0.5">
                          {item.servedAt ? (
                            <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">Served {clock(item.servedAt)}</span>
                          ) : (item.readyAt || order.status === 'READY') && perms.canServe ? (
                            <button type="button" disabled={busyId === item.id} onClick={() => onServeItem(order, item)}
                              className="rounded border border-emerald-300 dark:border-emerald-700 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 disabled:opacity-50"
                              title="This item is ready. Mark it served.">
                              Ready · Serve
                            </button>
                          ) : item.readyAt ? (
                            <span className="text-[10px] font-bold text-purple-600 dark:text-purple-400">Ready</span>
                          ) : null}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
                <div className="flex gap-1.5 flex-wrap">
                  {order.status === 'PENDING_VERIFICATION' && (
                    <Button size="sm" className="h-7 text-[11px] bg-amber-500 hover:bg-amber-600 text-white" disabled={busyId === order.id} onClick={() => onApprove(order.id)}>
                      <Tick02Icon size={13} className="mr-1" /> Approve
                    </Button>
                  )}
                  {order.status === 'READY' && (
                    <Button size="sm" variant="outline" className="h-7 text-[11px]" disabled={busyId === order.id} onClick={() => onMarkServed(order.id)}>
                      Mark served
                    </Button>
                  )}
                  {perms.canCancel(order) && (order.status !== 'SERVED' || perms.isManager) && (
                    <Button size="sm" variant="outline" className="h-7 text-[11px] text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-900/50 dark:hover:bg-rose-950/30" onClick={() => onCancel({ ...order, table: group.table })}>
                      Cancel
                    </Button>
                  )}
                  {perms.canComp(order) && (
                    <Button size="sm" variant="outline" className="h-7 text-[11px]" title="Send free food in place of something that went wrong" onClick={() => onComp({ ...order, table: group.table })}>
                      <GiftIcon size={12} className="mr-1" /> Complimentary
                    </Button>
                  )}
                  {perms.isManager && !order.paidAt && !order.complimentaryOfId && ['PROCESSING', 'READY', 'SERVED', 'PENDING_PAYMENT'].includes(order.status) && (
                    <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => onEdit(order.id)}>
                      <Edit02Icon size={12} className="mr-1" /> Edit items
                    </Button>
                  )}
                </div>
                <span className="text-xs font-bold tabular-nums text-zinc-500">₹{order.totalAmount}</span>
              </div>
            </Section>
          );
        })}

        <Section title="Bill">
          <div className="space-y-1">
            {summary.subTotal > 0 && <Row label="Subtotal" value={`₹${summary.subTotal}`} />}
            {summary.discount > 0 && <Row label="Discount" value={`−₹${summary.discount}`} tone="text-emerald-700 dark:text-emerald-400" />}
            {summary.tax > 0 && <Row label="Tax" value={`₹${summary.tax}`} />}
            <Row label="Total" value={`₹${summary.billTotal}`} strong />
            {summary.paidTotal > 0 && <Row label="Paid" value={`₹${summary.paidTotal}`} tone="text-emerald-700 dark:text-emerald-400" />}
            <Row label="Due" value={`₹${dueTotal}`} strong tone={dueTotal > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'} />
          </div>
        </Section>

        <Section title="Timeline">
          <div className="space-y-1">
            <Row label="First order" value={clock(first?.createdAt)} />
            {group.orders.length > 1 && <Row label="Last order" value={clock(lastAt)} />}
            {summary.billPrintedAt && <Row label="Bill printed" value={clock(summary.billPrintedAt)} />}
            <Row label="Batches" value={group.orders.length} />
          </div>
        </Section>
      </div>

      {/* Footer actions */}
      <div className="shrink-0 p-3 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 flex flex-col gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {group.table && staffCanBill && (
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" className="h-9 text-xs font-semibold" title="Guests changed tables: shift this bill without cancelling anything" onClick={onMove}>
              <ArrowDataTransferHorizontalIcon size={15} className="mr-1.5" /> Move bill
            </Button>
            <Button variant="outline" className={`h-9 text-xs font-semibold ${dueTotal === 0 ? 'border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-400' : ''}`} title="Guests left: close the table so the next guests can sit" onClick={onFree}>
              <CheckmarkCircle02Icon size={15} className="mr-1.5" /> Free table
            </Button>
          </div>
        )}
        {group.table && (
          <Button variant="outline" className="w-full h-10 font-semibold" onClick={onAddItems}>
            <PlusSignIcon size={16} className="mr-2" /> Add items to {tableLabel(group.table)}
          </Button>
        )}
        {pendingApproval > 0 ? (
          <p className="text-xs text-amber-700 dark:text-amber-400 font-semibold text-center">Approve or cancel pending batches before billing.</p>
        ) : dueTotal > 0 ? (
          <Button className="w-full h-11 font-semibold bg-emerald-600 hover:bg-emerald-700 text-white" onClick={onCollect}>
            <Money01Icon size={18} className="mr-2" /> Collect ₹{dueTotal}
          </Button>
        ) : (
          <p className="text-xs text-zinc-500 text-center">All paid. Free the table when the guests leave.</p>
        )}
      </div>
    </aside>
  );
}
