// Promo code helpers shared by the guest menu and the staff POS: a plain-words line for each
// code, whether it can be used on a bill right now, and the list of offers sorted best first.
// Pure functions, no React. Amounts are whole rupees.

import { computePromoDiscount } from './pricing.mjs';

const rupees = (n) => `₹${Math.round(Number(n) || 0)}`;

/**
 * True when the code is switched on and not past its end date.
 * (The guest list has no isActive field: it only ever holds live codes.)
 */
export function isPromoLive(promo, now = new Date()) {
  if (!promo) return false;
  if (promo.isActive === false) return false;
  if (!promo.validUntil) return true;
  return new Date(promo.validUntil).getTime() > now.getTime();
}

/** Short headline, e.g. "20% OFF" or "₹50 OFF" */
export function promoHeadline(promo) {
  if (!promo) return '';
  return promo.discountType === 'PERCENTAGE'
    ? `${Number(promo.discountValue)}% OFF`
    : `${rupees(promo.discountValue)} OFF`;
}

/** "31 Dec", with the year when it isn't this year */
function shortDate(value, now) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const opts = { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' };
  if (date.getFullYear() !== now.getFullYear()) opts.year = 'numeric';
  return date.toLocaleDateString('en-IN', opts);
}

/**
 * One friendly line for a code, e.g. "20% off up to ₹100 · on orders above ₹499 · till 31 Dec"
 * or "₹50 off".
 */
export function describePromo(promo, now = new Date()) {
  if (!promo) return '';
  const parts = [];
  if (promo.discountType === 'PERCENTAGE') {
    parts.push(`${Number(promo.discountValue)}% off${promo.maxDiscount ? ` up to ${rupees(promo.maxDiscount)}` : ''}`);
  } else {
    parts.push(`${rupees(promo.discountValue)} off`);
  }
  if (promo.minOrderValue > 0) parts.push(`on orders above ${rupees(promo.minOrderValue)}`);
  if (promo.validUntil) {
    const when = shortDate(promo.validUntil, now);
    if (when) parts.push(`till ${when}`);
  }
  return parts.join(' · ');
}

/**
 * Where a code stands for a bill of `subTotal`.
 * @returns {{ live: boolean, eligible: boolean, saving: number, shortBy: number }}
 *   shortBy: how many more rupees the bill needs before the code works (0 when it's enough)
 */
export function promoEligibility(promo, subTotal, now = new Date()) {
  const live = isPromoLive(promo, now);
  const sub = Math.max(0, Math.round(Number(subTotal) || 0));
  const min = Math.round(Number(promo?.minOrderValue) || 0);
  const shortBy = Math.max(0, min - sub);
  const eligible = live && sub > 0 && shortBy === 0;
  return { live, eligible, saving: eligible ? computePromoDiscount(sub, promo) : 0, shortBy };
}

/**
 * Codes that can be offered for a bill, best first: usable ones by saving (largest first),
 * then ones that need a bigger bill by how little more is needed. Switched-off and expired
 * codes are left out.
 * @returns {Array<{ promo: object, eligible: boolean, saving: number, shortBy: number, line: string, headline: string }>}
 */
export function rankPromoOffers(promos, subTotal, now = new Date()) {
  return (promos || [])
    .map((promo) => ({ promo, ...promoEligibility(promo, subTotal, now), line: describePromo(promo, now), headline: promoHeadline(promo) }))
    .filter((offer) => offer.live)
    .sort((a, b) => {
      if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
      if (a.eligible) return b.saving - a.saving || a.promo.code.localeCompare(b.promo.code);
      return a.shortBy - b.shortBy || a.promo.code.localeCompare(b.promo.code);
    });
}
