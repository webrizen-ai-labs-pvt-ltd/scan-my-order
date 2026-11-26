/*
 * Menu import from Excel / CSV: reading the sheet and the downloadable template.
 * The backend re-checks every row (see the menu import service).
 */

// Spreadsheet column → field. Headings are matched loosely ("Dish name*", "PRICE (₹)", "Veg/Non-veg"…).
const COLUMNS = {
  category: ['category', 'categories', 'section', 'menu category'],
  name: ['dish name', 'name', 'dish', 'item', 'item name'],
  price: ['price', 'price (₹)', 'price (rs)', 'price (inr)', 'rate', 'mrp', 'amount'],
  description: ['description', 'details', 'desc'],
  dietary: ['dietary', 'diet', 'veg/non-veg', 'veg / non-veg', 'type', 'food type'],
  spice: ['spice level', 'spice', 'spicy'],
  shortCode: ['short code', 'shortcode', 'code', 'pos code'],
  image: ['image url', 'image', 'image link', 'photo', 'photo url', 'picture'],
  packaged: ['packaged', 'packaged item', 'pre-packaged'],
  available: ['available', 'availability', 'in stock'],
};
const REQUIRED = { category: 'Category', name: 'Dish name', price: 'Price' };
export const MAX_ROWS = 1000;

const TEMPLATE_HEADERS = ['Category*', 'Dish name*', 'Price*', 'Description', 'Dietary', 'Spice level', 'Short code', 'Image URL', 'Packaged', 'Available'];
const TEMPLATE_EXAMPLES = [
  ['Starters', 'Paneer Tikka', 280, 'Chargrilled cottage cheese with peppers', 'Veg', 'Medium', 'PT', '', 'No', 'Yes'],
  ['Main Course', 'Butter Chicken', 360, 'Creamy tomato gravy, mildly spiced', 'Non-veg', 'Mild', 'BC', '', 'No', 'Yes'],
  ['Beverages', 'Mineral Water (1 L)', 30, 'Sealed bottle', 'Vegan', 'None', '', '', 'Yes', 'Yes'],
];
const TEMPLATE_HELP = [
  ['Column', 'Required', 'What to enter'],
  ['Category', 'Yes', 'The menu section, e.g. Starters. New categories are created for you.'],
  ['Dish name', 'Yes', 'A dish already on the menu (same name, same category) is updated instead of added twice.'],
  ['Price', 'Yes', 'In rupees, e.g. 250.'],
  ['Description', 'No', 'One short line.'],
  ['Dietary', 'No', 'Veg, Non-veg, Vegan or Egg. Empty means Veg.'],
  ['Spice level', 'No', 'None, Mild, Medium, Hot or Extra hot.'],
  ['Short code', 'No', 'Letters and numbers (up to 10) the cashier types on the POS.'],
  ['Image URL', 'No', 'A link to the dish photo, starting with https://'],
  ['Packaged', 'No', 'Yes for bottled water, cans, dips: ready instantly, never sent to the kitchen.'],
  ['Available', 'No', 'No to add it as sold out. Empty means Yes.'],
  [],
  ['Empty optional cells never erase what a dish already has. Nothing is deleted by an import.'],
];

const headerKey = (h) => String(h ?? '').toLowerCase().replace(/\*/g, '').replace(/\s+/g, ' ').trim();

/** Which field each column holds, or null if this row isn't the heading row */
function mapHeader(row) {
  const map = {};
  row.forEach((cell, index) => {
    const k = headerKey(cell);
    if (!k) return;
    for (const [field, names] of Object.entries(COLUMNS)) {
      if (map[field] === undefined && names.includes(k)) { map[field] = index; break; }
    }
  });
  return map.name !== undefined && map.price !== undefined ? map : null;
}

/** Reads the first sheet (or one named "Menu") into rows the backend checks */
export async function readMenuFile(file) {
  const XLSX = await import('xlsx');
  // CSV is read as UTF-8 text: as raw bytes, "₹" and dish names in Hindi or with accents come out garbled
  const isCsv = /\.csv$/i.test(file.name || '');
  const workbook = isCsv
    ? XLSX.read((await file.text()).replace(/^﻿/, ''), { type: 'string' })
    : XLSX.read(await file.arrayBuffer(), { type: 'array' });
  const sheetName = workbook.SheetNames.find(n => n.trim().toLowerCase() === 'menu') || workbook.SheetNames[0];
  const grid = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { header: 1, defval: '', raw: false, blankrows: true });

  // The heading row is usually first, but allow a title or two above it
  let headerIndex = -1;
  let columns = null;
  for (let i = 0; i < Math.min(grid.length, 10) && !columns; i++) {
    columns = mapHeader(grid[i]);
    if (columns) headerIndex = i;
  }
  const missing = Object.entries(REQUIRED).filter(([field]) => columns?.[field] === undefined).map(([, label]) => label);
  if (missing.length > 0) {
    throw new Error(`Couldn't find these columns: ${missing.join(', ')}. Use the template, or name your columns the same way.`);
  }

  const rows = [];
  for (let i = headerIndex + 1; i < grid.length; i++) {
    const cells = grid[i];
    if (!cells.some(c => String(c).trim())) continue; // blank line
    const row = { rowNumber: i + 1 }; // as numbered in Excel
    for (const [field, index] of Object.entries(columns)) row[field] = String(cells[index] ?? '').trim();
    rows.push(row);
  }
  if (rows.length === 0) throw new Error('The sheet has headings but no dishes under them.');
  if (rows.length > MAX_ROWS) throw new Error(`The sheet has ${rows.length} dishes. Import up to ${MAX_ROWS} at a time.`);
  return rows;
}

export async function downloadTemplate() {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();
  const menu = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS, ...TEMPLATE_EXAMPLES]);
  menu['!cols'] = [16, 28, 10, 40, 10, 12, 11, 36, 10, 10].map(wch => ({ wch }));
  XLSX.utils.book_append_sheet(wb, menu, 'Menu');
  const help = XLSX.utils.aoa_to_sheet(TEMPLATE_HELP);
  help['!cols'] = [{ wch: 14 }, { wch: 10 }, { wch: 90 }];
  XLSX.utils.book_append_sheet(wb, help, 'How to fill');
  XLSX.writeFile(wb, 'menu-template.xlsx');
}
