// Title and description of every page. The app sets them while people browse, and the build
// writes them into each page's HTML (see seo-plugin.js) for Google and link previews.
import { fromPrice, topics } from './topics.js';

export const SITE_URL = 'https://www.scanmyorder.com';

export const pageMeta = {
  '/': {
    title: 'Scan My Order: restaurant billing software with QR ordering',
    description: `Billing, QR ordering, kitchen screen, stock and GST reports for restaurants in India. From ${fromPrice}, with no cut of your orders. Free for 14 days.`,
  },
  '/pricing': {
    title: `Restaurant software pricing: plans from ${fromPrice} | Scan My Order`,
    description: `Plans from ${fromPrice} for billing, QR ordering and a kitchen screen. No cut of your orders. Compare what each plan includes and start with 14 days free.`,
  },
  '/contact': {
    title: 'Start your free trial | Scan My Order',
    description: 'Tell us about your restaurant. We set up your account and menu with you. Free for 14 days.',
  },
  '/windows': {
    title: 'Offline restaurant billing software for Windows | Scan My Order OS',
    description: 'Restaurant billing that keeps working without internet. Bills, kitchen tickets and reports run on your own Windows 10 or 11 PC. Included with paid plans.',
  },
  '/android': {
    title: 'Waiter and kitchen app for Android | Scan My Order Lite',
    description: 'The staff app for restaurants: take orders, answer guest calls, run the kitchen and collect payment from an Android phone.',
  },
  ...Object.fromEntries(topics.map(({ path, title, description }) => [path, { title, description }])),
  '/privacy': {
    title: 'Privacy Policy | Scan My Order',
    description: 'How Scan My Order collects, uses and protects personal data of restaurants and their guests, and how to reach our Grievance Officer.',
  },
  '/terms': {
    title: 'Terms of Service | Scan My Order',
    description: 'The terms for using Scan My Order, for restaurants and their guests, including plans, payments and how to reach our Grievance Officer.',
  },
};
