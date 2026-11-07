// One-off: replace the demo rooms in an EXISTING database with the real ICON Hotel room list.
//   node load-rooms.js
const { db, tx } = require('./db');
const { applyLayout } = require('./roomlayout');
const used = db.prepare('SELECT COUNT(*) n FROM reservations').get().n;
if (used) { console.error(`Refusing: ${used} reservation(s) already exist. Edit rooms in the app instead.`); process.exit(1); }
tx(() => applyLayout(db));
console.log('Done:', db.prepare('SELECT COUNT(*) n FROM rooms').get().n, 'rooms loaded.');
