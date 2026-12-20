-- ICON Hotel database. Money in rooms and bookings is in dollars, as the app
-- shows it; invoice amounts and payments are in cents.

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('admin', 'reception', 'accountant')),
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  shift TEXT CHECK (shift IN ('morning', 'afternoon', 'night')),
  prices TEXT NOT NULL CHECK (prices IN ('main', 'second', 'both')),
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0
);

-- Only a SHA-256 of each session token is stored.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE rooms (
  id INTEGER PRIMARY KEY,
  num INTEGER NOT NULL,
  floor INTEGER NOT NULL,
  type TEXT NOT NULL,
  rate REAL NOT NULL,
  second_rate REAL,
  state INTEGER NOT NULL DEFAULT 0 CHECK (state IN (0, 3, 4)),
  version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE bookings (
  id INTEGER PRIMARY KEY,
  room INTEGER NOT NULL,
  num INTEGER,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  start TEXT NOT NULL,
  end TEXT NOT NULL,
  checkout TEXT,
  state INTEGER NOT NULL CHECK (state IN (1, 2, 5, 6)),
  rate REAL NOT NULL,
  second_rate REAL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX bookings_room ON bookings (room, state);

-- "Clear guest list" keeps the cleared rooms and bookings here so they can be
-- restored. Stored as JSON exactly as they were.
CREATE TABLE snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  rooms TEXT NOT NULL,
  bookings TEXT NOT NULL,
  at TEXT NOT NULL
);

-- Extra charges and discount per booking. Payments are in their own table.
CREATE TABLE invoices (
  booking_id INTEGER PRIMARY KEY,
  extras TEXT NOT NULL DEFAULT '[]',
  discount TEXT NOT NULL DEFAULT ''
);

CREATE TABLE payments (
  id INTEGER PRIMARY KEY,
  booking_id INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL,
  at TEXT NOT NULL,
  by_name TEXT NOT NULL,
  shift TEXT
);
CREATE INDEX payments_booking ON payments (booking_id);

-- Hotel details printed on every invoice: a single JSON row.
CREATE TABLE profile (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL
);

-- Activity log for the shift handover. Only ever appended to.
CREATE TABLE log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  date TEXT NOT NULL,
  shift TEXT NOT NULL,
  user INTEGER NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  action TEXT NOT NULL,
  booking INTEGER,
  guest TEXT,
  room TEXT,
  amount INTEGER,
  method TEXT,
  state INTEGER
);
CREATE INDEX log_shift ON log (date, shift);
CREATE INDEX log_booking ON log (booking);

-- Each write batch inserts one row per condition it relies on (a row still
-- at the version the client saw, a room still free). The CHECK fails, and the
-- whole batch rolls back, when a condition no longer holds.
CREATE TABLE guard (
  ok INTEGER NOT NULL CHECK (ok = 1)
);
