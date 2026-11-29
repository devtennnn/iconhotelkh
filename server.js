const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { db, tx, isUnique, ready, hashPassword, checkPassword, settings } = require('./db');

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(__dirname, 'public');
const ROLES = ['admin', 'manager', 'receptionist', 'accountant', 'ss_viewer'];
const SSV = ['ss_viewer']; // Second-System-only user: always served the read-only SS view, never MS
const FRONT = ['admin', 'manager', 'receptionist'];
const FIN = ['admin', 'manager', 'accountant'];
const MGMT = ['admin', 'manager'];
const ADMIN = ['admin'];
const ANY = ROLES;

class HttpError extends Error { constructor(status, msg, code) { super(msg); this.status = status; this.code = code; } }
const bad = (m) => new HttpError(400, m);
const TZ = process.env.HOTEL_TZ || 'Asia/Phnom_Penh';
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const nightsBetween = (a, b) => Math.max(1, Math.round((new Date(b) - new Date(a)) / 864e5));
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(new Date(s));
const money = n => Math.round(n * 100) / 100;
const need = (o, ...keys) => keys.forEach(k => { if (o[k] === undefined || o[k] === null || o[k] === '') throw bad(`Missing field: ${k}`); });
const num = (v, name) => { const n = Number(v); if (!isFinite(n)) throw bad(`Invalid number: ${name}`); return n; };

// ---------- Second System (SS): net-rate view ----------
// SS is a read-only comparison view over the same data as the Main System (MS). The net (base) rate of a stay is the
// rate snapshot taken at booking from the room type's net_price; older rows fall back to the type's current net_price,
// then to the MS rate (no difference). Real payments are only ever recorded in MS.
const netRate = r => r.net_rate ?? r.type_net_price ?? r.rate;
const scrub = r => { if (r) { delete r.net_rate; delete r.net_price; delete r.type_net_price; } return r; };
const netP = v => (v === undefined || v === null || v === '') ? null : num(v, 'net_price');

// ---------- billing ----------
async function folio(resId, ss = false) {
  const r = await db.prepare(`SELECT r.*, g.name guest_name, g.phone guest_phone, rm.number room_number, rt.name room_type, rt.net_price type_net_price
    FROM reservations r JOIN guests g ON g.id=r.guest_id JOIN rooms rm ON rm.id=r.room_id
    JOIN room_types rt ON rt.id=rm.type_id WHERE r.id=?`).get(resId);
  if (!r) throw new HttpError(404, 'Reservation not found');
  const inv = await db.prepare('SELECT * FROM invoices WHERE reservation_id=?').get(resId);
  const charges = await db.prepare('SELECT * FROM charges WHERE reservation_id=? ORDER BY id').all(resId);
  const nights = nightsBetween(r.check_in, r.check_out);
  const msRoomTotal = money(nights * r.rate);
  const netR = netRate(r);
  const roomTotal = ss ? money(nights * netR) : msRoomTotal;
  const chargeTotal = money(charges.reduce((s, c) => s + c.qty * c.amount, 0));
  const discount = inv ? inv.discount : 0;
  const subtotal = money(Math.max(0, roomTotal + chargeTotal - discount));
  const total = subtotal;
  const msTotal = money(Math.max(0, msRoomTotal + chargeTotal - discount));
  const payments = inv ? await db.prepare(`SELECT p.*, u.username FROM payments p LEFT JOIN users u ON u.id=p.user_id
    WHERE invoice_id=? ORDER BY p.id`).all(inv.id) : [];
  const paid = money(payments.reduce((s, p) => s + p.amount, 0));
  const balance = money(msTotal - paid); // payments are real money: always settled against the MS total
  const out = {
    reservation: r, invoice: inv ? { ...inv, number: 'INV-' + String(inv.id).padStart(5, '0') } : null,
    nights, roomTotal, charges, chargeTotal, discount, subtotal, total: ss ? total : msTotal, payments, paid, balance,
    status: !inv ? 'none' : balance <= 0.004 ? 'paid' : paid > 0 ? 'partial' : 'unpaid',
  };
  if (ss) Object.assign(out, { ss: true, msRoomTotal, msTotal, diff: money(msTotal - total), reservation: { ...r, rate: netR, ms_rate: r.rate } });
  scrub(out.reservation); delete out.reservation.type_net_price;
  return out;
}
const ensureInvoice = async resId => {
  await db.prepare('INSERT INTO invoices(reservation_id) VALUES(?) ON CONFLICT (reservation_id) DO NOTHING').run(resId);
};
const allFolios = async () => { const out = []; for (const i of await db.prepare('SELECT reservation_id r FROM invoices').all()) out.push(await folio(i.r)); return out; };
async function netReport(from, to) {
  const rows = (await db.prepare(`SELECT r.id,r.check_in,r.check_out,r.status,r.rate,r.net_rate, rt.net_price type_net_price, rt.name room_type,
      g.name guest_name, rm.number room_number FROM reservations r JOIN guests g ON g.id=r.guest_id JOIN rooms rm ON rm.id=r.room_id
      JOIN room_types rt ON rt.id=rm.type_id WHERE r.status IN ('checked_in','checked_out') AND r.check_in<=? AND r.check_out>=?
      ORDER BY r.check_in DESC, r.id DESC`).all(to, from)).map(r => {
    const n = nightsBetween(r.check_in, r.check_out), nr = netRate(r);
    return { id: r.id, guest_name: r.guest_name, room_number: r.room_number, room_type: r.room_type, check_in: r.check_in, check_out: r.check_out,
      status: r.status, nights: n, ms_rate: r.rate, net_rate: nr, ms_total: money(n * r.rate), net_total: money(n * nr), diff: money(n * (r.rate - nr)) };
  });
  const sum = k => money(rows.reduce((s, r) => s + r[k], 0));
  return { from, to, rows, totals: { stays: rows.length, ms_total: sum('ms_total'), net_total: sum('net_total'), diff: sum('diff'),
    below_net: rows.filter(r => r.diff < 0).length } };
}

// ---------- KHQR (EMV QR payload, Bakong) ----------
const tlv = (id, v) => id + String(v.length).padStart(2, '0') + v;
function crc16(s) {
  let crc = 0xFFFF;
  for (const ch of Buffer.from(s)) { crc ^= ch << 8; for (let i = 0; i < 8; i++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF; }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}
async function khqr(amount, bill) {
  const s = await settings();
  if (!s.bakong_account) throw bad('Bakong account is not configured (Settings)');
  const p = tlv('00', '01') + tlv('01', '12') + tlv('29', tlv('00', s.bakong_account)) +
    tlv('52', '5999') + tlv('53', '840') + tlv('54', amount.toFixed(2)) + tlv('58', 'KH') +
    tlv('59', s.merchant_name.slice(0, 25)) + tlv('60', s.merchant_city.slice(0, 15)) +
    tlv('62', tlv('01', String(bill).slice(0, 25))) + '6304';
  return p + crc16(p);
}

// ---------- routes ----------
const routes = [];
const R = (method, p, roles, fn) =>
  routes.push({ method, roles, fn, re: new RegExp('^' + p.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$') });

function getToken(req) { return /(?:^|;\s*)sid=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1]; }

R('POST', '/api/login', null, async ({ body, req }, res) => {
  need(body, 'username', 'password');
  const u = await db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(String(body.username).trim());
  if (!u || !checkPassword(String(body.password), u.pass)) throw new HttpError(401, 'Invalid username or password');
  const token = crypto.randomBytes(32).toString('hex');
  await db.prepare("DELETE FROM sessions WHERE created_at < now() - interval '1 day'").run(); // purge expired sessions
  await db.prepare('INSERT INTO sessions(token,user_id) VALUES(?,?)').run(token, u.id);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${12 * 3600}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`);
  return { id: u.id, username: u.username, full_name: u.full_name, role: u.role };
});
R('POST', '/api/logout', null, async ({ req }, res) => {
  const t = getToken(req); if (t) await db.prepare('DELETE FROM sessions WHERE token=?').run(t);
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; Max-Age=0'); return { ok: true };
});
R('GET', '/api/me', ANY, async ({ user }) => user);
R('POST', '/api/me/password', ANY, async ({ body, user }) => {
  need(body, 'old', 'new');
  if (String(body.new).length < 6) throw bad('Password must be at least 6 characters');
  const u = await db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
  if (!checkPassword(String(body.old), u.pass)) throw bad('Current password is incorrect');
  await db.prepare('UPDATE users SET pass=? WHERE id=?').run(hashPassword(String(body.new)), user.id); return { ok: true };
});

// settings
R('GET', '/api/settings', ANY, async ({ user }) => {
  const st = await settings();
  if (!SSV.includes(user.role)) return st;
  return Object.fromEntries(['hotel_name', 'hotel_address', 'hotel_phone', 'khr_rate'].map(k => [k, st[k]])); // no payment/merchant config
});
R('PUT', '/api/settings', ADMIN, async ({ body }) => {
  const up = await db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  const known = await settings();
  await tx(async () => { for (const [k, v] of Object.entries(body)) if (k in known) await up.run(k, String(v)); });
  return settings();
});

// dashboard
R('GET', '/api/dashboard', ANY, async ({ ss }) => {
  const t = today();
  const rooms = await db.prepare('SELECT status, COUNT(*)::int n FROM rooms GROUP BY status').all();
  const one = async (q, ...a) => Number((await db.prepare(q).get(...a)).n);
  return {
    rooms: Object.fromEntries(rooms.map(r => [r.status, r.n])),
    totalRooms: await one('SELECT COUNT(*) n FROM rooms'),
    arrivals: await one("SELECT COUNT(*) n FROM reservations WHERE status='confirmed' AND check_in=?", t),
    departures: await one("SELECT COUNT(*) n FROM reservations WHERE status='checked_in' AND check_out<=?", t),
    inHouse: await one("SELECT COUNT(*) n FROM reservations WHERE status='checked_in'"),
    revenueToday: await one('SELECT COALESCE(SUM(amount),0) n FROM payments WHERE left(created,10)=?', t),
    revenueMonth: await one('SELECT COALESCE(SUM(amount),0) n FROM payments WHERE left(created,7)=?', t.slice(0, 7)),
    unpaid: money((await allFolios()).filter(f => f.balance > 0.004).reduce((s, f) => s + f.balance, 0)),
    ...(ss ? { net: (await netReport(t.slice(0, 8) + '01', t)).totals } : {}),
  };
});

// room types & rooms
R('GET', '/api/room-types', ANY, async ({ user, ss }) => (await db.prepare('SELECT * FROM room_types ORDER BY id').all()).map(t => {
  if (ss) return { ...t, ms_price: t.price, price: t.net_price ?? t.price };
  return MGMT.includes(user.role) ? t : scrub(t); // net prices are for Manager/Admin only
}));
R('POST', '/api/room-types', MGMT, async ({ body }) => {
  need(body, 'name', 'price');
  return { id: await db.insert('INSERT INTO room_types(name,price,capacity,net_price) VALUES(?,?,?,?)',
    body.name, num(body.price, 'price'), num(body.capacity || 2, 'capacity'), netP(body.net_price)) };
});
R('PUT', '/api/room-types/:id', MGMT, async ({ params, body }) => {
  need(body, 'name', 'price');
  await db.prepare('UPDATE room_types SET name=?,price=?,capacity=?,net_price=? WHERE id=?')
    .run(body.name, num(body.price, 'price'), num(body.capacity || 2, 'capacity'), netP(body.net_price), params.id); return { ok: true };
});
const ROOM_SQL = `SELECT rm.*, rt.name type_name, rt.price, rt.net_price FROM rooms rm JOIN room_types rt ON rt.id=rm.type_id`;
const roomView = (rows, user, ss) => rows.map(r => {
  if (ss) return scrub({ ...r, ms_price: r.price, price: r.net_price ?? r.price, net_price: undefined });
  return MGMT.includes(user.role) ? r : scrub(r);
});
R('GET', '/api/rooms', ANY, async ({ user, ss }) => roomView(await db.prepare(ROOM_SQL + ' ORDER BY rm.number').all(), user, ss));
R('POST', '/api/rooms', MGMT, async ({ body }) => {
  need(body, 'number', 'type_id');
  try { return { id: await db.insert('INSERT INTO rooms(number,floor,type_id) VALUES(?,?,?)', String(body.number).trim(), body.floor || 1, body.type_id) }; }
  catch (e) { throw isUnique(e) ? bad('Room number already exists') : e; }
});
R('PUT', '/api/rooms/:id', FRONT, async ({ params, body, user }) => {
  const ok = ['available', 'occupied', 'cleaning', 'maintenance'];
  if (!ok.includes(body.status)) throw bad('Invalid status');
  if (user.role === 'receptionist') { // may only change housekeeping status
    await db.prepare('UPDATE rooms SET status=? WHERE id=?').run(body.status, params.id); return { ok: true };
  }
  need(body, 'number', 'type_id', 'status');
  try { await db.prepare('UPDATE rooms SET number=?,floor=?,type_id=?,status=? WHERE id=?').run(String(body.number).trim(), body.floor || 1, body.type_id, body.status, params.id); }
  catch (e) { throw isUnique(e) ? bad('Room number already exists') : e; }
  return { ok: true };
});
R('DELETE', '/api/rooms/:id', MGMT, async ({ params }) => {
  if (await db.prepare('SELECT 1 FROM reservations WHERE room_id=?').get(params.id)) throw bad('Room has reservations; set it to maintenance instead');
  await db.prepare('DELETE FROM rooms WHERE id=?').run(params.id); return { ok: true };
});
R('GET', '/api/availability', FRONT, async ({ query, user, ss }) => {
  if (!isDate(query.from) || !isDate(query.to) || query.to <= query.from) throw bad('Invalid dates');
  return roomView(await db.prepare(ROOM_SQL + ` WHERE rm.status!='maintenance' AND rm.id NOT IN (
    SELECT room_id FROM reservations WHERE status IN ('confirmed','checked_in') AND check_in<? AND check_out>?
    AND id IS DISTINCT FROM ?::int) ORDER BY rm.number`).all(query.to, query.from, query.exclude ? Number(query.exclude) : null), user, ss);
});

// guests
R('GET', '/api/guests', FRONT.concat('accountant'), async ({ query }) => {
  const q = '%' + (query.q || '') + '%';
  return await db.prepare('SELECT * FROM guests WHERE name ILIKE ? OR phone ILIKE ? OR id_number ILIKE ? ORDER BY id DESC LIMIT 300').all(q, q, q);
});
R('GET', '/api/guests/:id', FRONT, async ({ params }) => {
  const g = await db.prepare('SELECT * FROM guests WHERE id=?').get(params.id);
  if (!g) throw new HttpError(404, 'Guest not found');
  g.stays = await db.prepare(`SELECT r.id,r.check_in,r.check_out,r.status,rm.number room_number FROM reservations r
    JOIN rooms rm ON rm.id=r.room_id WHERE guest_id=? ORDER BY r.id DESC`).all(params.id);
  return g;
});
const guestCols = b => [b.name, b.phone || '', b.email || '', b.id_number || '', b.nationality || '', b.address || ''];
R('POST', '/api/guests', FRONT, async ({ body }) => {
  need(body, 'name');
  return { id: await db.insert('INSERT INTO guests(name,phone,email,id_number,nationality,address) VALUES(?,?,?,?,?,?)', ...guestCols(body)) };
});
R('PUT', '/api/guests/:id', FRONT, async ({ params, body }) => {
  need(body, 'name');
  await db.prepare('UPDATE guests SET name=?,phone=?,email=?,id_number=?,nationality=?,address=? WHERE id=?').run(...guestCols(body), params.id);
  return { ok: true };
});

// reservations
const RES_SQL = `SELECT r.*, g.name guest_name, g.phone guest_phone, rm.number room_number, rt.name room_type, rt.net_price type_net_price,
  (SELECT id FROM invoices WHERE reservation_id=r.id) invoice_id
  FROM reservations r JOIN guests g ON g.id=r.guest_id JOIN rooms rm ON rm.id=r.room_id JOIN room_types rt ON rt.id=rm.type_id`;
R('GET', '/api/reservations', FRONT.concat('accountant', SSV), async ({ query, ss }) => {
  const w = [], a = [];
  if (query.status) { w.push('r.status=?'); a.push(query.status); }
  if (query.q) { w.push('(g.name ILIKE ? OR rm.number ILIKE ? OR g.phone ILIKE ?)'); a.push(...Array(3).fill('%' + query.q + '%')); }
  const rows = await db.prepare(RES_SQL + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY r.check_in DESC, r.id DESC LIMIT 500').all(...a);
  return rows.map(r => scrub(ss ? { ...r, ms_rate: r.rate, rate: netRate(r) } : r));
});
async function assertRoomFree(roomId, ci, co, exclude) {
  const room = await db.prepare('SELECT * FROM rooms WHERE id=?').get(roomId);
  if (!room) throw bad('Room not found');
  if (room.status === 'maintenance') throw bad('Room is under maintenance');
  if (await db.prepare(`SELECT 1 FROM reservations WHERE room_id=? AND status IN ('confirmed','checked_in')
    AND check_in<? AND check_out>? AND id IS DISTINCT FROM ?::int`).get(roomId, co, ci, exclude ?? null)) throw bad('Room is not available for those dates');
  return room;
}
async function doCheckin(id) {
  const r = await db.prepare('SELECT * FROM reservations WHERE id=?').get(id);
  if (!r) throw new HttpError(404, 'Reservation not found');
  if (r.status !== 'confirmed') throw bad('Only confirmed reservations can be checked in');
  const room = await db.prepare('SELECT * FROM rooms WHERE id=?').get(r.room_id);
  if (room.status === 'occupied') throw bad('Room is still occupied');
  if (room.status === 'maintenance') throw bad('Room is under maintenance');
  await db.prepare("UPDATE reservations SET status='checked_in' WHERE id=?").run(id);
  await db.prepare("UPDATE rooms SET status='occupied' WHERE id=?").run(r.room_id);
  await ensureInvoice(id);
}
R('POST', '/api/reservations', FRONT, async ({ body }) => tx(async () => {
  need(body, 'guest_id', 'room_id', 'check_in', 'check_out');
  if (!isDate(body.check_in) || !isDate(body.check_out) || body.check_out <= body.check_in) throw bad('Check-out must be after check-in');
  const room = await assertRoomFree(body.room_id, body.check_in, body.check_out);
  const rt = await db.prepare('SELECT price, net_price FROM room_types WHERE id=?').get(room.type_id);
  const rate = body.rate !== undefined && body.rate !== '' ? num(body.rate, 'rate') : rt.price;
  const tnet = rt.net_price; // SS net-rate snapshot
  const id = await db.insert('INSERT INTO reservations(guest_id,room_id,check_in,check_out,adults,rate,notes,net_rate) VALUES(?,?,?,?,?,?,?,?)',
    body.guest_id, body.room_id, body.check_in, body.check_out, body.adults || 1, rate, body.notes || '', tnet);
  if (body.checkin_now) await doCheckin(id);
  return { id };
}));
R('PUT', '/api/reservations/:id', FRONT, async ({ params, body }) => tx(async () => {
  const r = await db.prepare('SELECT * FROM reservations WHERE id=?').get(params.id);
  if (!r) throw new HttpError(404, 'Not found');
  if (!['confirmed', 'checked_in'].includes(r.status)) throw bad('Reservation can no longer be edited');
  const co = body.check_out || r.check_out;
  if (!isDate(co) || co <= r.check_in) throw bad('Invalid check-out date');
  if (r.status === 'confirmed') {
    const ci = body.check_in || r.check_in, rid = body.room_id || r.room_id;
    if (!isDate(ci) || co <= ci) throw bad('Invalid dates');
    const room = await assertRoomFree(rid, ci, co, r.id);
    const tnet = rid === r.room_id ? r.net_rate : (await db.prepare('SELECT net_price FROM room_types WHERE id=?').get(room.type_id)).net_price;
    await db.prepare('UPDATE reservations SET room_id=?,check_in=?,check_out=?,adults=?,rate=?,notes=?,net_rate=? WHERE id=?')
      .run(rid, ci, co, body.adults || r.adults, body.rate !== undefined ? num(body.rate, 'rate') : r.rate, body.notes ?? r.notes, tnet, r.id);
  } else { // in-house: only extend/shorten stay and notes
    await assertRoomFree(r.room_id, r.check_in, co, r.id);
    await db.prepare('UPDATE reservations SET check_out=?,notes=? WHERE id=?').run(co, body.notes ?? r.notes, r.id);
  }
  return { ok: true };
}));
R('POST', '/api/reservations/:id/cancel', FRONT, async ({ params }) => {
  const r = await db.prepare('SELECT * FROM reservations WHERE id=?').get(params.id);
  if (!r) throw new HttpError(404, 'Not found');
  if (r.status !== 'confirmed') throw bad('Only confirmed reservations can be cancelled');
  await db.prepare("UPDATE reservations SET status='cancelled' WHERE id=?").run(r.id); return { ok: true };
});
R('POST', '/api/reservations/:id/checkin', FRONT, async ({ params }) => tx(async () => { await doCheckin(params.id); return { ok: true }; }));
R('POST', '/api/reservations/:id/checkout', FRONT, async ({ params, body, user }) => tx(async () => {
  const r = await db.prepare('SELECT * FROM reservations WHERE id=?').get(params.id);
  if (!r) throw new HttpError(404, 'Not found');
  if (r.status !== 'checked_in') throw bad('Guest is not checked in');
  const t = today();
  if (t !== r.check_out) { // bill the actual number of nights
    const co = t > r.check_in ? t : new Date(new Date(r.check_in).getTime() + 864e5).toISOString().slice(0, 10);
    await db.prepare('UPDATE reservations SET check_out=? WHERE id=?').run(co, r.id);
  }
  await ensureInvoice(r.id);
  const f = await folio(r.id);
  if (f.balance > 0.004 && !(body.force && MGMT.includes(user.role))) throw bad(`Outstanding balance: $${f.balance.toFixed(2)}`);
  await db.prepare("UPDATE reservations SET status='checked_out' WHERE id=?").run(r.id);
  await db.prepare("UPDATE rooms SET status='cleaning' WHERE id=?").run(r.room_id);
  return { ok: true };
}));
R('GET', '/api/reservations/:id/folio', FRONT.concat('accountant', SSV), async ({ params, ss }) => await folio(params.id, ss));
R('POST', '/api/reservations/:id/invoice', FRONT.concat('accountant'), async ({ params }) => { await folio(params.id); await ensureInvoice(params.id); return await folio(params.id); });
R('POST', '/api/reservations/:id/charges', FRONT, async ({ params, body }) => {
  need(body, 'description', 'amount');
  const r = await db.prepare('SELECT status FROM reservations WHERE id=?').get(params.id);
  if (!r || r.status === 'cancelled') throw bad('Cannot add charges');
  if (r.status === 'checked_out') throw bad('Invoice is closed');
  await ensureInvoice(params.id);
  await db.prepare('INSERT INTO charges(reservation_id,description,qty,amount) VALUES(?,?,?,?)')
    .run(params.id, body.description, num(body.qty || 1, 'qty'), num(body.amount, 'amount'));
  return await folio(params.id);
});
R('DELETE', '/api/charges/:id', MGMT.concat('receptionist'), async ({ params }) => {
  const c = await db.prepare('SELECT c.reservation_id, r.status FROM charges c JOIN reservations r ON r.id=c.reservation_id WHERE c.id=?').get(params.id);
  if (!c) throw new HttpError(404, 'Not found');
  if (c.status === 'checked_out') throw bad('Invoice is closed');
  await db.prepare('DELETE FROM charges WHERE id=?').run(params.id); return await folio(c.reservation_id);
});

// invoices & payments
R('GET', '/api/invoices', FRONT.concat('accountant', SSV), async ({ query, ss }) => {
  let rows = [];
  for (const i of await db.prepare('SELECT reservation_id, created FROM invoices ORDER BY id DESC LIMIT 500').all()) {
    const f = await folio(i.reservation_id, ss);
    rows.push({ id: f.invoice.id, number: f.invoice.number, reservation_id: i.reservation_id, created: i.created,
      guest_name: f.reservation.guest_name, room_number: f.reservation.room_number, total: f.total, paid: f.paid, balance: f.balance, status: f.status,
      ...(ss ? { ms_total: f.msTotal, diff: f.diff } : {}) });
  }
  if (query.status) rows = rows.filter(r => r.status === query.status);
  if (query.q) rows = rows.filter(r => (r.number + r.guest_name + r.room_number).toLowerCase().includes(query.q.toLowerCase()));
  return rows;
});
R('PUT', '/api/invoices/:id', MGMT, async ({ params, body }) => {
  const d = num(body.discount || 0, 'discount'); if (d < 0) throw bad('Invalid discount');
  await db.prepare('UPDATE invoices SET discount=? WHERE id=?').run(d, params.id); return { ok: true };
});
R('GET', '/api/invoices/:id/khqr', FRONT.concat('accountant'), async ({ params, query }) => {
  const inv = await db.prepare('SELECT * FROM invoices WHERE id=?').get(params.id);
  if (!inv) throw new HttpError(404, 'Not found');
  const amt = num(query.amount, 'amount'); if (amt <= 0) throw bad('Invalid amount');
  return { payload: await khqr(amt, 'INV' + String(inv.id).padStart(5, '0')) };
});
R('POST', '/api/invoices/:id/payments', FRONT.concat('accountant'), async ({ params, body, user }) => tx(async () => {
  need(body, 'method', 'amount');
  if (!['CASH', 'KHQR', 'VISA'].includes(body.method)) throw bad('Invalid payment method');
  const inv = await db.prepare('SELECT * FROM invoices WHERE id=?').get(params.id);
  if (!inv) throw new HttpError(404, 'Invoice not found');
  const amt = money(num(body.amount, 'amount'));
  if (amt <= 0) throw bad('Amount must be greater than 0');
  const f = await folio(inv.reservation_id);
  if (amt > f.balance + 0.004) throw bad(`Amount exceeds balance ($${f.balance.toFixed(2)})`);
  await db.prepare('INSERT INTO payments(invoice_id,method,amount,reference,user_id) VALUES(?,?,?,?,?)').run(inv.id, body.method, amt, body.reference || '', user.id);
  return await folio(inv.reservation_id);
}));

// reports
R('GET', '/api/reports/financial', FIN, async ({ query }) => {
  const from = isDate(query.from) ? query.from : today().slice(0, 8) + '01', to = isDate(query.to) ? query.to : today();
  const rows = await db.prepare(`SELECT p.id,p.created,p.method,p.amount,p.reference,i.id invoice_id,g.name guest_name,rm.number room_number,u.username
    FROM payments p JOIN invoices i ON i.id=p.invoice_id JOIN reservations r ON r.id=i.reservation_id
    JOIN guests g ON g.id=r.guest_id JOIN rooms rm ON rm.id=r.room_id LEFT JOIN users u ON u.id=p.user_id
    WHERE left(p.created,10) BETWEEN ? AND ? ORDER BY p.id DESC`).all(from, to);
  const byMethod = {}, byDay = {};
  rows.forEach(r => { byMethod[r.method] = money((byMethod[r.method] || 0) + r.amount); const d = r.created.slice(0, 10); byDay[d] = money((byDay[d] || 0) + r.amount); });
  const stays = Number((await db.prepare(`SELECT COUNT(*)::int n FROM reservations WHERE status IN ('checked_in','checked_out') AND check_in<=? AND check_out>=?`).get(to, from)).n);
  const outstanding = (await allFolios()).filter(f => f.balance > 0.004).reduce((s, f) => s + f.balance, 0);
  return { from, to, total: money(rows.reduce((s, r) => s + r.amount, 0)), byMethod, byDay, stays, outstanding: money(outstanding), payments: rows };
});

R('GET', '/api/reports/net', MGMT.concat(SSV), async ({ query }) => {
  const from = isDate(query.from) ? query.from : today().slice(0, 8) + '01', to = isDate(query.to) ? query.to : today();
  return await netReport(from, to);
});

// users
R('GET', '/api/users', ADMIN, async () => await db.prepare('SELECT id,username,full_name,role,active FROM users ORDER BY id').all());
R('POST', '/api/users', ADMIN, async ({ body }) => {
  need(body, 'username', 'password', 'full_name', 'role');
  if (!ROLES.includes(body.role)) throw bad('Invalid role');
  if (String(body.password).length < 6) throw bad('Password must be at least 6 characters');
  try { return { id: await db.insert('INSERT INTO users(username,pass,full_name,role) VALUES(?,?,?,?)', String(body.username).trim(), hashPassword(String(body.password)), body.full_name, body.role) }; }
  catch (e) { throw isUnique(e) ? bad('Username already exists') : e; }
});
R('PUT', '/api/users/:id', ADMIN, async ({ params, body, user }) => {
  need(body, 'full_name', 'role');
  if (!ROLES.includes(body.role)) throw bad('Invalid role');
  if (Number(params.id) === user.id && (body.role !== 'admin' || !body.active)) throw bad('You cannot demote or deactivate yourself');
  await db.prepare('UPDATE users SET full_name=?,role=?,active=? WHERE id=?').run(body.full_name, body.role, body.active ? 1 : 0, params.id);
  if (body.password) {
    if (String(body.password).length < 6) throw bad('Password must be at least 6 characters');
    await db.prepare('UPDATE users SET pass=? WHERE id=?').run(hashPassword(String(body.password)), params.id);
  }
  if (!body.active) await db.prepare('DELETE FROM sessions WHERE user_id=?').run(params.id);
  return { ok: true };
});

// ---------- server ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };

function readBody(req) {
  return new Promise((ok, fail) => {
    let s = ''; req.on('data', c => { s += c; if (s.length > 1e6) { fail(bad('Body too large')); req.destroy(); } });
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch { fail(bad('Invalid JSON')); } });
  });
}

const handler = async (req, res) => {
  // On Vercel, vercel.json rewrites every request to /api?__p=<original path>; restore it.
  if (process.env.VERCEL) {
    const u0 = new URL(req.url, 'http://x');
    const p0 = u0.searchParams.get('__p');
    if (u0.pathname === '/api' && p0 !== null) {
      u0.searchParams.delete('__p');
      const qs = u0.searchParams.toString();
      req.url = '/' + p0.replace(/^\/+/, '') + (qs ? '?' + qs : '');
    }
  }
  const url = new URL(req.url, 'http://x');
  const send = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); };
  try {
    if (url.pathname.startsWith('/api/')) {
      await ready(); // database connected + seeded
      const route = routes.find(r => r.method === req.method && r.re.test(url.pathname));
      if (!route) throw new HttpError(404, 'Not found');
      let user = null;
      if (route.roles) {
        const t = getToken(req);
        user = t && await db.prepare(`SELECT u.id,u.username,u.full_name,u.role FROM sessions s JOIN users u ON u.id=s.user_id
          WHERE s.token=? AND u.active=1 AND s.created_at>now()-interval '12 hours'`).get(t);
        if (!user) throw new HttpError(401, 'Please sign in');
        if (!route.roles.includes(user.role)) throw new HttpError(403, 'You do not have permission');
      }
      // Second System (SS): read-only, Manager/Admin (opt-in via header) or SS-only users (always), enforced here
      // regardless of what the client shows. SS-only users may only change their own password.
      let ss = false;
      if (route.roles) {
        const forced = SSV.includes(user.role);
        if (forced || String(req.headers['x-system'] || '').toUpperCase() === 'SS') {
          if (!MGMT.includes(user.role) && !forced) throw new HttpError(403, 'Second System is only for Manager/Admin', 'ss_denied');
          const ownPassword = forced && req.method === 'POST' && url.pathname === '/api/me/password';
          if (req.method !== 'GET' && !ownPassword) throw new HttpError(403, 'Second System is read-only. Switch to Main System to make changes.', 'ss_readonly');
          ss = !ownPassword;
        }
      }
      // CSRF defence in depth: state-changing requests must come from the same origin
      if (req.method !== 'GET' && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) throw new HttpError(403, 'Bad origin');
      const body = req.method === 'GET' ? {} : await readBody(req);
      const params = { ...route.re.exec(url.pathname).groups };
      const out = await route.fn({ req, params, query: Object.fromEntries(url.searchParams), body, user, ss }, res);
      return send(200, out);
    }
    // static files
    let p = path.normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    if (!p) p = 'index.html';
    const file = path.join(PUBLIC, p);
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    if (!(e instanceof HttpError)) console.error(e);
    send(e.status || 500, { error: e.status ? e.message : 'Server error', code: e.code });
  }
};
// On Vercel the platform calls the exported handler; locally we run our own server.
if (process.env.VERCEL) module.exports = handler;
else http.createServer(handler).listen(PORT, () => console.log(`ICON Hotel System running at http://localhost:${PORT}  (default login: admin / admin123)`));
