import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Cancel01Icon } from 'hugeicons-react';

// Change the id when announcing something else, so people who closed the last notice see the new one
const NOTICE_ID = 'auto-serve-2026-12';
const MANAGERS = ['SUPER_ADMIN', 'TENANT_ADMIN', 'STORE_MANAGER'];

// Closed once: it comes back a day later as a reminder. Closed twice: it never comes back.
const CLOSES_FOR_GOOD = 2;
const REMIND_AFTER_MS = 24 * 60 * 60 * 1000;

const readCloses = (key) => {
  try {
    const saved = JSON.parse(localStorage.getItem(key));
    return { count: Number(saved?.count) || 0, at: Number(saved?.at) || 0 };
  } catch { return { count: 0, at: 0 }; }
};

const isHidden = ({ count, at }) => count >= CLOSES_FOR_GOOD || (count > 0 && Date.now() - at < REMIND_AFTER_MS);

/** Tells managers about a new feature on top of the dashboard. Closes are remembered per person, on this device. */
export const NewFeatureNotice = ({ user, storeId }) => {
  const key = `smo-notice:${NOTICE_ID}:${user?.id || ''}`;
  const [closed, setClosed] = useState(() => isHidden(readCloses(key)));

  if (closed || !storeId || !MANAGERS.includes(user?.role)) return null;

  const close = () => {
    try { localStorage.setItem(key, JSON.stringify({ count: readCloses(key).count + 1, at: Date.now() })); } catch { /* closed for this visit only */ }
    setClosed(true);
  };

  return (
    <section aria-label="New feature" className="flex items-start gap-3 rounded-lg border border-amber-300 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/10 px-4 py-3">
      <div className="min-w-0 flex-1 flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">New: food can be marked served automatically</p>
          <p className="mt-0.5 text-sm text-zinc-600 dark:text-zinc-300">
            Waiters forget to tap Serve? Choose a time, and Ready table orders are marked served on their own. It is off until you turn it on.
          </p>
        </div>
        <Link to={`/dashboard/stores/${storeId}/edit?section=kitchen`}
          className="self-start sm:self-auto shrink-0 inline-flex items-center h-9 px-3 rounded-md bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 text-sm font-medium hover:opacity-90">
          Set up auto-serve
        </Link>
      </div>
      <button type="button" onClick={close} aria-label="Close this notice"
        className="shrink-0 -mr-1.5 size-9 inline-flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100">
        <Cancel01Icon size={16} />
      </button>
    </section>
  );
};
