import { useEffect } from 'react';

/* The menu as it is sold right now. A special menu (New Year, happy hour) can switch on or off at
   any moment, so order screens refresh at that moment and re-price what is already in the cart. */

const MAX_WAIT_MS = 6 * 60 * 60 * 1000;

/** Fired when the server says prices have changed; order screens listen and reload their menu */
export const MENU_CHANGED_EVENT = 'smo-menu-changed';

/**
 * Reloads the menu when it is due to change, and when an order was refused because it already did.
 * @param {{ nextChangeInMs: number|null, at: number }|null} info from `menuInfo()`
 */
export function useMenuSwitch(info, reload) {
  useEffect(() => {
    if (info?.nextChangeInMs == null) return undefined;
    const wait = Math.max(1000, info.at + info.nextChangeInMs + 500 - Date.now());
    const timer = setTimeout(reload, Math.min(wait, MAX_WAIT_MS));
    return () => clearTimeout(timer);
  }, [info, reload]);

  useEffect(() => {
    window.addEventListener(MENU_CHANGED_EVENT, reload);
    return () => window.removeEventListener(MENU_CHANGED_EVENT, reload);
  }, [reload]);
}

/** What GET /menu?live=1 says about the special menu in use, with the time it was read */
export const menuInfo = (res) => ({ specialMenu: res.data.meta?.specialMenu || null, nextChangeInMs: res.data.meta?.nextChangeInMs ?? null, at: Date.now() });

/** What one menu dish costs with its options, before any extra ingredients */
export const shownPrice = (line) => line.menuItem.price + (line.modifiers || []).reduce((sum, m) => sum + (Number(m.price) || 0), 0);

/**
 * Puts today's prices on cart lines. Dishes no longer on the menu are dropped.
 * @returns {{ lines: object[], repriced: number, removed: string[] }} the same `lines` array when nothing changed
 */
export function repriceLines(lines, menu) {
  if (lines.length === 0 || menu.length === 0) return { lines, repriced: 0, removed: [] };
  const dishes = new Map(menu.flatMap(c => c.items || []).map(i => [i.id, i]));
  const removed = [];
  let repriced = 0;
  const next = lines.map((line) => {
    if (line.isCustom) return line;
    const menuItem = dishes.get(line.menuItem.id);
    if (!menuItem) { removed.push(line.menuItem.name); return null; }
    const options = new Map((menuItem.modifierGroups || []).flatMap(g => g.options || []).map(o => [o.id, o]));
    const updated = { ...line, menuItem, modifiers: (line.modifiers || []).map(m => options.get(m.id) || m) };
    if (shownPrice(updated) === shownPrice(line)) return line;
    repriced += 1;
    return updated;
  }).filter(Boolean);
  return { lines: repriced || removed.length ? next : lines, repriced, removed };
}

/** One sentence for staff about what repriceLines did, or '' */
export function repriceMessage({ repriced, removed }) {
  const parts = [];
  if (repriced) parts.push('Prices changed. Check the new total.');
  if (removed.length) parts.push(`Not on the menu now: ${[...new Set(removed)].join(', ')}.`);
  return parts.join(' ');
}
