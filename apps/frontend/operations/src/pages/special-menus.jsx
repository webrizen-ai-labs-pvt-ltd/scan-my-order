import React, { useEffect, useState } from 'react';
import { Loading03Icon } from 'hugeicons-react';
import api from '../lib/api';
import { useAuthStore } from '../store/authStore';
import { SpecialMenusManager } from '../components/special-menus/special-menus-manager';
import { errorText } from '../components/special-menus/special-menu-text';

/** /dashboard/special-menus — special menus for managers and owners; people with several stores pick one */
export const SpecialMenus = () => {
  const ownStore = useAuthStore(s => s.user?.store);
  const [stores, setStores] = useState(ownStore ? [ownStore] : null);
  const [storeId, setStoreId] = useState(ownStore?.id || '');
  const [error, setError] = useState('');

  useEffect(() => {
    if (ownStore) return undefined;
    let stale = false;
    api.get('/stores')
      .then((res) => {
        if (stale) return;
        const list = res.data.data || [];
        setStores(list);
        setStoreId(prev => prev || list[0]?.id || '');
      })
      .catch(err => { if (!stale) setError(errorText(err, 'Could not load your stores. Reload the page to try again.')); });
    return () => { stale = true; };
  }, [ownStore]);

  if (error) return <p role="alert" className="py-16 text-center text-sm text-red-600">{error}</p>;
  if (!stores) return <div className="py-16 flex justify-center text-zinc-400"><Loading03Icon size={24} className="animate-spin" /></div>;
  if (!storeId) return <p className="py-16 text-center text-sm text-zinc-500">Add a store first, then make special menus for it.</p>;

  return (
    <div className="flex flex-col gap-4">
      {stores.length > 1 && (
        <label className="flex items-center gap-2 text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Store
          <select value={storeId} onChange={e => setStoreId(e.target.value)} className="h-9 max-w-xs rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-2 text-sm">
            {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
      )}
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-clip min-h-[480px]">
        <SpecialMenusManager key={storeId} storeId={storeId} />
      </div>
    </div>
  );
};
