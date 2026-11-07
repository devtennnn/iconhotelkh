/* ICON Hotel System – front end (vanilla JS) */
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = n => '$' + Number(n || 0).toFixed(2);
const todayStr = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const addDays = (s, n) => { const d = new Date(s); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const badge = s => `<span class="badge b-${esc(s)}">${esc(t(s))}</span>`;

const S = { user: null, view: 'dashboard', settings: {} };
const NAV = [
  ['dashboard', '🏠', ['admin', 'manager', 'receptionist', 'accountant']],
  ['frontdesk', '🛎️', ['admin', 'manager', 'receptionist']],
  ['reservations', '📅', ['admin', 'manager', 'receptionist']],
  ['rooms', '🛏️', ['admin', 'manager', 'receptionist', 'accountant']],
  ['guests', '👥', ['admin', 'manager', 'receptionist']],
  ['invoices', '🧾', ['admin', 'manager', 'receptionist', 'accountant']],
  ['reports', '📊', ['admin', 'manager', 'accountant']],
  ['users', '🔑', ['admin']],
  ['settings', '⚙️', ['admin']],
];
const can = (...roles) => roles.includes(S.user.role);

async function api(path, method = 'GET', body) {
  const r = await fetch('/api' + path, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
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
  const close = () => ov.remove();
  $('.x', ov).onclick = close;
  $('#modal-root').appendChild(ov);
  ov.close = close;
  return ov;
}
const F = (name, label, val = '', type = 'text', extra = '') =>
  `<div class="field"><label>${esc(label)}</label><input name="${name}" type="${type}" value="${esc(val)}" ${extra}></div>`;
const sel = (name, label, opts, val, extra = '') =>
  `<div class="field"><label>${esc(label)}</label><select name="${name}" ${extra}>${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>`;
const formData = el => Object.fromEntries(new FormData(el).entries());
const table = (heads, rows) => `<div class="tablewrap"><table><thead><tr>${heads.map(h => `<th class="${h[1] || ''}">${h[0]}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.join('') : `<tr><td colspan="${heads.length}" class="empty">${t('no_data')}</td></tr>`}</tbody></table></div>`;
const confirmBox = (msg) => confirm(msg);

/* ---------- shell ---------- */
async function render() {
  const app = $('#app');
  document.documentElement.lang = LANG === 'km' ? 'km' : 'en';
  if (!S.user) return renderLogin(app);
  const items = NAV.filter(n => n[2].includes(S.user.role));
  if (!items.find(n => n[0] === S.view)) S.view = 'dashboard';
  app.innerHTML = `<div class="layout"><aside class="side" id="side">
      <div class="brand"><img src="logo.png" alt="ICON Hotel"></div>
      <nav class="nav">${items.map(n => `<a data-v="${n[0]}" class="${n[0] === S.view ? 'on' : ''}">${n[1]} ${t(n[0])}</a>`).join('')}</nav>
      <div class="me"><b>${esc(S.user.full_name)}</b><small>${t(S.user.role)}</small>
        <div class="row" style="margin-top:8px"><button class="btn sm sec" id="pw">🔒</button><button class="btn sm sec" id="out">${t('logout')}</button></div></div>
    </aside>
    <div class="main"><div class="top"><div class="row"><button class="btn sec sm menu-btn" id="menu">☰</button><h1>${t(S.view)}</h1></div>
      <div class="row"><span class="lang">${langBtns()}</span></div></div>
      <div class="content" id="content"></div></div></div>`;
  app.querySelectorAll('.nav a').forEach(a => a.onclick = () => { S.view = a.dataset.v; render(); });
  $('#menu').onclick = () => $('#side').classList.toggle('open');
  $('#out').onclick = async () => { await api('/logout', 'POST'); S.user = null; render(); };
  $('#pw').onclick = changePassword;
  bindLang();
  S.settings = await api('/settings').catch(() => ({}));
  await guard(VIEWS[S.view])($('#content'));
}
const langBtns = () => `<button data-l="en" class="${LANG === 'en' ? 'on' : ''}">EN</button> <button data-l="km" class="${LANG === 'km' ? 'on' : ''}">ខ្មែរ</button>`;
function bindLang(root = document) {
  root.querySelectorAll('.lang button').forEach(b => b.onclick = () => { LANG = b.dataset.l; localStorage.setItem('lang', LANG); render(); });
}
function renderLogin(app) {
  app.innerHTML = `<div class="login"><form class="card" id="lf"><div style="text-align:center"><img src="logo.png" alt="ICON Hotel" style="width:150px;background:#2b2b2b;border-radius:12px;padding:12px"></div>
    <p style="color:var(--mute);margin-top:0">${t('app_sub')}</p>
    <div class="err-t" id="le"></div>${F('username', t('username'), '', 'text', 'autofocus required autocomplete="username"')}
    ${F('password', t('password'), '', 'password', 'required autocomplete="current-password"')}
    <button class="btn" style="width:100%">${t('login')}</button>
    <div class="lang" style="text-align:center;margin-top:14px">${langBtns()}</div></form></div>`;
  bindLang(app);
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    try { S.user = await api('/login', 'POST', formData(e.target)); S.view = 'dashboard'; render(); }
    catch (er) { $('#le').textContent = er.message; }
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
  const card = (n, l) => `<div class="stat"><div class="n">${n}</div><div class="l">${t(l)}</div></div>`;
  el.innerHTML = `<div class="cards">${card(d.totalRooms, 'rooms_total')}${card(r.available || 0, 'available')}${card(r.occupied || 0, 'occupied')}
    ${card(r.cleaning || 0, 'cleaning')}${card(r.maintenance || 0, 'maintenance')}</div>
    <div class="cards">${card(d.arrivals, 'arrivals')}${card(d.departures, 'departures')}${card(d.inHouse, 'in_house')}
    ${card(usd(d.revenueToday), 'revenue_today')}${card(usd(d.revenueMonth), 'revenue_month')}${card(usd(d.unpaid), 'unpaid_total')}</div>
    <div class="card"><b>${t('occupied')}: ${occ}%</b><div class="bar"><i style="width:${occ}%"></i></div></div>`;
};

/* Rooms */
VIEWS.rooms = async el => {
  const [rooms, types] = await Promise.all([api('/rooms'), api('/room-types')]);
  const mg = can('admin', 'manager');
  el.innerHTML = `<div class="row" style="margin-bottom:14px">${mg ? `<button class="btn" id="ar">+ ${t('add_room')}</button><button class="btn sec" id="rt">${t('room_types')}</button>` : ''}
    <span class="grow"></span>${['available', 'occupied', 'cleaning', 'maintenance'].map(s => badge(s)).join(' ')}</div>
    <div class="rooms-board">${[...new Set(rooms.map(r=>r.floor))].sort((x,y)=>x-y).map(f=>`<div class="floor"><span class="fl">${t('floor')} ${f}</span>${rooms.filter(r=>r.floor==f).map(r=>`<div class="rt ${tcls(r.type_name)} s-${r.status}" data-id="${r.id}" title="${esc(r.type_name)} · ${usd(r.price)} · ${t(r.status)}">${esc(r.number)}</div>`).join('')}</div>`).join('')}${types.map(x=>`<span class="rt ${tcls(x.name)} lg">${esc(x.name)} ${usd(x.price)}</span>`).join(' ')}</div>`;
  const stat = ['available', 'occupied', 'cleaning', 'maintenance'].map(s => [s, t(s)]);
  el.querySelectorAll('.rt[data-id]').forEach(c => c.onclick = () => {
    const r = rooms.find(x => x.id == c.dataset.id);
    const body = mg ? `<form id="f">${F('number', t('number'), r.number, 'text', 'required')}${F('floor', t('floor'), r.floor, 'number')}
        ${sel('type_id', t('room_type'), types.map(x => [x.id, `${x.name} (${usd(x.price)})`]), r.type_id)}${sel('status', t('status'), stat, r.status)}</form>`
      : `<form id="f"><h3>${esc(r.number)} – ${esc(r.type_name)}</h3>${sel('status', t('set_status'), stat, r.status)}</form>`;
    const m = modal(`${t('room')} ${esc(r.number)}`, body, { footer: `${mg ? `<button class="btn bad" type="button" id="d">${t('delete')}</button>` : ''}<button class="btn" id="s">${t('save')}</button>` });
    $('#s', m).onclick = guard(async () => { await api('/rooms/' + r.id, 'PUT', formData($('#f', m))); m.close(); render(); });
    if (mg) $('#d', m).onclick = guard(async () => { if (confirmBox(t('delete') + '?')) { await api('/rooms/' + r.id, 'DELETE'); m.close(); render(); } });
  });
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
    <input name="price" type="number" step="0.01" value="${x.price}" placeholder="${t('price')}" required style="flex:1"><input name="capacity" type="number" value="${x.capacity}" style="flex:1" title="${t('capacity')}">
    <button class="btn sm">${t('save')}</button></form>`;
  const m = modal(t('room_types'), types.map(row).join('') + `<hr>${row({ name: '', price: '', capacity: 2 })}`);
  m.querySelectorAll('form').forEach(f => f.onsubmit = guard(async e => {
    e.preventDefault(); const id = f.dataset.id;
    await api('/room-types' + (id ? '/' + id : ''), id ? 'PUT' : 'POST', formData(f)); toast(t('saved')); m.close(); render();
  }));
}

/* Guests */
VIEWS.guests = async el => {
  el.innerHTML = `<div class="row" style="margin-bottom:14px"><input id="q" placeholder="${t('search')}" style="max-width:300px"><button class="btn" id="add">+ ${t('add_guest')}</button></div><div id="list"></div>`;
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
  el.innerHTML = `<div class="row" style="margin-bottom:14px"><input id="q" placeholder="${t('search')}" style="max-width:260px">
    <select id="st" style="max-width:180px"><option value="">${t('all')}</option>${['confirmed', 'checked_in', 'checked_out', 'cancelled'].map(s => `<option value="${s}">${t(s)}</option>`).join('')}</select>
    <span class="grow"></span><button class="btn gold" id="wi">${t('walk_in')}</button><button class="btn" id="nr">+ ${t('new_reservation')}</button></div><div id="list"></div>`;
  const load = guard(async () => {
    const rs = await api(`/reservations?status=${$('#st').value}&q=${encodeURIComponent($('#q').value)}`);
    $('#list').innerHTML = resTable(rs);
    bindResActions($('#list'), rs, load);
  });
  $('#q').oninput = load; $('#st').onchange = load;
  $('#nr').onclick = () => resForm({}, load); $('#wi').onclick = () => resForm({ walkin: true }, load);
  load();
};
function resTable(rs) {
  return table([[t('guest')], [t('room')], [t('check_in')], [t('check_out')], [t('rate'), 'r'], [t('status')], ['']],
    rs.map(r => `<tr><td>${esc(r.guest_name)}</td><td>${esc(r.room_number)} <small>${esc(r.room_type)}</small></td><td>${r.check_in}</td><td>${r.check_out}</td>
      <td class="r">${usd(r.rate)}</td><td>${badge(r.status)}</td><td>${resButtons(r)}</td></tr>`));
}
function resButtons(r) {
  const b = (a, l, c = 'sec') => `<button class="btn sm ${c}" data-a="${a}" data-id="${r.id}">${l}</button>`;
  let h = '';
  if (r.status === 'confirmed') h += b('in', t('do_checkin'), 'ok') + ' ' + b('edit', t('edit')) + ' ' + b('cancel', t('cancel_res'), 'bad');
  if (r.status === 'checked_in') h += b('inv', '🧾 ' + t('invoice')) + ' ' + b('out', t('do_checkout'), 'warn') + ' ' + b('edit', t('edit_stay'));
  if (r.status === 'checked_out' && r.invoice_id) h += b('inv', '🧾 ' + t('invoice'));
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
  el.innerHTML = `<div class="row" style="margin-bottom:14px"><div class="tabs" id="tabs" style="margin:0"></div><span class="grow"></span>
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
  el.innerHTML = `<div class="row" style="margin-bottom:14px"><input id="q" placeholder="${t('search')}" style="max-width:260px">
    <select id="st" style="max-width:180px"><option value="">${t('all')}</option>${['unpaid', 'partial', 'paid'].map(s => `<option value="${s}">${t(s)}</option>`).join('')}</select></div><div id="list"></div>`;
  const load = guard(async () => {
    const rows = await api(`/invoices?status=${$('#st').value}&q=${encodeURIComponent($('#q').value)}`);
    $('#list').innerHTML = table([[t('invoice_no')], [t('date')], [t('guest')], [t('room')], [t('total'), 'r'], [t('paid'), 'r'], [t('balance'), 'r'], [t('status')], ['']],
      rows.map(r => `<tr><td>${r.number}</td><td>${r.created.slice(0, 10)}</td><td>${esc(r.guest_name)}</td><td>${esc(r.room_number)}</td><td class="r">${usd(r.total)}</td>
        <td class="r">${usd(r.paid)}</td><td class="r">${usd(r.balance)}</td><td>${badge(r.status)}</td><td><button class="btn sm" data-id="${r.reservation_id}">${t('view_invoice')}</button></td></tr>`));
    $('#list').querySelectorAll('button').forEach(b => b.onclick = () => openFolio(b.dataset.id, load));
  });
  $('#q').oninput = load; $('#st').onchange = load; load();
};

async function openFolio(resId, done) {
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
    const foot = `<button class="btn sec" id="pr">🖨 ${t('print')}</button>${f.balance > 0.004 && r.status !== 'cancelled' ? `<button class="btn ok" id="pay">💵 ${t('pay')}</button>` : ''}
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
      ${['CASH', 'KHQR', 'VISA'].map((x, i) => `<label style="display:flex;gap:6px;align-items:center;color:var(--ink);font-size:14px"><input type="radio" name="method" value="${x}" style="width:auto" ${i === 0 ? 'checked' : ''}> ${t(x.toLowerCase())}</label>`).join('')}</div></div>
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
VIEWS.reports = async el => {
  const td = todayStr();
  el.innerHTML = `<div class="row" style="margin-bottom:14px"><div><label>${t('from')}</label><input type="date" id="from" value="${td.slice(0, 8)}01"></div>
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
  const roles = ['admin', 'manager', 'receptionist', 'accountant'];
  const us = await api('/users');
  el.innerHTML = `<div class="row" style="margin-bottom:14px"><button class="btn" id="add">+ ${t('new_user')}</button></div>` +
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
