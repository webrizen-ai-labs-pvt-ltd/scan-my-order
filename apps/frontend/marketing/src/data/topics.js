// One page for each thing restaurants come looking for. Say only what the product does today, and
// add a page only when there is something new to say: Google treats near-copies as spam.
// (The build reads this file too, so pictures are named here and imported in topic-page.jsx.)
import { plansCopy } from './plans.js';

const rupees = (n) => `₹${n.toLocaleString('en-IN')}`;
const cheapest = plansCopy.reduce((a, b) => (b.price < a.price ? b : a));
export const fromPrice = `${rupees(cheapest.price)} a month`;
/** "Growth (₹2,999 a month)": the cheapest plan that has a feature */
const planWith = (feature) => {
  const plan = plansCopy.filter((p) => p.features.includes(feature)).sort((a, b) => a.price - b.price)[0];
  return `${plan.name.replace(' Plan', '')} (${rupees(plan.price)} a month)`;
};

export const topics = [
  {
    path: '/restaurant-billing-software',
    name: 'Billing software',
    hint: 'GST bills, kitchen tickets and reports',
    title: `Restaurant billing software from ${fromPrice} | Scan My Order`,
    description: `GST bills, kitchen tickets, UPI, cash and card, and daily sales reports for restaurants and cafés in India. From ${fromPrice}, free for 14 days.`,
    heading: 'Restaurant billing software for India',
    answer: `Scan My Order bills dine-in and takeaway orders, prints the kitchen ticket and works out GST on every bill. It runs in the browser on a computer or tablet you already have, and costs from ${fromPrice} with no cut of your orders.`,
    picture: 'pos',
    points: [
      { title: 'Fast at a busy counter', body: 'Type a short code or tap the dish. Hold a bill while you serve the next guest, then pick it up again.' },
      { title: 'GST done for you', body: 'Tax is split into CGST and SGST. Bills are numbered in one series per store for each financial year.' },
      { title: 'Kitchen tickets by station', body: 'Send tandoor dishes to one printer and drinks to another. Bottled water and other packed items skip the kitchen.' },
      { title: 'Every way guests pay', body: 'Cash, card and UPI, with a QR for the exact amount. A bill can be paid in parts.' },
      { title: 'Refunds leave a trail', body: 'A refund makes a credit note. Cancelled dishes, edits and discounts are recorded with the name of the person.' },
      { title: 'Know how the day went', body: 'Sales by hour, dish and payment, with GST. Download it to Excel for your accountant.' },
    ],
    stepsTitle: 'How to start',
    steps: [
      'We create your account and first store with you.',
      'Upload your menu from an Excel file, or add dishes on screen, and set your GST rates.',
      'Connect a 58 mm or 80 mm thermal printer over Bluetooth or USB.',
      'Take an order and print the first bill.',
    ],
    facts: [
      ['Runs on', 'Chrome or Edge on a computer, tablet or phone'],
      ['Printers', '58 mm and 80 mm thermal, and A4'],
      ['Price', `From ${fromPrice}`],
      ['In every plan', 'Billing, QR menu, kitchen screen, GST bills, sales report'],
      ['Corporate GST invoices', `From ${planWith('CORPORATE_INVOICES')}`],
      ['Without internet', 'With the Windows app, on paid plans'],
    ],
    questions: [
      { q: 'How much does restaurant billing software cost?', a: `Scan My Order costs from ${fromPrice} for one outlet, which is ${rupees(cheapest.price * 12)} for twelve months. Staff, tables and dishes are not limited. Larger plans add stock, online payments and more outlets.` },
      { q: 'Do I need a special billing machine?', a: 'No. Any computer, tablet or phone with Chrome or Edge works. To print bills you need a thermal printer that connects over Bluetooth or USB.' },
      { q: 'Can I bill without internet?', a: 'Yes, with our Windows app. It keeps billing, kitchen tickets and reports on your own PC. The browser version needs the internet.', link: { to: '/windows', label: 'See the Windows app' } },
      { q: 'Can I make a GST invoice in a company’s name?', a: `Yes. Add the company’s name and GSTIN, and print the invoice or email it. This is in the plans from ${planWith('CORPORATE_INVOICES')}.` },
    ],
  },
  {
    path: '/qr-code-menu',
    name: 'QR menu and ordering',
    hint: 'Guests order from the table',
    title: 'QR code menu and table ordering for restaurants | Scan My Order',
    description: 'Guests scan the table’s QR code, order in their browser and pay you directly. No app to install and no commission. Free for 14 days.',
    heading: 'QR code menu and ordering for restaurants',
    answer: 'Each table gets its own QR code. Guests scan it, your menu opens in their browser, and the order goes to the kitchen with the table number on it. There is no app to install, and we take no commission.',
    picture: 'menu',
    points: [
      { title: 'A menu that is always right', body: 'Change a price or hide a dish and every table sees it at once. Nothing to print again.' },
      { title: 'Guests choose for themselves', body: 'Photos, veg and non-veg marks, spice level, sizes and add-ons. They can see what others rated each dish.' },
      { title: 'Calling a waiter', body: 'Guests ask for water, the bill or help from the same page. The call reaches your staff with the table number.' },
      { title: 'Money goes to you', body: 'Guests pay to your own UPI ID, through your own Razorpay account, or at the counter.' },
      { title: 'They can follow the order', body: 'The page shows when food is being cooked and when it is ready, so fewer people ask.' },
      { title: 'Food courts and counters too', body: 'No tables? Guests order from one code and collect at your counter.' },
    ],
    stepsTitle: 'How it works',
    steps: [
      'Put your menu in from Excel or on screen, with prices and photos.',
      'Add your tables and print a QR code for each one.',
      'A guest scans, chooses and sends the order.',
      'The kitchen sees it on screen or on a printed ticket, and the bill is ready at the counter.',
    ],
    facts: [
      ['Guests need', 'A phone with a camera and a browser'],
      ['Commission', 'None'],
      ['Price', `In every plan, from ${fromPrice}`],
      ['Your own UPI ID', 'In every plan'],
      ['Special menus', 'In every plan'],
      ['Razorpay payments', `From ${planWith('ONLINE_PAYMENTS')}`],
      ['Dish videos', planWith('ITEM_VIDEOS')],
    ],
    questions: [
      { q: 'What is the difference between a QR menu and QR ordering?', a: 'A QR menu only shows the dishes, often as a PDF, and a waiter still takes the order. With QR ordering the guest sends the order from the phone, and it reaches the kitchen and the bill without anyone typing it again. Scan My Order does both.' },
      { q: 'Do guests have to install an app or sign up?', a: 'No. The menu opens in the phone’s own browser.' },
      { q: 'Can the menu change for a festival or happy hour?', a: 'Yes. A special menu has its own prices, and its own dishes if you like. Set the dates, or the days and hours, and it switches on and off by itself. Your usual prices stay saved, so there is nothing to change back. Anyone in the middle of ordering sees the new price before they pay.' },
      { q: 'Do you charge commission on QR orders?', a: 'No. You pay a fixed subscription. If you use Razorpay, it charges its usual fee on your own account.' },
      { q: 'Can waiters still take orders?', a: 'Yes. Many guests like to be served. Waiters take orders on their own phones, and both kinds of order land on the same bill.', link: { to: '/android', label: 'See the staff app' } },
    ],
  },
  {
    path: '/kitchen-display-system',
    name: 'Kitchen display',
    hint: 'Orders on a screen, not on paper',
    title: 'Kitchen display system (KDS) for restaurants | Scan My Order',
    description: 'Orders from the counter, waiters and QR codes appear on one kitchen screen with table and waiting time. Works on a tablet, TV or phone you already have.',
    heading: 'Kitchen display system for restaurants',
    answer: 'A kitchen display system shows orders on a screen instead of paper tickets. With Scan My Order, every order from the counter, a waiter or a guest’s phone appears at once with its table and waiting time. It is part of every plan and runs in a browser, so there is no special hardware to buy.',
    picture: 'kitchen',
    points: [
      { title: 'See the oldest order first', body: 'Each ticket counts its waiting time, so nothing is forgotten in a rush.' },
      { title: 'Cook by order, table or dish', body: 'Group by dish to make five dal makhanis together, or by table to send food out as one.' },
      { title: 'Tick off dish by dish', body: 'Waiters see what is ready. Tapped too early? Take it back within five minutes.' },
      { title: 'Running late? Say so', body: 'One tap tells the waiter and the guest how many more minutes it needs.' },
      { title: 'Can’t make a dish', body: 'Tell the counter from the screen, so someone can speak to the guest straight away.' },
      { title: 'Paper as well, if you like', body: 'Print a ticket for each station: tandoor, bar or dessert, on its own printer.' },
    ],
    stepsTitle: 'How to set it up',
    steps: [
      'Put a tablet, a TV with a browser or an old laptop in the kitchen.',
      'Sign in with the kitchen’s own account. It sees orders, not your sales.',
      'Turn the sound on, so a new order is heard over the noise.',
      'If you also want paper, choose which dishes each printer gets.',
    ],
    facts: [
      ['Runs on', 'Any device with a modern browser, or our Android app'],
      ['Orders from', 'Counter, waiters and QR codes'],
      ['Price', `In every plan, from ${fromPrice}`],
      ['Paper tickets', '58 mm and 80 mm thermal printers'],
      ['Without internet', 'With the Windows app, over your own Wi-Fi'],
    ],
    questions: [
      { q: 'What is the difference between a KOT and a KDS?', a: 'A KOT (kitchen order ticket) is the paper slip sent to the kitchen. A KDS (kitchen display system) shows the same order on a screen, adds a timer, and tells waiters when a dish is ready. You can use either one, or both together.' },
      { q: 'Do I need a special kitchen screen?', a: 'No. A tablet, a laptop or a TV with a browser is enough. Keep it away from steam and water.' },
      { q: 'Does a small café need a kitchen display?', a: 'If one person takes the order and cooks it, a printed ticket may be enough. A screen starts to help when orders come from more than one place, such as the counter and QR codes, or when waiters keep walking in to ask what is ready.' },
    ],
  },
  {
    path: '/restaurant-inventory-software',
    name: 'Stock and recipes',
    hint: 'Know what is left and what a dish costs',
    title: 'Restaurant inventory and recipe software | Scan My Order',
    description: 'Give each dish a recipe and stock goes down with every order. Low-stock warnings, suppliers, use-by dates, wastage and food cost for restaurants in India.',
    heading: 'Restaurant inventory software that follows your recipes',
    answer: 'Tell Scan My Order what goes into each dish, and your stock goes down by itself as orders go to the kitchen. You see what is running low before it runs out, and dishes you can no longer make disappear from the menu.',
    picture: null,
    points: [
      { title: 'Recipes for each dish', body: 'Set the grams, millilitres or pieces a dish needs. If a paneer tikka takes 180 g of paneer, that much leaves your stock each time one is ordered.' },
      { title: 'Warnings before you run out', body: 'Choose a level for each ingredient. Anything at or below it shows under “Running low”.' },
      { title: 'Sold out means sold out', body: 'When an ingredient is finished, its dishes stop showing as available on the QR menu and at the counter.' },
      { title: 'Use the oldest first', body: 'Every delivery is a lot with its own use-by date. You see what to cook with before opening newer stock.' },
      { title: 'Wastage and stock counts', body: 'Record what was thrown away and why. Count the shelf and see where the records and the kitchen differ.' },
      { title: 'What a dish really costs', body: 'Food cost comes from your recipes and what you paid your suppliers.' },
    ],
    stepsTitle: 'How to start',
    steps: [
      'Add your main ingredients first. Twenty that cost the most are better than two hundred nobody updates.',
      'Write the recipe for your ten best-selling dishes.',
      'Enter what is on the shelf today.',
      'Add each delivery as it arrives, and count once a week.',
    ],
    facts: [
      ['Stock and recipes', `From ${planWith('INVENTORY')}`],
      ['Suppliers, use-by dates, wastage and food cost', planWith('ADVANCED_INVENTORY')],
      ['Free trial', 'Everything on for 14 days'],
      ['Measured in', 'Weight, volume or pieces'],
    ],
    questions: [
      { q: 'How is food cost worked out?', a: 'Add up what the ingredients of a dish cost you, divide by its selling price and multiply by 100. A dish with ₹60 of ingredients that sells for ₹200 has a food cost of 30%. Scan My Order works this out from your recipes and supplier prices.' },
      { q: 'Do I have to enter every spice?', a: 'No. Start with what costs the most or runs out often: paneer, chicken, oil, milk, cheese. Salt can wait.' },
      { q: 'Why does the shelf not match the records?', a: 'Usually bigger portions than the recipe, wastage nobody wrote down, or a delivery that was not entered. A weekly count shows the gap while people still remember why.' },
    ],
  },
];
export const topicAt = (path) => topics.find((t) => t.path === path);
