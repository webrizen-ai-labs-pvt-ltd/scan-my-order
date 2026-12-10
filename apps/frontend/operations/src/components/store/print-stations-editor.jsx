import React, { useEffect, useState } from 'react';
import { Button, Input } from '@smo/ui';
import { Delete02Icon, PlusSignIcon } from 'hugeicons-react';
import api from '../../lib/api';

const MAX_STATIONS = 20;
const newId = () => `st_${Math.random().toString(36).slice(2, 10)}`;

// What a station prints: every dish, only some categories, or no kitchen tickets at all
const MODES = [
  ['ALL', 'Every dish'],
  ['SOME', 'Only these categories'],
  ['NONE', 'No kitchen tickets (bills only)'],
];
const modeOf = (s) => (s.categoryIds == null ? 'ALL' : s.categoryIds.length === 0 && !s._picking ? 'NONE' : 'SOME');

/**
 * Edits a store's print stations: [{ id, name, categoryIds }]. categoryIds null = every dish,
 * [] = none. Each device (KDS screen, POS) then picks its station under Printing on that device.
 */
export const PrintStationsEditor = ({ storeId, value, onChange }) => {
  const [categories, setCategories] = useState(null);

  useEffect(() => {
    let alive = true;
    api.get(`/stores/${storeId}/menu`)
      .then(res => { if (alive) setCategories((res.data.data || []).map(c => ({ id: c.id, name: c.name }))); })
      .catch(() => { if (alive) setCategories([]); });
    return () => { alive = false; };
  }, [storeId]);

  const update = (i, changes) => onChange(value.map((s, j) => (j === i ? { ...s, ...changes } : s)));
  const remove = (i) => onChange(value.filter((_, j) => j !== i));
  const add = () => onChange([...value, { id: newId(), name: value.length === 0 ? 'Kitchen' : '', categoryIds: null }]);

  const setMode = (i, mode) => update(i, mode === 'ALL'
    ? { categoryIds: null, _picking: false }
    : mode === 'NONE' ? { categoryIds: [], _picking: false } : { categoryIds: value[i].categoryIds || [], _picking: true });

  const toggleCategory = (i, id) => {
    const current = value[i].categoryIds || [];
    update(i, { _picking: true, categoryIds: current.includes(id) ? current.filter(c => c !== id) : [...current, id] });
  };

  // Categories no station prints: their dishes would never reach a kitchen printer
  const covered = new Set();
  let coversAll = value.length === 0;
  for (const s of value) {
    if (s.categoryIds == null) coversAll = true;
    else s.categoryIds.forEach(c => covered.add(c));
  }
  const unprinted = coversAll || !categories ? [] : categories.filter(c => !covered.has(c.id));

  return (
    <div className="flex flex-col gap-3 max-w-2xl">
      {value.length === 0 && (
        <p className="text-sm text-zinc-500">No stations yet: every screen that prints kitchen tickets prints the whole order.</p>
      )}

      {value.map((s, i) => {
        const mode = modeOf(s);
        return (
          <div key={s.id} className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Input
                value={s.name}
                maxLength={40}
                placeholder="Station name, e.g. Bar"
                aria-label="Station name"
                onChange={(e) => update(i, { name: e.target.value })}
                className="flex-1"
              />
              <Button type="button" variant="outline" size="sm" onClick={() => remove(i)} aria-label={`Remove ${s.name || 'station'}`}>
                <Delete02Icon size={15} />
              </Button>
            </div>

            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="What this station prints">
              {MODES.map(([id, label]) => (
                <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => setMode(i, id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium ${mode === id
                    ? 'border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900'
                    : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:border-zinc-400'}`}>
                  {label}
                </button>
              ))}
            </div>

            {mode === 'SOME' && (
              categories == null ? <p className="text-xs text-zinc-500">Loading categories…</p>
              : categories.length === 0 ? <p className="text-xs text-zinc-500">This store has no menu categories yet.</p>
              : (
                <div className="flex flex-wrap gap-1.5">
                  {categories.map(c => {
                    const on = (s.categoryIds || []).includes(c.id);
                    return (
                      <label key={c.id} className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs cursor-pointer ${on
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400'}`}>
                        <input type="checkbox" className="accent-emerald-600" checked={on} onChange={() => toggleCategory(i, c.id)} />
                        {c.name}
                      </label>
                    );
                  })}
                </div>
              )
            )}
          </div>
        );
      })}

      {unprinted.length > 0 && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          No station prints {unprinted.map(c => c.name).join(', ')}. Those dishes still show on the KDS but won’t print on any kitchen ticket.
        </p>
      )}

      <div>
        <Button type="button" variant="outline" size="sm" onClick={add} disabled={value.length >= MAX_STATIONS}>
          <PlusSignIcon size={14} className="mr-1.5" /> Add station
        </Button>
      </div>
    </div>
  );
};

/** What gets saved: drops editor-only fields */
export const cleanStationsForSave = (list) => list.map(({ id, name, categoryIds }) => ({ id, name: name.trim(), categoryIds }));
