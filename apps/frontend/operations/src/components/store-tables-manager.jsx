import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../lib/api';
import { menuUrlFor, menuUrlIsLocalOnly } from '../lib/menu-url';
import { renderTableQrCard, CARD_WIDTH, CARD_HEIGHT, DEFAULT_QR_LOGO } from '../lib/table-qr-card';
import { useAuthStore } from '../store/authStore';
import { ReleaseTablesDialog } from './tables/release-tables-dialog';
import { tableIsBusy, tableLabel } from '../lib/tables';
import { QRCodeSVG } from 'qrcode.react';
import { jsPDF } from 'jspdf';
import { Card, CardContent, Button, Input, Skeleton } from '@smo/ui';
import {
  QrCodeIcon,
  Download01Icon,
  PlusSignIcon,
  Delete02Icon,
  AlertCircleIcon,
  DocumentCodeIcon,
  Loading03Icon,
  Cancel01Icon,
  Analytics01Icon,
  Location01Icon,
  PencilEdit02Icon,
} from 'hugeicons-react';

const sortByNumber = (a, b) => a.tableNumber - b.tableNumber;
const NO_AREA = '\u0000';

// Preview QR: error correction "H" (survives ~30% damage) so the logo in the middle can't stop it scanning
const QR_PREVIEW_SIZE = 140;
const QR_LOGO_BOX = 30; // the logo fits in about 21% of the code's width
const OUR_LOGO = { src: DEFAULT_QR_LOGO, width: 512, height: 500 };

/**
 * The logo for the middle of the QR codes: the brand's own, or ours when the brand has none or
 * its image can't be used (its host must allow CORS, or the downloaded card couldn't be saved).
 * The preview and the downloaded cards always use the same one.
 */
function useQrLogo(brandLogo) {
  const [logo, setLogo] = useState(OUR_LOGO);
  useEffect(() => {
    if (!brandLogo) {
      setLogo(OUR_LOGO);
      return undefined;
    }
    let cancelled = false;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (!cancelled) setLogo({ src: brandLogo, width: img.naturalWidth || 1, height: img.naturalHeight || 1, crossOrigin: 'anonymous' });
    };
    img.onerror = () => { if (!cancelled) setLogo({ ...OUR_LOGO, brandFailed: true }); };
    img.src = brandLogo;
    return () => { cancelled = true; };
  }, [brandLogo]);

  // Keep its shape: fit inside the box
  const ratio = logo.width / logo.height;
  return {
    ...logo,
    boxWidth: ratio >= 1 ? QR_LOGO_BOX : QR_LOGO_BOX * ratio,
    boxHeight: ratio >= 1 ? QR_LOGO_BOX / ratio : QR_LOGO_BOX,
    isBrand: logo.src !== DEFAULT_QR_LOGO,
  };
}

export const StoreTablesManager = ({ storeId, storeSlug, brandSlug, storeName, brandLogo }) => {
  // Served through our API so it works on downloaded cards whatever site hosts the image
  // (the URL in the query makes a changed logo load fresh)
  const brandLogoSrc = brandLogo && brandSlug
    ? `${api.defaults.baseURL}/public/brands/${brandSlug}/logo?v=${encodeURIComponent(brandLogo.slice(-40))}`
    : null;
  const qrLogo = useQrLogo(brandLogoSrc);
  const { user } = useAuthStore();
  const isSuperOrTenantAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'TENANT_ADMIN';
  const isManager = isSuperOrTenantAdmin || user?.role === 'STORE_MANAGER';
  // Release dialog: null = closed, otherwise the table ids ticked when it opens
  const [releasing, setReleasing] = useState(null);
  const [notice, setNotice] = useState('');
  // `tables === null` means "never loaded" → only then do we show skeletons.
  const [tables, setTables] = useState(null);
  const [error, setError] = useState('');

  // Loading flags — one per independent action so buttons only disable themselves.
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isAddingTable, setIsAddingTable] = useState(false);
  const [isGeneratingPDF, setIsGeneratingPDF] = useState(false);
  const [savingCapacityId, setSavingCapacityId] = useState(null);
  const [deletingIds, setDeletingIds] = useState(() => new Set());
  const [terminatingId, setTerminatingId] = useState(null);

  // Form state: a run of tables in one area (To empty = one table)
  const [newArea, setNewArea] = useState('');
  const [newTableNumber, setNewTableNumber] = useState('');
  const [newTo, setNewTo] = useState('');
  const [newCapacity, setNewCapacity] = useState('4');
  const [editingAreaId, setEditingAreaId] = useState(null);
  const [editAreaVal, setEditAreaVal] = useState('');
  const [editingTableId, setEditingTableId] = useState(null);
  const [editCapacityVal, setEditCapacityVal] = useState('4');

  /* ─────────────────────────────────────────────────────────────
     FETCH — silent mode never touches `isRefreshing`, so background
     refreshes don't cause any flicker at all.
  ───────────────────────────────────────────────────────────── */
  const fetchTables = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setIsRefreshing(true);
    try {
      const res = await api.get(`/stores/${storeId}/tables`);
      if (res.data.success) setTables(res.data.data);
    } catch (err) {
      console.error(err);
      setError('Failed to load tables');
    } finally {
      if (!silent) setIsRefreshing(false);
    }
  }, [storeId]);

  // Reset to skeleton ONLY when store changes — this is the "one skeleton per store" rule.
  useEffect(() => {
    setTables(null);
    setError('');
    fetchTables({ silent: true });
  }, [storeId, fetchTables]);

  /* ─────────────────────────────────────────────────────────────
     AREAS — tables grouped by where they are (Ground floor, Terrace...)
  ───────────────────────────────────────────────────────────── */
  const areas = useMemo(() => {
    const seen = new Map(); // area -> lowest table number, so areas keep the floor's order
    (tables || []).forEach(t => {
      if (!t.area) return;
      if (!seen.has(t.area) || seen.get(t.area) > t.tableNumber) seen.set(t.area, t.tableNumber);
    });
    return [...seen.entries()].sort((x, y) => x[1] - y[1]).map(([name]) => name);
  }, [tables]);

  const groups = useMemo(() => {
    const list = tables || [];
    if (!areas.length) return [{ key: NO_AREA, name: null, tables: list }];
    const out = areas.map(name => ({ key: name, name, tables: list.filter(t => t.area === name) }));
    const loose = list.filter(t => !t.area);
    if (loose.length) out.push({ key: NO_AREA, name: null, tables: loose });
    return out;
  }, [tables, areas]);

  // Next free number, so "Add tables" starts where the store left off
  const nextNumber = useMemo(() => (tables || []).reduce((m, t) => Math.max(m, t.tableNumber), 0) + 1, [tables]);

  /* ─────────────────────────────────────────────────────────────
     ADD TABLES — one or a run (e.g. Terrace 11 to 20), then reload
  ───────────────────────────────────────────────────────────── */
  const handleAddTable = async (e) => {
    e.preventDefault();
    const from = parseInt(newTableNumber, 10);
    const to = newTo ? parseInt(newTo, 10) : from;
    const capacity = parseInt(newCapacity, 10) || 4;
    if (!from || from < 1) return;
    if (to < from) {
      setError('The "to" number must be the same or bigger than the "from" number.');
      return;
    }

    setIsAddingTable(true);
    setError('');
    setNotice('');
    try {
      const res = await api.post(`/stores/${storeId}/tables/bulk`, { from, to, capacity, area: newArea });
      const { created = [], skipped = [] } = res.data.data || {};
      const where = newArea.trim() ? ` to ${newArea.trim()}` : '';
      const range = (list) => (list.length > 1 ? `${list[0]}–${list[list.length - 1]}` : `${list[0]}`);
      setNotice([
        created.length ? `Added ${created.length === 1 ? 'table' : 'tables'} ${range(created)}${where}.` : '',
        skipped.length ? `Skipped ${skipped.join(', ')}: ${skipped.length === 1 ? 'that number is' : 'those numbers are'} already used.` : '',
      ].filter(Boolean).join(' '));
      setNewTableNumber('');
      setNewTo('');
      await fetchTables({ silent: true });
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Failed to add tables');
    } finally {
      setIsAddingTable(false);
    }
  };

  /** Moves one table to another area ("" = no area) */
  const handleSaveArea = async (tableId) => {
    const area = editAreaVal.replace(/\s+/g, ' ').trim();
    const previousTables = tables;
    setEditingAreaId(null);
    setError('');
    setTables(prev => prev.map(t => (t.id === tableId ? { ...t, area: area || null } : t)));
    try {
      await api.patch(`/stores/${storeId}/tables/${tableId}`, { area });
    } catch (err) {
      setTables(previousTables);
      setError(err.response?.data?.error?.message || 'Failed to change the area');
    }
  };

  /** Renames an area on all its tables */
  const handleRenameArea = async (name) => {
    const next = window.prompt(`Rename "${name}" to:`, name);
    if (next === null) return;
    const to = next.replace(/\s+/g, ' ').trim();
    if (to === name) return;
    setError('');
    try {
      await api.post(`/stores/${storeId}/tables/rename-area`, { from: name, to });
      await fetchTables({ silent: true });
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Failed to rename the area');
    }
  };

  /* ─────────────────────────────────────────────────────────────
     EDIT CAPACITY — inline optimistic update with per-row spinner.
  ───────────────────────────────────────────────────────────── */
  const handleSaveCapacity = async (tableId) => {
    const cap = parseInt(editCapacityVal, 10);
    if (isNaN(cap) || cap < 1) return;

    const previousTables = tables;
    setSavingCapacityId(tableId);
    setEditingTableId(null);
    setError('');

    // Optimistically update the row.
    setTables(prev => prev.map(t => (t.id === tableId ? { ...t, capacity: cap } : t)));

    try {
      await api.patch(`/stores/${storeId}/tables/${tableId}`, { capacity: cap });
    } catch (err) {
      setTables(previousTables);
      setError(err.response?.data?.error?.message || 'Failed to update table capacity');
    } finally {
      setSavingCapacityId(null);
    }
  };

  /* ─────────────────────────────────────────────────────────────
     DELETE — optimistic removal (row vanishes → no spinner needed).
  ───────────────────────────────────────────────────────────── */
  const handleDelete = async (table) => {
    if (deletingIds.has(table.id)) return;
    if (!window.confirm(`Delete ${tableLabel(table)}? This cannot be undone.`)) return;

    const previousTables = tables;
    setDeletingIds(prev => {
      const next = new Set(prev);
      next.add(table.id);
      return next;
    });
    setError('');
    setTables(prev => prev.filter(t => t.id !== table.id));

    try {
      await api.delete(`/stores/${storeId}/tables/${table.id}`);
    } catch (err) {
      setTables(previousTables);
      setError(err.response?.data?.error?.message || 'Failed to delete table');
    } finally {
      setDeletingIds(prev => {
        const next = new Set(prev);
        next.delete(table.id);
        return next;
      });
    }
  };

  /* ─────────────────────────────────────────────────────────────
     TERMINATE SESSION — manager releases table session immediately
  ───────────────────────────────────────────────────────────── */
  const handleTerminateSession = async (table) => {
    // Managers get the full release dialog: it also handles tables with unpaid orders
    if (isManager) { setReleasing([table.id]); return; }
    if (!window.confirm(`Are you sure you want to terminate the active session on ${tableLabel(table)}? This will release the table and reset the PIN.`)) {
      return;
    }
    setTerminatingId(table.id);
    try {
      await api.post(`/stores/${storeId}/tables/${table.id}/terminate-session`);
      await fetchTables({ silent: true });
    } catch (err) {
      console.error(err);
      setError(err?.response?.data?.error?.message || err?.response?.data?.message || 'Failed to terminate table session');
    } finally {
      setTerminatingId(null);
    }
  };

  /* ─────────────────────────────────────────────────────────────
     QR / PDF — cards are drawn at print size (see lib/table-qr-card)
  ───────────────────────────────────────────────────────────── */
  const getQRUrl = (tableNumber) => `${menuUrlFor(brandSlug, storeSlug)}?table=${tableNumber}`;

  const getCanvasForTable = (table) =>
    renderTableQrCard(document.getElementById(`qr-${table.tableNumber}`), { tableNumber: table.tableNumber, area: table.area, storeName, logoSrc: qrLogo.src });

  const downloadAllQRsAsPDF = async () => {
    setIsGeneratingPDF(true);
    setError('');
    try {
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pageWidth = pdf.internal.pageSize.getWidth();

      // Four 80 × 100 mm cards per A4 page, with room to cut between them
      const qrWidth = 80;
      const qrHeight = qrWidth * (CARD_HEIGHT / CARD_WIDTH);
      const cols = 2;
      const margin = (pageWidth - qrWidth * cols) / (cols + 1);
      const topMargin = 25;

      let x = margin;
      let y = topMargin;
      let qrsOnPage = 0;

      for (let i = 0; i < tables.length; i++) {
        const table = tables[i];
        const dataUrl = await getCanvasForTable(table);

        if (dataUrl) {
          pdf.addImage(dataUrl, 'PNG', x, y, qrWidth, qrHeight, undefined, 'FAST');
          qrsOnPage++;

          if (qrsOnPage % 2 === 0) {
            x = margin;
            y += qrHeight + 10;
          } else {
            x += qrWidth + margin;
          }

          if (qrsOnPage === 4 && i < tables.length - 1) {
            pdf.addPage();
            qrsOnPage = 0;
            x = margin;
            y = topMargin;
          }
        }
      }

      pdf.save(`${storeSlug}-table-qrs.pdf`);
    } catch (err) {
      console.error(err);
      setError('Failed to generate PDF');
    } finally {
      setIsGeneratingPDF(false);
    }
  };

  const downloadQR = async (table) => {
    const { tableNumber } = table;
    const pngFile = await getCanvasForTable(table);
    if (!pngFile) return;
    const downloadLink = document.createElement('a');
    downloadLink.download = `table-${tableNumber}-qr.png`;
    downloadLink.href = pngFile;
    downloadLink.click();
  };

  /* ─────────────────────────────────────────────────────────────
     RENDER
  ───────────────────────────────────────────────────────────── */
  const isInitialLoading = tables === null;

  return (
    <div className="p-6 space-y-6">
      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-4">
        <div>
          <h3 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-2">
            Tables & QR Codes
            {isRefreshing && !isInitialLoading && (
              <Loading03Icon
                size={14}
                className="animate-spin text-zinc-400"
                aria-label="Refreshing"
              />
            )}
          </h3>
          <p className="text-sm text-zinc-500">
            Manage your tables and print QR codes for dine-in ordering.
          </p>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto overflow-x-auto">
          {isSuperOrTenantAdmin && (
            <Link to="/dashboard/table-analytics">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs text-yellow-600 dark:text-yellow-400 border-yellow-500/30 hover:bg-yellow-500/10"
              >
                <Analytics01Icon size={16} /> Table Analytics
              </Button>
            </Link>
          )}

          {isManager && !isInitialLoading && tables.some(tableIsBusy) && (
            <Button variant="outline" size="sm" className="gap-1.5 text-xs text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-900/50 dark:hover:bg-rose-950/30"
              onClick={() => setReleasing([])} title="Free one or more tables that are in use or stuck">
              <Cancel01Icon size={14} /> Release tables
            </Button>
          )}

          {!isInitialLoading && tables.length > 0 && (
            <Button
              variant="link"
              onClick={downloadAllQRsAsPDF}
              disabled={isGeneratingPDF}
              aria-busy={isGeneratingPDF}
            >
              {isGeneratingPDF ? (
                <>
                  <Loading03Icon size={16} className="animate-spin" /> Generating PDF…
                </>
              ) : (
                <>
                  <DocumentCodeIcon size={16} /> Bulk Export PDF
                </>
              )}
            </Button>
          )}

        </div>
      </div>

      {/* ── Add tables: one, or a run in one area ── */}
      <form onSubmit={handleAddTable} className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 p-4">
        <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Add tables</p>
        <p className="text-xs text-zinc-500 mb-3">Pick an area like “Ground floor” or “Terrace”. Fill “To” to add many at once, e.g. 11 to 20.</p>
        <div className="grid grid-cols-2 sm:grid-cols-[1.6fr_0.8fr_0.8fr_0.7fr_auto] gap-2 items-end">
          <label className="col-span-2 sm:col-span-1 flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Area
            <Input
              list="table-areas"
              placeholder="e.g. Ground floor"
              value={newArea}
              onChange={(e) => setNewArea(e.target.value)}
              maxLength={40}
              disabled={isAddingTable}
              className="h-10 text-sm"
            />
            <datalist id="table-areas">
              {areas.map(a => <option key={a} value={a} />)}
            </datalist>
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Table no.
            <Input type="number" min="1" placeholder={String(nextNumber)} value={newTableNumber}
              onChange={(e) => setNewTableNumber(e.target.value)} disabled={isAddingTable} className="h-10 text-sm" required />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
            To <span className="sr-only">(optional)</span>
            <Input type="number" min="1" placeholder="optional" value={newTo}
              onChange={(e) => setNewTo(e.target.value)} disabled={isAddingTable} className="h-10 text-sm" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-400">
            Seats
            <Input type="number" min="1" max="40" value={newCapacity}
              onChange={(e) => setNewCapacity(e.target.value)} disabled={isAddingTable} className="h-10 text-sm" required />
          </label>
          <Button type="submit" disabled={isAddingTable || !newTableNumber} className="col-span-2 sm:col-span-1 h-10" aria-busy={isAddingTable}>
            {isAddingTable ? <Loading03Icon size={15} className="mr-1 animate-spin" /> : <PlusSignIcon size={15} className="mr-1" />}
            {isAddingTable
              ? 'Adding…'
              : newTo && parseInt(newTo, 10) > parseInt(newTableNumber, 10)
                ? `Add ${parseInt(newTo, 10) - parseInt(newTableNumber, 10) + 1} tables`
                : 'Add table'}
          </Button>
        </div>
      </form>

      {/* The brand has a logo, but its host doesn't let us put it on downloadable QR cards */}
      {qrLogo.brandFailed && (
        <p className="flex items-start gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
          <AlertCircleIcon size={14} className="mt-0.5 shrink-0" />
          Your brand logo couldn't be loaded, so QR codes show the Scan My Order logo. Check the logo link in the brand settings.
        </p>
      )}

      {/* QR codes pointing at "localhost" only open on this computer */}
      {menuUrlIsLocalOnly() && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-300">
          <AlertCircleIcon size={16} className="mt-0.5 shrink-0" />
          <span>
            These QR codes point to <b>localhost</b>, so phones can't open them. Open this panel with your
            computer's network address instead (e.g. <code>http://192.168.x.x:5176</code>) before printing.
          </span>
        </div>
      )}

      {/* ── Error banner (dismissible) ── */}
      {notice && (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30 px-3 py-2 text-sm text-emerald-800 dark:text-emerald-300">{notice}</p>
      )}
      {releasing && (
        <ReleaseTablesDialog
          storeId={storeId}
          tables={(tables || []).filter(tableIsBusy).sort(sortByNumber)}
          initialIds={releasing}
          onClose={() => setReleasing(null)}
          onDone={(result) => {
            const cancelled = result.released.reduce((n, r) => n + r.cancelledOrders, 0);
            const names = result.released.map(r => tableLabel(r)).join(', ');
            setNotice(result.released.length === 0
              ? 'Those tables were already free.'
              : `Released ${names}.${cancelled ? ` ${cancelled} unpaid ${cancelled === 1 ? 'order was' : 'orders were'} cancelled.` : ''}`);
            setReleasing(null);
            fetchTables({ silent: true });
          }}
        />
      )}
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 p-3 text-sm text-red-600 bg-red-50 dark:bg-red-900/20 dark:text-red-400 rounded-md border border-red-100 dark:border-red-900/40"
        >
          <AlertCircleIcon size={16} className="shrink-0" />
          <span className="flex-1 min-w-0">{error}</span>
          <button
            type="button"
            onClick={() => setError('')}
            aria-label="Dismiss error"
            className="shrink-0 rounded p-0.5 hover:bg-red-100 dark:hover:bg-red-900/40"
          >
            <Cancel01Icon size={14} />
          </button>
        </div>
      )}

      {/* ── Body ── */}
      {isInitialLoading ? (
        // Skeleton is ONLY rendered on the very first load for this store.
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map(i => (
            <Skeleton key={i} className="h-64 rounded-xl" />
          ))}
        </div>
      ) : tables.length === 0 ? (
        <div className="text-center py-12 border border-dashed border-zinc-300 dark:border-zinc-700 rounded-xl">
          <QrCodeIcon size={48} className="mx-auto text-zinc-300 dark:text-zinc-600 mb-4" />
          <h4 className="text-lg font-medium text-zinc-900 dark:text-zinc-100">No tables yet</h4>
          <p className="text-sm text-zinc-500">
            Add a table number above to generate your first QR code.
          </p>
        </div>
      ) : (
        <div className="space-y-8">
        {groups.map(group => (
        <section key={group.key} className="space-y-3">
          {(areas.length > 0) && (
            <div className="flex items-center gap-2 border-b border-zinc-200 dark:border-zinc-800 pb-2">
              <Location01Icon size={16} className="text-zinc-400" />
              <h4 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{group.name || 'No area'}</h4>
              <span className="text-xs text-zinc-500">{group.tables.length} {group.tables.length === 1 ? 'table' : 'tables'}</span>
              {group.name && (
                <button type="button" onClick={() => handleRenameArea(group.name)}
                  className="ml-auto inline-flex items-center gap-1 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
                  <PencilEdit02Icon size={13} /> Rename
                </button>
              )}
            </div>
          )}
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-6">
          {group.tables.map(table => {
            const isSavingCap = savingCapacityId === table.id;
            const isOptimistic = table._optimistic === true;

            return (
              <Card
                key={table.id}
                className={`border-zinc-200 dark:border-zinc-800 text-center flex flex-col group transition-opacity ${isOptimistic ? 'opacity-70' : 'opacity-100'
                  }`}
              >
                <CardContent className="p-6 flex-1 flex flex-col items-center justify-between gap-4">
                  <div className="w-full flex justify-between items-start">
                    <div className="text-left">
                      <h4 className="font-bold text-lg text-zinc-900 dark:text-zinc-100 leading-tight">
                        {tableLabel(table)}
                      </h4>

                      {editingTableId === table.id ? (
                        <div className="flex items-center gap-1 mt-1.5">
                          <Input
                            type="number"
                            min="1"
                            max="40"
                            value={editCapacityVal}
                            onChange={(e) => setEditCapacityVal(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveCapacity(table.id);
                              if (e.key === 'Escape') setEditingTableId(null);
                            }}
                            disabled={isSavingCap}
                            className="w-14 h-6 text-xs px-1 py-0"
                            autoFocus
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveCapacity(table.id)}
                            disabled={isSavingCap}
                            className="text-[11px] bg-primary hover:bg-primary/90 disabled:opacity-60 disabled:cursor-not-allowed text-zinc-900 px-2 py-0.5 rounded font-semibold inline-flex items-center gap-1"
                          >
                            {isSavingCap && <Loading03Icon size={11} className="animate-spin" />}
                            {isSavingCap ? 'Saving…' : 'Save'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingTableId(null)}
                            disabled={isSavingCap}
                            className="text-[11px] text-zinc-400 hover:text-zinc-600 disabled:opacity-50 px-1"
                          >
                            ✕
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTableId(table.id);
                            setEditCapacityVal(String(table.capacity || 4));
                          }}
                          disabled={isSavingCap || isOptimistic}
                          className="text-[11px] inline-flex items-center gap-1 bg-zinc-100 hover:bg-zinc-200 dark:bg-zinc-800 dark:hover:bg-zinc-700 disabled:opacity-60 text-zinc-600 dark:text-zinc-300 px-2 py-0.5 rounded-full font-medium transition-colors mt-1"
                          title="Click to edit seating capacity"
                        >
                          <span>{table.capacity || 4} Seats</span>
                          <span className="text-zinc-400 text-[9px]">✎</span>
                        </button>
                      )}

                      {/* Area: click to move the table to another area */}
                      {editingAreaId === table.id ? (
                        <div className="flex items-center gap-1 mt-1.5">
                          <Input
                            list="table-areas"
                            value={editAreaVal}
                            onChange={(e) => setEditAreaVal(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveArea(table.id);
                              if (e.key === 'Escape') setEditingAreaId(null);
                            }}
                            placeholder="Area"
                            maxLength={40}
                            className="w-28 h-6 text-xs px-1.5 py-0"
                            autoFocus
                          />
                          <button type="button" onClick={() => handleSaveArea(table.id)}
                            className="text-[11px] bg-primary hover:bg-primary/90 text-zinc-900 px-2 py-0.5 rounded font-semibold">Save</button>
                          <button type="button" onClick={() => setEditingAreaId(null)} className="text-[11px] text-zinc-400 hover:text-zinc-600 px-1">✕</button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => { setEditingAreaId(table.id); setEditAreaVal(table.area || ''); }}
                          disabled={isOptimistic}
                          className="text-[11px] inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 mt-1 ml-1"
                          title="Change this table's area"
                        >
                          <Location01Icon size={11} />
                          <span>{table.area || 'Add area'}</span>
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleDelete(table)}
                      disabled={isOptimistic}
                      className="text-zinc-400 hover:text-red-500 disabled:opacity-30 disabled:pointer-events-none opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity p-1"
                      title="Delete Table"
                      aria-label={`Delete ${tableLabel(table)}`}
                    >
                      <Delete02Icon size={18} />
                    </button>
                  </div>

                  <div className="bg-white p-3 rounded-xl shadow-sm border border-zinc-100 mx-auto relative">
                    <QRCodeSVG
                      id={`qr-${table.tableNumber}`}
                      value={getQRUrl(table.tableNumber)}
                      size={QR_PREVIEW_SIZE}
                      level="H"
                      marginSize={0}
                      imageSettings={{
                        src: qrLogo.src,
                        height: qrLogo.boxHeight,
                        width: qrLogo.boxWidth,
                        crossOrigin: qrLogo.crossOrigin,
                        excavate: true,
                      }}
                    />
                  </div>

                  {/* Active Session Status & Terminate Button */}
                  {table.activePin ? (
                    <div className="w-full flex items-center justify-between bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5 text-xs text-amber-900 dark:text-amber-300">
                      <div className="flex items-center gap-1.5 font-bold">
                        <span className="h-2 w-2 rounded-full bg-amber-500 animate-pulse" />
                        <span>PIN: {table.activePin}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleTerminateSession(table)}
                        disabled={terminatingId === table.id}
                        className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700 dark:text-rose-400 bg-white dark:bg-zinc-900 border border-rose-200 dark:border-rose-900/50 hover:bg-rose-50 px-2 py-0.5 rounded shadow-sm transition disabled:opacity-50"
                        title="Terminate session and release table"
                      >
                        {terminatingId === table.id ? (
                          <Loading03Icon size={12} className="animate-spin" />
                        ) : (
                          <Cancel01Icon size={12} />
                        )}
                        <span>Release</span>
                      </button>
                    </div>
                  ) : (
                    <div className="w-full text-[11px] font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/40 rounded-lg py-1 px-2 text-center">
                      Table Available
                    </div>
                  )}

                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full mt-2"
                    onClick={() => downloadQR(table)}
                    disabled={isOptimistic}
                  >
                    <Download01Icon size={14} className="mr-1.5" />
                    Download QR
                  </Button>
                </CardContent>
              </Card>
            );
          })}
        </div>
        </section>
        ))}
        </div>
      )}
    </div>
  );
};