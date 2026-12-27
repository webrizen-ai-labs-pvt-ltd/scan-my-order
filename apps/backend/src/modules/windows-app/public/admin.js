const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => { const e = Object.assign(document.createElement(tag), props); e.append(...children.filter(c => c != null)); return e; };
const day = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null);
const time = (d) => new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
let data = { licences: [], features: [] };

async function api(method, url, body) {
  const r = await fetch(`/os/admin/api${url}`, { method, headers: { 'Content-Type': 'application/json', 'X-Requested-By': 'smo-admin' }, body: body && JSON.stringify(body) }).catch(() => { throw new Error('No connection. Try again.'); });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && url !== '/sign-in') { show(false); throw new Error('Sign in again'); }
  if (!r.ok) throw new Error(j.error || 'Something went wrong');
  return j;
}
const show = (on) => { $('in').hidden = on; $('app').hidden = !on; };
function box(...children) { $('box').replaceChildren(...children); if (!$('box').open) $('box').showModal(); }
const close = () => $('box').close();
const bar = (...buttons) => el('div', { className: 'bar' }, ...buttons);
const button = (text, onclick, className = '') => el('button', { type: 'button', textContent: text, onclick, className });
function confirmBox(title, detail, yes, work) {
  const say = el('p', { className: 'bad' });
  box(el('h2', { textContent: title, style: 'margin-top:0' }), el('p', { textContent: detail }), say, bar(button(yes, async (e) => { e.target.disabled = true; try { const r = await work(); close(); await load(); if (r?.code) showCode(r.code); } catch (x) { say.textContent = x.message; e.target.disabled = false; } }, 'main'), button('Cancel', close)));
}
const showCode = (code) => box(el('h2', { textContent: 'Licence code', style: 'margin-top:0' }), el('p', { textContent: 'Send this to the restaurant. It is not shown again; you can always make a new one.' }), el('p', { className: 'code', textContent: code }), bar(button('Copy', () => navigator.clipboard.writeText(code)), button('Done', close, 'main')));

function form(l) {
  const input = (label, name, value = '', type = 'text', more = {}) => el('label', { textContent: label }, el('input', { name, type, value: value ?? '', ...more }));
  const say = el('p', { className: 'bad' });
  const all = el('input', { type: 'checkbox', name: 'all', checked: !l?.features });
  const checks = el('div', { className: 'checks', hidden: !l?.features }, ...data.features.map(f => el('label', {}, el('input', { type: 'checkbox', name: 'f', value: f.key, checked: Boolean(l?.features?.includes(f.key)) }), f.label)));
  all.onchange = () => { checks.hidden = all.checked; };
  const f = el('form', {}, el('h2', { textContent: l ? l.name : 'New licence', style: 'margin-top:0' }),
    el('div', { className: 'grid' }, input('Restaurant', 'name', l?.name, 'text', { required: true, maxLength: 80 }), input('Phone or email', 'contact', l?.contact), input('Plan', 'plan', l?.plan || 'Standard'), input('Stores', 'maxStores', l?.max_stores || 1, 'number', { min: 1, max: 50 }), input('Paid until (empty: no end)', 'paidUntil', l?.paid_until?.slice(0, 10), 'date')),
    el('p', {}, el('label', { style: 'display:flex;gap:8px;align-items:center' }, all, 'All features')), checks, say, bar(el('button', { className: 'main', textContent: l ? 'Save' : 'Make licence' }), button('Cancel', close)));
  f.onsubmit = async (e) => {
    e.preventDefault(); const d = new FormData(f);
    // Paid until the end of that day in India
    const body = { name: d.get('name'), contact: d.get('contact'), plan: d.get('plan'), maxStores: d.get('maxStores'), paidUntil: d.get('paidUntil') ? `${d.get('paidUntil')}T18:29:59Z` : null, features: all.checked ? null : d.getAll('f') };
    try { const r = await api(l ? 'PUT' : 'POST', `/licences${l ? `/${l.id}` : ''}`, body); close(); await load(); if (r.code) showCode(r.code); } catch (x) { say.textContent = x.message; }
  };
  box(f);
}
async function history(l) {
  const rows = await api('GET', `/licences/${l.id}/history`);
  box(el('h2', { textContent: l.name, style: 'margin-top:0' }), ...rows.map(h => el('div', { className: 'row' }, el('div', {}, el('b', { textContent: h.what }), h.detail || ''), el('span', { className: 'soft', textContent: time(h.at) }))), bar(button('Close', close, 'main')));
}
function draw() {
  const q = $('find').value.trim().toLowerCase();
  const old = (l) => l.active && Date.now() - new Date(l.last_check) > 10 * 86400000;
  $('sum').textContent = `${data.licences.length} licences, ${data.licences.filter(l => l.online).length} online now, ${data.licences.filter(old).length} not seen for 10 days`;
  $('list').replaceChildren(...data.licences.filter(l => `${l.name} ${l.contact} ${l.id}`.toLowerCase().includes(q)).map(l => {
    const ended = l.paid_until && new Date(l.paid_until) < new Date();
    const state = l.stopped_at ? ['Stopped', 'bad'] : ended ? ['Payment ended', 'bad'] : !l.active ? ['Waiting for its code', 'soft'] : l.online ? ['Online', 'good'] : [`Last check ${day(l.last_check)}`, old(l) ? 'bad' : 'soft'];
    return el('div', { className: 'row' }, el('div', {}, el('b', { textContent: l.name }), el('span', { className: 'soft', textContent: [l.id, l.contact, l.plan, `${l.max_stores} store${l.max_stores > 1 ? 's' : ''}`, l.paid_until ? `until ${day(l.paid_until)}` : null, l.device_name, l.app_version && `version ${l.app_version}`].filter(Boolean).join(', ') })), el('span', { className: state[1], textContent: state[0] }),
      button('Change', () => form(l)), button('New code', () => confirmBox(`New code for ${l.name}?`, 'Use this when their PC broke or was replaced. The old PC is not renewed any more and stops within 37 days.', 'Make new code', () => api('POST', `/licences/${l.id}/new-code`))),
      l.stopped_at ? button('Start', () => confirmBox(`Start ${l.name} again?`, 'It works again at its next check.', 'Start', () => api('POST', `/licences/${l.id}/start`))) : button('Stop', () => confirmBox(`Stop ${l.name}?`, 'New orders stop at 4 AM after its next check. Bills and reports keep working.', 'Stop licence', () => api('POST', `/licences/${l.id}/stop`))),
      button('History', () => history(l)));
  }));
}
async function load() {
  data = await api('GET', '/licences'); show(true); draw();
  const ups = await api('GET', '/updates');
  $('updates').replaceChildren(...ups.map(u => el('div', { className: 'row' }, el('div', {}, el('b', { textContent: `Version ${u.version}` }), el('span', { className: 'soft', textContent: (u.notes || []).join('. ') })), el('span', { className: u.live ? 'good' : 'soft', textContent: u.live ? 'Offered' : 'Withdrawn' }), u.live ? button('Withdraw', () => confirmBox(`Withdraw ${u.version}?`, 'PCs that have it keep it.', 'Withdraw', () => api('DELETE', `/updates/${u.version}`))) : null)));
}
$('signin').onsubmit = async (e) => { e.preventDefault(); const say = e.target.querySelector('.bad'); say.textContent = ''; try { await api('POST', '/sign-in', { password: new FormData(e.target).get('password') }); e.target.reset(); await load(); } catch (x) { say.textContent = x.message; } };
$('out').onclick = () => api('POST', '/sign-out').finally(() => show(false));
$('new').onclick = () => form(null);
$('find').oninput = draw;
$('newup').onclick = () => {
  const say = el('p', { className: 'bad' }), i = (label, name) => el('label', { textContent: label }, el('input', { name, required: true }));
  const notes = el('input', { name: 'notes' });
  const f = el('form', {}, el('h2', { textContent: 'Add update', style: 'margin-top:0' }), el('div', { className: 'grid' }, i('Version', 'version'), i('Link to the setup file', 'url'), i('Size in bytes', 'size'), i('SHA-512', 'sha512')), el('p', {}, el('label', { textContent: 'What is new (use ; between lines)' }, notes)), say, bar(el('button', { className: 'main', textContent: 'Offer to all restaurants' }), button('Cancel', close)));
  f.onsubmit = async (e) => { e.preventDefault(); const d = Object.fromEntries(new FormData(f)); try { await api('POST', '/updates', { ...d, notes: d.notes.split(';') }); close(); await load(); } catch (x) { say.textContent = x.message; } };
  box(f);
};
load().catch(() => show(false));
