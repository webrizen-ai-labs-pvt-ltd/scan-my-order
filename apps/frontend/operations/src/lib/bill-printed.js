import api from './api';

/**
 * Tells the server a table's bill was printed for the guests. From then on, an order at that table
 * asks staff "same guests or new guests" so a new party never lands on the old unpaid bill.
 * Never throws: printing must not fail because this call did.
 * @param {string} storeId
 * @param {string|null|undefined} tableSessionId
 */
export async function markBillPrinted(storeId, tableSessionId) {
  if (!storeId || !tableSessionId) return;
  try {
    await api.post(`/stores/${storeId}/orders/sessions/${tableSessionId}/printed`);
  } catch {
    /* the bill still printed; the lock is a help, not a must */
  }
}
