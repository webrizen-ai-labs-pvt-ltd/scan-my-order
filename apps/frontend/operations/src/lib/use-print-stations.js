import { useEffect, useState } from 'react';
import api from './api';

// Stations rarely change; one fetch per store per page load is plenty
const cache = new Map(); // storeId -> Promise<station[]>

/** Fetches a store's print stations (see Store.printStations), [] when it has none */
export function loadPrintStations(storeId, { fresh = false } = {}) {
  if (!storeId) return Promise.resolve([]);
  if (fresh || !cache.has(storeId)) {
    const p = api.get(`/stores/${storeId}`)
      .then(res => (Array.isArray(res.data?.data?.printStations) ? res.data.data.printStations : []))
      .catch(() => { cache.delete(storeId); return []; });
    cache.set(storeId, p);
  }
  return cache.get(storeId);
}

/** Lets other screens on this page see stations a manager just saved */
export function setCachedPrintStations(storeId, stations) {
  cache.set(storeId, Promise.resolve(Array.isArray(stations) ? stations : []));
}

export function usePrintStations(storeId) {
  const [stations, setStations] = useState([]);
  useEffect(() => {
    let alive = true;
    loadPrintStations(storeId).then(list => { if (alive) setStations(list); });
    return () => { alive = false; };
  }, [storeId]);
  return stations;
}
