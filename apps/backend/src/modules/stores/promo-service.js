const { getPrismaClient } = require("../../lib/prisma");
const { createHttpError } = require("../../middleware/error-handler");
const { MemoryCache, promoCodesCache, invalidatePromosCache: invalidateStaffPromos } = require("../../lib/cache");

// The guest offer list (only "Show to guests" codes): a separate shape from the staff list
const publicPromosCache = new MemoryCache(60000, 500); // 60s TTL

function invalidatePromosCache(storeId) {
  invalidateStaffPromos(storeId);
  if (storeId) publicPromosCache.del(storeId);
}

// Existing codes include things like "10% OFF", so allow any printable text, 2-30 characters
const CODE_PATTERN = /^[^\p{C}]{2,30}$/u;

/** A date-only value ("2026-12-31") means "until the end of that day" in India */
function parseValidUntil(value) {
  if (value === null || value === undefined || value === "") return null;
  const text = String(value);
  const date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(`${text}T23:59:59.999+05:30`) : new Date(text);
  if (Number.isNaN(date.getTime())) throw createHttpError(400, "Valid until must be a date");
  return date;
}

function wholeRupees(value, label, { min = 0, nullable = false } = {}) {
  if (nullable && (value === null || value === undefined || value === "")) return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min) throw createHttpError(400, `${label} must be a number of at least ${min}`);
  return Math.round(n);
}

/**
 * Only the fields a manager may set, checked. With `partial`, missing fields stay as they are.
 * @param {object} data request body
 * @param {object|null} current the saved code, when updating (to check the type/value pair)
 */
function cleanPromoInput(data = {}, { partial = false, current = null } = {}) {
  const out = {};
  const has = (key) => Object.prototype.hasOwnProperty.call(data, key);

  if (!partial || has("code")) {
    const code = String(data.code || "").trim().replace(/\s+/g, " ").toUpperCase();
    if (!CODE_PATTERN.test(code)) throw createHttpError(400, "Promo code must be 2 to 30 characters");
    out.code = code;
  }
  if (!partial || has("discountType")) {
    if (!["PERCENTAGE", "FLAT"].includes(data.discountType)) throw createHttpError(400, "Discount type must be PERCENTAGE or FLAT");
    out.discountType = data.discountType;
  }
  if (!partial || has("discountValue")) {
    const n = Number(data.discountValue);
    if (!Number.isFinite(n) || n <= 0) throw createHttpError(400, "Discount value must be more than 0");
    out.discountValue = n;
  }
  const type = out.discountType || current?.discountType;
  const value = out.discountValue ?? current?.discountValue;
  if (type === "PERCENTAGE" && value > 100) throw createHttpError(400, "A percentage discount can't be more than 100%");

  if (!partial || has("minOrderValue")) out.minOrderValue = wholeRupees(data.minOrderValue ?? 0, "Minimum order value");
  if (!partial || has("maxDiscount")) {
    const cap = wholeRupees(data.maxDiscount, "Max discount", { min: 1, nullable: true });
    out.maxDiscount = type === "FLAT" ? null : cap;
  } else if (out.discountType === "FLAT") {
    out.maxDiscount = null;
  }
  if (!partial || has("isActive")) out.isActive = data.isActive === undefined ? true : Boolean(data.isActive);
  if (!partial || has("showToGuests")) out.showToGuests = Boolean(data.showToGuests);
  if (!partial || has("validUntil")) out.validUntil = parseValidUntil(data.validUntil);
  return out;
}

async function createPromoCode(storeId, data) {
  const prisma = getPrismaClient();
  const clean = cleanPromoInput(data);
  const existing = await prisma.promoCode.findUnique({
    where: { storeId_code: { storeId, code: clean.code } }
  });

  if (existing) {
    throw createHttpError(400, "Promo code already exists for this store");
  }

  const promo = await prisma.promoCode.create({ data: { ...clean, storeId } });
  invalidatePromosCache(storeId);
  return promo;
}

async function getPromoCodes(storeId) {
  const cached = promoCodesCache.get(storeId);
  if (cached) return cached;

  const prisma = getPrismaClient();
  const promos = await prisma.promoCode.findMany({
    where: { storeId },
    orderBy: { createdAt: 'desc' }
  });
  promoCodesCache.set(storeId, promos);
  return promos;
}

/**
 * Codes guests may see in the menu's offer list: switched on, not expired, marked "Show to
 * guests". Empty when the store's plan has no promo codes. Cached briefly.
 */
async function getGuestPromoCodes(storeId) {
  const cached = publicPromosCache.get(storeId);
  if (cached) return cached;

  const { storeHasFeature } = require("../billing/entitlements-service");
  let promos = [];
  if (await storeHasFeature(storeId, "PROMO_CODES")) {
    promos = await getPrismaClient().promoCode.findMany({
      where: {
        storeId,
        isActive: true,
        showToGuests: true,
        OR: [{ validUntil: null }, { validUntil: { gt: new Date() } }]
      },
      select: { code: true, discountType: true, discountValue: true, minOrderValue: true, maxDiscount: true, validUntil: true },
      orderBy: { createdAt: 'desc' },
      take: 20
    });
  }
  publicPromosCache.set(storeId, promos);
  return promos;
}

async function updatePromoCode(storeId, promoId, data) {
  const prisma = getPrismaClient();
  const current = await prisma.promoCode.findFirst({ where: { id: promoId, storeId } });
  if (!current) throw createHttpError(404, "Promo code not found");

  const clean = cleanPromoInput(data, { partial: true, current });
  if (clean.code && clean.code !== current.code) {
    const taken = await prisma.promoCode.findUnique({ where: { storeId_code: { storeId, code: clean.code } } });
    if (taken) throw createHttpError(400, "Promo code already exists for this store");
  }

  const promo = await prisma.promoCode.update({ where: { id: promoId }, data: clean });
  invalidatePromosCache(storeId);
  return promo;
}

async function deletePromoCode(storeId, promoId) {
  const prisma = getPrismaClient();
  const promo = await prisma.promoCode.deleteMany({
    where: { id: promoId, storeId }
  });
  
  if (promo.count === 0) {
    throw createHttpError(404, "Promo code not found");
  }
  invalidatePromosCache(storeId);
  return { message: "Promo code deleted" };
}

module.exports = {
  createPromoCode,
  getPromoCodes,
  getGuestPromoCodes,
  updatePromoCode,
  deletePromoCode,
  cleanPromoInput
};
