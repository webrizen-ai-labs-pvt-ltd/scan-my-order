// The public part of the Scan My Order API that the site uses: plans on sale and the contact form.
const API = import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://api.scanmyorder.com/api' : 'http://localhost:8000/api');

async function call(path, options) {
  const reply = await fetch(`${API}/public${path}`, { signal: AbortSignal.timeout(30000), ...options });
  const json = await reply.json().catch(() => null);
  if (reply.ok && json) return json.data;
  throw Object.assign(new Error(json?.error?.message || ''), { status: reply.status });
}

let plans;
/** Plans on sale, asked for once per visit (again if it failed) */
export const getPlans = () => (plans ??= call('/plans').catch((error) => { plans = undefined; throw error; }));

export const sendLead = (lead) => call('/leads', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(lead),
});
