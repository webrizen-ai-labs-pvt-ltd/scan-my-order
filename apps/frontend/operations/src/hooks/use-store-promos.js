import { useEffect, useState } from 'react';
import api from '../lib/api';

// One shared copy per store for a minute, so opening several bills doesn't refetch each time
const TTL_MS = 60_000;
const cache = new Map(); // storeId -> { data, ts }
const inflight = new Map();

function fetchPromos(storeId) {
  if (inflight.has(storeId)) return inflight.get(storeId);
  const promise = api.get(`/stores/${storeId}/promos`)
    .then((res) => {
      const data = res.data?.data || [];
      cache.set(storeId, { data, ts: Date.now() });
      return data;
    })
    .catch(() => cache.get(storeId)?.data || [])
    .finally(() => inflight.delete(storeId));
  inflight.set(storeId, promise);
  return promise;
}

/**
 * The store's promo codes for staff (all of them; the picker hides switched-off and expired ones).
 * Pass `given` when the caller already has the list (the POS loads it with the menu): no fetch then.
 */
export function useStorePromos(storeId, given) {
  const [promos, setPromos] = useState(() => cache.get(storeId)?.data || []);
  const skip = Boolean(given);

  useEffect(() => {
    if (skip || !storeId) return undefined;
    let live = true;
    const hit = cache.get(storeId);
    if (hit) setPromos(hit.data);
    if (!hit || Date.now() - hit.ts > TTL_MS) {
      fetchPromos(storeId).then((data) => { if (live) setPromos(data); });
    }
    return () => { live = false; };
  }, [storeId, skip]);

  return given || promos;
}
