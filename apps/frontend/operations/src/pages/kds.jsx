import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';
import { Button, Select, SelectTrigger, SelectValue, SelectContent, SelectItem, Skeleton } from '@smo/ui';
import { Store01Icon, Clock01Icon, Tick02Icon, Cancel01Icon, Alert01Icon, CheckmarkBadge01Icon, PrinterIcon } from 'hugeicons-react';
import { initAudioUnlock, playNotificationChime } from '@smo/shared/audio';
import { useStoreSound } from '../hooks/use-store-sound';
import { KitchenRejectDialog } from '../components/kds/kitchen-reject-dialog';
import { KdsPrintPanel } from '../components/kds/kds-print-panel';
import { subscribeStore } from '../lib/live-stream';
import { orderPlaceLabel, orderGuestLabel } from '../lib/order-place';
import { orderRef } from '../lib/order-ref';
import { printStationTicket, printTableShift, printsHere, findStation, wasPrinted, markPrinted, readPrintSettings, savePrintSettings } from '../lib/kitchen-ticket';
import { usePrintStations, loadPrintStations } from '../lib/use-print-stations';
import { friendlyStatusError } from '../lib/order-flow';

/** 12m · 4h 46m · 2d 3h — compact wait time for kitchen tickets */
function formatWait(minutes) {
  const m = Math.max(0, Math.floor(minutes));
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d}d ${h % 24}h` : `${d}d`;
}

// Tickets wrap to however many ~300px columns fit, whatever the screen or zoom
const TICKET_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4 items-start auto-rows-max';

// Specialized Toast for KDS (Large, High Contrast)
const KdsToast = ({ message, type, onClose }) => {
  const [isVisible, setIsVisible] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsVisible(false);
      onClose();
    }, 4000);
    return () => clearTimeout(timer);
  }, [onClose]);

  if (!isVisible) return null;

  const config = {
    success: { bg: 'bg-green-500', text: 'text-white', icon: Tick02Icon },
    error: { bg: 'bg-red-600', text: 'text-white', icon: Cancel01Icon },
    info: { bg: 'bg-blue-600', text: 'text-white', icon: Alert01Icon },
  }[type] || config.info;

  const Icon = config.icon;

  return (
    <div className={`fixed bottom-8 left-1/2 -translate-x-1/2 z-50 flex items-center gap-4 px-6 py-4 rounded-full shadow-2xl animate-bounce-up ${config.bg}`}>
      <Icon size={28} className={config.text} />
      <span className={`text-xl font-bold tracking-wide ${config.text}`}>{message}</span>
    </div>
  );
};

export const KDS = () => {
  const { user, token } = useAuthStore();
  // Waiters watch the kitchen board to know what's cooking and ready; the kitchen's buttons are hidden
  // (the API refuses those actions for them too)
  const viewOnly = user?.role === 'WAITER';
  const [stores, setStores] = useState([]);
  const [selectedStoreId, setSelectedStoreId] = useState(user?.store?.id || null);

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState(null);
  // View Mode
  const [viewMode, setViewMode] = useState('ORDER'); // 'ORDER', 'TABLE', 'ITEM'
  
  // UI Zoom Control
  const [zoom, setZoom] = useState(1);
  
  // Track tickets that are animating away
  const [completingTickets, setCompletingTickets] = useState(new Set());
  const [rejectingOrder, setRejectingOrder] = useState(null);
  const [delayMenuFor, setDelayMenuFor] = useState(null);
  // Tickets this screen marked ready in the last few minutes, so an accidental tap can be recalled
  const [recentlyReady, setRecentlyReady] = useState([]); // [{ id, label, at }]
  const [streamStatus, setStreamStatus] = useState('connecting');
  const ordersRef = useRef([]);

  // Kitchen ticket printing (settings belong to this device, e.g. the kitchen PC)
  const [printSettings, setPrintSettings] = useState(() => readPrintSettings(user?.store?.id || 'default'));
  const [printPanelOpen, setPrintPanelOpen] = useState(false);
  const [printedVersion, setPrintedVersion] = useState(0); // re-count unprinted after printing
  const printSettingsRef = useRef(printSettings);
  const pendingPrints = useRef(new Map()); // orderId -> time the kitchen got it
  printSettingsRef.current = printSettings;

  const showToast = (message, type = 'info') => setToast({ message, type });

  const fetchOrders = useCallback(async (storeIdToFetch, silent = false) => {
    if (!storeIdToFetch) return;
    if (!silent) setLoading(true);
    setError('');
    
    try {
      const res = await api.get(`/stores/${storeIdToFetch}/orders/kds`);
      if (res.data.success) {
        setOrders(res.data.data);
        return res.data.data;
      }
    } catch (err) {
      setError('Failed to connect to KDS server');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user?.store) {
      api.get('/stores').then(res => {
        if (res.data.success && res.data.data.length > 0) {
          setStores(res.data.data);
          if (!selectedStoreId) setSelectedStoreId(res.data.data[0].id);
        }
      });
    }
  }, [user]);

  useEffect(() => {
    initAudioUnlock();
  }, []);

  // A printer that failed: say so on the board
  useEffect(() => {
    const onError = (e) => showToast(e.detail?.message || 'Printing failed', 'error');
    window.addEventListener('smo-print-error', onError);
    return () => window.removeEventListener('smo-print-error', onError);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (selectedStoreId) setPrintSettings(readPrintSettings(selectedStoreId));
  }, [selectedStoreId]);

  const updatePrintSettings = (changes) => {
    setPrintSettings(prev => {
      const next = { ...prev, ...changes };
      savePrintSettings(selectedStoreId, next);
      return next;
    });
  };

  const storeName = user?.store?.name || stores.find(s => s.id === selectedStoreId)?.name || '';

  const storeNameRef = useRef(storeName);
  storeNameRef.current = storeName;

  /** Prints one ticket and remembers it on this device */
  // Print stations: this screen prints only its own station's dishes (all of them when none is picked)
  const printStations = usePrintStations(selectedStoreId);
  const printStationsRef = useRef(printStations);
  printStationsRef.current = printStations;
  const myStation = findStation(printStations, printSettings.stationId);

  const printTicket = useCallback((order, { reprint = false } = {}) => {
    printStationTicket(order, { stations: printStationsRef.current, settings: printSettingsRef.current, storeName, reprint });
    markPrinted(selectedStoreId, order.id);
    setPrintedVersion(v => v + 1);
  }, [storeName, selectedStoreId]);

  // New kitchen orders print once they appear on the board (with their full item details)
  useEffect(() => {
    if (viewOnly || !printSettings.autoPrint || pendingPrints.current.size === 0) return;
    for (const [id, since] of pendingPrints.current) {
      const order = orders.find(o => o.id === id);
      if (order) {
        if (!wasPrinted(selectedStoreId, id)) printTicket(order);
        pendingPrints.current.delete(id);
      } else if (Date.now() - since > 60000) {
        pendingPrints.current.delete(id); // cancelled or already done before it reached this screen
      }
    }
  }, [orders, printSettings.autoPrint, selectedStoreId, printTicket, viewOnly]);

  // Tickets on the board that this device hasn't printed (e.g. came in while it was off)
  const unprinted = useMemo(
    () => (printSettings.autoPrint && !viewOnly ? orders.filter(o => !wasPrinted(selectedStoreId, o.id) && printsHere(o, { stations: printStations, settings: printSettings })) : []),
    [orders, printSettings, selectedStoreId, printedVersion, printStations, viewOnly] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => { ordersRef.current = orders; }, [orders]);

  useEffect(() => {
    if (!selectedStoreId) return undefined;
    fetchOrders(selectedStoreId);

    // Shared live connection (reconnects by itself, see lib/live-stream)
    const unsubscribe = subscribeStore(selectedStoreId, async (data) => {
      if (data.type === 'ORDER_PROCESSING' || data.type === 'KITCHEN_ALERT') {
        playNotificationChime({ haptic: true });
        if (data.type === 'ORDER_PROCESSING' && data.data?.id && printSettingsRef.current.autoPrint) {
          pendingPrints.current.set(data.data.id, Date.now());
        }
        fetchOrders(selectedStoreId, true);
      } else if (data.type === 'TABLE_MOVED') {
        // The board itself updates through ORDER_UPDATED; the paper needs a slip
        if (viewOnly) return;
        const stations = await loadPrintStations(selectedStoreId);
        const settings = printSettingsRef.current;
        printTableShift(selectedStoreId, data.data, { auto: settings.autoPrint, stations, settings, storeName: storeNameRef.current });
      } else if (data.type === 'STREAM_RECONNECTED') {
        // Back after a drop: reload the board and treat orders that arrived meanwhile as new
        const before = new Set(ordersRef.current.map(o => o.id));
        const fresh = await fetchOrders(selectedStoreId, true);
        const arrived = (fresh || []).filter(o => !before.has(o.id));
        if (arrived.length > 0) {
          playNotificationChime({ haptic: true });
          if (printSettingsRef.current.autoPrint) arrived.forEach(o => pendingPrints.current.set(o.id, Date.now()));
        }
      } else if (['ORDER_READY', 'ORDER_CANCELLED', 'ORDER_UPDATED', 'ORDER_ITEMS_REJECTED', 'ORDER_RECALLED', 'ORDER_ITEM_READY', 'ORDER_DELAYED'].includes(data.type)) {
        fetchOrders(selectedStoreId, true);
      }
    }, setStreamStatus);

    // Last line of defence: refresh the board quietly every 90 s
    const safety = setInterval(() => fetchOrders(selectedStoreId, true), 90000);
    return () => { unsubscribe(); clearInterval(safety); };
  }, [selectedStoreId, token, fetchOrders, viewOnly]);

  const markAsReady = async (orderId) => {
    // 1. Trigger micro-interaction (slide away / green flash)
    setCompletingTickets(prev => new Set(prev).add(orderId));
    
    try {
      await api.patch(`/stores/${selectedStoreId}/orders/${orderId}/status`, { status: 'READY' });
      
      // 2. Remove from state after animation completes
      setTimeout(() => {
         setOrders(prev => prev.filter(o => o.id !== orderId));
         setCompletingTickets(prev => {
           const newSet = new Set(prev);
           newSet.delete(orderId);
           return newSet;
         });
         showToast(`Order ${orderRef(orders.find(o => o.id === orderId) || { id: orderId })} marked Ready`, 'success');
         rememberReady(orderId);
      }, 400); // 400ms CSS animation match
      
    } catch (err) {
      console.error(err);
      showToast(friendlyStatusError(err, 'Could not mark this order Ready'), 'error');
      // Revert animation state
      setCompletingTickets(prev => {
         const newSet = new Set(prev);
         newSet.delete(orderId);
         return newSet;
      });
    }
  };

  // "#27 · Table 4": the order number first, as staff call it out
  const ticketLabel = (order, orderId) => [orderRef(order || { id: orderId }), order?.table || order?.pickupNumber != null ? orderPlaceLabel(order) : null].filter(Boolean).join(' · ');

  const rememberReady = (orderId) => {
    const ticket = orders.find(o => o.id === orderId);
    setRecentlyReady(prev => [{ id: orderId, label: ticketLabel(ticket, orderId), at: Date.now() }, ...prev.filter(r => r.id !== orderId)].slice(0, 6));
  };

  const recall = async (orderId) => {
    try {
      await api.post(`/stores/${selectedStoreId}/orders/${orderId}/recall`);
      showToast('Ticket recalled to the kitchen', 'info');
      fetchOrders(selectedStoreId, true);
    } catch (err) {
      showToast(err?.response?.data?.error?.message || 'Could not recall', 'error');
    } finally {
      setRecentlyReady(prev => prev.filter(r => r.id !== orderId));
    }
  };

  useStoreSound(selectedStoreId);

  const toggleItemReady = async (order, item) => {
    const ready = !item.readyAt;
    // Optimistic tick; the stream refresh confirms it
    setOrders(prev => prev.map(o => (o.id !== order.id ? o : {
      ...o,
      items: o.items.map(i => (i.id === item.id ? { ...i, readyAt: ready ? new Date().toISOString() : null } : i)),
    })));
    try {
      const res = await api.post(`/stores/${selectedStoreId}/orders/${order.id}/items/${item.id}/ready`, { ready });
      if (res.data.data?.status === 'READY') {
        showToast(`All items ready: ${ticketLabel(order, order.id)} sent to the pass`, 'success');
        rememberReady(order.id);
      }
      fetchOrders(selectedStoreId, true);
    } catch (err) {
      showToast(err?.response?.data?.error?.message || 'Could not update item', 'error');
      fetchOrders(selectedStoreId, true);
    }
  };

  const announceDelay = async (order, minutes) => {
    setDelayMenuFor(null);
    try {
      await api.post(`/stores/${selectedStoreId}/orders/${order.id}/delay`, { minutes });
      showToast(`Guest and waiter told: +${minutes} min`, 'info');
      fetchOrders(selectedStoreId, true);
    } catch (err) {
      showToast(err?.response?.data?.error?.message || 'Could not send delay notice', 'error');
    }
  };

  // Recall is only possible for 5 minutes after "Mark ready"
  useEffect(() => {
    if (recentlyReady.length === 0) return undefined;
    const timer = setInterval(() => setRecentlyReady(prev => prev.filter(r => Date.now() - r.at < 5 * 60 * 1000)), 15000);
    return () => clearInterval(timer);
  }, [recentlyReady.length]);

  // Helper to calculate time waiting
  const getWaitTime = (createdAt) => {
    return Math.floor((new Date() - new Date(createdAt)) / 60000);
  };

  // Grouping Logic
  const groupedByTable = useMemo(() => {
    if (viewMode !== 'TABLE') return {};
    const groups = {};
    orders.forEach(order => {
      const tableKey = orderPlaceLabel(order);
      if (!groups[tableKey]) groups[tableKey] = { orders: [], oldestWait: 0 };
      groups[tableKey].orders.push(order);
      const wait = getWaitTime(order.createdAt);
      if (wait > groups[tableKey].oldestWait) groups[tableKey].oldestWait = wait;
    });
    return groups;
  }, [orders, viewMode]);
  
  const groupedByItem = useMemo(() => {
    if (viewMode !== 'ITEM') return [];
    const itemMap = {};
    orders.forEach(order => {
      order.items.forEach(item => {
        if (item.status === 'REJECTED') return;
        // Create a unique key for the item + modifiers + custom ingredients
        const modKey = (item.modifiers || []).map(m => m.modifierOption?.name).sort().join('|');
        const ingKey = (item.customIngredients || []).map(i => `${i.name}:${i.quantity}`).sort().join('|');
        const itemName = item.customName || item.menuItem?.name || 'Item';
        const key = `${item.isCustom ? 'custom_' + itemName : (item.menuItem?.id || 'item')}-${modKey}-${ingKey}`;
        if (!itemMap[key]) {
          itemMap[key] = {
            name: itemName,
            isCustom: item.isCustom,
            menuItem: item.menuItem,
            modifiers: item.modifiers || [],
            customIngredients: item.customIngredients || [],
            quantity: 0,
            dietary: item.menuItem?.dietary || 'VEG'
          };
        }
        itemMap[key].quantity += item.quantity;
      });
    });
    return Object.values(itemMap).sort((a, b) => b.quantity - a.quantity);
  }, [orders, viewMode]);

  // Force re-render every minute so timers update
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick(t => t + 1), 60000);
    return () => clearInterval(timer);
  }, []);

  const renderOrderCard = (order) => {
    const waitTime = getWaitTime(order.createdAt);
    const isLate = waitTime >= 15; // >15 mins turns header red
    const isCompleting = completingTickets.has(order.id);
    
    return (
      <div 
        key={order.id} 
        className={`
          relative rounded-xl overflow-hidden flex flex-col shadow-xl transition-all duration-400 ease-in-out
          ${isCompleting ? 'scale-95 opacity-0 translate-y-4 bg-green-900' : 'scale-100 opacity-100 translate-y-0 bg-zinc-900 border border-zinc-800'}
        `}
      >
        {/* Ticket Header */}
        <div className={`px-4 py-3 flex justify-between items-start transition-colors ${
            isCompleting ? 'bg-green-600' :
            isLate ? 'bg-red-600 border-b-2 border-red-800 shadow-[inset_0_-5px_10px_rgba(0,0,0,0.2)]' 
                   : 'bg-zinc-800 border-b border-zinc-700'
          }`}>
          <div>
            <span className={`text-[10px] uppercase tracking-widest font-bold block mb-0.5 ${isLate || isCompleting ? 'text-white/80' : 'text-zinc-400'}`}>
              {order.type.replace('_', ' ')}
            </span>
            <span className="flex items-center gap-2">
              {/* The daily order number, big: what the kitchen and waiters call out */}
              <span className="rounded-md bg-white px-2 py-0.5 text-2xl font-black leading-none tabular-nums text-zinc-900" title="Order number">
                {orderRef(order)}
              </span>
              <span className="text-xl font-bold text-white leading-none">
                {orderPlaceLabel(order)}
              </span>
            </span>
            {order.guestPayMethod === 'UPI' && !order.paidAt && (
              <span className="mt-1 inline-block rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-950">UPI not confirmed yet</span>
            )}
            {order.complimentaryOfId && (
              <span className="mt-1 inline-block rounded bg-amber-400 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-amber-950">
                Complimentary{order.complimentaryReason ? ` · ${order.complimentaryReason}` : ''}
              </span>
            )}
            {orderGuestLabel(order) && (
              <span className={`mt-1 block text-[11px] font-medium ${isLate || isCompleting ? 'text-white/80' : 'text-zinc-400'}`}>{orderGuestLabel(order)}</span>
            )}
          </div>
          <div className="flex flex-col items-end gap-1.5">
          <div className="flex items-center gap-2">
          {!viewOnly && <button
            type="button"
            onClick={() => printTicket(order, { reprint: wasPrinted(selectedStoreId, order.id) })}
            title={wasPrinted(selectedStoreId, order.id) ? 'Print this ticket again' : 'Print this ticket'}
            aria-label="Print ticket"
            className={`p-1 rounded-md ${isLate || isCompleting ? 'text-white/80 hover:bg-black/25' : 'text-zinc-400 hover:text-white hover:bg-zinc-700'}`}
          >
            <PrinterIcon size={18} />
          </button>}
          <div className={`flex flex-col items-end ${isLate ? 'animate-pulse' : ''}`}>
            <div className={`flex items-center gap-1 font-mono text-lg font-bold whitespace-nowrap ${isLate || isCompleting ? 'text-white' : 'text-zinc-300'}`}>
              <Clock01Icon size={18} className={isLate ? 'text-red-200' : 'text-zinc-500'} />
              {formatWait(waitTime)}
            </div>
          </div>
          </div>
          {viewOnly ? (order.delayMinutes > 0 && (
            <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-black/25 text-white/90">Running late +{order.delayMinutes}m</span>
          )) : <div className="relative">
            <button
              type="button"
              onClick={() => setDelayMenuFor(delayMenuFor === order.id ? null : order.id)}
              disabled={isCompleting}
              title="Tell the waiter and guest this order is running late"
              className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-black/25 text-white/90 hover:bg-black/40"
            >
              {order.delayMinutes > 0 ? `Told +${order.delayMinutes}m · more` : 'Running late?'}
            </button>
            {delayMenuFor === order.id && (
              <div className="absolute right-0 top-full mt-1 z-20 flex gap-1 p-1.5 rounded-lg bg-zinc-950 border border-zinc-700 shadow-xl">
                {[5, 10, 15, 20, 30].map(m => (
                  <button key={m} type="button" onClick={() => announceDelay(order, m)} className="px-2.5 py-1.5 rounded-md text-sm font-bold bg-zinc-800 hover:bg-amber-500 hover:text-zinc-950 text-white">
                    +{m}
                  </button>
                ))}
              </div>
            )}
          </div>}
          </div>
        </div>
      
        {/* Ticket Items */}
        <div className="flex-1 p-4 space-y-4 bg-zinc-900">
          {order.items.map((item, idx) => item.status === 'REJECTED' ? (
            <div key={item.id || idx} className="relative pl-10 border-b border-zinc-800/80 pb-4 last:border-0 last:pb-0 opacity-60">
              <div className="absolute left-0 top-0 w-7 h-7 bg-zinc-700 text-zinc-400 font-bold rounded-md flex items-center justify-center text-sm line-through">
                {item.quantity}
              </div>
              <h3 className="font-semibold text-lg leading-tight text-zinc-400 line-through">{item.customName || item.menuItem?.name}</h3>
              <span className="mt-1 inline-block px-2 py-0.5 rounded text-[11px] font-bold bg-red-950 text-red-300 border border-red-900">
                NOT MADE · {item.rejectReason}
              </span>
            </div>
          ) : (
            <div key={item.id || idx} className={`relative pl-10 pr-12 border-b border-zinc-800/80 pb-4 last:border-0 last:pb-0 ${item.menuItem?.isPackaged ? 'opacity-40' : item.readyAt ? 'opacity-60' : ''}`}>
              {/* Packaged items (water, cans…) are handed over by the floor staff: nothing to tick here */}
              {!item.menuItem?.isPackaged && !viewOnly && <button
                type="button"
                onClick={() => toggleItemReady(order, item)}
                disabled={isCompleting || !item.id}
                aria-pressed={Boolean(item.readyAt)}
                title={item.readyAt ? 'Undo item ready' : 'Mark just this item ready'}
                className={`absolute right-0 top-0 size-10 rounded-lg border-2 flex items-center justify-center ${item.readyAt ? 'bg-green-600 border-green-600 text-white' : 'border-zinc-600 text-zinc-500 hover:border-green-500 hover:text-green-400'}`}
              >
                <Tick02Icon size={22} />
              </button>}
              {/* Normal Quantity Badge */}
              <div className="absolute left-0 top-0 w-7 h-7 bg-zinc-100 text-zinc-950 font-bold rounded-md flex items-center justify-center text-sm shadow-sm">
                {item.quantity}
              </div>
              
              <div className="flex-1">
                <div className="flex items-center gap-2 flex-wrap mb-0.5">
                  <h3 className={`font-semibold text-lg leading-tight text-white ${item.readyAt && !item.menuItem?.isPackaged ? 'line-through decoration-green-500' : ''}`}>{item.customName || item.menuItem?.name}</h3>
                  {item.servedAt
                    ? <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-zinc-700 text-zinc-200 border border-zinc-600">SERVED</span>
                    : item.menuItem?.isPackaged
                    ? <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-500/20 text-sky-300 border border-sky-500/30">PACKAGED · NO PREP</span>
                    : item.readyAt && <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-green-600/30 text-green-300 border border-green-600/40">READY</span>}
                  {item.isCustom && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                      CUSTOM DISH
                    </span>
                  )}
                </div>
                
                {item.modifiers?.length > 0 && (
                  <ul className="space-y-1 mt-1">
                    {item.modifiers.map((mod, midx) => (
                      <li key={midx} className="text-sm font-medium text-amber-400 flex items-start">
                        <span className="mr-1.5 text-amber-600/50 select-none">↳</span>
                        {mod.modifierOption?.name}
                      </li>
                    ))}
                  </ul>
                )}

                {item.customIngredients && item.customIngredients.length > 0 && (
                  <div className="mt-2 bg-emerald-950/40 p-2.5 rounded-md border border-emerald-900/50">
                    <span className="font-bold text-emerald-400 block uppercase text-[10px] tracking-wider mb-1">
                      Chef Recipe / Custom Ingredients:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {item.customIngredients.map((ing, ingIdx) => (
                        <span key={ingIdx} className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded text-xs font-semibold">
                          +{ing.name} ({ing.quantity}{ing.unit})
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                
                {item.kitchenNotes && (
                  <div className="mt-2 text-sm bg-red-950/40 text-red-400 p-2.5 rounded-md border border-red-900/50">
                    <span className="font-bold text-red-500 block uppercase text-[10px] tracking-wider mb-0.5">Kitchen Note</span>
                    {item.kitchenNotes}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
        
        {/* Action Footer (the kitchen's; waiters only watch) */}
        {!viewOnly && <div className={`p-3 bg-zinc-950 border-t transition-colors grid grid-cols-[auto_minmax(0,1fr)] gap-2 ${isCompleting ? 'border-green-800 bg-green-950' : 'border-zinc-800'}`}>
          <button
            type="button"
            onClick={() => setRejectingOrder(order)}
            disabled={isCompleting}
            title="Can't make some or all of this order"
            className="h-12 px-3 rounded-lg border-2 border-red-700 text-red-300 text-sm font-bold whitespace-nowrap hover:bg-red-700 hover:text-white active:scale-95 disabled:opacity-40"
          >
            CAN’T MAKE
          </button>
          <Button 
            className={`w-full min-w-0 h-12 px-3 text-base font-bold whitespace-nowrap rounded-lg transition-all shadow-md active:scale-95 ${
              isCompleting 
                ? 'bg-green-500 hover:bg-green-500 text-white' 
                : 'bg-zinc-100 hover:bg-green-500 hover:text-white text-zinc-950'
            }`}
            onClick={() => markAsReady(order.id)}
            disabled={isCompleting}
          >
            {isCompleting ? (
              <><CheckmarkBadge01Icon size={24} className="mr-2 animate-bounce" /> DONE</>
            ) : (
              'MARK READY'
            )}
          </Button>
        </div>}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full bg-zinc-950 min-h-screen text-zinc-100 overflow-hidden">
      {toast && <KdsToast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
      <KitchenRejectDialog
        storeId={selectedStoreId}
        order={rejectingOrder}
        onClose={() => setRejectingOrder(null)}
        onDone={({ wholeOrder, count }) => {
          showToast(wholeOrder ? 'Order rejected — staff notified' : `${count} item${count === 1 ? '' : 's'} rejected — staff notified`, 'info');
          fetchOrders(selectedStoreId, true);
        }}
      />
      
      {/* KDS Header - Highly Visible */}
      <div className="flex justify-between items-center px-8 py-4 bg-zinc-900 border-b border-zinc-800 shadow-lg shrink-0">
        <div className="flex items-center gap-6">
          <div>
            <h1 className="text-3xl font-black text-white tracking-tight">KDS</h1>
            <p className="text-sm font-bold text-zinc-400 uppercase tracking-widest mt-1">Kitchen Display</p>
          </div>
          <div className="h-10 w-px bg-zinc-700 mx-2"></div>
          <div className="flex gap-4 text-sm font-bold">
             <div className="flex flex-col">
                <span className="text-zinc-500">Total Active</span>
                <span className="text-2xl text-white">{orders.length}</span>
             </div>
          </div>
        </div>
        
        <div className="flex items-center gap-6">
          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-full ${streamStatus === 'live' ? 'bg-zinc-800' : 'bg-amber-500/20 ring-1 ring-amber-500/50'}`}
            title={streamStatus === 'live' ? 'Receiving orders live' : 'Connection lost. Reconnecting; the board refreshes when it’s back.'}
          >
            <span className={`w-2.5 h-2.5 rounded-full ${streamStatus === 'live' ? 'bg-green-500 animate-pulse' : 'bg-amber-400'}`} />
            <span className={`text-xs font-bold ${streamStatus === 'live' ? 'text-zinc-300' : 'text-amber-300'}`}>
              {streamStatus === 'live' ? 'LIVE' : streamStatus === 'revoked' ? 'SIGN IN AGAIN' : 'RECONNECTING…'}
            </span>
          </div>

          {viewOnly && (
            <span className="px-3 py-1.5 rounded-full bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/40 text-xs font-bold" title="Waiters can watch the kitchen board; only the kitchen marks dishes ready">
              VIEW ONLY
            </span>
          )}

          {/* Kitchen ticket printing (not for waiters: the kitchen's own screen prints) */}
          {!viewOnly && <div className="relative">
            <button
              type="button"
              onClick={() => setPrintPanelOpen(v => !v)}
              aria-expanded={printPanelOpen}
              className={`flex items-center gap-2 h-12 px-4 rounded-xl border text-sm font-bold ${printSettings.autoPrint ? 'bg-green-950 border-green-800 text-green-200' : 'bg-zinc-950 border-zinc-700 text-zinc-300 hover:text-white'}`}
            >
              <PrinterIcon size={18} />
              {printSettings.autoPrint ? 'Auto-print on' : 'Print'}
              {unprinted.length > 0 && <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-zinc-950 text-xs font-black">{unprinted.length}</span>}
            </button>
            {printPanelOpen && (
              <KdsPrintPanel
                settings={printSettings}
                stations={printStations}
                onChange={updatePrintSettings}
                unprinted={unprinted}
                storeName={storeName}
                onPrintUnprinted={() => unprinted.forEach(o => printTicket(o))}
                onClose={() => setPrintPanelOpen(false)}
              />
            )}
          </div>}

          {/* Zoom Slider */}
          <div className="flex items-center gap-2 bg-zinc-800 px-3 py-1.5 rounded-lg border border-zinc-700">
            <button onClick={() => setZoom(z => Math.max(0.5, z - 0.1))} className="text-zinc-400 hover:text-white font-bold px-2">-</button>
            <span className="text-xs font-bold text-zinc-400 w-10 text-center">{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom(z => Math.min(2, z + 0.1))} className="text-zinc-400 hover:text-white font-bold px-2">+</button>
          </div>
          
          <Select value={viewMode} onValueChange={setViewMode}>
            <SelectTrigger className="w-[180px] h-12 text-sm font-bold bg-zinc-950 border-zinc-700 text-white rounded-xl focus:ring-green-500">
              <SelectValue placeholder="View By" />
            </SelectTrigger>
            <SelectContent className="bg-zinc-900 border-zinc-700 text-white text-sm font-bold">
              <SelectItem value="ORDER">Group by Order</SelectItem>
              <SelectItem value="TABLE">Group by Table</SelectItem>
              <SelectItem value="ITEM">Group by Item</SelectItem>
            </SelectContent>
          </Select>

          {!user?.store && (
            <Select value={selectedStoreId} onValueChange={setSelectedStoreId}>
              <SelectTrigger className="w-[240px] h-12 text-lg font-bold bg-zinc-950 border-zinc-700 text-white rounded-xl focus:ring-green-500">
                <Store01Icon size={20} className="mr-2 text-zinc-400" />
                <SelectValue placeholder="Select Kitchen" />
              </SelectTrigger>
              <SelectContent className="bg-zinc-900 border-zinc-700 text-white text-lg font-bold">
                {stores.map(s => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      </div>

      {error && (
        <div className="m-6 flex items-center gap-4 p-6 bg-red-950 border-2 border-red-900 rounded-2xl">
          <Alert01Icon size={32} className="text-red-500" />
          <div>
            <h3 className="text-xl font-bold text-red-100">Connection Error</h3>
            <p className="text-red-400 font-medium">{error}</p>
          </div>
          <Button className="ml-auto bg-red-800 hover:bg-red-700 text-white font-bold" onClick={() => fetchOrders(selectedStoreId)}>
            Retry Connection
          </Button>
        </div>
      )}

      {recentlyReady.length > 0 && (
        <div className="shrink-0 px-6 py-2 bg-zinc-900 border-b border-zinc-800 flex items-center gap-2 overflow-x-auto">
          <span className="text-xs font-bold uppercase tracking-widest text-zinc-500 shrink-0">Just marked ready</span>
          {recentlyReady.map(r => (
            <span key={r.id} className="flex items-center gap-2 pl-3 pr-1 py-1 rounded-full bg-green-950 border border-green-800 text-sm font-bold text-green-200 shrink-0">
              {r.label}
              <button type="button" onClick={() => recall(r.id)} className="px-2.5 py-0.5 rounded-full bg-zinc-100 text-zinc-900 text-xs font-black hover:bg-amber-400">
                RECALL
              </button>
            </span>
          ))}
        </div>
      )}

      {/* Main KDS Board */}
      <div className="flex-1 overflow-y-auto p-6 bg-zinc-950">
        <div style={{ zoom }}>
          {loading ? (
            <div className={TICKET_GRID}>
              {[1,2,3,4,5].map(i => (
                 <Skeleton key={i} className="h-64 rounded-xl bg-zinc-900/50 border border-zinc-800/50" />
              ))}
            </div>
          ) : orders.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-zinc-600 animate-fade-in py-20">
              <div className="w-24 h-24 rounded-full bg-zinc-900 flex items-center justify-center mb-4 shadow-inner">
                 <Tick02Icon size={48} className="text-zinc-700" />
              </div>
              <h2 className="text-2xl font-bold text-zinc-500 mb-2 tracking-tight">KITCHEN CLEAR</h2>
              <p className="text-lg font-medium text-zinc-600">Waiting for new orders...</p>
            </div>
          ) : (
            <div className="w-full">
              {viewMode === 'ORDER' && (
                <div className={TICKET_GRID}>
                  {orders.map(order => renderOrderCard(order))}
                </div>
              )}

              {viewMode === 'TABLE' && (
                <div className="flex flex-col gap-8">
                  {Object.entries(groupedByTable).sort(([,a], [,b]) => b.oldestWait - a.oldestWait).map(([tableName, group]) => (
                    <div key={tableName} className="bg-zinc-900 rounded-2xl border border-zinc-800 p-6 shadow-xl">
                      <div className="flex items-center justify-between mb-6 pb-4 border-b border-zinc-800">
                        <div className="flex items-center gap-4">
                          <h2 className="text-3xl font-black text-white tracking-tight">{tableName}</h2>
                          <div className="px-3 py-1 rounded-full bg-zinc-800 text-sm font-bold text-zinc-300">
                            {group.orders.length} Order{group.orders.length > 1 ? 's' : ''}
                          </div>
                        </div>
                        <div className={`flex items-center gap-2 font-mono text-xl font-bold ${group.oldestWait >= 15 ? 'text-red-400 animate-pulse' : 'text-zinc-400'}`}>
                          <Clock01Icon size={24} /> Max Wait: {formatWait(group.oldestWait)}
                        </div>
                      </div>
                      
                      <div className={TICKET_GRID}>
                        {group.orders.map(order => renderOrderCard(order))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {viewMode === 'ITEM' && (
                <div className={TICKET_GRID}>
                  {groupedByItem.map((itemGroup, idx) => (
                    <div key={idx} className="relative rounded-xl overflow-hidden flex flex-col shadow-xl bg-zinc-900 border border-zinc-800">
                      <div className="px-4 py-3 flex justify-between items-center bg-zinc-800 border-b border-zinc-700">
                        <div className="flex items-center gap-2">
                           <span
                              className={`size-3 rounded-full border ${itemGroup.dietary === 'VEG'
                                ? 'bg-green-500 border-green-600'
                                : itemGroup.dietary === 'NON_VEG'
                                  ? 'bg-red-500 border-red-600'
                                  : itemGroup.dietary === 'VEGAN'
                                    ? 'bg-cyan-400 border-cyan-500'
                                    : itemGroup.dietary === 'EGG'
                                      ? 'bg-amber-400 border-amber-500'
                                      : 'bg-zinc-300 border-zinc-400'
                                }`}
                            />
                            <span className="text-xl font-bold text-white leading-none line-clamp-1">{itemGroup.name || itemGroup.menuItem?.name}</span>
                        </div>
                        <div className="w-12 h-12 bg-yellow-500 text-yellow-950 font-black rounded-lg flex items-center justify-center text-2xl shadow-sm shrink-0 ml-4">
                          {itemGroup.quantity}
                        </div>
                      </div>
                      <div className="flex-1 p-4 bg-zinc-900 space-y-3">
                        {itemGroup.modifiers?.length > 0 ? (
                          <div className="space-y-2">
                            <span className="text-xs uppercase tracking-widest font-bold text-zinc-500">Modifiers</span>
                            <ul className="space-y-1.5">
                              {itemGroup.modifiers.map((mod, midx) => (
                                <li key={midx} className="text-base font-bold text-amber-400 flex items-start">
                                  <span className="mr-2 text-amber-600/50 select-none">↳</span>
                                  {mod.modifierOption?.name}
                                </li>
                              ))}
                            </ul>
                          </div>
                        ) : null}

                        {itemGroup.customIngredients?.length > 0 && (
                          <div className="space-y-1.5">
                            <span className="text-xs uppercase tracking-widest font-bold text-emerald-400">Custom Ingredients</span>
                            <div className="flex flex-wrap gap-1">
                              {itemGroup.customIngredients.map((ing, ingIdx) => (
                                <span key={ingIdx} className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-2 py-0.5 rounded text-xs font-semibold">
                                  +{ing.name} ({ing.quantity}{ing.unit})
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {!itemGroup.modifiers?.length && !itemGroup.customIngredients?.length && (
                          <div className="text-sm font-bold text-zinc-600 italic">Standard preparation</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
        )}
        </div>
      </div>

      <style jsx>{`
        @keyframes bounce-up {
          0% { transform: translate(-50%, 100%); opacity: 0; }
          60% { transform: translate(-50%, -10%); opacity: 1; }
          100% { transform: translate(-50%, 0); opacity: 1; }
        }
        .animate-bounce-up {
          animation: bounce-up 0.4s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards;
        }
        @keyframes fade-in {
          from { opacity: 0; transform: scale(0.95); }
          to { opacity: 1; transform: scale(1); }
        }
        .animate-fade-in {
          animation: fade-in 0.3s ease-out forwards;
        }
      `}</style>
    </div>
  );
};
