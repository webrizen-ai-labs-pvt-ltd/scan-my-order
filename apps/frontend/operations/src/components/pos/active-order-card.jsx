import React, { memo } from 'react';
import { LockKeyIcon, PrinterIcon, Clock01Icon } from 'hugeicons-react';

const chip = 'inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold leading-none';
export const TONES = {
  amber: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-800',
  orange: 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-900/30 dark:text-orange-300 dark:border-orange-800',
  blue: 'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-900/30 dark:text-blue-300 dark:border-blue-800',
  purple: 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-900/30 dark:text-purple-300 dark:border-purple-800',
  emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:border-emerald-800',
  rose: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-900/30 dark:text-rose-300 dark:border-rose-800',
  zinc: 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800',
};

export const Chip = ({ tone = 'zinc', children, title }) => <span title={title} className={`${chip} ${TONES[tone]}`}>{children}</span>;

/**
 * One table (or counter order) in the Active orders list. Everything it shows comes in as plain
 * values, so it only re-renders when something on it changed.
 * @param {object} props
 * @param {object} props.card see cardProps() in the page: title, sub, pin, due, chips, firstAt...
 */
const ActiveOrderCardBase = ({ card, elapsed, selected, onSelect, onPrintKot }) => {
  const open = () => onSelect(card.key);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={selected}
      aria-label={`${card.title}, ${card.due > 0 ? `₹${card.due} due` : 'paid'}`}
      onClick={open}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      }}
      className={`group relative rounded-xl border bg-white dark:bg-zinc-900 p-3 text-left cursor-pointer transition-colors outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${selected
        ? 'border-amber-500 ring-1 ring-amber-500 bg-amber-50/40 dark:bg-amber-950/20'
        : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-bold text-base leading-tight truncate">{card.title}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-zinc-500 min-w-0">
            {card.pin && <span className="inline-flex items-center gap-0.5 font-semibold text-indigo-600 dark:text-indigo-300"><LockKeyIcon size={10} />{card.pin}</span>}
            {card.sub && <span className="truncate">{card.sub}</span>}
          </div>
        </div>
        <div className="text-right shrink-0">
          <div className={`font-black text-lg tabular-nums leading-tight ${card.due > 0 ? '' : 'text-emerald-600 dark:text-emerald-400'}`}>₹{card.due > 0 ? card.due : card.total}</div>
          <div className="text-[9px] uppercase font-bold text-zinc-400">{card.due > 0 ? 'due' : 'paid'}</div>
        </div>
      </div>

      <div className="mt-2 flex items-center gap-1 flex-wrap">
        {card.chips.map(c => <Chip key={c.label} tone={c.tone}>{c.label}</Chip>)}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-zinc-500">
        <span className="inline-flex items-center gap-1 tabular-nums" title="Since the first order">
          <Clock01Icon size={12} /> {elapsed}
          {card.batches > 1 && <span className="text-zinc-400">· {card.batches} batches</span>}
        </span>
        {card.canKot && (
          <button
            type="button"
            title="Print KOT again"
            aria-label={`Print KOT for ${card.title}`}
            onClick={(e) => { e.stopPropagation(); onPrintKot(card.key); }}
            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 dark:border-zinc-700 px-1.5 py-0.5 text-[10px] font-bold text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <PrinterIcon size={12} /> KOT
          </button>
        )}
      </div>
    </div>
  );
};

export const ActiveOrderCard = memo(ActiveOrderCardBase, (a, b) => a.card.sig === b.card.sig
  && a.selected === b.selected
  && a.elapsed === b.elapsed
  && a.onSelect === b.onSelect
  && a.onPrintKot === b.onPrintKot);
