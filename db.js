const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');

const db = new DatabaseSync(process.env.DB_PATH || (process.env.VERCEL ? '/tmp/icon_hotel.db' : path.join(__dirname, 'icon_hotel.db')));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, pass TEXT NOT NULL,
  full_name TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sessions(
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS room_types(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price REAL NOT NULL, capacity INTEGER NOT NULL DEFAULT 2);
CREATE TABLE IF NOT EXISTS rooms(
  id INTEGER PRIMARY KEY, number TEXT UNIQUE NOT NULL, floor INTEGER DEFAULT 1,
  type_id INTEGER NOT NULL REFERENCES room_types(id), status TEXT NOT NULL DEFAULT 'available');
CREATE TABLE IF NOT EXISTS guests(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, id_number TEXT,
  nationality TEXT, address TEXT, created TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS reservations(
  id INTEGER PRIMARY KEY, guest_id INTEGER NOT NULL REFERENCES guests(id),
  room_id INTEGER NOT NULL REFERENCES rooms(id), check_in TEXT NOT NULL, check_out TEXT NOT NULL,
  adults INTEGER DEFAULT 1, rate REAL NOT NULL, status TEXT NOT NULL DEFAULT 'confirmed', notes TEXT,
  created TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS charges(
  id INTEGER PRIMARY KEY, reservation_id INTEGER NOT NULL REFERENCES reservations(id),
  description TEXT NOT NULL, qty REAL NOT NULL DEFAULT 1, amount REAL NOT NULL,
  created TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS invoices(
  id INTEGER PRIMARY KEY, reservation_id INTEGER UNIQUE NOT NULL REFERENCES reservations(id),
  discount REAL NOT NULL DEFAULT 0, created TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS payments(
  id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id),
  method TEXT NOT NULL, amount REAL NOT NULL, reference TEXT, user_id INTEGER,
  created TEXT DEFAULT (datetime('now','localtime')));
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT);
`);

// migrations (additive): Second System (SS) net rates
const colsOf = t => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
if (!colsOf('room_types').includes('net_price')) db.exec('ALTER TABLE room_types ADD COLUMN net_price REAL');
if (!colsOf('reservations').includes('net_rate')) db.exec('ALTER TABLE reservations ADD COLUMN net_rate REAL');

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const h = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(hash, 'hex'));
}

// ---- seed ----
if (!db.prepare('SELECT 1 FROM users').get()) {
  db.prepare('INSERT INTO users(username,pass,full_name,role) VALUES(?,?,?,?)')
    .run('admin', hashPassword(process.env.ADMIN_PASSWORD || 'admin123'), 'Administrator', 'admin');
  const ins = db.prepare('INSERT INTO settings(key,value) VALUES(?,?)');
  Object.entries({
    hotel_name: 'ICON Hotel', hotel_address: 'Phnom Penh, Cambodia', hotel_phone: '',
    khr_rate: '4100',
    bakong_account: '', merchant_name: 'ICON Hotel', merchant_city: 'Phnom Penh',
  }).forEach(([k, v]) => ins.run(k, v));
  require('./roomlayout').applyLayout(db);
}

const tx = fn => { db.exec('BEGIN'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
const settings = () => Object.fromEntries(db.prepare('SELECT key,value FROM settings').all().map(r => [r.key, r.value]));

module.exports = { db, tx, hashPassword, checkPassword, settings };
