// One-off: replace the demo rooms in an EXISTING database with the real ICON Hotel room list.
//   DATABASE_URL=... node load-rooms.js
const { db, tx, get, ready, pool } = require('./db');
const { applyLayout } = require('./roomlayout');
(async () => {
  await ready();
  const used = Number((await get('SELECT COUNT(*)::int n FROM reservations')).n);
  if (used) { console.error(`Refusing: ${used} reservation(s) already exist. Edit rooms in the app instead.`); process.exit(1); }
  await tx(() => applyLayout(db));
  console.log('Done:', (await get('SELECT COUNT(*)::int n FROM rooms')).n, 'rooms loaded.');
  await pool.end();
})().catch(e => { console.error(e); process.exit(1); });
