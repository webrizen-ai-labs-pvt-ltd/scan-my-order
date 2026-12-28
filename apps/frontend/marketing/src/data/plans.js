// The plans on sale, copied from the admin panel on 28 December 2026. They show at once while the site
// asks the API for the current ones, and stay if it can't answer. The API always wins, but update this
// copy too when prices change.
export const plansCopy = [
  {
    id: 'starter', name: 'Starter Plan', price: 499, currency: 'INR', maxStores: 1, interval: 'MONTHLY',
    description: 'One outlet: billing, QR menu and kitchen screen',
    features: ['WAITER_PANEL'],
  },
  {
    id: 'growth', name: 'Growth Plan', price: 2999, currency: 'INR', maxStores: 5, interval: 'MONTHLY',
    description: 'Run the floor, control stock and stop leakage',
    features: ['WAITER_PANEL', 'RESERVATIONS', 'COMPLIMENTARY', 'ONLINE_PAYMENTS', 'DUES', 'CORPORATE_INVOICES', 'INVENTORY', 'LEAKAGES', 'PROMO_CODES', 'CUSTOMERS', 'REVIEWS'],
  },
  {
    id: 'enterprise', name: 'Enterprise Plan', price: 9999, currency: 'INR', maxStores: 20, interval: 'MONTHLY',
    description: 'Everything, for chains and food courts',
    features: ['WAITER_PANEL', 'RESERVATIONS', 'COMPLIMENTARY', 'ONLINE_PAYMENTS', 'DUES', 'CORPORATE_INVOICES', 'INVENTORY', 'ADVANCED_INVENTORY', 'LEAKAGES', 'TABLE_ANALYTICS', 'PROMO_CODES', 'CUSTOMERS', 'REVIEWS', 'CAMPAIGNS', 'LOYALTY', 'ITEM_VIDEOS'],
  },
];
