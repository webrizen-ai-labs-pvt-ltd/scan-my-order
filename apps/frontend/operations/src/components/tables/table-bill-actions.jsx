import React, { useMemo, useState } from 'react';
import { Button } from '@smo/ui';
import { Cancel01Icon, ArrowRight01Icon, Loading03Icon, Alert01Icon, CheckmarkCircle02Icon } from 'hugeicons-react';
import api from '../../lib/api';
import { groupTablesByArea, tableIsBusy, tableLabel } from '../../lib/tables';

const errorText = (err, fallback) => err?.response?.data?.error?.message || err?.message || fallback;
const MANAGER_ROLES = ['STORE_MANAGER', 'TENANT_ADMIN', 'SUPER_ADMIN'];

const Shell = ({ title, onClose, children }) => (
  <div className="fixed inset-0 z-[70] bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
    <div className="w-full sm:max-w-lg max-h-[90vh] flex flex-col bg-white dark:bg-zinc-900 rounded-t-2xl sm:rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
      <div className="flex items-center gap-3 px-5 py-3 border-b border-zinc-200 dark:border-zinc-800">
        <h2 className="flex-1 text-base font-semibold">{title}</h2>
        <button type="button" aria-label="Close" onClick={onClose} className="p-1.5 rounded-full text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800"><Cancel01Icon size={16} /></button>
      </div>
      <div className="flex-1 overflow-y-auto p-5">{children}</div>
    </div>
  </div>
);

const ErrorBox = ({ children }) => (
  <div role="alert" className="mb-3 flex gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/30 dark:text-rose-300">
    <Alert01Icon size={16} className="mt-0.5 shrink-0" /> <span>{children}</span>
  </div>
);

/**
 * Shift a table's open bill to another table. Free table: the whole bill moves.
 * Table with its own bill: the two bills are joined.
 * @param {{ storeId: string, fromTable: object|null, tables: object[], onClose: () => void, onMoved: (result: object) => void }} props
 */
export function MoveBillDialog({ storeId, fromTable, tables = [], onClose, onMoved }) {
  const [target, setTarget] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const groups = useMemo(
    () => groupTablesByArea(tables.filter(t => t.id !== fromTable?.id && t.isActive !== false)),
    [tables, fromTable]
  );
  if (!fromTable) return null;
  const from = tableLabel(fromTable);
  const joining = target && tableIsBusy(target);

  const move = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api.post(`/stores/${storeId}/tables/${fromTable.id}/move`, { toTableId: target.id });
      onMoved?.(res.data.data);
      onClose();
    } catch (err) {
      setError(errorText(err, 'Could not move the bill'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={`Move ${from}'s bill`} onClose={onClose}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {!target ? (
        <>
          <p className="mb-4 text-sm text-zinc-500">Pick where the guests moved to. Nothing is cancelled or ordered again; the kitchen keeps cooking.</p>
          <div className="flex flex-col gap-4">
            {groups.map(g => (
              <div key={g.area || 'all'}>
                {g.area && <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-400">{g.area}</p>}
                <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                  {g.tables.map(t => {
                    const busyT = tableIsBusy(t);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTarget(t)}
                        className={`rounded-lg border px-2 py-2.5 text-left transition-colors ${busyT
                          ? 'border-amber-300 bg-amber-50 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/30'
                          : 'border-zinc-200 hover:border-emerald-400 hover:bg-emerald-50 dark:border-zinc-700 dark:hover:bg-emerald-950/20'}`}
                      >
                        <span className="block text-sm font-semibold leading-tight">{tableLabel(t)}</span>
                        <span className={`block text-[11px] ${busyT ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}`}>{busyT ? 'Has a bill · join' : 'Free'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-center gap-3 rounded-xl bg-zinc-50 py-5 dark:bg-zinc-800/50">
            <span className="text-lg font-bold">{from}</span>
            <ArrowRight01Icon size={20} className="text-zinc-400" />
            <span className="text-lg font-bold">{tableLabel(target)}</span>
          </div>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            {joining
              ? `${tableLabel(target)} already has a bill. Both bills become one bill on ${tableLabel(target)}. Works only before anyone has started paying.`
              : `The whole bill, its orders and its PIN move to ${tableLabel(target)}. ${from} becomes free.`}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={() => { setTarget(null); setError(''); }} disabled={busy}>Back</Button>
            <Button onClick={move} disabled={busy} className="bg-amber-400 text-zinc-950 hover:bg-amber-500">
              {busy ? <Loading03Icon size={16} className="animate-spin" /> : joining ? 'Join bills' : 'Move bill'}
            </Button>
          </div>
        </div>
      )}
    </Shell>
  );
}

/**
 * Free a table after the guests leave. Unpaid money blocks it; a manager can free it anyway with a reason.
 * @param {{ storeId: string, table: object|null, role?: string, onClose: () => void, onFreed: (result: object) => void }} props
 */
export function FreeTableDialog({ storeId, table, role, onClose, onFreed }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  if (!table) return null;
  const label = tableLabel(table);
  const due = Number(table.unpaidTotal) || 0;
  const isManager = MANAGER_ROLES.includes(role);

  const free = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await api.post(`/stores/${storeId}/tables/${table.id}/free`, due > 0 ? { reason } : {});
      onFreed?.(res.data.data);
      onClose();
    } catch (err) {
      setError(errorText(err, 'Could not free the table'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title={`Free ${label}`} onClose={onClose}>
      {error && <ErrorBox>{error}</ErrorBox>}
      {due > 0 ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-zinc-700 dark:text-zinc-200">
            <strong>₹{due}</strong> is still unpaid on {label}. Take the payment first, or move the bill to the table the guests moved to.
          </p>
          {isManager ? (
            <>
              <label className="text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                Free it anyway? The unpaid orders are cancelled. Reason
                <input value={reason} onChange={e => setReason(e.target.value)} maxLength={160} placeholder="e.g. Guests left without paying" className="mt-1 h-10 w-full rounded-lg border border-zinc-300 bg-white px-3 text-sm font-normal dark:border-zinc-700 dark:bg-zinc-950" />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="outline" onClick={onClose} disabled={busy}>Keep it</Button>
                <Button onClick={free} disabled={busy || reason.trim().length < 3} className="bg-rose-600 hover:bg-rose-700 text-white">
                  {busy ? <Loading03Icon size={16} className="animate-spin" /> : `Cancel ₹${due} & free`}
                </Button>
              </div>
            </>
          ) : (
            <p className="text-xs text-zinc-500">Only a manager can free a table with money still owed.</p>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
            <CheckmarkCircle02Icon size={18} /> Everything on {label} is paid.
          </div>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">Guests have left? This closes the table's bill, clears its calls and gives the next guests a new PIN.</p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" onClick={onClose} disabled={busy}>Not yet</Button>
            <Button onClick={free} disabled={busy} className="bg-emerald-600 hover:bg-emerald-700 text-white">
              {busy ? <Loading03Icon size={16} className="animate-spin" /> : 'Free table'}
            </Button>
          </div>
        </div>
      )}
    </Shell>
  );
}
