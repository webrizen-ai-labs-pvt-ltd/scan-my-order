import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Skeleton } from '@smo/ui';
import { Money01Icon, Search01Icon } from 'hugeicons-react';
import api from '../../lib/api';
import { usePos } from './pos-layout';
import { useAuthStore } from '../../store/authStore';
import { usePosCartStore } from '../../store/pos-cart-store';
import { CancelOrderDialog } from '../../components/pos/cancel-order-dialog';
import { ComplimentaryDialog } from '../../components/pos/complimentary-dialog';
import { canGiveComplimentary } from '../../lib/complimentary';
import { RefundDialog } from '../../components/pos/refund-dialog';
import { apiErrorMessage } from '../../components/pos/pos-toasts';
import { orderPlaceLabel, orderGuestLabel } from '../../lib/order-place';
import { MoveBillDialog, FreeTableDialog } from '../../components/tables/table-bill-actions';
import { tableLabel } from '../../lib/tables';
import { ActiveOrderCard } from '../../components/pos/active-order-card';
import { ActiveOrderPanel, STATUS_DISPLAY } from '../../components/pos/active-order-panel';
import { reprintKot, printGuestBill } from '../../components/pos/active-order-print';
import {
  groupActiveOrders, groupMatches, arrangeActiveGroups, summarizeGroup, elapsedLabel, orderRefLabel,
} from '../../components/pos/active-orders-arrange';

// STREAM_RECONNECTED: catch up after a dropped connection
const REFRESH_EVENTS = /^(ORDER_|PAYMENT_UPDATED|TABLE_SESSION_SETTLED|STREAM_RECONNECTED)/;

export const PosActiveOrdersPage = () => {
  const { storeId, store, subscribe, toast, data } = usePos();
  const setCartTable = usePosCartStore(s => s.setTableId);
  const cartLineCount = usePosCartStore(s => s.lines.length);
  const cartTableId = usePosCartStore(s => s.tableId);
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const isManager = ['SUPER_ADMIN', 'TENANT_ADMIN', 'STORE_MANAGER'].includes(user?.role);

  const [orders, setOrders] = useState(null);
  const [search, setSearch] = useState('');
  // Paid tables leave the list once collected; this shows them again (serve, complimentary...)
  const [showPaid, setShowPaid] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [comping, setComping] = useState(null); // order getting complimentary food
  const [moving, setMoving] = useState(null); // table whose bill is being moved
  const [freeing, setFreeing] = useState(null); // table being freed
  // Live table info (area, unpaid money) for a table on a card
  const liveTable = (table, dueTotal) => ({ ...table, ...(data.tables.find(t => t.id === table.id) || {}), unpaidTotal: dueTotal });
  const canServe = user?.role !== 'KITCHEN_STAFF';
  /** Hand one ready line to the guest while the rest of the order is still cooking */
  const serveItem = async (order, item) => {
    setBusyId(item.id);
    try {
      await api.post(`/stores/${storeId}/orders/${order.id}/items/${item.id}/served`);
      toast(`${item.quantity}× ${item.displayName || item.menuItem?.name} served`, 'success');
      fetchOrders();
    } catch (err) {
      toast(apiErrorMessage(err, 'Could not mark it served'), 'error');
    } finally {
      setBusyId(null);
    }
  };
  // Waiters only reject unapproved orders; cashiers and managers can cancel any unpaid order
  const canCancel = (order) => !order.paidAt && (user?.role !== 'WAITER' || order.status === 'PENDING_VERIFICATION');

  const fetchOrders = useCallback(async () => {
    try {
      const res = await api.get(`/stores/${storeId}/orders`);
      setOrders(res.data.data || []);
    } catch (err) {
      toast(apiErrorMessage(err, 'Failed to load orders'), 'error');
      setOrders(prev => prev || []);
    }
  }, [storeId, toast]);

  // Paid orders the kitchen couldn't fully make — the guest is owed money
  const [refundsDue, setRefundsDue] = useState([]);
  const [refunding, setRefunding] = useState(null); // { id, label }
  const canSeeRefunds = ['CASHIER', 'STORE_MANAGER', 'TENANT_ADMIN', 'SUPER_ADMIN'].includes(user?.role);
  const fetchRefunds = useCallback(async () => {
    if (!canSeeRefunds) return;
    try {
      const res = await api.get(`/stores/${storeId}/orders/refunds-due`);
      setRefundsDue(res.data.data || []);
    } catch { /* banner is optional */ }
  }, [storeId, canSeeRefunds]);

  useEffect(() => { fetchOrders(); fetchRefunds(); }, [fetchOrders, fetchRefunds]);
  useEffect(() => subscribe((msg) => {
    if (msg.type === 'ORDER_ITEMS_REJECTED' || msg.type === 'REFUND_UPDATED') fetchRefunds();
  }), [subscribe, fetchRefunds]);
  // A burst of live events (a big order, a bill settling) reloads once, not once per event
  useEffect(() => {
    let timer = null;
    const off = subscribe((msg) => {
      if (!REFRESH_EVENTS.test(msg.type)) return;
      clearTimeout(timer);
      timer = setTimeout(fetchOrders, 300);
    });
    return () => { clearTimeout(timer); off?.(); };
  }, [subscribe, fetchOrders]);

  // Every table bill, in a fixed floor order (new orders never reshuffle the cards)
  const allGroups = useMemo(() => groupActiveOrders(orders || []), [orders]);
  const term = search.trim();
  const groups = useMemo(() => (term ? allGroups.filter(g => groupMatches(g, term)) : allGroups), [allGroups, term]);
  const summaries = useMemo(() => new Map(allGroups.map(g => [g.key, summarizeGroup(g)])), [allGroups]);

  // Paid tables leave the list once collected. Search still finds them.
  const paidCount = useMemo(() => allGroups.filter(g => summaries.get(g.key).settled).length, [allGroups, summaries]);
  const sections = useMemo(() => {
    const shown = term || showPaid ? groups : groups.filter(g => !summaries.get(g.key).settled);
    return arrangeActiveGroups(shown, data.tables);
  }, [groups, summaries, term, showPaid, data.tables]);
  const shownCount = sections.reduce((n, s) => n + s.groups.length, 0);

  // Details panel: found again by key on every refresh; closes when its table leaves the list
  const [selectedKey, setSelectedKey] = useState(null);
  const selected = selectedKey ? allGroups.find(g => g.key === selectedKey) || null : null;
  const selectedGone = Boolean(selectedKey && orders && (!selected || (summaries.get(selected.key).settled && !showPaid && !term)));
  useEffect(() => { if (selectedGone) setSelectedKey(null); }, [selectedGone]);
  const closePanel = useCallback(() => setSelectedKey(null), []);
  const selectCard = useCallback((key) => setSelectedKey(k => (k === key ? null : key)), []);

  // "12m since first order" ticks once a minute
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);

  // Reprints and bills
  const [printing, setPrinting] = useState(null); // 'kot' | 'bill'
  const groupsRef = useRef(allGroups);
  groupsRef.current = allGroups;
  const printKot = useCallback(async (ordersToPrint) => {
    setPrinting('kot');
    try {
      const sent = await reprintKot({ storeId, storeName: store?.name, orders: ordersToPrint });
      toast(sent ? 'KOT sent to the printer' : 'No dishes here for this device\'s kitchen station', sent ? 'success' : 'info');
    } catch (err) {
      toast(apiErrorMessage(err, 'Could not print the KOT'), 'error');
    } finally {
      setPrinting(null);
    }
  }, [storeId, store?.name, toast]);
  const printKotForKey = useCallback((key) => {
    const g = groupsRef.current.find(x => x.key === key);
    if (g) printKot(summarizeGroup(g).kitchenOrders);
  }, [printKot]);
  const printBill = async (group, summary) => {
    if (!store) return;
    setPrinting('bill');
    try {
      await printGuestBill({ storeId, store, group, tableBillOpen: summary.tableBillOpen });
      toast('Bill sent to the printer', 'success');
      if (summary.tableBillOpen) fetchOrders();
    } catch (err) {
      toast(apiErrorMessage(err, 'Could not print the bill'), 'error');
    } finally {
      setPrinting(null);
    }
  };

  const approve = async (orderId) => {
    setBusyId(orderId);
    try {
      await api.patch(`/stores/${storeId}/orders/${orderId}/verify`);
      fetchOrders();
    } catch (err) {
      toast(apiErrorMessage(err, 'Failed to approve order'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  // New items for a seated table go on a new batch in the same session — no PIN needed
  const addItemsToTable = (table) => {
    if (cartLineCount > 0 && cartTableId && cartTableId !== table.id) {
      const from = data.tables.find(t => t.id === cartTableId);
      toast(`Cart moved${from ? ` from ${tableLabel(from)}` : ''} to ${tableLabel(table)}`, 'info');
    }
    setCartTable(table.id);
    navigate('/dashboard/pos');
  };

  const markServed = async (orderId) => {
    setBusyId(orderId);
    try {
      await api.patch(`/stores/${storeId}/orders/${orderId}/status`, { status: 'SERVED' });
      fetchOrders();
    } catch (err) {
      toast(apiErrorMessage(err, 'Failed to update order'), 'error');
    } finally {
      setBusyId(null);
    }
  };

  if (orders === null) {
    return (
      <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {[1, 2, 3].map(i => <Skeleton key={i} className="h-48 rounded-xl" />)}
      </div>
    );
  }

  // Plain values for each card, so a card only re-renders when what it shows changed
  const cardFor = (group) => {
    const sm = summaries.get(group.key);
    const first = group.orders[0];
    const chips = [];
    if (sm.pendingApproval) chips.push({ label: `${sm.pendingApproval} to approve`, tone: 'amber' });
    if (sm.counts.PENDING_PAYMENT) chips.push({ label: STATUS_DISPLAY.PENDING_PAYMENT.label, tone: 'orange' });
    if (sm.counts.READY) chips.push({ label: `${sm.counts.READY} ready`, tone: 'purple' });
    if (sm.counts.PROCESSING) chips.push({ label: STATUS_DISPLAY.PROCESSING.label, tone: 'blue' });
    if (!chips.length && sm.counts.SERVED) chips.push({ label: 'Served', tone: 'emerald' });
    if (sm.refundDue > 0) chips.push({ label: `Refund ₹${sm.refundDue}`, tone: 'rose' });
    if (sm.billPrintedAt) chips.push({ label: 'Bill printed', tone: 'zinc' });
    if (sm.settled) chips.push({ label: 'Paid', tone: 'emerald' });
    const card = {
      key: group.key,
      title: group.table ? tableLabel(group.table) : orderPlaceLabel(first),
      sub: group.table
        ? (sm.phoneOrder?.customerName || '')
        : [orderRefLabel(first), orderGuestLabel(first)].filter(Boolean).join(' · '),
      pin: group.tableSession?.pin || null,
      due: sm.dueTotal,
      total: sm.billTotal,
      batches: group.orders.length,
      canKot: sm.kitchenOrders.length > 0,
      chips,
    };
    card.sig = JSON.stringify(card);
    return card;
  };

  const selectedSummary = selected ? summaries.get(selected.key) : null;
  const dialogOpen = Boolean(cancelling || comping || moving || freeing || refunding);
  const panelOpen = Boolean(selected && !selectedGone);

  return (
    <div className="h-full flex overflow-hidden">
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden p-4">
        {refundsDue.length > 0 && (
          <div className="mb-4 shrink-0 rounded-xl border border-rose-300 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/30 p-3">
            <div className="text-sm font-black text-rose-800 dark:text-rose-200">
              Refunds due · ₹{refundsDue.reduce((s, o) => s + o.refundDue, 0)}
            </div>
            <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80 mb-2">
              The kitchen couldn’t make items that were already paid for. Refund these guests.
            </p>
            <div className="flex flex-col gap-1">
              {refundsDue.map(o => (
                <div key={o.id} className="flex items-center justify-between gap-2 text-xs text-rose-900 dark:text-rose-200">
                  <span className="min-w-0 truncate">
                    <strong>{o.table ? tableLabel(o.table) : 'Takeaway'}</strong> · {orderRefLabel(o)} ·{' '}
                    {o.items.map(i => `${i.quantity}× ${i.displayName}`).join(', ')}
                    {o.items[0]?.rejectReason ? ` (${o.items[0].rejectReason})` : ''}
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="font-black tabular-nums">₹{o.refundDue}</span>
                    <button
                      type="button"
                      onClick={() => setRefunding({ id: o.id, label: `${o.table ? tableLabel(o.table) : 'Takeaway'} · ${orderRefLabel(o)}` })}
                      className="h-7 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold"
                    >
                      Refund
                    </button>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        <div className="mb-3 shrink-0 flex items-center gap-2">
          <div className="relative flex-1">
            <Search01Icon className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" size={18} />
            <input
              type="text"
              aria-label="Search orders"
              placeholder="Search by table, PIN, order number or phone…"
              className="w-full pl-10 pr-4 py-2 border rounded-lg bg-white dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {paidCount > 0 && !term && (
            <button
              type="button"
              aria-pressed={showPaid}
              onClick={() => setShowPaid(v => !v)}
              title={showPaid ? 'Hide paid tables' : 'Show tables already paid, still being served'}
              className={`h-10 shrink-0 rounded-lg border px-3 text-xs font-semibold transition-colors ${showPaid
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800'}`}
            >
              {showPaid ? 'Hide paid' : `Paid (${paidCount})`}
            </button>
          )}
        </div>

        {shownCount === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800">
            <Money01Icon size={48} className="text-zinc-300 mb-4" />
            <h3 className="text-lg font-medium">{term ? 'No matching orders' : 'No active orders'}</h3>
            {!term && paidCount > 0 && <p className="mt-1 text-sm text-zinc-500">All bills are collected.</p>}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto pr-1 pb-6 space-y-4">
            {sections.map(section => (
              <section key={section.key} aria-label={section.title}>
                {(sections.length > 1 || section.key.startsWith('area_')) && (
                  <h2 className="mb-2 flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    {section.title}
                    <span className="rounded-full bg-zinc-200 dark:bg-zinc-800 px-1.5 text-[10px] text-zinc-600 dark:text-zinc-300">{section.groups.length}</span>
                  </h2>
                )}
                <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${panelOpen ? 'lg:grid-cols-1 xl:grid-cols-2 2xl:grid-cols-3' : 'lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5'}`}>
                  {section.groups.map(group => (
                    <ActiveOrderCard
                      key={group.key}
                      card={cardFor(group)}
                      elapsed={elapsedLabel(group.firstAt, now)}
                      selected={group.key === selectedKey}
                      onSelect={selectCard}
                      onPrintKot={printKotForKey}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {panelOpen && (
        <ActiveOrderPanel
          group={selected}
          summary={selectedSummary}
          table={selected.table ? liveTable(selected.table, selectedSummary.dueTotal) : null}
          now={now}
          busyId={busyId}
          printing={printing}
          escEnabled={!dialogOpen}
          perms={{
            role: user?.role,
            isManager,
            canServe,
            canCancel,
            canComp: (order) => canGiveComplimentary(user, order),
          }}
          onClose={closePanel}
          onApprove={approve}
          onMarkServed={markServed}
          onServeItem={serveItem}
          onCancel={setCancelling}
          onComp={setComping}
          onEdit={(orderId) => navigate(`/dashboard/pos/orders/${orderId}/edit`)}
          onAddItems={() => addItemsToTable(selected.table)}
          onMove={() => setMoving(liveTable(selected.table, selectedSummary.dueTotal))}
          onFree={() => setFreeing(liveTable(selected.table, selectedSummary.dueTotal))}
          onCollect={() => navigate(selectedSummary.collectHref)}
          onPrintKot={printKot}
          onPrintBill={() => printBill(selected, selectedSummary)}
        />
      )}

      <RefundDialog
        storeId={storeId}
        orderId={refunding?.id || null}
        label={refunding?.label}
        onClose={() => setRefunding(null)}
        onChanged={(result) => {
          if (result.refundDue === 0) toast('Guest fully refunded', 'success');
          fetchRefunds();
          fetchOrders();
        }}
      />

      <ComplimentaryDialog
        storeId={storeId}
        storeName={store?.name}
        order={comping}
        menu={data.menu}
        onClose={() => setComping(null)}
        onSent={() => {
          toast('Complimentary order sent to the kitchen', 'success');
          fetchOrders();
        }}
      />

      <MoveBillDialog
        storeId={storeId}
        fromTable={moving}
        tables={data.tables}
        onClose={() => setMoving(null)}
        onMoved={(r) => {
          toast(r.mode === 'JOINED' ? `Bills joined on ${tableLabel(r.to)}` : `Bill moved from ${tableLabel(r.from)} to ${tableLabel(r.to)}`, 'success');
          fetchOrders();
          data.refreshTables();
        }}
      />

      <FreeTableDialog
        storeId={storeId}
        table={freeing}
        role={user?.role}
        onClose={() => setFreeing(null)}
        onFreed={(r) => {
          toast(r.cancelledOrders ? `${tableLabel(freeing)} freed · ${r.cancelledOrders} unpaid cancelled` : `${tableLabel(freeing)} is free`, 'success');
          fetchOrders();
          data.refreshTables();
        }}
      />

      <CancelOrderDialog
        storeId={storeId}
        order={cancelling}
        onClose={() => setCancelling(null)}
        onCancelled={(_, reason) => {
          toast(`Order ${orderRefLabel(cancelling)} cancelled — ${reason}`, 'info');
          fetchOrders();
          data.refreshTables();
        }}
      />
    </div>
  );
};
