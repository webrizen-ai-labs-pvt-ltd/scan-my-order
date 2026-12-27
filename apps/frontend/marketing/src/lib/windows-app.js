// The Windows app's page talks to the same API as the rest of Scan My Order.
const API = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://api.scanmyorder.com/api' : 'http://localhost:8000/api');
const KEY = 'smo-windows-app';

// Only for this tab: a shared computer must not stay signed in
let token = null;
try { token = sessionStorage.getItem(KEY); } catch { /* storage is off: signed in until the page closes */ }
const keep = (value) => {
  token = value;
  try { if (value) sessionStorage.setItem(KEY, value); else sessionStorage.removeItem(KEY); } catch { /* as above */ }
};
export const isSignedIn = () => Boolean(token);
export const signOut = () => keep(null);

/** Answers the data, or throws an Error with a message for people, and a `code` */
async function call(method, path, body) {
  let reply;
  try {
    reply = await fetch(`${API}${path}`, {
      method,
      signal: AbortSignal.timeout(90000), // the download server may need a minute to wake up
      headers: { ...(body && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error("We can't reach our server. Check your internet connection and try again."), { code: 'OFFLINE' });
  }
  const json = await reply.json().catch(() => null);
  if (reply.ok && json) return json.data;
  const message = json?.error?.message;
  if (reply.status === 401 && token) {
    signOut();
    throw Object.assign(new Error('You were signed out. Sign in again.'), { code: 'SIGNED_OUT' });
  }
  throw Object.assign(new Error(reply.status < 500 || reply.status === 503 ? message || 'That did not work. Try again.' : 'Something went wrong on our side. Try again in a minute.'), { code: json?.error?.details?.code, status: reply.status });
}

export const getApp = () => call('GET', '/windows-app');
export const getMine = () => call('GET', '/windows-app/mine');
export const getCode = (replace = false) => call('POST', '/windows-app/code', { replace });
export const getDownload = () => call('POST', '/windows-app/download', {});

export async function signIn(email, password) {
  signOut();
  const { token: fresh, user } = await call('POST', '/auth/login', { email, password });
  if (user?.role !== 'TENANT_ADMIN') throw new Error('Only the owner of the restaurant can install the app. Sign in with the owner’s email.');
  keep(fresh);
}
