/* Dates, hours and prices of special menus, in words. Everything is Indian time, wherever the owner is. */

const IST = '+05:30';
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAYS = [1, 2, 3, 4, 5, 6, 0].map(day => ({ day, label: DAY_NAMES[day] }));

const dateTime = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
export const showDate = (value) => dateTime.format(new Date(value));

/** Between the server's time and a date-and-time field, which has no time zone of its own */
export const toField = (value) => (value ? new Date(new Date(value).getTime() + 330 * 60000).toISOString().slice(0, 16) : '');
export const fromField = (text) => (text ? `${text}:00${IST}` : null);

export const minuteToField = (minute) => (minute == null ? '' : `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`);
export const fieldToMinute = (text) => (text ? Number(text.slice(0, 2)) * 60 + Number(text.slice(3, 5)) : null);

const showMinute = (minute) => {
  const hour = Math.floor(minute / 60);
  return `${hour % 12 || 12}${minute % 60 ? `:${String(minute % 60).padStart(2, '0')}` : ''} ${hour < 12 ? 'am' : 'pm'}`;
};

/** "31 Dec 2026, 6:00 pm to 2 Jan 2027, 2:00 am · Fri, Sat · 4 pm to 7 pm" */
export function describeWhen({ startsAt, endsAt, days, fromMinute, toMinute }) {
  const parts = [];
  if (startsAt && endsAt) parts.push(`${showDate(startsAt)} to ${showDate(endsAt)}`);
  else if (startsAt) parts.push(`From ${showDate(startsAt)}`);
  else if (endsAt) parts.push(`Until ${showDate(endsAt)}`);
  if (days?.length) parts.push(DAYS.filter(d => days.includes(d.day)).map(d => d.label).join(', '));
  if (fromMinute != null) parts.push(`${showMinute(fromMinute)} to ${showMinute(toMinute)}${toMinute < fromMinute ? ' next day' : ''}`);
  return parts.join(' · ') || 'Until you turn it off';
}

/** A price raised or lowered by a percentage, rounded to the nearest ₹1, ₹5 or ₹10 */
export const changedPrice = (price, percent, roundTo) => Math.max(0, Math.round((price * (1 + percent / 100)) / roundTo) * roundTo);

export const errorText = (err, fallback) => err?.response?.data?.error?.message || fallback;
