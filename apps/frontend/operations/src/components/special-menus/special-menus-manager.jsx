import React, { useCallback, useEffect, useState } from 'react';
import { Button } from '@smo/ui';
import { Copy01Icon, Delete02Icon, Edit02Icon, Loading03Icon, PlusSignIcon } from 'hugeicons-react';
import api from '../../lib/api';
import { SpecialMenuEditor } from './special-menu-editor';
import { describeWhen, errorText, showDate } from './special-menu-text';

const PILL = {
  live: 'bg-emerald-600 text-white',
  soon: 'bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300',
  quiet: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300',
};

/** Where a menu stands, in words: [text, colour] */
function standing(menu, inUse) {
  if (menu.inUse) return ['On now', 'live'];
  if (menu.status === 'ON') return [`Waiting behind ${inUse?.name || 'another menu'}`, 'soon'];
  if (menu.status === 'COMING') return [`Starts ${showDate(menu.startsAt)}`, 'soon'];
  if (menu.status === 'WAITING') return ['Waiting for its hours', 'soon'];
  if (menu.status === 'ENDED') return ['Over', 'quiet'];
  return ['Off', 'quiet'];
}

const IconButton = ({ label, icon: Icon, danger, ...props }) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    className={`size-9 inline-flex items-center justify-center rounded-lg disabled:opacity-50 ${danger
      ? 'text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10'
      : 'text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:hover:bg-zinc-800 dark:hover:text-zinc-100'}`}
    {...props}
  >
    <Icon size={16} />
  </button>
);

/**
 * Special menus of one store: temporary menus with their own prices (New Year, festivals, happy hour).
 * The normal menu's prices are never changed, so everything goes back by itself.
 */
export const SpecialMenusManager = ({ storeId }) => {
  const [menus, setMenus] = useState(null);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [editing, setEditing] = useState(null); // null = list, {} = new, menu = edit

  const load = useCallback(async () => {
    try {
      const res = await api.get(`/stores/${storeId}/menu/special`);
      setMenus(res.data.data || []);
      setError('');
    } catch (err) {
      setError(errorText(err, 'Could not load the special menus. Check your connection and try again.'));
    }
  }, [storeId]);

  useEffect(() => { load(); }, [load]);
  // Statuses change by themselves when a menu starts or ends
  useEffect(() => {
    const timer = setInterval(() => { if (!editing) load(); }, 60000);
    return () => clearInterval(timer);
  }, [load, editing]);

  const act = async (menu, send, fallback) => {
    setBusyId(menu.id);
    try {
      await send();
      await load();
    } catch (err) {
      setError(errorText(err, fallback));
    } finally {
      setBusyId(null);
    }
  };
  const url = (menu) => `/stores/${storeId}/menu/special/${menu.id}`;

  const remove = (menu) => {
    if (!window.confirm(`Delete ${menu.name}? Your normal menu stays as it is.`)) return;
    act(menu, () => api.delete(url(menu)), 'Could not delete this menu');
  };

  if (editing) {
    return (
      <SpecialMenuEditor
        storeId={storeId}
        menu={editing.id ? editing : null}
        onClose={() => setEditing(null)}
        onSaved={() => { setEditing(null); load(); }}
      />
    );
  }

  const inUse = menus?.find(m => m.inUse);
  return (
    <div className="p-6 flex flex-col gap-5">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
        <div className="max-w-xl">
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">Special menus</h2>
          <p className="text-sm text-zinc-500">
            Different prices or dishes for New Year, a festival or happy hour. Your normal prices stay saved and come back by themselves when the special menu ends.
          </p>
        </div>
        {menus?.length > 0 && (
          <Button onClick={() => setEditing({})} className="shrink-0 self-start"><PlusSignIcon size={16} className="mr-1.5" /> New special menu</Button>
        )}
      </div>

      {error && (
        <p role="alert" className="flex flex-wrap items-center gap-3 rounded-lg bg-red-50 dark:bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {error}
          <button type="button" onClick={load} className="font-semibold underline">Reload</button>
        </p>
      )}

      {!menus && !error && <div className="py-16 flex justify-center text-zinc-400"><Loading03Icon size={24} className="animate-spin" /></div>}

      {menus?.length === 0 && (
        <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 px-6 py-12 flex flex-col items-center gap-4 text-center">
          <p className="max-w-md text-sm text-zinc-600 dark:text-zinc-400">
            Only your normal menu is in use. Make a special one, choose when it starts and ends, and it switches on and off by itself.
          </p>
          <Button onClick={() => setEditing({})}><PlusSignIcon size={16} className="mr-1.5" /> New special menu</Button>
        </div>
      )}

      {menus?.length > 0 && (
        <ul className="divide-y divide-zinc-200 dark:divide-zinc-800 border-y border-zinc-200 dark:border-zinc-800">
          {menus.map((menu) => {
            const [text, tone] = standing(menu, inUse);
            const busy = busyId === menu.id;
            return (
              <li key={menu.id} className="py-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">{menu.name}</h3>
                    <span className={`px-2 py-0.5 rounded-md text-xs font-semibold ${PILL[tone]}`}>{text}</span>
                  </div>
                  <p className="mt-0.5 text-sm text-zinc-500">{describeWhen(menu)}</p>
                  <p className="text-sm text-zinc-500">
                    {menu.items.length} {menu.items.length === 1 ? 'dish' : 'dishes'}{menu.onlyThese ? ', and nothing else can be ordered' : ', with the rest of your menu'}
                  </p>
                  {menu.status === 'ON' && !menu.inUse && (
                    <button type="button" disabled={busy} onClick={() => act(menu, () => api.post(`${url(menu)}/top`), 'Could not change the order')} className="mt-1 text-sm font-semibold text-zinc-900 dark:text-zinc-100 underline underline-offset-2">
                      Use this one instead
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <div className="flex items-center mr-2">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={menu.isEnabled}
                      aria-label={`${menu.name} on or off`}
                      disabled={busy}
                      onClick={() => act(menu, () => api.patch(url(menu), { isEnabled: !menu.isEnabled }), 'Could not switch this menu')}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${menu.isEnabled ? 'bg-emerald-600' : 'bg-zinc-300 dark:bg-zinc-700'}`}
                    >
                      <span className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${menu.isEnabled ? 'translate-x-5' : 'translate-x-0.5'}`} />
                    </button>
                  </div>
                  <IconButton label={`Edit ${menu.name}`} icon={Edit02Icon} disabled={busy} onClick={() => setEditing(menu)} />
                  <IconButton label={`Copy ${menu.name}`} icon={Copy01Icon} disabled={busy} onClick={() => act(menu, () => api.post(`${url(menu)}/copy`), 'Could not copy this menu')} />
                  <IconButton label={`Delete ${menu.name}`} icon={Delete02Icon} danger disabled={busy} onClick={() => remove(menu)} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
