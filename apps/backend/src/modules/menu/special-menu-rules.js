// When a special menu is on, and what it does to the normal menu. No database here, so it is easy to test.
// Days and hours are Indian time, like the rest of the product.
const IST_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const time = (value) => (value ? new Date(value).getTime() : null);
const hasHours = (menu) => menu.fromMinute != null && menu.toMinute != null && menu.fromMinute !== menu.toMinute;
const onDay = (menu, day) => !menu.days?.length || menu.days.includes(day);

/** The day of the week (0 = Sunday) and minutes past midnight in India */
function indianClock(at) {
  const d = new Date(at + IST_MS);
  return { day: d.getUTCDay(), minute: d.getUTCHours() * 60 + d.getUTCMinutes() };
}

/** 20:00–02:00 on Fridays also covers Saturday until 02:00 */
function insideHours(menu, at) {
  const { day, minute } = indianClock(at);
  if (!hasHours(menu)) return onDay(menu, day);
  const { fromMinute: from, toMinute: to } = menu;
  if (from < to) return minute >= from && minute < to && onDay(menu, day);
  return (minute >= from && onDay(menu, day)) || (minute < to && onDay(menu, (day + 6) % 7));
}

/** OFF switched off · COMING starts later · ENDED over · WAITING on, but outside its days or hours · ON */
function statusOf(menu, at = Date.now()) {
  if (!menu.isEnabled) return "OFF";
  if (menu.endsAt && at >= time(menu.endsAt)) return "ENDED";
  if (menu.startsAt && at < time(menu.startsAt)) return "COMING";
  return insideHours(menu, at) ? "ON" : "WAITING";
}

/** The one menu in use. If several are on, the one highest in the owner's list. */
const liveMenu = (menus, at = Date.now()) => menus.find(m => statusOf(m, at) === "ON") || null;

/** Milliseconds until the menu in use changes by itself; null when nothing is planned for the next 8 days */
function nextChangeIn(menus, at = Date.now()) {
  const until = at + 8 * DAY_MS;
  const moments = new Set();
  const today = Math.floor((at + IST_MS) / DAY_MS) * DAY_MS - IST_MS; // midnight in India
  for (const menu of menus) {
    if (!menu.isEnabled) continue;
    moments.add(time(menu.startsAt)).add(time(menu.endsAt));
    if (!hasHours(menu) && !menu.days?.length) continue;
    for (let i = 0; i <= 8; i++) {
      const midnight = today + i * DAY_MS;
      if (hasHours(menu)) moments.add(midnight + menu.fromMinute * 60000).add(midnight + menu.toMinute * 60000);
      else moments.add(midnight);
    }
  }
  const now = liveMenu(menus, at)?.id;
  const next = [...moments].filter(m => m && m > at && m <= until).sort((a, b) => a - b).find(m => liveMenu(menus, m)?.id !== now);
  return next ? next - at : null;
}

/**
 * One dish as the menu in use sells it, or null when that menu doesn't sell it.
 * A changed price keeps the usual one in `normalPrice`.
 */
function dishOn(menu, item) {
  const special = menu?.items.find(i => i.menuItemId === item.id);
  if (!special) return item.specialOnly || menu?.onlyThese ? null : item;
  const dish = { ...item, onSpecialMenu: true };
  if (special.price != null && special.price !== item.price) Object.assign(dish, { price: special.price, normalPrice: item.price });
  if (special.optionPrices && item.modifierGroups) {
    dish.modifierGroups = item.modifierGroups.map(group => ({
      ...group, options: (group.options || []).map(o => ({ ...o, price: optionPrice(special, o) }))
    }));
  }
  return dish;
}

const optionPrice = (special, option) => special?.optionPrices?.[option.id] ?? option.price;

/** The whole menu (categories with items) as sold right now. The menu passed in is not changed. */
function applyMenu(categories, menu) {
  return categories.map(c => ({ ...c, items: c.items.map(i => dishOn(menu, i)).filter(Boolean) })).filter((c, i) => c.items.length > 0 || categories[i].items.length === 0);
}

module.exports = { statusOf, liveMenu, nextChangeIn, dishOn, optionPrice, applyMenu };
