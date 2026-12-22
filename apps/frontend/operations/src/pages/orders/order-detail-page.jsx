import React, { useRef, useState } from 'react';
import { Button, Badge } from '@smo/ui';
import {
  ArrowLeft01Icon, PrinterIcon, Edit02Icon, Shield01Icon, Loading03Icon, Invoice03Icon,
  Building02Icon, Cancel01Icon, MoneyReceive01Icon, AlertCircleIcon, CheckmarkCircle02Icon, GiftIcon,
} from 'hugeicons-react';
import api from '../../lib/api';
import { useAuthStore } from '../../store/authStore';
import { ComplimentaryDialog } from '../../components/pos/complimentary-dialog';
import { canGiveComplimentary } from '../../lib/complimentary';
import { Receipt } from '../../components/receipt';
import { printReceipt } from '../../lib/print-receipt';
import { OrderActivity } from '../../components/audit/order-activity';
import { useOrderPage } from './use-order-page';
import { statusTone } from './order-status';
import {
  explainMove, nextStep, statusLabel, friendlyStatusError, applyPath, actionHref, ACTION_LABEL,
} from '../../lib/order-flow';
import { tableLabel } from '../../lib/tables';
import { orderRef } from '../../lib/order-ref';

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const PAY_LABEL = { CASH: 'Cash', CARD: 'Card', UPI_OFFLINE: 'UPI', RAZORPAY: 'Online (UPI/Card)', DUES: 'Dues' };

// Statuses staff can pick in the override (earlier ones are only set by the system)
const OVERRIDE_TARGETS = ['PROCESSING', 'READY', 'SERVED', 'SETTLED', 'CANCELLED'];

/**
 * Says why a status change can't be made in one go, and what to do instead.
 * For a skipped step it offers to do every step in order.
 */
export const StatusMovePanel = ({ target, info, busy, onRun, onGo, onClose }) => {
  const skip = info.state === 'skip';
  const steps = info.path.length;
  return (
    <div
      role="alert"
      className={`rounded-lg border p-3 text-xs leading-relaxed ${skip
        ? 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-100'
        : 'border-zinc-300 bg-zinc-50 text-zinc-800 dark:border-zinc-700 dark:bg-zinc-800/60 dark:text-zinc-100'}`}
    >
      <p className="text-sm font-semibold flex items-center gap-1.5">
        <AlertCircleIcon size={15} className="shrink-0" />
        {skip ? `Can’t go straight to ${statusLabel(target)}` : `Can’t change to ${statusLabel(target)}`}
      </p>
      {info.why && <p className="mt-1"><span className="font-semibold">Why: </span>{info.why}</p>}
      {info.whatToDo && <p className="mt-0.5"><span className="font-semibold">What to do: </span>{info.whatToDo}</p>}
      {skip && <p className="mt-1 text-[11px] opacity-75">Steps: {info.path.map(statusLabel).join(' → ')}</p>}
      <div className="mt-2.5 flex flex-wrap gap-2">
        {skip && (
          <Button size="sm" disabled={busy} onClick={onRun} className="bg-amber-600 hover:bg-amber-700 text-white">
            {busy ? <><Loading03Icon size={14} className="animate-spin" /> Working…</> : steps === 2 ? 'Do both steps' : `Do all ${steps} steps`}
          </Button>
        )}
        {info.action && onGo && (
          <Button size="sm" variant="outline" disabled={busy} onClick={onGo}>{ACTION_LABEL[info.action]}</Button>
        )}
        <Button size="sm" variant="ghost" disabled={busy} onClick={onClose}>Close</Button>
      </div>
    </div>
  );
};

const Section = ({ title, children, className = '' }) => (
  <section className={`rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 ${className}`}>
    {title && <h2 className="px-4 pt-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">{title}</h2>}
    <div className="p-4">{children}</div>
  </section>
);

/**
 * /dashboard/orders/:orderId — one order: items, money, invoice, refunds, status and history.
 */
export const OrderDetailPage = () => {
  const { user } = useAuthStore();
  const isManager = ['SUPER_ADMIN', 'TENANT_ADMIN', 'STORE_MANAGER'].includes(user?.role);
  const { orderId, storeId, store, order, setOrder, error, query, detailPath, listPath, goBack, navigate } = useOrderPage();
  const [updating, setUpdating] = useState(false);
  const [comping, setComping] = useState(false);
  const [feedback, setFeedback] = useState({ text: '', error: false });
  // A status the user picked that needs explaining: { target, info }
  const [move, setMove] = useState(null);
  const receiptRef = useRef(null);

  /** Applies each status in `path` in turn; stops at the first refusal and says why */
  const runPath = async (path) => {
    setUpdating(true);
    setFeedback({ text: '', error: false });
    let last = order.status;
    const { done, error: err } = await applyPath(path, async (status) => {
      const res = await api.patch(`/stores/${storeId}/orders/${orderId}/status`, { status });
      const updated = res.data.data || {};
      last = updated.status || status;
      setOrder(prev => ({ ...prev, ...updated, status: last }));
      return updated;
    });
    setUpdating(false);
    setMove(null);
    if (err) {
      const so = done.length ? `Done: ${done.map(statusLabel).join(', ')}. Then stopped: ` : '';
      setFeedback({ text: so + friendlyStatusError(err, 'Could not change the status.'), error: true });
    } else {
      setFeedback({ text: `Order is now ${statusLabel(last)}.`, error: false });
    }
  };

  const pickStatus = (target) => {
    if (!order || updating) return;
    const info = explainMove(order, target, user?.role);
    if (info.state === 'current') return;
    if (info.state === 'ok') {
      setMove(null);
      // Cancelling needs a reason, collected on the cancel page
      if (target === 'CANCELLED') navigate(`/dashboard/orders/${orderId}/cancel${query}`);
      else runPath(info.path);
      return;
    }
    setFeedback({ text: '', error: false });
    setMove({ target, info });
  };

  const paid = Boolean(order?.paidAt) || order?.status === 'SETTLED';
  const items = order?.items || [];
  const canEdit = isManager && order && !order.complimentaryOfId && !['CANCELLED', 'SETTLED'].includes(order.status);

  return (
    <div className="flex flex-col gap-4 pb-12">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Button variant="outline" size="sm" onClick={() => goBack(listPath)} aria-label="Back to order history">
            <ArrowLeft01Icon size={16} />
          </Button>
          <div className="min-w-0">
            <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50 truncate">
              Order {orderRef(order || { id: orderId })}
              {order && <span className="font-normal text-zinc-500"> · {order.table ? tableLabel(order.table) : order.origin}</span>}
            </h1>
            {order && <p className="text-xs text-zinc-500">{new Date(order.createdAt).toLocaleString()} · {order.paymentModel}</p>}
          </div>
        </div>
        {order && <Badge className={`border-none shrink-0 ${statusTone(order.status)}`}>{statusLabel(order.status)}</Badge>}
      </div>

      {error && !order && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30 p-4 text-sm text-rose-700">{error}</div>
      )}
      {!order && !error && <div className="h-64 flex items-center justify-center text-zinc-400"><Loading03Icon size={24} className="animate-spin" /></div>}

      {feedback.text && (
        <div className={`rounded-xl border px-3 py-2 text-xs font-semibold flex items-center gap-2 ${feedback.error
          ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-900/40'
          : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-900/40'}`}>
          {feedback.error ? <AlertCircleIcon size={15} /> : <CheckmarkCircle02Icon size={15} />} {feedback.text}
        </div>
      )}

      {order && (
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] gap-4 items-start">
          <div className="flex flex-col gap-4 min-w-0">
            {order.status === 'CANCELLED' && order.cancelReason && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-800 dark:text-rose-300">
                <span className="font-semibold">Cancelled:</span> {order.cancelReason}
                {(order.cancelledBy?.name || order.cancelledAt) && (
                  <span className="block text-xs opacity-80">
                    {order.cancelledBy?.name ? `by ${order.cancelledBy.name}` : ''}
                    {order.cancelledAt ? ` · ${new Date(order.cancelledAt).toLocaleString()}` : ''}
                  </span>
                )}
              </div>
            )}

            {order.complimentaryOfId && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
                <span className="font-semibold">Complimentary:</span> free food worth {money(order.complimentaryValue)}, in place of order{' '}
                <button type="button" className="font-mono underline" onClick={() => navigate(`/dashboard/orders/${order.complimentaryOfId}${query}`)}>
                  #{order.complimentaryOfId.slice(-6).toUpperCase()}
                </button>
                {order.complimentaryReason && <span className="block text-xs opacity-80">Reason: {order.complimentaryReason}</span>}
              </div>
            )}

            {order.refundDue > 0 && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-800 dark:text-rose-300 flex items-center justify-between gap-3">
                <span><span className="font-semibold">Refund due:</span> {money(order.refundDue)} — the kitchen couldn’t make paid items</span>
                <Button size="sm" className="bg-rose-600 hover:bg-rose-700 text-white shrink-0" onClick={() => navigate(`/dashboard/orders/${orderId}/refund${query}`)}>Refund</Button>
              </div>
            )}

            <Section title="Items">
              <div className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
                {items.map((item, idx) => {
                  const rejected = item.status === 'REJECTED';
                  return (
                    <div key={item.id || idx} className={`py-2 flex justify-between gap-3 text-sm ${rejected ? 'text-zinc-400' : ''}`}>
                      <div className="min-w-0">
                        <div className={`font-medium flex items-center gap-1.5 flex-wrap ${rejected ? 'line-through' : ''}`}>
                          <span className="tabular-nums text-zinc-500">{item.quantity}×</span>
                          <span>{item.displayName || item.customName || item.menuItem?.name}</span>
                          {item.isCustom && <span className="px-1.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-800 dark:text-amber-300">Custom</span>}
                        </div>
                        {rejected && <div className="text-xs font-medium text-rose-600">Not made — {item.rejectReason}</div>}
                        {item.modifiers?.length > 0 && (
                          <div className="text-xs text-zinc-500 pl-6">{item.modifiers.map(m => m.modifierOption?.name || m.name).join(', ')}</div>
                        )}
                        {item.customIngredients?.length > 0 && (
                          <div className="text-xs text-zinc-500 pl-6">
                            {item.customIngredients.map(ing => `+${ing.name} (${ing.quantity}${ing.unit})`).join(', ')}
                          </div>
                        )}
                        {item.kitchenNotes && <p className="text-xs italic text-amber-700 dark:text-amber-400 pl-6">“{item.kitchenNotes}”</p>}
                      </div>
                      <div className={`font-medium tabular-nums shrink-0 ${rejected ? 'line-through' : ''}`}>{money(item.priceAtOrder * item.quantity)}</div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-3 pt-3 border-t border-zinc-200 dark:border-zinc-800 flex flex-col gap-1 text-sm">
                <div className="flex justify-between text-zinc-500"><span>Subtotal</span><span className="tabular-nums">{money(order.subTotal)}</span></div>
                {order.discountAmount > 0 && <div className="flex justify-between text-green-600"><span>Discount</span><span className="tabular-nums">−{money(order.discountAmount)}</span></div>}
                {order.walletDiscount > 0 && <div className="flex justify-between text-green-600"><span>Store credits</span><span className="tabular-nums">−{money(order.walletDiscount)}</span></div>}
                {order.invoice?.taxes?.length > 0 ? order.invoice.taxes.map(t => (
                  <div key={t.name} className="flex justify-between text-zinc-500"><span>{t.name} @ {t.rate}%</span><span className="tabular-nums">₹{Number(t.amount).toFixed(2)}</span></div>
                )) : (
                  <div className="flex justify-between text-zinc-500"><span>Taxes</span><span className="tabular-nums">{money(order.taxAmount)}</span></div>
                )}
                <div className="flex justify-between font-semibold text-base pt-2 mt-1 border-t border-zinc-200 dark:border-zinc-800"><span>Total</span><span className="tabular-nums">{money(order.totalAmount)}</span></div>
              </div>
            </Section>

            {(order.payments?.length > 0 || order.refunds?.length > 0) && (
              <Section title="Money">
                <div className="flex flex-col gap-1.5 text-sm">
                  {order.payments?.map(p => (
                    <div key={p.id} className="flex justify-between">
                      <span>
                        {PAY_LABEL[p.channel] || p.channel}
                        {p.channel === 'DUES' && p.duesAccount && <> · owed by {p.duesAccount.name}</>}
                        <span className="text-xs text-zinc-400"> · {p.paidAt ? new Date(p.paidAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                        {p.channel === 'DUES' && (
                          <span className="block text-xs text-zinc-500">
                            {p.duesGuest?.name ? `Guest ${p.duesGuest.name} · ` : ''}
                            {p.amount - (p.duesSettled || 0) - (p.duesReduced || 0) > 0
                              ? `${money(p.amount - (p.duesSettled || 0) - (p.duesReduced || 0))} still owed`
                              : 'Paid back'}
                          </span>
                        )}
                      </span>
                      <span className="tabular-nums">{money(p.amount)}</span>
                    </div>
                  ))}
                  {order.refunds?.map(r => (
                    <div key={r.id} className="flex justify-between text-rose-600">
                      <span>Refund · {PAY_LABEL[r.method] || r.method}{r.status === 'PENDING' ? ' (on its way)' : ''}</span>
                      <span className="tabular-nums">−{money(r.amount)}</span>
                    </div>
                  ))}
                </div>
              </Section>
            )}

            {isManager && (
              <Section title="Activity & change history">
                <OrderActivity storeId={storeId} orderId={orderId} />
              </Section>
            )}
          </div>

          <div className="flex flex-col gap-4">
            <Section title="Actions">
              <div className="flex flex-col gap-2">
                <Button onClick={() => printReceipt(receiptRef.current)}>
                  <PrinterIcon size={16} className="mr-2" /> Print receipt
                </Button>
                {paid && (
                  <>
                    <Button variant="outline" onClick={() => navigate(`/dashboard/orders/${orderId}/invoice${query}`)}>
                      <Invoice03Icon size={16} className="mr-2" />
                      {order.invoice ? `Invoice ${order.invoice.number}` : 'GST invoice'}
                    </Button>
                    <Button variant="outline" onClick={() => navigate(`/dashboard/orders/${orderId}/invoice${query}${query ? '&' : '?'}corporate=1`)}>
                      <Building02Icon size={16} className="mr-2" />
                      {order.invoice?.kind === 'CORPORATE' ? 'Change company details' : 'Corporate invoice'}
                    </Button>
                  </>
                )}
                {order.refundDue > 0 && (
                  <Button variant="outline" onClick={() => navigate(`/dashboard/orders/${orderId}/refund${query}`)}>
                    <MoneyReceive01Icon size={16} className="mr-2" /> Refund {money(order.refundDue)}
                  </Button>
                )}
                {canEdit && (
                  <Button
                    variant="outline"
                    onClick={() => navigate(`/dashboard/pos/orders/${orderId}/edit?store=${storeId}&returnTo=${encodeURIComponent(detailPath)}`)}
                  >
                    <Edit02Icon size={16} className="mr-2" /> Edit items
                  </Button>
                )}
                {canGiveComplimentary(user, order) && (
                  <Button variant="outline" title="Send free food in place of something that went wrong" onClick={() => setComping(true)}>
                    <GiftIcon size={16} className="mr-2" /> Complimentary
                  </Button>
                )}
                {isManager && !['CANCELLED', 'SETTLED'].includes(order.status) && !order.paidAt && (
                  <Button variant="outline" className="text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-900/50" onClick={() => navigate(`/dashboard/orders/${orderId}/cancel${query}`)}>
                    <Cancel01Icon size={16} className="mr-2" /> Cancel order
                  </Button>
                )}
              </div>
            </Section>

            {isManager && (
              <Section title="Change status">
                <p className="text-xs text-zinc-500 mb-3">
                  Now: <span className="font-semibold text-zinc-800 dark:text-zinc-200">{statusLabel(order.status)}</span>
                  {nextStep(order) && <> · Next step: <span className="font-semibold text-emerald-700 dark:text-emerald-400">{statusLabel(nextStep(order))}</span></>}
                  {order.status === 'SERVED' && !paid && <> · Next step: take the payment at checkout</>}
                </p>
                <div className="grid grid-cols-2 gap-1.5">
                  {OVERRIDE_TARGETS.map(st => {
                    const info = explainMove(order, st, user?.role);
                    const isNext = nextStep(order) === st && info.state === 'ok';
                    const picked = move?.target === st;
                    const look = info.state === 'current'
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-white dark:text-zinc-900 dark:border-white'
                      : info.state === 'skip'
                        ? 'bg-amber-50 text-amber-900 border-amber-300 hover:border-amber-500 dark:bg-amber-950/30 dark:text-amber-200 dark:border-amber-800/60'
                        : info.state === 'blocked'
                          ? 'bg-zinc-50 text-zinc-400 border-dashed border-zinc-300 dark:bg-zinc-900 dark:text-zinc-500 dark:border-zinc-700'
                          : isNext
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-400 hover:border-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-700'
                            : 'bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-200 dark:border-zinc-700 hover:border-zinc-400';
                    const hint = info.state === 'current' ? 'Now' : info.state === 'skip' ? 'Skips a step' : info.state === 'blocked' ? 'Not now — tap to see why' : isNext ? 'Next step' : '';
                    return (
                      <button
                        key={st}
                        type="button"
                        disabled={info.state === 'current' || updating}
                        aria-pressed={picked}
                        onClick={() => pickStatus(st)}
                        title={info.state === 'blocked' || info.state === 'skip' ? info.why : undefined}
                        className={`px-2 py-1.5 rounded-lg text-xs font-semibold border text-left disabled:cursor-default ${look} ${picked ? 'ring-2 ring-offset-1 ring-amber-400 dark:ring-offset-zinc-900' : ''} ${updating && info.state !== 'current' ? 'opacity-60' : ''}`}
                      >
                        {statusLabel(st)}
                        {hint && <span className="block text-[10px] font-normal opacity-80">{hint}</span>}
                      </button>
                    );
                  })}
                </div>
                {move && (
                  <div className="mt-3">
                    <StatusMovePanel
                      target={move.target}
                      info={move.info}
                      busy={updating}
                      onRun={() => runPath(move.info.path)}
                      onGo={move.info.action ? () => navigate(actionHref(move.info.action, order, query)) : null}
                      onClose={() => setMove(null)}
                    />
                  </div>
                )}
                <p className="mt-2 text-[11px] text-zinc-400 flex items-center gap-1"><Shield01Icon size={12} /> {user?.role.replace('_', ' ').toLowerCase()} · stock is updated automatically</p>
              </Section>
            )}
          </div>
        </div>
      )}

      <ComplimentaryDialog
        storeId={storeId}
        storeName={store?.name}
        order={comping ? order : null}
        onClose={() => setComping(false)}
        onSent={(created) => setFeedback({ text: `Complimentary order ${orderRef(created)} sent to the kitchen.`, error: false })}
      />

      {/* Printed through print-receipt; never shown */}
      <div style={{ display: 'none' }}>
        {order && <Receipt ref={receiptRef} order={order} storeData={store || { name: 'Scan My Order' }} />}
      </div>
    </div>
  );
};
