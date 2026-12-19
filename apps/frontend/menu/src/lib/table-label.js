/**
 * How a table is named to guests: its area and number ("Terrace 4"), or "Table 4" with no area.
 * @param {number|string|null|undefined} tableNumber
 * @param {string|null} [area]
 */
export function tableLabel(tableNumber, area = null) {
  const name = String(area || '').trim();
  if (tableNumber == null || tableNumber === '') return name;
  return name ? `${name} ${tableNumber}` : `Table ${tableNumber}`;
}
