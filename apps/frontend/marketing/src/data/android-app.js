import calls from '../assets/android/calls.webp';
import checkout from '../assets/android/checkout.webp';
import kitchen from '../assets/android/kitchen.webp';
import now from '../assets/android/now.webp';
import order from '../assets/android/order.webp';

// Words, facts and pictures of the Android app's page. The pictures are drawn from the designs in the
// app's own project (store-graphics/phonepe/source), with a made-up restaurant.
export const androidApp = {
  // The app's page in a store. While empty, the site says "Ask us for the app".
  store: '',
  line: 'Take orders, answer guest calls, run the kitchen and collect payment, all from a phone.',
  pictures: [
    { src: now, alt: 'Home screen: two orders to approve, one ready to serve and six open bills', caption: 'See what needs you right now' },
    { src: order, alt: 'New order for table 7 with dishes, prices and a running total', caption: 'Take an order at the table' },
    { src: calls, alt: 'A guest at table 12 asks for water, with 42 seconds left to answer', caption: 'Guest calls reach the waiter' },
    { src: kitchen, alt: 'Kitchen tickets with dishes, a guest’s note and a Mark ready button', caption: 'The kitchen works from it too' },
    { src: checkout, alt: 'Bill of ₹1,910 with UPI, cash, card and online payment', caption: 'Collect by UPI, cash or card' },
  ],
  points: [
    { title: 'Orders at the table', body: 'Find a dish by name or short code, add options and a note, and send it to the kitchen.' },
    { title: 'Guest calls with a countdown', body: 'Water, the bill or help: the call reaches the waiter, who answers with one tap.' },
    { title: 'A kitchen screen on a phone', body: 'Oldest orders first, with the waiting time on each. Mark a dish or the whole order ready.' },
    { title: 'Payment on the spot', body: 'UPI QR, cash, card or online, split if needed. The change for cash is worked out for you.' },
    { title: 'Everyone sees their own work', body: 'Waiters, cashiers, the kitchen and managers each sign in and get only what they need.' },
    { title: 'Alerts that reach people', body: 'New orders and guest calls arrive as notifications on the phone.' },
  ],
  steps: [
    'Ask us for the app. We send it to you and help you install it.',
    'Add your staff in the web dashboard. Each person gets their own sign-in.',
    'They open the app, sign in and start working.',
  ],
  facts: [
    ['Works on', 'Android phones'],
    ['Version', '1.0.0'],
    ['Download size', '56 MB'],
    ['Works with', 'Scan My Order online, not the Windows app'],
    ['Internet', 'Needed'],
    ['Price', 'Free with your Scan My Order account'],
    ['Made by', 'Webrizen AI Labs Pvt Ltd'],
  ],
};
