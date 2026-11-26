const { getPrismaClient } = require("../../lib/prisma");
const { createHttpError } = require("../../middleware/error-handler");
const { userRoles } = require("../../constants/roles");
const { invalidateMenuCache } = require("../../lib/cache");
const { verifyStoreAccess } = require("./menu-service");
const { SYSTEM_OPEN_CATEGORY_NAME } = require("./system-items");

// Uploading a menu from a spreadsheet (the operations panel reads the file and sends its rows).
// Adds missing categories, adds new dishes and, if asked, updates dishes that already exist
// (same name in the same category). Never deletes anything.

const MAX_ROWS = 1000;
const IMPORT_ROLES = [userRoles.superAdmin, userRoles.tenantAdmin, userRoles.storeManager];

const DIETARY = { veg: "VEG", vegetarian: "VEG", "non-veg": "NON_VEG", nonveg: "NON_VEG", "non veg": "NON_VEG", non_veg: "NON_VEG", "non-vegetarian": "NON_VEG", vegan: "VEGAN", egg: "EGG", eggetarian: "EGG", "contains egg": "EGG" };
const SPICE = { none: "NONE", "no spice": "NONE", mild: "MILD", medium: "MEDIUM", hot: "HOT", "extra hot": "EXTRA_HOT", "extra-hot": "EXTRA_HOT", extra_hot: "EXTRA_HOT", "very hot": "EXTRA_HOT" };
const YES = new Set(["yes", "y", "true", "1"]);
const NO = new Set(["no", "n", "false", "0"]);

const text = (v) => (v === undefined || v === null ? "" : String(v).trim());
const key = (s) => text(s).toLowerCase().replace(/\s+/g, " ");

function yesNo(value, fallback) {
  const v = key(value);
  if (!v) return { value: fallback };
  if (YES.has(v)) return { value: true };
  if (NO.has(v)) return { value: false };
  return { error: "use Yes or No" };
}

/**
 * Checks one spreadsheet row and turns it into a dish.
 * @returns {{ dish?: object, errors: string[] }}
 */
function parseRow(raw) {
  const errors = [];
  const category = text(raw.category).replace(/\s+/g, " ");
  const name = text(raw.name).replace(/\s+/g, " ");
  if (!category) errors.push("Category is missing");
  else if (category.length > 60) errors.push("Category is longer than 60 characters");
  else if (key(category) === key(SYSTEM_OPEN_CATEGORY_NAME)) errors.push(`"${SYSTEM_OPEN_CATEGORY_NAME}" is reserved for the POS`);
  if (!name) errors.push("Dish name is missing");
  else if (name.length > 120) errors.push("Dish name is longer than 120 characters");

  const priceText = text(raw.price).replace(/[₹,\s]/g, "").replace(/^rs\.?/i, "");
  const price = Number(priceText);
  if (!priceText) errors.push("Price is missing");
  else if (!Number.isFinite(price) || price < 0) errors.push("Price must be a number (rupees)");
  else if (price > 1000000) errors.push("Price looks too high");

  const description = text(raw.description);
  if (description.length > 500) errors.push("Description is longer than 500 characters");

  let dietary = "VEG";
  if (text(raw.dietary)) {
    dietary = DIETARY[key(raw.dietary)];
    if (!dietary) errors.push("Dietary must be Veg, Non-veg, Vegan or Egg");
  }
  let spiceLevel = "NONE";
  if (text(raw.spice)) {
    spiceLevel = SPICE[key(raw.spice)];
    if (!spiceLevel) errors.push("Spice must be None, Mild, Medium, Hot or Extra hot");
  }

  const shortCode = text(raw.shortCode).toUpperCase() || null;
  if (shortCode && !/^[A-Z0-9]{1,10}$/.test(shortCode)) errors.push("Short code: letters and numbers only, up to 10");

  const image = text(raw.image) || null;
  if (image && (image.length > 500 || !/^https?:\/\/\S+$/i.test(image))) errors.push("Image must be a web link starting with https://");

  const packaged = yesNo(raw.packaged, false);
  if (packaged.error) errors.push(`Packaged: ${packaged.error}`);
  const available = yesNo(raw.available, true);
  if (available.error) errors.push(`Available: ${available.error}`);

  if (errors.length > 0) return { errors };
  // Optional cells left empty don't overwrite what a dish already has when it's updated
  const provided = {
    description: Boolean(description),
    dietary: Boolean(text(raw.dietary)),
    spiceLevel: Boolean(text(raw.spice)),
    shortCode: Boolean(shortCode),
    image: Boolean(image),
    isPackaged: Boolean(text(raw.packaged)),
    isManuallyDisabled: Boolean(text(raw.available))
  };
  return {
    errors,
    provided,
    dish: {
      category,
      name,
      price: Math.round(price), // whole rupees, like the menu editor
      description: description || null,
      dietary,
      spiceLevel,
      shortCode,
      image,
      isPackaged: packaged.value,
      isManuallyDisabled: !available.value
    }
  };
}

/**
 * Works out what an import would do, without changing anything.
 * @param {Array<object>} rows spreadsheet rows ({ category, name, price, description, dietary, spice, shortCode, image, packaged, available })
 * @param {boolean} updateExisting update dishes already on the menu (same name in the same category)
 */
async function planImport(prisma, storeId, rows, updateExisting) {
  if (!Array.isArray(rows) || rows.length === 0) throw createHttpError(400, "The file has no dishes");
  if (rows.length > MAX_ROWS) throw createHttpError(400, `Up to ${MAX_ROWS} dishes can be imported at once`);

  const categories = await prisma.menuCategory.findMany({
    where: { storeId },
    select: { id: true, name: true, sortOrder: true, items: { select: { id: true, name: true, shortCode: true } } }
  });
  const categoryByKey = new Map(categories.map(c => [key(c.name), c]));
  const codeOwner = new Map(); // short code → dish name, across the menu and the file
  for (const c of categories) for (const i of c.items) if (i.shortCode) codeOwner.set(i.shortCode, { name: i.name, id: i.id });

  const seen = new Set(); // category + dish already in this file
  const results = [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index] || {};
    const rowNumber = Number.isInteger(row.rowNumber) ? row.rowNumber : index + 2;
    const { dish, errors, provided } = parseRow(row);
    if (!dish) { results.push({ rowNumber, raw: row, errors }); continue; }

    const dupKey = `${key(dish.category)}|${key(dish.name)}`;
    if (seen.has(dupKey)) { results.push({ rowNumber, raw: row, errors: [`"${dish.name}" appears twice in ${dish.category}`] }); continue; }
    seen.add(dupKey);

    const category = categoryByKey.get(key(dish.category));
    const existing = category?.items.find(i => key(i.name) === key(dish.name));
    if (existing && !updateExisting) { results.push({ rowNumber, action: "skip", dish, reason: "Already on the menu" }); continue; }

    if (dish.shortCode) {
      const owner = codeOwner.get(dish.shortCode);
      if (owner && owner.id !== existing?.id) {
        results.push({ rowNumber, raw: row, errors: [`Short code ${dish.shortCode} is already used by "${owner.name}"`] });
        continue;
      }
      codeOwner.set(dish.shortCode, { name: dish.name, id: existing?.id ?? dupKey });
    }

    results.push({ rowNumber, action: existing ? "update" : "create", dish, provided, itemId: existing?.id, newCategory: !category });
  }

  // A new category is named as it's first written in the file ("Soups", not a later "soups")
  const newCategories = new Map();
  for (const r of results) {
    if (r.newCategory && !newCategories.has(key(r.dish.category))) newCategories.set(key(r.dish.category), r.dish.category);
  }
  // New categories go after the store's own, ignoring the POS's hidden system category (sorted last)
  const ownOrders = categories.filter(c => key(c.name) !== key(SYSTEM_OPEN_CATEGORY_NAME)).map(c => c.sortOrder);
  return { results, categoryByKey, newCategoryNames: [...newCategories.values()], nextSortOrder: Math.max(-1, ...ownOrders) + 1 };
}

function summarize(plan) {
  const count = (action) => plan.results.filter(r => r.action === action).length;
  return {
    create: count("create"),
    update: count("update"),
    skip: count("skip"),
    newCategories: plan.newCategoryNames,
    errors: plan.results.filter(r => r.errors?.length).map(r => ({ rowNumber: r.rowNumber, errors: r.errors })),
    rows: plan.results.map(r => ({
      rowNumber: r.rowNumber,
      action: r.action || "error",
      name: r.dish?.name ?? text(r.raw?.name),
      category: r.dish?.category ?? text(r.raw?.category),
      reason: r.reason || r.errors?.join("; ")
    }))
  };
}

/**
 * Checks (dryRun) or imports a spreadsheet menu. A real import runs only when every row is valid,
 * and all of it happens in one transaction: it either all lands or nothing changes.
 */
async function importMenu(actor, storeId, input = {}) {
  if (!actor || !IMPORT_ROLES.includes(actor.role)) {
    throw createHttpError(403, "Only store managers and admins can import a menu");
  }
  await verifyStoreAccess(actor, storeId);
  const prisma = getPrismaClient();
  const updateExisting = input.updateExisting !== false;
  const plan = await planImport(prisma, storeId, input.rows, updateExisting);
  const summary = summarize(plan);
  if (input.dryRun) return { ...summary, imported: false };
  if (summary.errors.length > 0) {
    throw createHttpError(400, `Fix ${summary.errors.length} row${summary.errors.length === 1 ? "" : "s"} with problems before importing`, { errors: summary.errors });
  }

  await prisma.$transaction(async (tx) => {
    const categoryIds = new Map([...plan.categoryByKey].map(([k, c]) => [k, c.id]));
    let sortOrder = plan.nextSortOrder;
    for (const name of plan.newCategoryNames) {
      const created = await tx.menuCategory.create({ data: { storeId, name, sortOrder: sortOrder++ }, select: { id: true } });
      categoryIds.set(key(name), created.id);
    }

    const toCreate = plan.results.filter(r => r.action === "create");
    if (toCreate.length > 0) {
      await tx.menuItem.createMany({
        data: toCreate.map(({ dish }) => {
          const { category, ...fields } = dish;
          return { ...fields, storeId, categoryId: categoryIds.get(key(category)) };
        })
      });
    }

    for (const r of plan.results.filter(x => x.action === "update")) {
      // The price always comes from the sheet; other fields only when their cell was filled in
      const data = { price: r.dish.price };
      for (const field of Object.keys(r.provided)) if (r.provided[field]) data[field] = r.dish[field];
      await tx.menuItem.update({ where: { id: r.itemId }, data });
    }
  }, { timeout: 120000, maxWait: 15000 });

  invalidateMenuCache(storeId);
  return { ...summary, imported: true };
}

module.exports = { importMenu, parseRow, MAX_ROWS };
