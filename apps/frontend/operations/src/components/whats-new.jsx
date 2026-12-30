import React, { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Cancel01Icon, SparklesIcon } from 'hugeicons-react';
import { useAuthStore } from '../store/authStore';

const NEWS = {
  id: 'special-menus',
  path: '/dashboard/special-menus',
  roles: ['TENANT_ADMIN', 'STORE_MANAGER'],
  until: Date.parse('2027-02-01T00:00:00+05:30'),
};
// Screens where people are busy serving guests
const BUSY = ['/dashboard/pos', '/dashboard/kds', '/dashboard/waiter'];

/** A small note about a new feature, shown to managers and owners until they open or close it */
export const WhatsNew = () => {
  const user = useAuthStore(s => s.user);
  const { pathname } = useLocation();
  const key = `smo-news-${NEWS.id}-${user?.id}`;
  const [closedKey, setClosedKey] = useState(null);
  const seen = () => { try { return Boolean(localStorage.getItem(key)); } catch { return false; } };
  const close = () => {
    try { localStorage.setItem(key, '1'); } catch { /* private mode: closed until the page reloads */ }
    setClosedKey(key);
  };

  if (!NEWS.roles.includes(user?.role) || Date.now() > NEWS.until || closedKey === key || seen()) return null;
  if (pathname.startsWith(NEWS.path) || BUSY.some(p => pathname.startsWith(p))) return null;

  return (
    <div role="status" className="fixed bottom-4 right-4 z-40 w-72 max-w-[calc(100vw-2rem)] flex items-start gap-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-3 shadow-lg">
      <SparklesIcon size={16} className="mt-0.5 shrink-0 text-violet-600 dark:text-violet-300" />
      <div className="min-w-0 flex-1 text-xs">
        <p className="font-semibold text-zinc-900 dark:text-zinc-100">New: special menus</p>
        <p className="mt-0.5 text-zinc-600 dark:text-zinc-400">New Year or happy hour prices that switch on and off by themselves.</p>
        <Link to={NEWS.path} onClick={close} className="mt-1.5 inline-block font-semibold text-zinc-900 dark:text-zinc-100 underline underline-offset-2">Make one</Link>
      </div>
      <button type="button" onClick={close} aria-label="Close" className="-m-1 p-1.5 rounded-md text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100">
        <Cancel01Icon size={14} />
      </button>
    </div>
  );
};
