/** A table that has something on it: an open bill, a PIN, or unpaid orders */
export const tableIsBusy = (t) => Boolean(t.isOccupied || t.activePin || t.unpaidTotal > 0);

/**
 * Tables grouped by area, areas in floor order (by their lowest table number), tables with no
 * area last. One group with area null when the store uses no areas.
 * @returns {{ area: string|null, tables: object[] }[]}
 */
export function groupTablesByArea(tables = []) {
  const sorted = [...tables].sort((a, b) => a.tableNumber - b.tableNumber);
  const groups = new Map();
  sorted.forEach(t => {
    const key = t.area || null;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  });
  const named = [...groups.entries()].filter(([area]) => area).map(([area, list]) => ({ area, tables: list }));
  const loose = groups.get(null) || [];
  if (!named.length) return [{ area: null, tables: loose }];
  return loose.length ? [...named, { area: 'Other', tables: loose }] : named;
}

/**
 * How a table is named everywhere: its area and number ("Terrace 4"), or "Table 4" when it has no area.
 * Accepts a table ({ tableNumber, area }) or a bare number.
 * @param {{ tableNumber?: number|string, area?: string|null }|number|string|null} t
 * @param {{ short?: boolean }} [opts] short: "Terrace 4" stays, "Table 4" becomes "T4" (tight spots)
 */
export function tableLabel(t, { short = false } = {}) {
  if (t == null) return '';
  const number = typeof t === 'object' ? t.tableNumber : t;
  const area = typeof t === 'object' ? (t.area || '').trim() : '';
  if (number == null || number === '') return area || '';
  if (area) return `${area} ${number}`;
  return short ? `T${number}` : `Table ${number}`;
}
