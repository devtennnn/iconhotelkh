// PostgreSQL data layer (Supabase). Configure with DATABASE_URL (Supabase "Transaction pooler" connection string).
const { Pool } = require('pg');
const { AsyncLocalStorage } = require('node:async_hooks');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Use your Supabase connection string (Project Settings → Database → Connection pooling).');
  process.exit(1);
}
const local = /@(localhost|127\.0\.0\.1)(:|\/)/.test(process.env.DATABASE_URL);
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: local ? false : { rejectUnauthorized: false },
  max: Number(process.env.PG_POOL_MAX) || 3, // serverless: keep per-instance connections small
  idleTimeoutMillis: 10000,
});
pool.on('error', e => console.error('pg pool error', e.message));

// Queries written with ? placeholders are converted to $1..$n.
const conv = sql => { let i = 0; return sql.replace(/\?/g, () => '$' + (++i)); };
const als = new AsyncLocalStorage(); // inside tx(), every query automatically uses the transaction's connection
const exec = (sql, params = []) => (als.getStore() || pool).query(conv(sql), params);

const all = async (sql, ...p) => (await exec(sql, p)).rows;
const get = async (sql, ...p) => (await exec(sql, p)).rows[0];
const run = async (sql, ...p) => { const r = await exec(sql, p); return { changes: r.rowCount, rows: r.rows }; };
const insert = async (sql, ...p) => (await exec(/returning\s/i.test(sql) ? sql : sql + ' RETURNING id', p)).rows[0].id;
// db.prepare(sql).get/all/run(...): keeps call sites compact
const db = { prepare: sql => ({ get: (...p) => get(sql, ...p), all: (...p) => all(sql, ...p), run: (...p) => run(sql, ...p) }), insert, exec: (sql) => exec(sql) };

async function tx(fn) {
  if (als.getStore()) return fn(); // already inside a transaction
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const r = await als.run(c, fn);
    await c.query('COMMIT');
    return r;
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
  finally { c.release(); }
}
const isUnique = e => e && e.code === '23505';

function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const h = crypto.scryptSync(pw, salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(hash, 'hex'));
}
const settings = async () => Object.fromEntries((await all('SELECT key,value FROM settings')).map(r => [r.key, r.value]));

// ---- startup: optional schema apply (local/dev), then first-run seed ----
async function init() {
  if (process.env.AUTO_MIGRATE === '1') await pool.query(fs.readFileSync(path.join(__dirname, 'db', 'schema.sql'), 'utf8'));
  if (!(await get('SELECT 1 AS x FROM users LIMIT 1'))) {
    await tx(async () => {
      // Serialise first-run seeding: several serverless instances can cold-start at once on an empty database.
      await run('SELECT pg_advisory_xact_lock(727001)');
      if (await get('SELECT 1 AS x FROM users LIMIT 1')) return; // another instance seeded while we waited
      await run('INSERT INTO users(username,pass,full_name,role) VALUES(?,?,?,?) ON CONFLICT (username) DO NOTHING', 'admin', hashPassword(process.env.ADMIN_PASSWORD || 'admin123'), 'Administrator', 'admin');
      for (const [k, v] of Object.entries({ hotel_name: 'ICON Hotel', hotel_address: 'Phnom Penh, Cambodia', hotel_phone: '', khr_rate: '4100',
        bakong_account: '', merchant_name: 'ICON Hotel', merchant_city: 'Phnom Penh' }))
        await run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO NOTHING', k, v);
      await require('./roomlayout').applyLayout(db);
    });
  }
}
// Handlers await ready() before serving. A failed init rejects only that request (clean 500, no process crash)
// and is retried on the next request, so a briefly unreachable database recovers on its own.
let readyP = null;
const ready = () => (readyP ||= init().catch(e => { readyP = null; console.error('database init failed:', e.code || '', e.message); throw e; }));

module.exports = { db, tx, all, get, run, insert, isUnique, ready, hashPassword, checkPassword, settings, pool };
