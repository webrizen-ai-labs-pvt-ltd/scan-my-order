import React, { useMemo, useState } from 'react';
import { ArrowDown01Icon, ArrowUp01Icon, Loading03Icon, TicketStarIcon } from 'hugeicons-react';
import { rankPromoOffers } from '@smo/shared/promos';

/**
 * Staff promo picker: a drop-down list of the store's codes for this bill (usable ones first,
 * biggest saving first; ones that need a bigger bill greyed with how much more is needed),
 * plus "Type a code" for anything not in the list.
 *
 * @param {object} props
 * @param {object[]} props.promos       the store's promo codes (all; off and expired are hidden)
 * @param {number} props.subTotal       bill subtotal, before discounts
 * @param {(code: string) => any} props.onApply  returns truthy (or a promise of it) when applied
 * @param {boolean} [props.busy]
 * @param {boolean} [props.disabled]
 * @param {boolean} [props.defaultOpen] start with the list open
 * @param {boolean} [props.compact]     smaller text for the POS cart
 */
export const PromoPicker = ({ promos, subTotal, onApply, busy, disabled, defaultOpen = false, compact = false }) => {
  const [open, setOpen] = useState(defaultOpen);
  const [typed, setTyped] = useState('');
  const [pending, setPending] = useState(null);

  const offers = useMemo(() => rankPromoOffers(promos, subTotal), [promos, subTotal]);
  const usable = offers.filter((o) => o.eligible).length;
  const best = offers[0]?.eligible ? offers[0] : null;

  const apply = async (code) => {
    if (!code || busy || disabled) return;
    setPending(code);
    try {
      const ok = await onApply(code);
      if (ok) { setTyped(''); setOpen(false); }
    } finally {
      setPending(null);
    }
  };

  const text = compact ? 'text-[11px]' : 'text-xs';

  return (
    <div className="flex flex-col gap-2">
      {offers.length > 0 && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          disabled={disabled}
          className={`flex items-center gap-2 rounded-xl border border-amber-300/70 bg-amber-50 px-3 py-2 text-left dark:border-amber-500/30 dark:bg-amber-500/10 disabled:opacity-50 ${text}`}
        >
          <TicketStarIcon size={compact ? 14 : 16} className="shrink-0 text-amber-700 dark:text-amber-400" />
          <span className="min-w-0 flex-1">
            <span className="block font-bold text-amber-900 dark:text-amber-200">
              {usable > 0 ? `${usable} offer${usable === 1 ? '' : 's'} available` : 'View offers'}
            </span>
            {best && !open && (
              <span className="block truncate text-amber-800/80 dark:text-amber-300/80">Best: {best.promo.code} saves ₹{best.saving}</span>
            )}
          </span>
          {open ? <ArrowUp01Icon size={14} className="shrink-0" /> : <ArrowDown01Icon size={14} className="shrink-0" />}
        </button>
      )}

      {open && offers.length > 0 && (
        <ul className={`flex ${compact ? 'max-h-48' : 'max-h-72'} flex-col gap-1.5 overflow-y-auto`} aria-label="Promo codes for this bill">
          {offers.map((o) => (
            <li
              key={o.promo.id || o.promo.code}
              className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${o.eligible
                ? 'border-zinc-200 bg-white dark:border-zinc-700 dark:bg-zinc-900'
                : 'border-dashed border-zinc-200 bg-zinc-50 opacity-70 dark:border-zinc-800 dark:bg-zinc-900/50'}`}
            >
              <div className={`min-w-0 flex-1 ${text}`}>
                <div className="flex items-center gap-1.5">
                  <span className="rounded-md border border-dashed border-amber-500/60 bg-amber-500/10 px-1.5 py-0.5 font-mono font-bold tracking-wide text-amber-800 dark:text-amber-300 break-all">
                    {o.promo.code}
                  </span>
                  {o.eligible && <span className="font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">Save ₹{o.saving}</span>}
                </div>
                <div className="mt-0.5 text-zinc-500 dark:text-zinc-400">{o.line}</div>
                {!o.eligible && <div className="font-semibold text-zinc-600 dark:text-zinc-300">Add ₹{o.shortBy} more to use this</div>}
              </div>
              <button
                type="button"
                disabled={!o.eligible || busy || disabled}
                onClick={() => apply(o.promo.code)}
                className="shrink-0 h-8 px-3 rounded-full bg-amber-400 text-amber-950 text-[11px] font-bold hover:bg-amber-500 disabled:bg-zinc-200 disabled:text-zinc-500 dark:disabled:bg-zinc-800"
              >
                {pending === o.promo.code ? <Loading03Icon size={13} className="animate-spin" /> : 'Apply'}
              </button>
            </li>
          ))}
        </ul>
      )}

      <form
        onSubmit={(e) => { e.preventDefault(); apply(typed.trim().toUpperCase()); }}
        className="flex items-center gap-2 rounded-full border border-zinc-200 bg-white pl-3.5 pr-1.5 py-1 dark:border-zinc-700 dark:bg-zinc-900"
      >
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder={offers.length ? 'Or type a code' : 'Type a promo code'}
          aria-label="Promo code"
          autoComplete="off"
          autoCapitalize="characters"
          disabled={disabled}
          className={`min-w-0 flex-1 bg-transparent py-1.5 uppercase tracking-wide outline-none placeholder:normal-case placeholder:tracking-normal placeholder-zinc-400 ${text}`}
        />
        <button
          type="submit"
          disabled={busy || disabled || !typed.trim()}
          className="shrink-0 h-8 px-3.5 rounded-full bg-amber-400 text-amber-950 text-[11px] font-bold hover:bg-amber-500 disabled:opacity-30"
        >
          {pending && pending === typed.trim().toUpperCase() ? <Loading03Icon size={13} className="animate-spin" /> : 'Apply'}
        </button>
      </form>
    </div>
  );
};
