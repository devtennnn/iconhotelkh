-- Hotel employees for payroll (separate from sign-in accounts: cleaners and
-- others may have no account). Money is in cents.
CREATE TABLE employees (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  team TEXT NOT NULL CHECK (team IN ('staff', 'cleaner')),
  position TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  aba TEXT NOT NULL DEFAULT '',
  id_card TEXT NOT NULL DEFAULT '',
  start TEXT,
  end TEXT,
  salary INTEGER NOT NULL DEFAULT 0 CHECK (salary >= 0),
  note TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);

-- One row per employee per month (YYYY-MM): the monthly salary sheet.
-- Paid = salary + holiday_pay - advance - loan.
CREATE TABLE payroll (
  month TEXT NOT NULL,
  employee INTEGER NOT NULL REFERENCES employees (id),
  rest_days REAL NOT NULL DEFAULT 0,
  work_days REAL NOT NULL DEFAULT 0,
  holiday_days REAL NOT NULL DEFAULT 0,
  holiday_pay INTEGER NOT NULL DEFAULT 0,
  salary INTEGER NOT NULL DEFAULT 0,
  advance INTEGER NOT NULL DEFAULT 0,
  loan INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (month, employee)
);
