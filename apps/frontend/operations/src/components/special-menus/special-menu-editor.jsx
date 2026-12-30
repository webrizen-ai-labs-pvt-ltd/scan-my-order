import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, Label } from '@smo/ui';
import { ArrowLeft01Icon, Loading03Icon, PlusSignIcon, Search01Icon } from 'hugeicons-react';
import api from '../../lib/api';
import { DAYS, changedPrice, errorText, fieldToMinute, fromField, minuteToField, toField } from './special-menu-text';

const digits = (text) => text.replace(/\D/g, '').slice(0, 7);
const optionsOf = (dish) => (dish.modifierGroups || []).flatMap(g => g.options || []);

function startForm(menu) {
  return {
    name: menu?.name || '',
    message: menu?.message || '',
    onlyThese: menu?.onlyThese || false,
    dated: menu ? Boolean(menu.startsAt || menu.endsAt) : true,
    startsAt: toField(menu?.startsAt),
    endsAt: toField(menu?.endsAt),
    timed: Boolean(menu?.days?.length || menu?.fromMinute != null),
    days: menu?.days || [],
    from: minuteToField(menu?.fromMinute),
    to: minuteToField(menu?.toMinute),
  };
}

/** { [dishId]: { price: '250', options: { [optionId]: '300' } } }; an empty price means the usual one */
const startPicked = (menu) => Object.fromEntries((menu?.items || []).map(i => [i.menuItemId, {
  price: i.price == null ? '' : String(i.price),
  options: Object.fromEntries(Object.entries(i.optionPrices || {}).map(([id, price]) => [id, String(price)])),
}]));

/** Two choices side by side, one line of help each */
const Choice = ({ name, value, onChange, options }) => (
  <div role="radiogroup" aria-label={name} className="grid sm:grid-cols-2 gap-2">
    {options.map(o => (
      <label key={String(o.value)} className={`flex gap-3 rounded-lg border px-3 py-2.5 cursor-pointer ${value === o.value
        ? 'border-zinc-900 bg-zinc-50 dark:border-zinc-100 dark:bg-zinc-900'
        : 'border-zinc-200 hover:border-zinc-400 dark:border-zinc-800'}`}
      >
        <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} className="mt-1 accent-zinc-900 dark:accent-zinc-100" />
        <span>
          <span className="block text-sm font-medium text-zinc-900 dark:text-zinc-100">{o.label}</span>
          <span className="block text-xs text-zinc-500">{o.help}</span>
        </span>
      </label>
    ))}
  </div>
);

const PriceField = ({ label, usual, value, onChange }) => (
  <span className="flex items-center gap-1 text-sm text-zinc-500">
    ₹
    <input
      inputMode="numeric"
      aria-label={label}
      value={value}
      placeholder={String(usual)}
      onChange={e => onChange(digits(e.target.value))}
      className="h-9 w-20 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 text-right text-sm tabular-nums text-zinc-900 dark:text-zinc-100 outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
    />
  </span>
);

/** A dish that exists only on special menus, e.g. "New Year Thali" */
const NewDish = ({ storeId, categories, onAdded, onCancel }) => {
  const [form, setForm] = useState({ name: '', price: '', categoryId: categories[0]?.id || '', dietary: 'VEG' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (change) => setForm(f => ({ ...f, ...change }));

  const add = async () => {
    if (!form.name.trim() || !form.price) { setError('Enter a name and a price'); return; }
    setBusy(true);
    setError('');
    try {
      const res = await api.post(`/stores/${storeId}/menu/items`, { ...form, name: form.name.trim(), price: Number(form.price), specialOnly: true });
      onAdded({ ...res.data.data, modifierGroups: [] });
    } catch (err) {
      setError(errorText(err, 'Could not add the dish'));
      setBusy(false);
    }
  };
  const field = 'h-9 w-full rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 text-sm';

  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-4 flex flex-col gap-3">
      <p className="text-sm text-zinc-600 dark:text-zinc-400">Guests see this dish only while a special menu with it is on. You can add a photo later in the Menu tab.</p>
      <div className="grid sm:grid-cols-4 gap-2">
        <input className={`${field} sm:col-span-2`} aria-label="Dish name" placeholder="New Year Thali" autoFocus maxLength={100} value={form.name} onChange={e => set({ name: e.target.value })} />
        <input className={field} aria-label="Price in rupees" placeholder="Price ₹" inputMode="numeric" value={form.price} onChange={e => set({ price: digits(e.target.value) })} />
        <select className={field} aria-label="Type" value={form.dietary} onChange={e => set({ dietary: e.target.value })}>
          <option value="VEG">Veg</option><option value="NON_VEG">Non-veg</option><option value="EGG">Egg</option><option value="VEGAN">Vegan</option>
        </select>
        <select className={`${field} sm:col-span-2`} aria-label="Category" value={form.categoryId} onChange={e => set({ categoryId: e.target.value })}>
          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="sm:col-span-2 flex justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>Cancel</Button>
          <Button type="button" size="sm" onClick={add} disabled={busy}>{busy ? 'Adding…' : 'Add dish'}</Button>
        </div>
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
    </div>
  );
};

/**
 * Make or change one special menu: its name, when it's on, and its dishes with their special prices.
 * @param {{ storeId: string, menu: object|null, onClose: Function, onSaved: Function }} props
 */
export const SpecialMenuEditor = ({ storeId, menu, onClose, onSaved }) => {
  const [form, setForm] = useState(() => startForm(menu));
  const [picked, setPicked] = useState(() => startPicked(menu));
  const [categories, setCategories] = useState(null);
  const [query, setQuery] = useState('');
  const [newDish, setNewDish] = useState(false);
  const [percent, setPercent] = useState('10');
  const [direction, setDirection] = useState(1);
  const [roundTo, setRoundTo] = useState(5);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (change) => setForm(f => ({ ...f, ...change }));

  useEffect(() => {
    let stale = false;
    api.get(`/stores/${storeId}/menu`)
      .then(res => { if (!stale) setCategories(res.data.data || []); })
      .catch(err => { if (!stale) { setCategories([]); setError(errorText(err, 'Could not load your dishes')); } });
    return () => { stale = true; };
  }, [storeId]);

  const dishes = useMemo(() => (categories || []).flatMap(c => c.items), [categories]);
  const chosen = dishes.filter(d => picked[d.id]);
  const q = query.trim().toLowerCase();
  const shown = (categories || [])
    .map(c => ({ ...c, items: q ? c.items.filter(i => i.name.toLowerCase().includes(q)) : c.items }))
    .filter(c => c.items.length > 0);

  const pick = (list, on) => setPicked(prev => {
    const next = { ...prev };
    for (const dish of list) {
      if (!on) delete next[dish.id];
      else if (!next[dish.id]) next[dish.id] = { price: '', options: {} };
    }
    return next;
  });
  const setPrice = (dish, price) => setPicked(prev => ({ ...prev, [dish.id]: { ...prev[dish.id], price } }));
  const setOption = (dish, option, price) => setPicked(prev => ({
    ...prev, [dish.id]: { ...prev[dish.id], options: { ...prev[dish.id].options, [option.id]: price } },
  }));

  // Always counted from the usual prices, so pressing it twice doesn't add up
  const changeAll = () => setPicked(prev => {
    const next = { ...prev }, by = direction * Number(percent || 0);
    for (const dish of chosen) {
      next[dish.id] = {
        price: String(changedPrice(dish.price, by, roundTo)),
        options: Object.fromEntries(optionsOf(dish).filter(o => o.price > 0).map(o => [o.id, String(changedPrice(o.price, by, roundTo))])),
      };
    }
    return next;
  });

  const save = async (isEnabled) => {
    if (!form.name.trim()) { setError('Give the menu a name, like New Year Menu'); return; }
    if (form.dated && !form.startsAt && !form.endsAt) { setError('Choose when the menu starts and ends'); return; }
    if (form.timed && !form.days.length && !form.from && !form.to) { setError('Choose the days or hours, or untick them'); return; }
    if (chosen.length === 0) { setError('Tick at least one dish'); return; }
    setSaving(true);
    setError('');
    const body = {
      name: form.name, message: form.message, onlyThese: form.onlyThese, isEnabled,
      startsAt: form.dated ? fromField(form.startsAt) : null,
      endsAt: form.dated ? fromField(form.endsAt) : null,
      days: form.timed ? form.days : [],
      fromMinute: form.timed ? fieldToMinute(form.from) : null,
      toMinute: form.timed ? fieldToMinute(form.to) : null,
      items: chosen.map(d => ({ menuItemId: d.id, price: picked[d.id].price, optionPrices: picked[d.id].options })),
    };
    try {
      await (menu ? api.put(`/stores/${storeId}/menu/special/${menu.id}`, body) : api.post(`/stores/${storeId}/menu/special`, body));
      onSaved();
    } catch (err) {
      setError(errorText(err, 'Could not save. Check your connection and try again.'));
      setSaving(false);
    }
  };

  const allShown = shown.flatMap(c => c.items);
  const allPicked = allShown.length > 0 && allShown.every(d => picked[d.id]);

  return (
    <div className="flex flex-col">
      <div className="p-6 flex flex-col gap-7">
        <div>
          <button type="button" onClick={onClose} className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
            <ArrowLeft01Icon size={14} /> Special menus
          </button>
          <h2 className="mt-2 text-lg font-semibold text-zinc-900 dark:text-zinc-50">{menu ? menu.name : 'New special menu'}</h2>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 max-w-3xl">
          <div className="space-y-1.5">
            <Label htmlFor="special-name">Name</Label>
            <Input id="special-name" value={form.name} maxLength={60} placeholder="New Year Menu" onChange={e => set({ name: e.target.value })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="special-message">Message for guests (optional)</Label>
            <Input id="special-message" value={form.message} maxLength={140} placeholder="Happy New Year! Tonight's special menu" onChange={e => set({ message: e.target.value })} />
          </div>
        </div>

        <section className="flex flex-col gap-3 max-w-3xl">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">When is it on?</h3>
          <Choice
            name="When"
            value={form.dated}
            onChange={dated => set({ dated })}
            options={[
              { value: true, label: 'Between two dates', help: 'Starts and ends by itself' },
              { value: false, label: 'Until I turn it off', help: 'You use the switch' },
            ]}
          />
          {form.dated && (
            <div className="grid sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="special-start">Starts</Label>
                <Input id="special-start" type="datetime-local" className="dark:[color-scheme:dark]" value={form.startsAt} onChange={e => set({ startsAt: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="special-end">Ends, and normal prices return</Label>
                <Input id="special-end" type="datetime-local" className="dark:[color-scheme:dark]" min={form.startsAt || undefined} value={form.endsAt} onChange={e => set({ endsAt: e.target.value })} />
              </div>
            </div>
          )}
          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input type="checkbox" checked={form.timed} onChange={e => set({ timed: e.target.checked })} className="size-4 accent-zinc-900 dark:accent-zinc-100" />
            Only on some days or hours, like happy hour
          </label>
          {form.timed && (
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
              <div className="flex gap-1" role="group" aria-label="Days">
                {DAYS.map(({ day, label }) => {
                  const on = form.days.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set({ days: on ? form.days.filter(d => d !== day) : [...form.days, day] })}
                      className={`h-9 px-2.5 rounded-md text-xs font-semibold border ${on
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900'
                        : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:border-zinc-400'}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
                <Input type="time" aria-label="From" value={form.from} onChange={e => set({ from: e.target.value })} className="w-32 dark:[color-scheme:dark]" />
                to
                <Input type="time" aria-label="To" value={form.to} onChange={e => set({ to: e.target.value })} className="w-32 dark:[color-scheme:dark]" />
              </div>
              <p className="w-full text-xs text-zinc-500">No days chosen means every day. No hours means all day.</p>
            </div>
          )}
        </section>

        <section className="flex flex-col gap-3 max-w-3xl">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">What can guests order?</h3>
          <Choice
            name="Dishes"
            value={form.onlyThese}
            onChange={onlyThese => set({ onlyThese })}
            options={[
              { value: false, label: 'Everything', help: 'Ticked dishes use their special price, the rest stay as usual' },
              { value: true, label: 'Only the ticked dishes', help: 'All other dishes are hidden while it is on' },
            ]}
          />
        </section>

        <section className="flex flex-col gap-3 max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Dishes and special prices</h3>
            <Button type="button" variant="outline" size="sm" onClick={() => setNewDish(true)} disabled={!categories?.length || newDish}>
              <PlusSignIcon size={14} className="mr-1" /> New dish for this menu
            </Button>
          </div>

          {newDish && (
            <NewDish
              storeId={storeId}
              categories={categories}
              onCancel={() => setNewDish(false)}
              onAdded={(dish) => {
                setCategories(list => list.map(c => (c.id === dish.categoryId ? { ...c, items: [...c.items, dish] } : c)));
                pick([dish], true);
                setNewDish(false);
              }}
            />
          )}

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-48">
              <Search01Icon size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
              <Input aria-label="Search dishes" placeholder="Search dishes" value={query} onChange={e => setQuery(e.target.value)} className="pl-9" />
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={() => pick(allShown, !allPicked)} disabled={allShown.length === 0}>
              {allPicked ? 'Untick all' : 'Tick all'}
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-zinc-100 dark:bg-zinc-900 px-3 py-2 text-sm text-zinc-700 dark:text-zinc-300">
            <select aria-label="Raise or lower" value={direction} onChange={e => setDirection(Number(e.target.value))} className="h-9 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2">
              <option value={1}>Raise</option><option value={-1}>Lower</option>
            </select>
            ticked prices by
            <input aria-label="Percent" inputMode="numeric" value={percent} onChange={e => setPercent(digits(e.target.value).slice(0, 3))} className="h-9 w-14 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 text-right" />
            %, to the nearest
            <select aria-label="Round to" value={roundTo} onChange={e => setRoundTo(Number(e.target.value))} className="h-9 rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2">
              <option value={1}>₹1</option><option value={5}>₹5</option><option value={10}>₹10</option>
            </select>
            <Button type="button" size="sm" variant="outline" onClick={changeAll} disabled={chosen.length === 0 || !percent}>Fill prices</Button>
          </div>

          {!categories ? (
            <div className="py-10 flex justify-center text-zinc-400"><Loading03Icon size={22} className="animate-spin" /></div>
          ) : shown.length === 0 ? (
            <p className="py-8 text-center text-sm text-zinc-500">{q ? `No dish matches "${query.trim()}".` : 'Add dishes in the Menu tab first.'}</p>
          ) : shown.map(category => (
            <div key={category.id}>
              <h4 className="pt-2 pb-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100">{category.name}</h4>
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {category.items.map((dish) => {
                  const row = picked[dish.id];
                  return (
                    <li key={dish.id} className="py-1.5">
                      <div className="flex items-center gap-3 min-h-10">
                        <label className="flex flex-1 min-w-0 items-center gap-3 cursor-pointer text-sm text-zinc-900 dark:text-zinc-100">
                          <input type="checkbox" checked={Boolean(row)} onChange={e => pick([dish], e.target.checked)} className="size-4 shrink-0 accent-zinc-900 dark:accent-zinc-100" />
                          <span className="truncate">{dish.name}</span>
                          {dish.specialOnly && <span className="shrink-0 text-xs text-violet-700 dark:text-violet-300">Special menus only</span>}
                        </label>
                        <span className={`text-sm tabular-nums text-zinc-500 ${row?.price && Number(row.price) !== dish.price ? 'line-through' : ''}`}>₹{dish.price}</span>
                        {row
                          ? <PriceField label={`Special price of ${dish.name}`} usual={dish.price} value={row.price} onChange={price => setPrice(dish, price)} />
                          : <span className="w-[5.75rem]" aria-hidden="true" />}
                      </div>
                      {row && optionsOf(dish).length > 0 && (
                        <div className="ml-7 pb-1 flex flex-col gap-1">
                          {optionsOf(dish).map(option => (
                            <div key={option.id} className="flex items-center gap-3 text-sm text-zinc-500">
                              <span className="flex-1 truncate">{option.name}</span>
                              <span className="tabular-nums">+₹{option.price}</span>
                              <PriceField label={`Special price of ${dish.name}, ${option.name}`} usual={option.price} value={row.options[option.id] || ''} onChange={price => setOption(dish, option, price)} />
                            </div>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
          <p className="text-xs text-zinc-500">Leave a special price empty to keep the usual price.</p>
        </section>
      </div>

      <div className="sticky bottom-0 border-t border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-6 py-3 flex flex-wrap items-center justify-end gap-2">
        {error
          ? <p role="alert" className="mr-auto text-sm font-medium text-red-600 dark:text-red-400">{error}</p>
          : <p className="mr-auto text-sm text-zinc-500">{chosen.length} {chosen.length === 1 ? 'dish' : 'dishes'} ticked</p>}
        <Button type="button" variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
        {menu?.isEnabled ? (
          <Button type="button" onClick={() => save(true)} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        ) : (
          <>
            <Button type="button" variant="outline" onClick={() => save(false)} disabled={saving}>Save, keep off</Button>
            <Button type="button" onClick={() => save(true)} disabled={saving}>{saving ? 'Saving…' : 'Save and turn on'}</Button>
          </>
        )}
      </div>
    </div>
  );
};
