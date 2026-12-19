import React, { useEffect, useMemo, useState } from 'react';
import { ArrowDown01Icon, ArrowUp01Icon, Cancel01Icon, CheckmarkCircle02Icon, Tag01Icon } from 'hugeicons-react';
import { rankPromoOffers } from '@smo/shared/promos';
import api from '../lib/api';

// The offer list per store, kept for a minute so closing and reopening the cart doesn't refetch
const TTL_MS = 60_000;
const cache = new Map(); // storeId -> { data, ts }

function loadOffers(storeId) {
  const hit = cache.get(storeId);
  if (hit && Date.now() - hit.ts < TTL_MS) return Promise.resolve(hit.data);
  return api.get(`/public/stores/${storeId}/promos`)
    .then((res) => {
      const data = res.data?.data || [];
      cache.set(storeId, { data, ts: Date.now() });
      return data;
    })
    .catch(() => hit?.data || []);
}

/**
 * Cart offers, Domino's style: the codes the restaurant chose to show, best saving first, each
 * with an Apply button. Codes the cart is too small for are greyed with "Add ₹X more". Secret
 * codes can still be typed under "Have a code?".
 *
 * @param {object} props
 * @param {string} props.storeId
 * @param {number} props.subTotal
 * @param {object|null} props.appliedPromo     the code on the cart (from validate-promo)
 * @param {number} props.discountAmount        what it saves now
 * @param {(code: string) => Promise<boolean>} props.onApply  checks the code with the server
 * @param {() => void} props.onRemove
 * @param {(message: string, type?: string) => void} [props.onNotice]
 */
export const PromoOffers = ({ storeId, subTotal, appliedPromo, discountAmount, onApply, onRemove, onNotice }) => {
  const [promos, setPromos] = useState(() => cache.get(storeId)?.data || []);
  const [showAll, setShowAll] = useState(false);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(null);

  useEffect(() => {
    if (!storeId) return undefined;
    let live = true;
    loadOffers(storeId).then((data) => { if (live) setPromos(data); });
    return () => { live = false; };
  }, [storeId]);

  // A code stops working when the cart drops below its minimum: take it off and say why
  useEffect(() => {
    const min = Number(appliedPromo?.minOrderValue) || 0;
    if (appliedPromo && min > 0 && subTotal < min) {
      onRemove();
      onNotice?.(`${appliedPromo.code} removed: it needs an order of ₹${min} or more`, 'info');
    }
  }, [appliedPromo, subTotal]); // eslint-disable-line react-hooks/exhaustive-deps

  const offers = useMemo(() => rankPromoOffers(promos, subTotal), [promos, subTotal]);
  const visible = showAll ? offers : offers.slice(0, 2);

  const apply = async (code) => {
    if (!code || pending) return;
    setPending(code);
    try {
      if (await onApply(code)) { setTyped(''); setTyping(false); }
    } finally {
      setPending(null);
    }
  };

  if (appliedPromo) {
    const line = offers.find((o) => o.promo.code === appliedPromo.code)?.line;
    return (
      <div className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 dark:border-emerald-900/40 dark:bg-emerald-950/30">
        <div className="flex min-w-0 items-center gap-2">
          <CheckmarkCircle02Icon size={18} className="shrink-0 text-emerald-600" />
          <div className="min-w-0">
            <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
              {appliedPromo.code} applied · You save ₹{discountAmount}
            </p>
            {line && <p className="truncate text-[10px] text-emerald-700/70 dark:text-emerald-500/70">{line}</p>}
          </div>
        </div>
        <button
          type="button"
          onClick={onRemove}
          className="flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 dark:text-emerald-400 dark:hover:bg-emerald-900/40"
        >
          <Cancel01Icon size={12} /> Remove
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {offers.length > 0 && (
        <div className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
          <div className="flex items-center gap-2 px-3 pt-2.5 pb-1">
            <Tag01Icon size={14} className="text-emerald-600" />
            <p className="text-xs font-bold text-zinc-800 dark:text-zinc-100">Offers for you</p>
          </div>
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {visible.map((o) => (
              <li key={o.promo.code} className={`flex items-center gap-3 px-3 py-2.5 ${o.eligible ? '' : 'opacity-60'}`}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md border border-dashed border-emerald-500/60 bg-emerald-500/10 px-1.5 py-0.5 font-mono text-[11px] font-bold tracking-wide text-emerald-800 dark:text-emerald-300 break-all">
                      {o.promo.code}
                    </span>
                    {o.eligible && <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">Save ₹{o.saving}</span>}
                  </div>
                  <p className="mt-0.5 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">{o.line}</p>
                  {!o.eligible && (
                    <p className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">Add ₹{o.shortBy} more to use this</p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!o.eligible || Boolean(pending)}
                  onClick={() => apply(o.promo.code)}
                  className="h-9 shrink-0 rounded-lg border border-emerald-600 px-4 text-xs font-bold text-emerald-700 hover:bg-emerald-50 disabled:border-zinc-200 disabled:text-zinc-400 disabled:hover:bg-transparent dark:text-emerald-400 dark:hover:bg-emerald-950/40 dark:disabled:border-zinc-700"
                >
                  {pending === o.promo.code ? '...' : 'Apply'}
                </button>
              </li>
            ))}
          </ul>
          {offers.length > 2 && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="flex w-full items-center justify-center gap-1 border-t border-zinc-100 py-2 text-[11px] font-bold text-zinc-600 dark:border-zinc-800 dark:text-zinc-300"
            >
              {showAll ? <>Show less <ArrowUp01Icon size={12} /></> : <>See all {offers.length} offers <ArrowDown01Icon size={12} /></>}
            </button>
          )}
        </div>
      )}

      {!typing ? (
        <button
          type="button"
          onClick={() => setTyping(true)}
          className="flex w-full items-center gap-2 rounded-xl border border-dashed border-zinc-300 bg-white px-3 py-2.5 text-xs font-medium text-zinc-500 transition hover:border-zinc-400 hover:text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:hover:border-zinc-600 dark:hover:text-zinc-300"
        >
          <Tag01Icon size={14} />
          {offers.length > 0 ? 'Have a code? Type it' : 'Apply promo code'}
        </button>
      ) : (
        <form
          className="flex gap-2"
          onSubmit={(e) => { e.preventDefault(); apply(typed.trim().toUpperCase()); }}
        >
          <input
            type="text"
            placeholder="Enter code"
            aria-label="Promo code"
            value={typed}
            autoFocus
            autoComplete="off"
            autoCapitalize="characters"
            onChange={(e) => setTyped(e.target.value.toUpperCase())}
            className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-200 bg-white px-3 text-sm font-semibold uppercase focus:outline-none focus:ring-1 focus:ring-zinc-300 placeholder:normal-case placeholder:font-normal dark:border-zinc-700 dark:bg-zinc-800"
          />
          <button
            type="submit"
            disabled={Boolean(pending) || !typed.trim()}
            className="h-10 rounded-xl bg-zinc-900 px-5 text-xs font-bold text-white disabled:opacity-40 dark:bg-white dark:text-zinc-900"
          >
            {pending ? '...' : 'Apply'}
          </button>
        </form>
      )}
    </div>
  );
};
