// Single source of truth for marketing copy and links.
// Plans and prices are NOT here: they come from the admin panel through the API (see data/plans.js).

import { topics } from './topics.js';

// Vite fills these in; the build config, which also reads this file, has no import.meta.env
const env = import.meta.env || {};

export const links = {
  admin: 'https://operations.scanmyorder.com',
  contactEmail: env.VITE_CONTACT_EMAIL || 'hello@webrizen.com',
  // WhatsApp number with country code, digits only
  whatsapp: (env.VITE_WHATSAPP || '918002800219').replace(/\D/g, ''),
  ecosystem: env.VITE_ECOSYSTEM_URL || 'https://webrizen.com',
};

// `hint` is the small line under each link in the phone menu
export const navLinks = [
  { to: '/#product', label: 'Product', hint: 'See it on every screen' },
  { to: '/#features', label: 'Features', hint: 'Orders, bills, stock and reports' },
  { to: '/pricing', label: 'Pricing', hint: 'A fixed price, no cut of orders' },
  {
    to: '/#apps',
    label: 'Apps',
    pages: [
      { to: '/windows', label: 'Windows app', hint: 'Keeps billing without internet' },
      { to: '/android', label: 'Android app', hint: 'For waiters, the kitchen and you' },
    ],
  },
  { to: '/#faq', label: 'FAQ', hint: 'Printers, trial, outlets and more' },
];

// Everything the product does today. Keep in step with packages/shared/src/plans.mjs.
export const featureGroups = [
  {
    title: 'Taking orders',
    items: [
      ['QR menu', 'Guests scan, choose and order in their browser. No app.'],
      ['Special menus', 'New Year, festival or happy hour prices that start and end by themselves.'],
      ['Counter billing', 'Short codes, keyboard keys and held bills for a busy counter.'],
      ['Waiter panel', 'Waiters take orders and answer table calls on their phones.'],
      ['Kitchen screen', 'New orders appear at once, with a timer on each.'],
      ['Table reservations', 'Book ahead and hold the table.'],
    ],
  },
  {
    title: 'Bills and payments',
    items: [
      ['GST bills', 'Tax is worked out and numbered for you.'],
      ['Receipt and kitchen printing', 'Bluetooth or USB, on several printers at once.'],
      ['Online payments', 'UPI and cards through your own Razorpay account.'],
      ['Corporate invoices', 'GST invoices in a company’s name.'],
      ['Dues', 'Let regulars pay later, and see who owes what.'],
    ],
  },
  {
    title: 'Keeping control',
    items: [
      ['Sales reports', 'By hour, dish, payment and store. Download to Excel.'],
      ['Leakages and audit log', 'Every cancellation, edit and refund, with the person’s name.'],
      ['Inventory and recipes', 'Stock goes down as dishes are cooked.'],
      ['Suppliers, wastage and food cost', 'Use-by dates, stock counts and cost per dish.'],
      ['Table analytics', 'Which tables earn, and how long guests stay.'],
    ],
  },
  {
    title: 'Bringing guests back',
    items: [
      ['Ratings and reviews', 'Guests rate each dish. Everyone who rates gets your Google review link.'],
      ['Customer directory', 'Who came, how often and what they spent.'],
      ['Campaigns', 'Send offers to guests’ phones.'],
      ['Promo codes and store credit', 'Discounts and a loyalty wallet.'],
      ['Dish videos', 'A short clip on the menu.'],
    ],
  },
];

// What is said at the first stops of the walk through the restaurant (table, kitchen, serving)
export const walkStops = [
  {
    title: 'Guests order from the table.',
    body: 'They scan the QR code and your menu opens in their browser. No app to install.',
    points: ['Your prices, ratings and dish videos', 'Sold-out dishes disappear by themselves', 'Guests can call a waiter from the same page'],
  },
  {
    title: 'The kitchen sees it at once.',
    body: 'Every order appears on the kitchen screen with its table and waiting time. Nobody types it twice.',
    points: ['Cooks tick off dishes as they finish', 'Kitchen tickets print too, on several printers', 'Stock goes down as dishes are cooked'],
  },
  {
    side: 'right',
    title: 'Waiters know what is ready.',
    body: 'Food comes out to the right table while it is hot. Waiters take orders and answer calls on their phones.',
    points: ['See which tables need the bill or a hand', 'Move, join and reserve tables', 'In the Android app or any browser'],
  },
];

export const steps = [
  {
    title: 'We set up your account',
    body: 'Send us your details. We create your brand and first store, and you get a sign-in.',
  },
  {
    title: 'Your menu goes in',
    body: 'Upload it from Excel, or build it on screen. Add your tables, taxes and staff.',
  },
  {
    title: 'Print the QR codes and open',
    body: 'Put a code on each table, connect your printer and take the first order.',
  },
];

export const paymentWays = [
  { title: 'Razorpay, with your own keys', body: 'Guests pay by UPI or card. Razorpay settles to your bank and charges its own fee.' },
  { title: 'Your own UPI ID', body: 'Guests pay to your UPI. Staff confirm it on screen.' },
  { title: 'Cash and dues', body: 'Recorded on the bill, so the day’s total still adds up.' },
];

export const faqs = [
  {
    q: 'Do my guests need to install an app?',
    a: 'No. They scan the QR on the table and the menu opens in their browser.',
  },
  {
    q: 'Can I change prices just for New Year or happy hour?',
    a: 'Yes. Make a special menu and choose when it starts and ends. Guests, waiters and the counter all switch at that moment, and your usual prices come back by themselves.',
  },
  {
    q: 'Do you take a cut of my orders?',
    a: 'No. You pay a fixed subscription. If you take online payments, Razorpay charges its usual fee on your own account.',
  },
  {
    q: 'What happens in the free trial?',
    a: 'You get 14 days with every feature on. When it ends, pick a plan to keep taking orders.',
  },
  {
    q: 'What happens if my subscription ends?',
    a: 'You have 3 more days to renew. After that new orders stop, but you can still settle open bills, sign in and see your data.',
  },
  {
    q: 'Which printers and devices work?',
    a: 'Any modern phone, tablet or computer with a browser. Thermal printers connect over Bluetooth or USB, straight from Chrome or Edge.',
  },
  {
    q: 'Is there an app for my staff?',
    a: 'Yes, for Android phones. Waiters, cashiers and the kitchen each sign in and see their own work. On an iPhone they use the browser.',
    link: { to: '/android', label: 'See the Android app' },
  },
  {
    q: 'Does it work when the internet goes down?',
    a: 'The browser version needs the internet. The Windows app keeps billing and the kitchen running on your own PC without it. It keeps its own orders, so use one or the other in each outlet.',
    link: { to: '/windows', label: 'See the Windows app' },
  },
  {
    q: 'I have more than one outlet. Can I see them together?',
    a: 'Yes. You see every store. Each manager sees only their own.',
  },
];

export const pricingFaqs = [
  {
    q: 'Which plan does a single restaurant need?',
    a: 'Starter covers one outlet with counter billing, the QR menu, a kitchen screen, the waiter panel, GST bills and the sales report. Choose Growth if you also want stock and recipes, online payments through Razorpay, table reservations or more than one outlet.',
  },
  ...faqs.filter((f) => /cut of my orders|free trial|subscription ends/.test(f.q)),
  {
    q: 'Is the number of staff, tables or orders limited?',
    a: 'No. Add as many as you like in every plan. Plans differ by features and by the number of outlets.',
  },
];

export const footerColumns = [
  {
    heading: 'Product',
    items: [
      ...topics.map(({ name, path }) => ({ label: name, to: path })),
      { label: 'Pricing', to: '/pricing' },
      { label: 'FAQ', to: '/#faq' },
    ],
  },
  {
    heading: 'Apps',
    items: [
      { label: 'Windows app', to: '/windows' },
      { label: 'Android app', to: '/android' },
    ],
  },
  {
    heading: 'Company',
    items: [
      { label: 'Contact', to: '/contact' },
      { label: 'Webrizen', href: links.ecosystem },
      { label: 'Sign in', href: links.admin },
    ],
  },
  {
    heading: 'Legal',
    items: [
      { label: 'Privacy Policy', to: '/privacy' },
      { label: 'Terms of Service', to: '/terms' },
      { label: 'Grievance Officer', to: '/privacy#grievance' },
    ],
  },
];

// Details shown on the Privacy Policy and Terms pages
export const legal = {
  company: 'Webrizen AI Labs Pvt Ltd',
  updated: '11 December 2026',
  grievanceEmail: 'hello@webrizen.com',
  privacyEmail: 'hello@webrizen.com',
};
