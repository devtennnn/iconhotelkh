/* ICON Hotel System – front end (vanilla JS) */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = n => '$' + Number(n || 0).toFixed(2);
const todayStr = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const addDays = (s, n) => { const d = new Date(s); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const badge = s => `<span class="badge b-${esc(s)}">${esc(t(s))}</span>`;

const S = { user: null, view: 'dashboard', settings: {}, mode: (() => { try { return localStorage.getItem('sys') === 'SS' ? 'SS' : 'MS'; } catch { return 'MS'; } })() };
/* Main System (MS) = the live system. Second System (SS) = read-only net-rate view for Manager/Admin (enforced server-side too). */
const isSS = () => !!S.user && (S.user.role === 'ss_viewer' || (S.mode === 'SS' && ['admin', 'manager'].includes(S.user.role))); // ss_viewer: SS only, always
const setMode = m => { S.mode = m; try { localStorage.setItem('sys', m); } catch {} };
const IC = {
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  frontdesk: '<path d="M4 18h16M6 18a6 6 0 0 1 12 0M12 8V6M10 6h4"/>',
  reservations: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/>',
  rooms: '<path d="M3 18V8M21 18v-5a3 3 0 0 0-3-3H8a3 3 0 0 0-3 3M3 18h18M3 15h18"/>',
  guests: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.5A6.5 6.5 0 0 1 21.5 20"/>',
  invoices: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/>',
  reports: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  users: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
const ico = n => `<svg viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
const NAV = [
  ['dashboard', ['admin', 'manager', 'receptionist', 'accountant', 'ss_viewer']],
  ['frontdesk', ['admin', 'manager', 'receptionist']],
  ['reservations', ['admin', 'manager', 'receptionist', 'ss_viewer']],
  ['rooms', ['admin', 'manager', 'receptionist', 'accountant', 'ss_viewer']],
  ['guests', ['admin', 'manager', 'receptionist']],
  ['invoices', ['admin', 'manager', 'receptionist', 'accountant', 'ss_viewer']],
  ['reports', ['admin', 'manager', 'accountant', 'ss_viewer']],
  ['users', ['admin']],
  ['settings', ['admin']],
];
const can = (...roles) => roles.includes(S.user.role);

async function api(path, method = 'GET', body) {
  const headers = { 'Content-Type': 'application/json' };
  if (method === 'GET' && isSS()) headers['X-System'] = 'SS';
  const r = await fetch('/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (r.status === 403 && data.code === 'ss_denied') { setMode('MS'); render(); throw new Error(data.error); }
  if (r.status === 401 && path !== '/login') { S.user = null; render(); throw new Error(data.error || 'Unauthorized'); }
  if (!r.ok) throw new Error(data.error || 'Error');
  return data;
}
function toast(msg, err) {
  const d = document.createElement('div'); if (err) d.className = 'err'; d.textContent = msg;
  $('#toast').appendChild(d); setTimeout(() => d.remove(), 3500);
}
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };

/* ---------- modal ---------- */
function modal(title, bodyHtml, { wide = false, footer = '' } = {}) {
  const ov = document.createElement('div'); ov.className = 'ov';
  ov.innerHTML = `<div class="modal ${wide ? 'wide' : ''}"><header><h3>${title}</h3><button class="x noprint" type="button">×</button></header>
    <div class="body">${bodyHtml}</div>${footer ? `<footer class="noprint">${footer}</footer>` : ''}</div>`;
  const onKey = e => { if (e.key === 'Escape' && ov === [...document.querySelectorAll('#modal-root .ov')].pop()) close(); };
  const close = () => { document.removeEventListener('keydown', onKey); ov.remove(); };
  $('.x', ov).onclick = close;
  $('.x', ov).setAttribute('aria-label', t('close'));
  let downOnBg = false;
  ov.onmousedown = e => { downOnBg = e.target === ov; };
  ov.onclick = e => { if (downOnBg && e.target === ov) close(); };
  document.addEventListener('keydown', onKey);
  ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
  $('#modal-root').appendChild(ov);
  ov.close = close;
  if (matchMedia('(pointer:fine)').matches) $('input:not([disabled]):not([type=hidden]),select', ov)?.focus(); // skip on touch: avoids popping the keyboard
  return ov;
}
const F = (name, label, val = '', type = 'text', extra = '') =>
  `<div class="field"><label>${esc(label)}</label><input name="${name}" type="${type}" value="${esc(val)}" ${extra}></div>`;
const sel = (name, label, opts, val, extra = '') =>
  `<div class="field"><label>${esc(label)}</label><select name="${name}" ${extra}>${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
const formData = el => Object.fromEntries(new FormData(el).entries());
const stripTags = h => String(h || '').replace(/<[^>]*>/g, '').trim();
const table = (heads, rows) => {
  const labelled = rows.map(r => { let i = 0; return r.replace(/<td(?=[\s>])/g, () => `<td data-l="${esc(stripTags(heads[i++]?.[0]))}"`); });
  return `<div class="tablewrap stack"><table><thead><tr>${heads.map(h => `<th class="${h[1] || ''}">${h[0]}</th>`).join('')}</tr></thead><tbody>${rows.length ? labelled.join('') : `<tr><td colspan="${heads.length}" class="empty">${t('no_data')}</td></tr>`}</tbody></table></div>`;
};
const confirmBox = (msg) => confirm(msg);

/* ---------- shell ---------- */
async function render() {
  const app = $('#app');
  document.documentElement.lang = LANG === 'km' ? 'km' : 'en';
  if (!S.user) return renderLogin(app);
  if (S.mode === 'SS' && !isSS()) setMode('MS');
  const SS_VIEWS = ['dashboard', 'reservations', 'rooms', 'invoices', 'reports'];
  const items = NAV.filter(n => n[1].includes(S.user.role) && (!isSS() || SS_VIEWS.includes(n[0])));
  document.body.classList.toggle('ss', isSS());
  if (!items.find(n => n[0] === S.view)) S.view = 'dashboard';
  const dateStr = new Date().toLocaleDateString(LANG === 'km' ? 'km-KH' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  app.innerHTML = `<div class="layout"><aside class="side" id="side">
      <div class="brand"><img src="logo.png" alt="ICON Hotel"></div>
      ${can('admin', 'manager') ? `<div class="sysbox"><div class="sysl">${t('system')}</div><div class="sysw" role="group" aria-label="${t('system')}">
        <button data-m="MS" class="${!isSS() ? 'on' : ''}" title="${t('sys_ms')}">MS</button><button data-m="SS" class="${isSS() ? 'on' : ''}" title="${t('sys_ss')}">SS</button></div>
        <div class="sysn">${t(isSS() ? 'sys_ss' : 'sys_ms')}</div></div>` : ''}
      <nav class="nav">${items.map(n => `<a data-v="${n[0]}" role="button" tabindex="0" class="${n[0] === S.view ? 'on' : ''}">${ico(n[0])}<span>${t(isSS() && n[0] === 'reports' ? 'net_report' : n[0])}</span></a>`).join('')}</nav>
      <div class="me"><div class="meinfo"><div class="avatar">${esc(S.user.full_name.trim().charAt(0).toUpperCase())}</div>
        <div class="who"><b>${esc(S.user.full_name)}</b><small>${t(S.user.role)}</small></div></div>
        <div class="meact"><button class="sbtn" id="pw">${ico('lock')}<span>${t('change_password')}</span></button>
        <button class="sbtn out" id="logout">${ico('out')}<span>${t('logout')}</span></button></div></div>
    </aside><div class="scrim" id="scrim"></div>
    <div class="main"><div class="top"><div class="row"><button class="icon-btn menu-btn" id="menu" aria-label="Menu" style="background:var(--surface2);color:var(--ink)">${ico('menu')}</button>
      <div><h1>${t(isSS() && S.view === 'reports' ? 'net_report' : S.view)}</h1><div class="date">${esc(dateStr)}</div></div></div>
      <div class="row"><span class="lang">${langBtns()}</span></div></div>
      ${isSS() ? `<div class="ss-banner" role="status"><b>${t('sys_ss')}</b> · ${t('ss_banner')}</div>` : ''}
      <div class="content" id="content"></div></div></div>`;
  app.querySelectorAll('.sysw button').forEach(b => b.onclick = () => { if (b.dataset.m !== S.mode) { setMode(b.dataset.m); render(); } });
  const side = $('#side'), scrim = $('#scrim');
  const toggle = open => { side.classList.toggle('open', open); scrim.classList.toggle('show', open); };
  const go = v => { S.view = v; render(); };
  app.querySelectorAll('.nav a').forEach(a => {
    a.onclick = () => go(a.dataset.v);
    a.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(a.dataset.v); } };
  });
  $('#menu').onclick = () => toggle(!side.classList.contains('open'));
  scrim.onclick = () => toggle(false);
  $('#logout').onclick = async () => { await api('/logout', 'POST'); S.user = null; render(); };
  $('#pw').onclick = changePassword;
  bindLang();
  S.settings = await api('/settings').catch(() => ({}));
  if (isSS()) api('/room-types').then(ts => {
    const miss = ts.filter(x => x.net_price == null);
    if (miss.length && $('.ss-banner')) $('.ss-banner').insertAdjacentHTML('afterend', `<div class="ss-warn" role="alert">⚠ ${t('net_missing')}: <b>${miss.map(x => esc(x.name)).join(', ')}</b>. ${t('net_missing_fix')}</div>`);
  }).catch(() => {});
  await guard(VIEWS[S.view])($('#content'));
}
const langBtns = () => `<span class="seg"><button data-l="en" class="${LANG === 'en' ? 'on' : ''}">EN</button><button data-l="km" class="${LANG === 'km' ? 'on' : ''}">ខ្មែរ</button></span>`;
function bindLang(root = document) {
  root.querySelectorAll('.lang button').forEach(b => b.onclick = () => { LANG = b.dataset.l; localStorage.setItem('lang', LANG); render(); });
}
function renderLogin(app) {
  app.innerHTML = `<div class="login"><div class="art"><img src="logo.png" alt="ICON Hotel"><p>${t('app_sub')}</p></div>
    <div class="pane"><form id="lf"><h1>${t('welcome_back')}</h1><p class="sub">${t('login_sub')}</p>
    <div class="err-t" id="le" role="alert"></div>${F('username', t('username'), '', 'text', 'autofocus required autocomplete="username"')}
    ${F('password', t('password'), '', 'password', 'required autocomplete="current-password"')}
    <button class="btn" id="lb">${t('login')}</button>
    <div class="lang" style="text-align:center;margin-top:18px">${langBtns()}</div></form></div></div>`;
  bindLang(app);
  $('#lf').onsubmit = async e => {
    e.preventDefault(); $('#lb').disabled = true;
    try { S.user = await api('/login', 'POST', formData(e.target)); S.view = 'dashboard'; render(); }
    catch (er) { $('#le').textContent = er.message; $('#lb').disabled = false; }
  };
}
function changePassword() {
  const m = modal(t('change_password'), `<form id="f">${F('old', t('old_password'), '', 'password', 'required')}${F('new', t('new_password').split(' (')[0], '', 'password', 'required minlength=6')}</form>`,
    { footer: `<button class="btn sec" type="button" id="c">${t('cancel')}</button><button class="btn" id="s">${t('save')}</button>` });
  $('#c', m).onclick = m.close;
  $('#s', m).onclick = guard(async () => { await api('/me/password', 'POST', formData($('#f', m))); toast(t('pass_changed')); m.close(); });
}

/* ---------- views ---------- */
const VIEWS = {};
const tcls = n => /^2 Beds View/i.test(n) ? 'tv' : /^2 Beds No/i.test(n) ? 'tn' : 'to';

VIEWS.dashboard = async el => {
  const d = await api('/dashboard');
  const r = d.rooms, occ = d.totalRooms ? Math.round(((r.occupied || 0) / d.totalRooms) * 100) : 0;
  const card = (n, l, k = '') => `<div class="stat ${k}"><div class="n">${n}</div><div class="l">${t(l)}</div></div>`;
  const hr = new Date().getHours(), greet = hr < 12 ? 'good_morning' : hr < 18 ? 'good_afternoon' : 'good_evening';
  const C = 2 * Math.PI * 46, dash = C * occ / 100;
  const leg = [['available', 'var(--ok)'], ['occupied', 'var(--info)'], ['cleaning', 'var(--warn)'], ['maintenance', 'var(--bad)']]
    .map(([k, c]) => `<div><span><i style="background:${c}"></i>${t(k)}</span><b>${r[k] || 0}</b></div>`).join('');
  const frontdesk = can('admin', 'manager', 'receptionist');
  el.innerHTML = `<div class="hero">
      <div class="card welcome"><div><h2>${t(greet)}, ${esc(S.user.full_name.split(' ')[0])}</h2>
        <p>${d.arrivals} ${t('arrivals').toLowerCase()} · ${d.departures} ${t('departures').toLowerCase()} · ${d.inHouse} ${t('in_house').toLowerCase()}</p></div>
        ${frontdesk && !isSS() ? `<div class="row"><button class="btn gold" id="q-wi">${ico('plus')} ${t('walk_in')}</button><button class="btn" id="q-nr">${ico('reservations')} ${t('new_reservation')}</button><button class="btn" id="q-fd">${ico('frontdesk')} ${t('frontdesk')}</button></div>` : ''}</div>
      <div class="card ring"><svg viewBox="0 0 120 120" role="img" aria-label="${t('occupancy')} ${occ}%"><circle class="bg" cx="60" cy="60" r="46"/><circle class="fg" cx="60" cy="60" r="46" stroke-dasharray="${dash} ${C}" ${occ ? "" : "stroke-opacity=0"}/></svg>
        <div class="grow"><div class="pct">${occ}%</div><div style="color:var(--mute);margin-bottom:10px">${t('occupancy')} · ${d.totalRooms} ${t('rooms_total').toLowerCase()}</div><div class="legend">${leg}</div></div></div></div>
    <div class="cards">${card(d.arrivals, 'arrivals', 'k-info')}${card(d.departures, 'departures', 'k-warn')}${card(d.inHouse, 'in_house', 'k-ok')}</div>
    ${d.net ? `<div class="cards">${card(usd(d.net.ms_total), 'ss_ms_month', 'k-gold')}${card(usd(d.net.net_total), 'ss_net_month', 'k-info')}${card(usd(d.net.diff), 'ss_diff_month', d.net.below_net ? 'k-bad' : 'k-ok')}</div>`
      : `<div class="cards">${card(usd(d.revenueToday), 'revenue_today', 'k-gold')}${card(usd(d.revenueMonth), 'revenue_month', 'k-gold')}${card(usd(d.unpaid), 'unpaid_total', 'k-bad')}</div>`}`;
  if (frontdesk && !isSS()) {
    $('#q-fd', el).onclick = () => { S.view = 'frontdesk'; render(); };
    $('#q-wi', el).onclick = () => resForm({ walkin: true }, render);
    $('#q-nr', el).onclick = () => resForm({}, render);
  }
};

/* Rooms */
VIEWS.rooms = async el => {
  const [rooms, types] = await Promise.all([api('/rooms'), api('/room-types')]);
  const mg = can('admin', 'manager') && !isSS();
  el.innerHTML = `<div class="toolbar">${mg ? `<button class="btn" id="ar">+ ${t('add_room')}</button><button class="btn sec" id="rt">${t('room_types')}</button>` : ''}
    <span class="grow"></span>${['available', 'occupied', 'cleaning', 'maintenance'].map(s => badge(s)).join(' ')}</div>
    <div class="rooms-board">${[...new Set(rooms.map(r => r.floor))].sort((x, y) => x - y).map(f => `<div class="floor"><span class="fl">${t('floor')}<b>${f}</b></span><div class="rooms">${rooms.filter(r => r.floor == f).map(r => `<div class="rt ${tcls(r.type_name)} s-${r.status}" role="button" tabindex="0" data-id="${r.id}" title="${esc(r.type_name)} · ${usd(r.price)} · ${t(r.status)}">${esc(r.number)}<small>${usd(r.price)}</small></div>`).join('')}</div></div>`).join('')}
    <div class="types">${types.map(x => `<span class="rt ${tcls(x.name)} lg">${esc(x.name)} · ${usd(x.price)}</span>`).join('')}</div></div>`;
  const stat = ['available', 'occupied', 'cleaning', 'maintenance'].map(s => [s, t(s)]);
  el.querySelectorAll('.rt[data-id]').forEach(c => { c.onkeydown = e => { if (e.key === 'Enter') c.click(); }; c.onclick = () => {
    if (isSS()) return;
    const r = rooms.find(x => x.id == c.dataset.id);
    const body = mg ? `<form id="f">${F('number', t('number'), r.number, 'text', 'required')}${F('floor', t('floor'), r.floor, 'number')}
        ${sel('type_id', t('room_type'), types.map(x => [x.id, `${x.name} (${usd(x.price)})`]), r.type_id)}${sel('status', t('status'), stat, r.status)}</form>`
      : `<form id="f"><h3>${esc(r.number)} – ${esc(r.type_name)}</h3>${sel('status', t('set_status'), stat, r.status)}</form>`;
    const m = modal(`${t('room')} ${esc(r.number)}`, body, { footer: `${mg ? `<button class="btn bad" type="button" id="d">${t('delete')}</button>` : ''}<button class="btn" id="s">${t('save')}</button>` });
    $('#s', m).onclick = guard(async () => { await api('/rooms/' + r.id, 'PUT', formData($('#f', m))); m.close(); render(); });
    if (mg) $('#d', m).onclick = guard(async () => { if (confirmBox(t('delete') + '?')) { await api('/rooms/' + r.id, 'DELETE'); m.close(); render(); } });
  }; });
  if (mg) {
    $('#ar', el).onclick = () => {
      const m = modal(t('add_room'), `<form id="f">${F('number', t('number'), '', 'text', 'required')}${F('floor', t('floor'), 1, 'number')}${sel('type_id', t('room_type'), types.map(x => [x.id, `${x.name} (${usd(x.price)})`]), types[0]?.id)}</form>`,
        { footer: `<button class="btn" id="s">${t('save')}</button>` });
      $('#s', m).onclick = guard(async () => { await api('/rooms', 'POST', formData($('#f', m))); m.close(); render(); });
    };
    $('#rt', el).onclick = () => roomTypes(types);
  }
};
function roomTypes(types) {
  const row = x => `<form class="row" data-id="${x.id || ''}" style="margin-bottom:8px"><input name="name" value="${esc(x.name)}" placeholder="${t('name')}" required style="flex:2">
    <input name="price" type="number" step="0.01" value="${x.price}" placeholder="${t('price')}" title="${t('price')} (MS)" required style="flex:1"><input name="net_price" type="number" step="0.01" value="${x.net_price ?? ''}" placeholder="Net" title="${t('net_price')} (SS)" style="flex:1"><input name="capacity" type="number" value="${x.capacity}" style="flex:1" title="${t('capacity')}">
    <button class="btn sm">${t('save')}</button></form>`;
  const m = modal(t('room_types'), `<p style="margin:0 0 10px;color:var(--mute);font-size:12.5px">${t('net_setup_hint')}</p>
    <div class="row rt-head"><span style="flex:2">${t('name')}</span><span style="flex:1">${t('price')} (MS)</span><span style="flex:1">${t('net_price')} (SS)</span><span style="flex:1">${t('capacity')}</span><span class="rt-save"></span></div>` + types.map(row).join('') + `<hr>${row({ name: '', price: '', net_price: '', capacity: 2 })}`);
  m.querySelectorAll('form').forEach(f => f.onsubmit = guard(async e => {
    e.preventDefault(); const id = f.dataset.id;
    await api('/room-types' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', formData(f)); toast(t('saved')); m.close(); render();
  }));
}

/* Guests */
VIEWS.guests = async el => {
  el.innerHTML = `<div class="toolbar"><input id="q" placeholder="${t('search')}" style="max-width:300px"><button class="btn" id="add">+ ${t('add_guest')}</button></div><div id="list"></div>`;
  const load = guard(async () => {
    const gs = await api('/guests?q=' + encodeURIComponent($('#q').value));
    $('#list').innerHTML = table([[t('name')], [t('phone')], [t('email')], [t('id_number')], [t('nationality')], ['']],
      gs.map(g => `<tr><td>${esc(g.name)}</td><td>${esc(g.phone)}</td><td>${esc(g.email)}</td><td>${esc(g.id_number)}</td><td>${esc(g.nationality)}</td>
        <td><button class="btn sm sec" data-id="${g.id}">${t('edit')}</button></td></tr>`));
    $('#list').querySelectorAll('button').forEach(b => b.onclick = () => guestForm(b.dataset.id, load));
  });
  $('#q').oninput = load; $('#add').onclick = () => guestForm(null, load); load();
};
async function guestForm(id, done, onSaved) {
  const g = id ? await api('/guests/' + id) : {};
  const hist = id ? `<h4>${t('history')}</h4>${table([[t('room')], [t('check_in')], [t('check_out')], [t('status')]], g.stays.map(s => `<tr><td>${esc(s.room_number)}</td><td>${s.check_in}</td><td>${s.check_out}</td><td>${badge(s.status)}</td></tr>`))}` : '';
  const m = modal(id ? t('edit') : t('add_guest'), `<form id="f"><div class="grid2">${F('name', t('name'), g.name, 'text', 'required')}${F('phone', t('phone'), g.phone)}
    ${F('email', t('email'), g.email, 'email')}${F('id_number', t('id_number'), g.id_number)}${F('nationality', t('nationality'), g.nationality)}${F('address', t('address'), g.address)}</div></form>${hist}`,
    { footer: `<button class="btn" id="s">${t('save')}</button>` });
  $('#s', m).onclick = guard(async () => {
    const r = await api('/guests' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', formData($('#f', m)));
    m.close(); if (onSaved) onSaved(id || r.id); done && done();
  });
}

/* Reservations */
VIEWS.reservations = async el => {
  el.innerHTML = `<div class="toolbar"><input id="q" placeholder="${t('search')}" style="max-width:260px">
    <select id="st" style="max-width:180px"><option value="">${t('all')}</option>${['confirmed', 'checked_in', 'checked_out', 'cancelled'].map(s => `<option value="${s}">${t(s)}</option>`).join('')}</select>
    <span class="grow"></span>${isSS() ? '' : `<button class="btn gold" id="wi">${t('walk_in')}</button><button class="btn" id="nr">+ ${t('new_reservation')}</button>`}</div><div id="list"></div>`;
  const load = guard(async () => {
    const rs = await api(`/reservations?status=${$('#st').value}&q=${encodeURIComponent($('#q').value)}`);
    $('#list').innerHTML = resTable(rs);
    bindResActions($('#list'), rs, load);
  });
  $('#q').oninput = load; $('#st').onchange = load;
  if (!isSS()) { $('#nr').onclick = () => resForm({}, load); $('#wi').onclick = () => resForm({ walkin: true }, load); }
  load();
};
function resTable(rs) {
  return table([[t('guest')], [t('room')], [t('check_in')], [t('check_out')], [isSS() ? t('net_rate') : t('rate'), 'r'], [t('status')], ['']],
    rs.map(r => `<tr><td>${esc(r.guest_name)}</td><td><span>${esc(r.room_number)} <small>${esc(r.room_type)}</small></span></td><td>${r.check_in}</td><td>${r.check_out}</td>
      <td class="r">${usd(r.rate)}${isSS() ? ` <small>MS ${usd(r.ms_rate)}</small>` : ''}</td><td>${badge(r.status)}</td><td>${resButtons(r)}</td></tr>`));
}
function resButtons(r) {
  const b = (a, l, c = 'sec') => `<button class="btn sm ${c}" data-a="${a}" data-id="${r.id}">${l}</button>`;
  let h = '';
  if (isSS()) return ['checked_in', 'checked_out'].includes(r.status) ? b('inv', t('invoice')) : '';
  if (r.status === 'confirmed') h += b('in', t('do_checkin'), 'ok') + ' ' + b('edit', t('edit')) + ' ' + b('cancel', t('cancel_res'), 'bad');
  if (r.status === 'checked_in') h += b('inv', t('invoice')) + ' ' + b('out', t('do_checkout'), 'warn') + ' ' + b('edit', t('edit_stay'));
  if (r.status === 'checked_out' && r.invoice_id) h += b('inv', t('invoice'));
  return h;
}
function bindResActions(root, rs, reload) {
  root.querySelectorAll('button[data-a]').forEach(btn => btn.onclick = guard(async () => {
    const id = btn.dataset.id, r = rs.find(x => x.id == id), a = btn.dataset.a;
    if (a === 'in') { await api(`/reservations/${id}/checkin`, 'POST'); toast(t('checked_in')); reload(); }
    else if (a === 'cancel') { if (confirmBox(t('confirm_cancel'))) { await api(`/reservations/${id}/cancel`, 'POST'); reload(); } }
    else if (a === 'edit') resForm({ res: r }, reload);
    else if (a === 'inv') openFolio(id, reload);
    else if (a === 'out') checkout(id, reload);
  }));
}
async function checkout(id, reload) {
  if (!confirmBox(t('confirm_checkout'))) return;
  try { await api(`/reservations/${id}/checkout`, 'POST', {}); toast(t('checked_out')); reload(); }
  catch (e) {
    if (/Outstanding/.test(e.message)) {
      toast(e.message, true); openFolio(id, reload);
      if (can('admin', 'manager') && confirmBox(e.message + '\n' + t('force_checkout'))) { await api(`/reservations/${id}/checkout`, 'POST', { force: true }); reload(); }
    } else throw e;
  }
}
async function resForm({ res, walkin }, done) {
  const editing = !!res, inhouse = editing && res.status === 'checked_in';
  const guests = editing ? [] : await api('/guests');
  const ci0 = res?.check_in || todayStr(), co0 = res?.check_out || addDays(ci0, 1);
  const guestPart = editing ? `<div class="field"><label>${t('guest')}</label><input value="${esc(res.guest_name)}" disabled></div>` :
    `<div class="field"><label>${t('guest')}</label><div class="row"><select name="guest_id" style="flex:1">${guests.map(g => `<option value="${g.id}">${esc(g.name)} ${esc(g.phone)}</option>`).join('')}</select>
      <button type="button" class="btn sm sec" id="ng">+ ${t('new_guest')}</button></div></div>`;
  const m = modal(editing ? t('edit') : walkin ? t('walk_in') : t('new_reservation'), `<form id="f">${guestPart}
    <div class="grid2">${F('check_in', t('check_in'), ci0, 'date', `required ${editing && inhouse ? 'disabled' : ''}`)}${F('check_out', t('check_out'), co0, 'date', 'required')}</div>
    <div id="rooms"></div><div class="grid2">${F('rate', t('rate'), res?.rate ?? '', 'number', `step="0.01" ${inhouse ? 'disabled' : ''}`)}${F('adults', t('adults'), res?.adults || 1, 'number', `min=1 ${inhouse ? 'disabled' : ''}`)}</div>
    ${F('notes', t('notes'), res?.notes)}
    ${!editing ? `<label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" name="checkin_now" style="width:auto" ${walkin ? 'checked' : ''}> ${t('check_in_now')}</label>` : ''}</form>`,
    { footer: `<button class="btn" id="s">${t('save')}</button>` });
  const f = $('#f', m);
  let rooms = [];
  const loadRooms = guard(async () => {
    const ci = f.check_in.value, co = f.check_out.value, box = $('#rooms', m);
    if (inhouse) { box.innerHTML = ''; return; }
    if (!ci || !co || co <= ci) { box.innerHTML = ''; return; }
    rooms = await api(`/availability?from=${ci}&to=${co}${editing ? '&exclude=' + res.id : ''}`);
    box.innerHTML = rooms.length ? sel('room_id', t('available_rooms'), rooms.map(r => [r.id, `${r.number} – ${r.type_name} (${usd(r.price)})`]), res?.room_id) : `<div class="err-t">${t('no_rooms')}</div>`;
    const rs = box.querySelector('select');
    const fillRate = () => { const r = rooms.find(x => x.id == rs?.value); if (r && (!editing || rs.value != res.room_id)) f.rate.value = r.price; else if (r && !f.rate.value) f.rate.value = r.price; };
    if (rs) { rs.onchange = fillRate; fillRate(); }
  });
  f.check_in.onchange = () => { if (f.check_out.value <= f.check_in.value) f.check_out.value = addDays(f.check_in.value, 1); loadRooms(); };
  f.check_out.onchange = loadRooms; loadRooms();
  if (!editing) $('#ng', m).onclick = () => guestForm(null, null, async gid => {
    const g = await api('/guests/' + gid); const s = f.guest_id;
    s.insertAdjacentHTML('afterbegin', `<option value="${g.id}">${esc(g.name)} ${esc(g.phone)}</option>`); s.value = g.id;
  });
  $('#s', m).onclick = guard(async () => {
    const d = formData(f);
    if (inhouse) d.check_in = res.check_in;
    if (editing) await api('/reservations/' + res.id, 'PUT', { ...d, check_in: res.check_in });
    else { d.checkin_now = !!f.checkin_now.checked; await api('/reservations', 'POST', d); }
    m.close(); toast(t('saved')); done && done();
  });
}

/* Check-in / Check-out */
VIEWS.frontdesk = async el => {
  let tab = 'arr';
  el.innerHTML = `<div class="toolbar"><div class="tabs" id="tabs" style="margin:0"></div><span class="grow"></span>
    <button class="btn gold" id="wi">${t('walk_in')}</button></div><div id="list"></div>`;
  const load = guard(async () => {
    $('#tabs').innerHTML = [['arr', 'arrivals'], ['in', 'in_house'], ['dep', 'departures']].map(([k, l]) => `<button data-k="${k}" class="${k === tab ? 'on' : ''}">${t(l)}</button>`).join('');
    $('#tabs').querySelectorAll('button').forEach(b => b.onclick = () => { tab = b.dataset.k; load(); });
    const td = todayStr();
    let rs = await api('/reservations?status=' + (tab === 'arr' ? 'confirmed' : 'checked_in'));
    if (tab === 'arr') rs = rs.filter(r => r.check_in <= td && r.check_out > td);
    if (tab === 'dep') rs = rs.filter(r => r.check_out <= td);
    $('#list').innerHTML = resTable(rs); bindResActions($('#list'), rs, load);
  });
  $('#wi').onclick = () => resForm({ walkin: true }, load); load();
};

/* Invoices */
VIEWS.invoices = async el => {
  el.innerHTML = `<div class="toolbar"><input id="q" placeholder="${t('search')}" style="max-width:260px">
    ${isSS() ? '' : `<select id="st" style="max-width:180px"><option value="">${t('all')}</option>${['unpaid', 'partial', 'paid'].map(s => `<option value="${s}">${t(s)}</option>`).join('')}</select>`}</div><div id="list"></div>`;
  const load = guard(async () => {
    const rows = await api(`/invoices?status=${$('#st')?.value || ''}&q=${encodeURIComponent($('#q').value)}`);
    $('#list').innerHTML = isSS() ? table([[t('invoice_no')], [t('date')], [t('guest')], [t('room')], [t('ms_total'), 'r'], [t('net_total'), 'r'], [t('difference'), 'r'], ['']],
      rows.map(r => `<tr><td>${r.number}</td><td>${r.created.slice(0, 10)}</td><td>${esc(r.guest_name)}</td><td>${esc(r.room_number)}</td><td class="r">${usd(r.ms_total)}</td><td class="r">${usd(r.total)}</td>
        <td class="r ${r.diff < 0 ? 'neg' : ''}">${usd(r.diff)}</td><td><button class="btn sm" data-id="${r.reservation_id}">${t('view_invoice')}</button></td></tr>`))
      : table([[t('invoice_no')], [t('date')], [t('guest')], [t('room')], [t('total'), 'r'], [t('paid'), 'r'], [t('balance'), 'r'], [t('status')], ['']],
      rows.map(r => `<tr><td>${r.number}</td><td>${r.created.slice(0, 10)}</td><td>${esc(r.guest_name)}</td><td>${esc(r.room_number)}</td><td class="r">${usd(r.total)}</td>
        <td class="r">${usd(r.paid)}</td><td class="r">${usd(r.balance)}</td><td>${badge(r.status)}</td><td><button class="btn sm" data-id="${r.reservation_id}">${t('view_invoice')}</button></td></tr>`));
    $('#list').querySelectorAll('button').forEach(b => b.onclick = () => openFolio(b.dataset.id, load));
  });
  $('#q').oninput = load; if ($('#st')) $('#st').onchange = load; load();
};

async function openFolioSS(resId) {
  const f = await api(`/reservations/${resId}/folio`), r = f.reservation;
  const m = modal(`${t('invoice')} ${f.invoice ? f.invoice.number : '—'} · ${t('sys_ss')}`, `<div class="invoice-print">
    <div class="grid2"><div><b>${t('guest')}:</b> ${esc(r.guest_name)}<br>${esc(r.guest_phone)}</div>
      <div><b>${t('room')}:</b> ${esc(r.room_number)} (${esc(r.room_type)})<br>${r.check_in} → ${r.check_out} · ${f.nights} ${t('nights')}</div></div>
    <div style="margin-top:12px">${table([[t('description')], [t('qty'), 'r'], [t('net_rate'), 'r'], [t('amount'), 'r']],
      [`<tr><td>${t('room_charges')}</td><td class="r">${f.nights}</td><td class="r">${usd(r.rate)} <small>MS ${usd(r.ms_rate)}</small></td><td class="r">${usd(f.roomTotal)}</td></tr>`]
        .concat(f.charges.map(c => `<tr><td>${esc(c.description)}</td><td class="r">${c.qty}</td><td class="r">${usd(c.amount)}</td><td class="r">${usd(c.qty * c.amount)}</td></tr>`)))}</div>
    <div class="sum" style="margin-top:12px">${f.discount ? `<div><span>${t('discount')}</span><span>-${usd(f.discount)}</span></div>` : ''}
      <div><span>${t('ms_total')}</span><span>${usd(f.msTotal)}</span></div>
      <div class="tot"><span>${t('net_total')}</span><span>${usd(f.total)}</span></div>
      <div class="${f.diff < 0 ? 'neg' : ''}"><span>${t('difference')}</span><b>${usd(f.diff)}</b></div>
      <div style="color:var(--mute);font-size:12px">${t('diff_hint')}</div></div></div>`, { wide: true, footer: `<button class="btn sec" id="c">${t('close')}</button>` });
  $('#c', m).onclick = m.close;
}

async function openFolio(resId, done) {
  if (isSS()) return openFolioSS(resId);
  let f = await api(`/reservations/${resId}/folio`);
  if (!f.invoice) f = await api(`/reservations/${resId}/invoice`, 'POST');
  let m;
  const draw = () => {
    const r = f.reservation, S_ = S.settings, closed = r.status === 'checked_out' || r.status === 'cancelled';
    const khr = Number(S_.khr_rate) || 0;
    const html = `<div class="invoice-print">
      <div class="row" style="justify-content:space-between;align-items:flex-start"><div><img src="logo.png" alt="" style="height:90px;background:#2b2b2b;border-radius:8px;padding:6px"><h2>${esc(S_.hotel_name)}</h2><div>${esc(S_.hotel_address)} ${esc(S_.hotel_phone)}</div></div>
        <div style="text-align:right"><h2>${t('invoice').toUpperCase()}</h2><div>${f.invoice.number}<br>${f.invoice.created.slice(0, 10)}<br>${badge(f.status)}</div></div></div><hr>
      <div class="grid2"><div><b>${t('guest')}:</b> ${esc(r.guest_name)}<br>${esc(r.guest_phone)}</div>
        <div><b>${t('room')}:</b> ${esc(r.room_number)} (${esc(r.room_type)})<br>${r.check_in} → ${r.check_out} · ${f.nights} ${t('nights')}</div></div>
      <div style="margin-top:12px">${table([[t('description')], [t('qty'), 'r'], [t('rate'), 'r'], [t('amount'), 'r'], ['<span class="noprint"></span>']],
        [`<tr><td>${t('room_charges')}</td><td class="r">${f.nights}</td><td class="r">${usd(r.rate)}</td><td class="r">${usd(f.roomTotal)}</td><td></td></tr>`]
          .concat(f.charges.map(c => `<tr><td>${esc(c.description)}</td><td class="r">${c.qty}</td><td class="r">${usd(c.amount)}</td><td class="r">${usd(c.qty * c.amount)}</td>
          <td class="noprint">${!closed ? `<button class="btn sm bad" data-dc="${c.id}">×</button>` : ''}</td></tr>`)))}</div>
      <div class="sum" style="margin-top:12px"><div><span>${t('subtotal')}</span><span>${usd(f.roomTotal + f.chargeTotal)}</span></div>
        ${f.discount ? `<div><span>${t('discount')}</span><span>-${usd(f.discount)}</span></div>` : ''}
        <div class="tot"><span>${t('total')}</span><span>${usd(f.total)}</span></div>
        ${khr ? `<div style="color:var(--mute);font-size:12px"><span></span><span>≈ ${Math.round(f.total * khr).toLocaleString()} ៛</span></div>` : ''}
        <div><span>${t('paid')}</span><span>${usd(f.paid)}</span></div><div class="tot"><span>${t('balance')}</span><span>${usd(f.balance)}</span></div></div>
      ${f.payments.length ? `<h4>${t('payments')}</h4>${table([[t('date')], [t('method')], [t('reference')], [t('cashier')], [t('amount'), 'r']],
        f.payments.map(p => `<tr><td>${p.created}</td><td>${t(p.method.toLowerCase())}</td><td>${esc(p.reference)}</td><td>${esc(p.username)}</td><td class="r">${usd(p.amount)}</td></tr>`))}` : ''}
      <p style="text-align:center;color:var(--mute)">${t('thanks')}</p></div>
      <div class="row noprint" style="margin-top:10px">
        ${!closed ? `<form id="cf" class="row grow"><input name="description" placeholder="${t('description')}" required style="flex:3"><input name="qty" type="number" value="1" step="0.5" style="flex:1" title="${t('qty')}">
          <input name="amount" type="number" step="0.01" placeholder="${t('amount')}" required style="flex:1"><button class="btn sec">${t('add_charge')}</button></form>` : ''}
        ${can('admin', 'manager') && !closed ? `<form id="df" class="row"><input name="discount" type="number" step="0.01" min="0" value="${f.discount}" style="width:100px" title="${t('discount')}"><button class="btn sec">${t('discount')}</button></form>` : ''}</div>`;
    const foot = `<button class="btn sec" id="pr">${t('print')}</button>${f.balance > 0.004 && r.status !== 'cancelled' ? `<button class="btn ok" id="pay">${t('pay')}</button>` : ''}
      ${r.status === 'checked_in' && can('admin', 'manager', 'receptionist') ? `<button class="btn warn" id="co">${t('do_checkout')}</button>` : ''}`;
    if (m) m.close();
    m = modal(`${t('invoice')} ${f.invoice.number}`, html, { wide: true, footer: foot });
    const rebind = guard(async p => { f = p; draw(); });
    $('#pr', m).onclick = () => window.print();
    $('#pay', m)?.addEventListener('click', () => payDialog(f, async nf => { f = nf; draw(); done && done(); }));
    $('#co', m)?.addEventListener('click', guard(async () => {
      m.close(); await checkout(resId, () => { done && done(); }); }));
    $('#cf', m)?.addEventListener('submit', guard(async e => { e.preventDefault(); await rebind(await api(`/reservations/${resId}/charges`, 'POST', formData(e.target))); }));
    $('#df', m)?.addEventListener('submit', guard(async e => { e.preventDefault(); await api('/invoices/' + f.invoice.id, 'PUT', formData(e.target)); await rebind(await api(`/reservations/${resId}/folio`)); }));
    m.querySelectorAll('[data-dc]').forEach(b => b.onclick = guard(async () => rebind(await api('/charges/' + b.dataset.dc, 'DELETE'))));
  };
  draw();
}

function payDialog(f, onPaid) {
  const m = modal(t('pay') + ' – ' + f.invoice.number, `<form id="f">
    <div class="field"><label>${t('balance')}</label><b style="font-size:20px">${usd(f.balance)}</b></div>
    <div class="field"><label>${t('method')}</label><div class="paybtns" id="mt">
      ${['CASH', 'KHQR', 'VISA'].map((x, i) => `<label><input type="radio" name="method" value="${x}" style="width:auto" ${i === 0 ? 'checked' : ''}> ${t(x.toLowerCase())}</label>`).join('')}</div></div>
    ${F('amount', t('amount'), f.balance.toFixed(2), 'number', 'step="0.01" min="0.01" required')}
    <div id="refbox"></div><div id="qrbox"></div></form>`, { footer: `<button class="btn ok" id="s">${t('confirm_received')}</button>` });
  const form = $('#f', m);
  const upd = guard(async () => {
    const meth = form.method.value, rb = $('#refbox', m), qb = $('#qrbox', m);
    rb.innerHTML = meth === 'CASH' ? '' : F('reference', t('reference') + ' – ' + t(meth === 'VISA' ? 'ref_visa' : 'ref_khqr'), '', 'text', meth === 'VISA' ? 'required' : '');
    qb.innerHTML = '';
    if (meth === 'KHQR') {
      const amt = Number(form.amount.value);
      if (!(amt > 0)) return;
      const { payload } = await api(`/invoices/${f.invoice.id}/khqr?amount=${amt}`);
      qb.innerHTML = `<div class="qrbox"><div id="qr"></div><div style="margin-top:8px;color:var(--mute)">${t('scan_qr')}<br><b>${usd(amt)}</b></div></div>`;
      if (window.QRCode) new QRCode($('#qr', m), { text: payload, width: 220, height: 220, correctLevel: QRCode.CorrectLevel.M });
      else $('#qr', m).innerHTML = `<small>${t('qr_unavailable')}</small><br><code style="word-break:break-all;font-size:11px">${esc(payload)}</code>`;
    }
  });
  form.querySelectorAll('[name=method]').forEach(r => r.onchange = upd);
  form.amount.onchange = () => { if (form.method.value === 'KHQR') upd(); };
  $('#s', m).onclick = guard(async () => {
    if (!form.reportValidity()) return;
    const nf = await api(`/invoices/${f.invoice.id}/payments`, 'POST', formData(form));
    m.close(); toast(t('saved')); onPaid(nf);
  });
}

/* Financial report */
VIEWS.netreport = async el => {
  const td = todayStr();
  el.innerHTML = `<div class="toolbar"><div><label>${t('from')}</label><input type="date" id="from" value="${td.slice(0, 8)}01"></div>
    <div><label>${t('to')}</label><input type="date" id="to" value="${td}"></div><button class="btn" id="run" style="align-self:flex-end">${t('run')}</button>
    <button class="btn sec" id="csv" style="align-self:flex-end">${t('export_csv')}</button></div><div id="out"></div>`;
  let data;
  const run = guard(async () => {
    data = await api(`/reports/net?from=${$('#from').value}&to=${$('#to').value}`);
    const T = data.totals, card = (n, l, k = '') => `<div class="stat ${k}"><div class="n">${n}</div><div class="l">${t(l)}</div></div>`;
    $('#out').innerHTML = `<div class="cards">${card(T.stays, 'stays')}${card(usd(T.ms_total), 'ms_total', 'k-gold')}${card(usd(T.net_total), 'net_total', 'k-info')}${card(usd(T.diff), 'difference', T.diff < 0 ? 'k-bad' : 'k-ok')}${card(T.below_net, 'below_net', T.below_net ? 'k-bad' : '')}</div>
      <p style="color:var(--mute);margin:0 0 12px">${t('diff_hint')}</p>
      ${table([[t('guest')], [t('room')], [t('check_in')], [t('check_out')], [t('nights'), 'r'], [t('ms_rate'), 'r'], [t('net_rate'), 'r'], [t('ms_total'), 'r'], [t('net_total'), 'r'], [t('difference'), 'r']],
        data.rows.map(r => `<tr><td>${esc(r.guest_name)}</td><td>${esc(r.room_number)} <small>${esc(r.room_type)}</small></td><td>${r.check_in}</td><td>${r.check_out}</td><td class="r">${r.nights}</td>
          <td class="r">${usd(r.ms_rate)}</td><td class="r">${usd(r.net_rate)}</td><td class="r">${usd(r.ms_total)}</td><td class="r">${usd(r.net_total)}</td><td class="r ${r.diff < 0 ? 'neg' : ''}">${usd(r.diff)}</td></tr>`))}`;
  });
  $('#run').onclick = run;
  $('#csv').onclick = () => {
    if (!data) return;
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Guest', 'Room', 'Check-in', 'Check-out', 'Nights', 'MS rate', 'Net rate', 'MS total', 'Net total', 'Difference']].concat(data.rows.map(r => [r.guest_name, r.room_number, r.check_in, r.check_out, r.nights, r.ms_rate, r.net_rate, r.ms_total, r.net_total, r.diff]));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `net_report_${data.from}_${data.to}.csv`; a.click();
  };
  run();
};
VIEWS.reports = async el => {
  if (isSS()) return VIEWS.netreport(el);
  const td = todayStr();
  el.innerHTML = `<div class="toolbar"><div><label>${t('from')}</label><input type="date" id="from" value="${td.slice(0, 8)}01"></div>
    <div><label>${t('to')}</label><input type="date" id="to" value="${td}"></div><button class="btn" id="run" style="align-self:flex-end">${t('run')}</button>
    <button class="btn sec" id="csv" style="align-self:flex-end">${t('export_csv')}</button></div><div id="out"></div>`;
  let data;
  const run = guard(async () => {
    data = await api(`/reports/financial?from=${$('#from').value}&to=${$('#to').value}`);
    const meths = ['CASH', 'KHQR', 'VISA'], max = Math.max(1, ...Object.values(data.byDay));
    $('#out').innerHTML = `<div class="cards"><div class="stat"><div class="n">${usd(data.total)}</div><div class="l">${t('total_revenue')}</div></div>
      ${meths.map(x => `<div class="stat"><div class="n">${usd(data.byMethod[x])}</div><div class="l">${t(x.toLowerCase())}</div></div>`).join('')}
      <div class="stat"><div class="n">${data.stays}</div><div class="l">${t('stays')}</div></div>
      <div class="stat"><div class="n">${usd(data.outstanding)}</div><div class="l">${t('outstanding')}</div></div></div>
      <div class="card"><b>${t('by_day')}</b><div style="margin-top:10px">${Object.entries(data.byDay).sort().map(([d, v]) => `<div class="row"><span style="width:90px">${d}</span><div class="bar grow" style="margin:0"><i style="width:${v / max * 100}%"></i></div><b style="width:90px;text-align:right">${usd(v)}</b></div>`).join('') || `<div class="empty">${t('no_data')}</div>`}</div></div>
      ${table([['#'], [t('date')], [t('invoice')], [t('guest')], [t('room')], [t('method')], [t('reference')], [t('cashier')], [t('amount'), 'r']],
        data.payments.map(p => `<tr><td>${p.id}</td><td>${p.created}</td><td>INV-${String(p.invoice_id).padStart(5, '0')}</td><td>${esc(p.guest_name)}</td><td>${esc(p.room_number)}</td><td>${t(p.method.toLowerCase())}</td><td>${esc(p.reference)}</td><td>${esc(p.username)}</td><td class="r">${usd(p.amount)}</td></tr>`))}`;
  });
  $('#run').onclick = run;
  $('#csv').onclick = () => {
    if (!data) return;
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['ID', 'Date', 'Invoice', 'Guest', 'Room', 'Method', 'Reference', 'Cashier', 'Amount']].concat(data.payments.map(p => [p.id, p.created, 'INV-' + String(p.invoice_id).padStart(5, '0'), p.guest_name, p.room_number, p.method, p.reference, p.username, p.amount.toFixed(2)]));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `report_${data.from}_${data.to}.csv`; a.click();
  };
  run();
};

/* Users */
VIEWS.users = async el => {
  const roles = ['admin', 'manager', 'receptionist', 'accountant', 'ss_viewer'];
  const us = await api('/users');
  el.innerHTML = `<div class="toolbar"><button class="btn" id="add">${ico('plus')} ${t('new_user')}</button></div>` +
    table([[t('username')], [t('full_name')], [t('role')], [t('status')], ['']], us.map(u => `<tr><td>${esc(u.username)}</td><td>${esc(u.full_name)}</td><td>${t(u.role)}</td>
      <td><span class="badge ${u.active ? 'b-available' : 'b-cancelled'}">${t(u.active ? 'active_yes' : 'active_no')}</span></td><td><button class="btn sm sec" data-id="${u.id}">${t('edit')}</button></td></tr>`));
  const form = u => {
    const m = modal(u ? t('edit') : t('new_user'), `<form id="f">${u ? '' : F('username', t('username'), '', 'text', 'required')}${F('full_name', t('full_name'), u?.full_name, 'text', 'required')}
      ${sel('role', t('role'), roles.map(r => [r, t(r)]), u?.role || 'receptionist')}${F('password', u ? t('new_password') : t('password'), '', 'password', u ? 'minlength=6' : 'required minlength=6')}
      ${u ? `<label style="display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" name="active" style="width:auto" ${u.active ? 'checked' : ''}> ${t('active')}</label>` : ''}</form>`,
      { footer: `<button class="btn" id="s">${t('save')}</button>` });
    $('#s', m).onclick = guard(async () => {
      const fm = $('#f', m); if (!fm.reportValidity()) return;
      const d = formData(fm); if (u) d.active = fm.active.checked;
      await api('/users' + (u ? '/' + u.id : ''), u ? 'PUT' : 'POST', d); m.close(); toast(t('saved')); render();
    });
  };
  $('#add').onclick = () => form(null);
  el.querySelectorAll('button[data-id]').forEach(b => b.onclick = () => form(us.find(x => x.id == b.dataset.id)));
};

/* Settings */
VIEWS.settings = async el => {
  const s = await api('/settings');
  const keys = [['hotel_name', 'hotel_name'], ['hotel_phone', 'hotel_phone'], ['hotel_address', 'hotel_address'], ['khr_rate', 'khr_rate'],
    ['bakong_account', 'bakong_account'], ['merchant_name', 'merchant_name'], ['merchant_city', 'merchant_city']];
  el.innerHTML = `<form class="card" id="f" style="max-width:640px"><div class="grid2">${keys.map(([k, l]) => F(k, t(l), s[k])).join('')}</div><button class="btn">${t('save')}</button></form>`;
  $('#f').onsubmit = guard(async e => { e.preventDefault(); await api('/settings', 'PUT', formData(e.target)); toast(t('saved')); });
};

/* ---------- boot ---------- */
(async () => {
  try { S.user = await api('/me'); } catch { S.user = null; }
  render();
})();
