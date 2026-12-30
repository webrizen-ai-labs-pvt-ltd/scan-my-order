// Special menus: temporary menus with their own prices (New Year, festivals, happy hour).
// They sit on top of the normal menu while they are on. The normal prices are never changed,
// so nothing has to be put back afterwards.
const { getPrismaClient } = require("../../lib/prisma");
const { createHttpError } = require("../../middleware/error-handler");
const { userRoles } = require("../../constants/roles");
const { specialMenusCache } = require("../../lib/cache");
const { verifyStoreAccess } = require("./menu-service");
const { SYSTEM_OPEN_ITEM_NAME } = require("./system-items");
const rules = require("./special-menu-rules");

const MAX_MENUS = 30;
const MAX_PRICE = 1000000;
const EDITORS = [userRoles.superAdmin, userRoles.tenantAdmin, userRoles.storeManager];
const WITH_ITEMS = { items: { select: { menuItemId: true, price: true, optionPrices: true } } };
const TOP_FIRST = [{ sortOrder: "asc" }, { createdAt: "desc" }];

/** A store's switched-on special menus, highest first */
async function enabledMenus(storeId) {
  const cached = specialMenusCache.get(storeId);
  if (cached) return cached;
  const menus = await getPrismaClient().specialMenu.findMany({ where: { storeId, isEnabled: true }, orderBy: TOP_FIRST, include: WITH_ITEMS });
  specialMenusCache.set(storeId, menus);
  return menus;
}

/** The special menu in use at this moment, or null */
const currentMenu = async (storeId) => rules.liveMenu(await enabledMenus(storeId));

/** The menu as it is sold right now, and what apps need to know to switch at the right moment */
async function menuNow(storeId, categories) {
  const menus = await enabledMenus(storeId), at = Date.now();
  const live = rules.liveMenu(menus, at);
  return {
    categories: rules.applyMenu(categories, live),
    info: {
      specialMenu: live && { id: live.id, name: live.name, message: live.message, endsAt: live.endsAt },
      nextChangeInMs: rules.nextChangeIn(menus, at)
    }
  };
}

function changed(storeId) {
  specialMenusCache.del(storeId);
  require("../orders/sse-service").broadcastToStore(storeId, "MENU_CHANGED", {});
}

async function editorAccess(actor, storeId) {
  await verifyStoreAccess(actor, storeId);
  if (!EDITORS.includes(actor.role)) throw createHttpError(403, "Only owners and managers can change special menus");
}

async function findMenu(storeId, id) {
  const menu = await getPrismaClient().specialMenu.findUnique({ where: { id }, include: WITH_ITEMS });
  if (!menu || menu.storeId !== storeId) throw createHttpError(404, "Special menu not found");
  return menu;
}

/** All special menus for the owner's screen. `status` says where each stands, `inUse` marks the one guests see. */
async function listSpecialMenus(actor, storeId) {
  await verifyStoreAccess(actor, storeId);
  const menus = await getPrismaClient().specialMenu.findMany({ where: { storeId }, orderBy: TOP_FIRST, include: WITH_ITEMS });
  const at = Date.now(), live = rules.liveMenu(menus, at);
  return menus.map(m => ({ ...m, status: rules.statusOf(m, at), inUse: m.id === live?.id }));
}

function cleanDate(value, what) {
  if (value == null || value === "") return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw createHttpError(400, `The ${what} isn't a valid date and time`);
  return date;
}

function cleanMinute(value) {
  if (value == null || value === "") return null;
  const minute = Number(value);
  if (!Number.isInteger(minute) || minute < 0 || minute > 1439) throw createHttpError(400, "The hours aren't valid");
  return minute;
}

function cleanPrice(value, dish) {
  if (value == null || value === "") return null;
  const price = Number(value);
  if (!Number.isInteger(price) || price < 0 || price > MAX_PRICE) throw createHttpError(400, `The price of ${dish} must be a whole number of rupees`);
  return price;
}

function cleanSettings(input) {
  const name = String(input.name || "").trim().slice(0, 60);
  if (!name) throw createHttpError(400, "Give the menu a name, like New Year Menu");
  const startsAt = cleanDate(input.startsAt, "start"), endsAt = cleanDate(input.endsAt, "end");
  if (startsAt && endsAt && endsAt <= startsAt) throw createHttpError(400, "The end must be after the start");
  const fromMinute = cleanMinute(input.fromMinute), toMinute = cleanMinute(input.toMinute);
  if ((fromMinute == null) !== (toMinute == null)) throw createHttpError(400, "Choose both hours: from and to");
  if (fromMinute != null && fromMinute === toMinute) throw createHttpError(400, "The two hours can't be the same");
  const days = [...new Set((Array.isArray(input.days) ? input.days : []).map(Number))].sort();
  if (days.some(d => !Number.isInteger(d) || d < 0 || d > 6)) throw createHttpError(400, "The days aren't valid");
  return {
    name, message: String(input.message || "").trim().slice(0, 140) || null,
    isEnabled: input.isEnabled === true, onlyThese: input.onlyThese === true,
    startsAt, endsAt, fromMinute, toMinute, days: days.length === 7 ? [] : days
  };
}

/** The dishes of a special menu: each must be this store's, with its own options. price null = the usual price. */
async function cleanItems(storeId, list) {
  if (!Array.isArray(list) || list.length === 0) throw createHttpError(400, "Add at least one dish to this menu");
  const wanted = new Map(list.map(row => [String(row?.menuItemId || ""), row]));
  const dishes = await getPrismaClient().menuItem.findMany({
    where: { storeId, id: { in: [...wanted.keys()] }, name: { not: SYSTEM_OPEN_ITEM_NAME } },
    select: { id: true, name: true, modifierGroups: { select: { options: { select: { id: true, name: true } } } } }
  });
  if (dishes.length !== wanted.size) throw createHttpError(409, "A dish on this menu was deleted. Reload the page and try again.");
  return dishes.map(dish => {
    const row = wanted.get(dish.id), optionPrices = {};
    for (const option of dish.modifierGroups.flatMap(g => g.options)) {
      const price = cleanPrice(row.optionPrices?.[option.id], `${dish.name} (${option.name})`);
      if (price != null) optionPrices[option.id] = price;
    }
    return { menuItemId: dish.id, price: cleanPrice(row.price, dish.name), ...(Object.keys(optionPrices).length && { optionPrices }) };
  });
}

/** New menus go to the top of the list */
async function topPlace(db, storeId) {
  const { _min, _count } = await db.specialMenu.aggregate({ where: { storeId }, _min: { sortOrder: true }, _count: true });
  if (_count >= MAX_MENUS) throw createHttpError(400, `You can keep up to ${MAX_MENUS} special menus. Delete an old one first.`);
  return (_min.sortOrder ?? 1) - 1;
}

async function createSpecialMenu(actor, storeId, input = {}) {
  await editorAccess(actor, storeId);
  const prisma = getPrismaClient();
  const settings = cleanSettings(input), items = await cleanItems(storeId, input.items);
  const menu = await prisma.specialMenu.create({
    data: { ...settings, storeId, sortOrder: await topPlace(prisma, storeId), items: { createMany: { data: items } } }, include: WITH_ITEMS
  });
  changed(storeId);
  return menu;
}

async function updateSpecialMenu(actor, storeId, id, input = {}) {
  await editorAccess(actor, storeId);
  await findMenu(storeId, id);
  const settings = cleanSettings(input), items = await cleanItems(storeId, input.items);
  const menu = await getPrismaClient().specialMenu.update({
    where: { id }, data: { ...settings, items: { deleteMany: {}, createMany: { data: items } } }, include: WITH_ITEMS
  });
  changed(storeId);
  return menu;
}

/** The on/off switch */
async function switchSpecialMenu(actor, storeId, id, isEnabled) {
  await editorAccess(actor, storeId);
  const menu = await findMenu(storeId, id);
  if (isEnabled && rules.statusOf({ ...menu, isEnabled: true }) === "ENDED") {
    throw createHttpError(409, `${menu.name} is over. Change its dates to use it again.`);
  }
  const updated = await getPrismaClient().specialMenu.update({ where: { id }, data: { isEnabled }, include: WITH_ITEMS });
  changed(storeId);
  return updated;
}

/** Puts a menu at the top of the list: the top one is used when several are on */
async function moveToTop(actor, storeId, id) {
  await editorAccess(actor, storeId);
  await findMenu(storeId, id);
  const prisma = getPrismaClient();
  const { _min } = await prisma.specialMenu.aggregate({ where: { storeId }, _min: { sortOrder: true } });
  const updated = await prisma.specialMenu.update({ where: { id }, data: { sortOrder: _min.sortOrder - 1 }, include: WITH_ITEMS });
  changed(storeId);
  return updated;
}

/** A switched-off copy without dates, e.g. for next year */
async function copySpecialMenu(actor, storeId, id) {
  await editorAccess(actor, storeId);
  const prisma = getPrismaClient(), menu = await findMenu(storeId, id);
  const { name, message, onlyThese, days, fromMinute, toMinute, items } = menu;
  return prisma.specialMenu.create({
    data: {
      storeId, name: `${name.slice(0, 53)} (copy)`, message, onlyThese, days, fromMinute, toMinute, sortOrder: await topPlace(prisma, storeId),
      items: { createMany: { data: items.map(i => ({ ...i, optionPrices: i.optionPrices ?? undefined })) } }
    },
    include: WITH_ITEMS
  });
}

async function deleteSpecialMenu(actor, storeId, id) {
  await editorAccess(actor, storeId);
  await findMenu(storeId, id);
  await getPrismaClient().specialMenu.delete({ where: { id } });
  changed(storeId);
  return { id };
}

module.exports = { currentMenu, menuNow, listSpecialMenus, createSpecialMenu, updateSpecialMenu, switchSpecialMenu, moveToTop, copySpecialMenu, deleteSpecialMenu };
