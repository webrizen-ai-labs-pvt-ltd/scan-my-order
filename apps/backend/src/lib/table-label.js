/**
 * How a table is named in text: its area and number ("Terrace 4"), or "Table 4" when it has no area.
 * Accepts a table ({ tableNumber, area }) or a bare number; returns "" for nothing.
 * @param {{ tableNumber?: number|string|null, area?: string|null }|number|string|null|undefined} t
 * @param {string|null} [area] area for a bare number
 */
function tableLabel(t, area = null) {
  if (t == null) return "";
  const number = typeof t === "object" ? t.tableNumber : t;
  const name = String((typeof t === "object" ? t.area : area) || "").trim();
  if (number == null || number === "") return name;
  return name ? `${name} ${number}` : `Table ${number}`;
}

module.exports = { tableLabel };
