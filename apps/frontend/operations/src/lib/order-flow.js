/**
 * Order status flow in plain words, for staff screens.
 *
 * Mirrors the rules in apps/backend/src/modules/orders/order-service.js
 * (STATUS_TRANSITIONS, ROLE_ALLOWED_TARGETS, assertStaffTransition, updateOrderStatus).
 * The server still has the final say; this only explains a move before it is tried
 * and turns the server's refusals into something staff can act on.
 */

export const STATUS_LABEL = {
  DRAFT: 'Draft',
  PENDING_VERIFICATION: 'Waiting for approval',
  PENDING_PAYMENT: 'Waiting for payment',
  PROCESSING: 'Cooking',
  READY: 'Ready',
  SERVED: 'Served',
  SETTLED: 'Paid & closed',
  CANCELLED: 'Cancelled',
};

/** What the button for a step says ("Mark Ready" etc.) */
export const STEP_LABEL = {
  PROCESSING: 'Approve',
  READY: 'Mark Ready',
  SERVED: 'Mark Served',
  SETTLED: 'Close',
  CANCELLED: 'Cancel',
};

export const statusLabel = (s) => STATUS_LABEL[s] || String(s || '').replace(/_/g, ' ').toLowerCase();

// Same as the server's STATUS_TRANSITIONS: the only moves staff can make by hand
const MOVES = {
  DRAFT: ['PROCESSING', 'CANCELLED'],
  PENDING_VERIFICATION: ['PROCESSING', 'CANCELLED'],
  PENDING_PAYMENT: ['CANCELLED'],
  PROCESSING: ['READY', 'CANCELLED'],
  READY: ['SERVED', 'CANCELLED'],
  SERVED: ['SETTLED', 'CANCELLED'],
  SETTLED: [],
  CANCELLED: [],
};

// Same as the server's ROLE_ALLOWED_TARGETS. Roles not listed (managers, admins) have no extra limit.
const ROLE_TARGETS = {
  KITCHEN_STAFF: ['READY'],
  WAITER: ['PROCESSING', 'READY', 'SERVED', 'CANCELLED'],
  CASHIER: ['PROCESSING', 'READY', 'SERVED', 'SETTLED', 'CANCELLED'],
};

const MANAGERS = ['STORE_MANAGER', 'TENANT_ADMIN', 'SUPER_ADMIN'];

// The normal forward line an order walks along
const LINE = ['PROCESSING', 'READY', 'SERVED', 'SETTLED'];
const RANK = { DRAFT: 0, PENDING_VERIFICATION: 0, PENDING_PAYMENT: 0, PROCESSING: 1, READY: 2, SERVED: 3, SETTLED: 4 };

const roleCan = (role, target) => !ROLE_TARGETS[role] || ROLE_TARGETS[role].includes(target);
const isPaid = (order) => Boolean(order?.paidAt) || order?.status === 'SETTLED';

/** The usual next status for this order, or null when nothing comes next. */
export function nextStep(order) {
  const s = order?.status;
  if (s === 'DRAFT' || s === 'PENDING_VERIFICATION') return 'PROCESSING';
  if (s === 'PROCESSING') return 'READY';
  if (s === 'READY') return 'SERVED';
  // Unpaid served food is closed by taking the payment, not by a status button
  if (s === 'SERVED' && isPaid(order)) return 'SETTLED';
  return null;
}

const joinSteps = (steps) => {
  const names = steps.map(statusLabel);
  if (names.length <= 1) return names[0] || '';
  return `${names.slice(0, -1).join(', ')} and then ${names[names.length - 1]}`;
};

/**
 * Can `order` be moved to `target` by someone with `role`, and if not, why and what to do.
 *
 * @returns {{
 *   state: 'current'|'ok'|'skip'|'blocked',
 *   allowed: boolean,      // true only for a single legal step ('ok')
 *   why: string,
 *   whatToDo: string,
 *   path: string[],        // statuses to apply in order ('ok' → [target], 'skip' → every step)
 *   action: null|'checkout'|'refund'|'cancel'
 * }}
 */
export function explainMove(order, target, role) {
  const from = order?.status;
  const paid = isPaid(order);
  const manager = !ROLE_TARGETS[role] && role !== 'CUSTOMER';
  const res = (state, why = '', whatToDo = '', path = [], action = null) =>
    ({ state, allowed: state === 'ok', why, whatToDo, path, action });
  const blocked = (why, whatToDo, action = null) => res('blocked', why, whatToDo, [], action);

  if (!from || from === target) return res('current');

  if (from === 'SETTLED') {
    return blocked(
      'This order is paid and closed, so its status can no longer change.',
      'If something went wrong, give a refund or send complimentary food from the order page.',
      'refund'
    );
  }
  if (from === 'CANCELLED') {
    return blocked('This order was cancelled. A cancelled order can’t be opened again.', 'Take a new order instead.');
  }

  /* Cancelling */
  if (target === 'CANCELLED') {
    if (!roleCan(role, 'CANCELLED')) return blocked('Your role can’t cancel orders.', 'Ask a cashier or manager to cancel it.');
    if (paid) return blocked('This order has been paid.', 'Refund the customer first, then cancel the order.', 'refund');
    if (from === 'SERVED' && !manager) {
      return blocked('This food was already served. Only a manager can write it off.', 'Ask a manager to cancel it, or take the payment at checkout.', 'checkout');
    }
    if (role === 'WAITER' && from !== 'PENDING_VERIFICATION') {
      return blocked('The kitchen has already accepted this order.', 'Ask a cashier or manager to cancel it.');
    }
    return res('ok', '', 'You’ll be asked for a reason.', ['CANCELLED'], 'cancel');
  }

  /* Statuses that are only ever set by the system */
  if (target === 'DRAFT' || target === 'PENDING_VERIFICATION' || target === 'PENDING_PAYMENT') {
    return blocked(
      `An order can’t be moved back to ${statusLabel(target)}.`,
      from === 'PENDING_PAYMENT' ? 'Wait for the guest’s payment, or cancel the order if they left.' : 'Leave it as it is, or cancel it if it isn’t needed.'
    );
  }

  if (from === 'PENDING_PAYMENT') {
    return blocked(
      'The guest hasn’t paid online yet. The order goes to the kitchen by itself once the payment comes in.',
      'Wait for the payment, or cancel the order if the guest left.'
    );
  }

  /* Going backwards */
  if (RANK[target] < RANK[from]) {
    return blocked(
      `This order is already ${statusLabel(from)}. Orders only move forward.`,
      from === 'SERVED' || from === 'READY'
        ? 'If food needs to be made again, use Edit items or send complimentary food.'
        : 'Leave it as it is.'
    );
  }

  /* Closing an order is done by taking the payment */
  if (target === 'SETTLED' && !paid) {
    return blocked(
      'An order closes when it’s paid for.',
      'Take the payment at checkout. The order closes by itself.',
      'checkout'
    );
  }

  // Walk the normal line from here to the target. A paid order closes once it's served,
  // so for one that isn't served yet "Paid & closed" means "serve it".
  let end = target;
  if (target === 'SETTLED' && from !== 'SERVED') end = 'SERVED';
  const startIdx = from === 'DRAFT' || from === 'PENDING_VERIFICATION' ? 0 : LINE.indexOf(from) + 1;
  const path = LINE.slice(startIdx, LINE.indexOf(end) + 1);
  if (!path.length || !(MOVES[from] || []).includes(path[0])) {
    return blocked(`An order can’t go from ${statusLabel(from)} to ${statusLabel(target)}.`, 'Leave it as it is.');
  }

  const notMine = path.find(s => !roleCan(role, s));
  if (notMine === 'PROCESSING') {
    return blocked('This order hasn’t been approved yet.', 'Ask a cashier or manager to approve it first.');
  }
  if (notMine) {
    return blocked(
      `Your role can’t mark orders as ${statusLabel(notMine)}.`,
      notMine === 'SETTLED' ? 'Take the payment at checkout, or ask a cashier.' : 'Ask a cashier or manager to do it.',
      notMine === 'SETTLED' ? 'checkout' : null
    );
  }

  const closesNote = paid && end === 'SERVED' ? ' It’s already paid, so it will close once served.' : '';

  if (path.length === 1) return res('ok', '', closesNote.trim(), path);

  // A jump: say why it can't be done in one go and offer every step
  let why;
  if ((from === 'DRAFT' || from === 'PENDING_VERIFICATION') && end === 'READY') {
    why = 'This order hasn’t been approved yet, so the kitchen hasn’t started it.';
  } else if (from === 'DRAFT' || from === 'PENDING_VERIFICATION') {
    why = 'This order hasn’t been approved or cooked yet.';
  } else if (end === 'SERVED' && from === 'PROCESSING') {
    why = 'Food can’t be served before it’s marked Ready.';
  } else {
    why = `This order is still ${statusLabel(from)}. It can’t skip steps.`;
  }
  const steps = path.map(s => (s === 'PROCESSING' ? 'Approve it' : `mark it ${statusLabel(s)}`));
  const first = steps[0].charAt(0).toUpperCase() + steps[0].slice(1);
  const second = steps[0].startsWith('mark it') ? steps[1].replace(/^mark it /, '') : steps[1];
  const whatToDo = steps.length === 2
    ? `${first} first, then ${second}.${closesNote}`
    : `${first}, then mark it ${joinSteps(path.slice(1))}.${closesNote}`;
  return res('skip', why, whatToDo, path);
}

/** Where to take the payment for this order (its table bill if it has an open one). */
export function checkoutHref(order, storeId) {
  const q = storeId ? `?store=${storeId}` : '';
  const sessionOpen = order?.tableSessionId && !['SETTLED', 'CANCELLED'].includes(order?.tableSession?.status);
  return sessionOpen
    ? `/dashboard/pos/checkout/table/${order.tableSessionId}${q}`
    : `/dashboard/pos/checkout/order/${order?.id}${q}`;
}

/** The page an explanation's `action` points to. */
export function actionHref(action, order, query = '') {
  if (!order) return null;
  if (action === 'checkout') return checkoutHref(order, new URLSearchParams(query).get('store'));
  if (action === 'refund') return `/dashboard/orders/${order.id}/refund${query}`;
  if (action === 'cancel') return `/dashboard/orders/${order.id}/cancel${query}`;
  return null;
}

export const ACTION_LABEL = { checkout: 'Go to checkout', refund: 'Refund', cancel: 'Cancel order' };

/**
 * A server error from a status change, in plain words.
 * Understands "Cannot move an order from X to Y" and "Your role cannot mark orders as X";
 * anything else is shown as the server sent it.
 */
export function friendlyStatusError(err, fallback = 'Could not update the order. Please try again.') {
  const data = err?.response?.data;
  const raw = data?.error?.message || data?.message || (err?.response ? '' : err?.message) || '';
  if (!raw) return fallback;

  const move = raw.match(/Cannot move an order from ([A-Z_]+) to ([A-Z_]+)/);
  if (move) {
    const [, from, to] = move;
    // The order's status changed under us (another screen, or the system) — say so plainly
    const info = explainMove({ status: from, paidAt: from === 'SETTLED' ? true : null }, to, 'STORE_MANAGER');
    if (info.state === 'blocked' || info.state === 'skip') {
      const lead = info.why.startsWith('This order') ? '' : `This order is ${statusLabel(from)}. `;
      return `${lead}${info.why} ${info.whatToDo}`.replace(/\s+/g, ' ').trim();
    }
    return `This order is now ${statusLabel(from)}. Refresh and try again.`;
  }
  const role = raw.match(/Your role cannot mark orders as ([A-Z_]+)/);
  if (role) return `Your role can’t mark orders as ${statusLabel(role[1])}. Ask a cashier or manager.`;
  return raw;
}

/**
 * Applies the statuses in `path` one after another with `patch(status)` (which returns the
 * updated order). Stops at the first failure.
 * @returns {Promise<{ order: object|null, done: string[], error: any }>}
 */
export async function applyPath(path, patch) {
  let order = null;
  const done = [];
  for (const status of path) {
    try {
      order = await patch(status);
      done.push(status);
    } catch (error) {
      return { order, done, error };
    }
  }
  return { order, done, error: null };
}
