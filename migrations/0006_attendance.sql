-- Employees clock in and out by scanning the QR code shown at the hotel.
-- Usual working hours, Cambodia time ("08:00"); empty means no fixed hours.
ALTER TABLE employees ADD COLUMN work_start TEXT NOT NULL DEFAULT '';
ALTER TABLE employees ADD COLUMN work_end TEXT NOT NULL DEFAULT '';

-- The one phone each employee may clock in with. Only a hash of its token.
CREATE TABLE attendance_devices (
  employee INTEGER PRIMARY KEY REFERENCES employees (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  device TEXT NOT NULL,
  linked_at INTEGER NOT NULL
);
-- One-time codes that link a phone.
CREATE TABLE attendance_links (
  employee INTEGER PRIMARY KEY REFERENCES employees (id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL
);

-- Each clock-in or clock-out. Removed entries are kept with who removed them.
CREATE TABLE attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  employee INTEGER NOT NULL REFERENCES employees (id),
  kind TEXT NOT NULL CHECK (kind IN ('in', 'out')),
  at INTEGER NOT NULL,          -- server time, milliseconds
  date TEXT NOT NULL,           -- the working day it belongs to
  late INTEGER,                 -- minutes late; 0 on time; NULL no fixed hours
  off INTEGER NOT NULL DEFAULT 0, -- 1: far outside their hours, e.g. covering a shift
  source TEXT NOT NULL CHECK (source IN ('scan', 'manual')),
  by_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  lat REAL,
  lng REAL,
  accuracy REAL,
  distance REAL,                -- metres from the hotel
  ip TEXT NOT NULL DEFAULT '',
  device TEXT NOT NULL DEFAULT '',
  telegram TEXT NOT NULL DEFAULT '',  -- '', 'sent' or 'failed'
  removed_by TEXT
);
CREATE INDEX attendance_by_date ON attendance (date);
CREATE INDEX attendance_by_employee ON attendance (employee, at);

-- Different hours for one employee on one day, e.g. covering another shift.
CREATE TABLE attendance_shifts (
  employee INTEGER NOT NULL REFERENCES employees (id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  work_start TEXT NOT NULL,
  work_end TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  by_name TEXT NOT NULL,
  PRIMARY KEY (employee, date)
);

-- Workplace photos (JPEG), deleted after 90 days. Telegram keeps its copy.
CREATE TABLE attendance_photos (
  attendance INTEGER PRIMARY KEY REFERENCES attendance (id),
  at INTEGER NOT NULL,
  data BLOB NOT NULL
);

CREATE TABLE attendance_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  secret TEXT NOT NULL,         -- signs the changing QR code
  lat REAL,
  lng REAL,
  radius INTEGER NOT NULL DEFAULT 150,
  grace INTEGER NOT NULL DEFAULT 15,
  chat TEXT NOT NULL DEFAULT '' -- Telegram group ID
);
INSERT INTO attendance_settings (id, secret) VALUES (1, lower(hex(randomblob(32))));
