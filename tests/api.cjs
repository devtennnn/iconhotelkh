// Server rules: sign-in, roles, hidden rates, double bookings and concurrent
// edits. Runs against BASE_URL with a fresh database (see tests/run.cjs).
const assert = require("node:assert/strict");
const BASE = process.env.BASE_URL || "http://127.0.0.1:8799";

function client() {
  let cookie = "";
  return async function call(method, path, body) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, data: await res.json() };
  };
}
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const plus = (n) =>
  new Date(Date.parse(today) + n * 86400e3).toISOString().slice(0, 10);

(async () => {
  const admin = client();
  const anon = client();

  // Nothing is readable without signing in.
  let r = await anon("GET", "/api/state");
  assert.equal(r.status, 401);
  assert.equal(r.data.setup, true);
  r = await anon("POST", "/api/hotel", {});
  assert.equal(r.status, 401);

  // First run creates the admin and the 16 sample rooms.
  r = await admin("POST", "/api/setup", { name: "Dara Admin", username: "Admin", password: "admin-pass-1" });
  assert.equal(r.status, 200);
  r = await anon("POST", "/api/setup", { name: "X", username: "x", password: "another-pass" });
  assert.equal(r.data.problem, "setupDone");
  let s = (await admin("GET", "/api/state")).data;
  assert.equal(s.rooms.length, 16);
  assert.equal(s.me.username, "admin");
  assert.ok(!JSON.stringify(s).includes("hash"));

  // Forms posted from another site are refused: only JSON is accepted.
  const form = await fetch(BASE + "/api/login", { method: "POST", body: "username=admin" });
  assert.equal(form.status, 415);

  // Room 102 is $22: Second shows $18. Room 101 gets an explicit Second rate.
  const room101 = s.rooms.find((x) => x.id === 101);
  r = await admin("POST", "/api/hotel", { rooms: { put: [{ ...room101, rate: 45, secondRate: 40 }] } });
  assert.equal(r.status, 200);
  s = r.data;

  // Staff accounts: Main-only reception, Second-only reception, accountant.
  for (const [name, username, role, prices] of [
    ["Sok Main", "main", "reception", "main"],
    ["Sok Second", "second", "reception", "second"],
    ["Vanna Books", "books", "accountant", "both"],
  ]) {
    r = await admin("POST", "/api/users", { name, username, role, prices, password: "staff-pass-1" });
    assert.equal(r.status, 200, username);
  }
  r = await admin("POST", "/api/users", { name: "Dup", username: "MAIN", role: "reception", prices: "main", password: "staff-pass-1" });
  assert.equal(r.data.problem, "usernameTaken");
  r = await admin("POST", "/api/users", { name: "Short", username: "short", role: "reception", prices: "main", password: "short" });
  assert.equal(r.status, 400);

  const main = client();
  const second = client();
  const books = client();
  for (const [c, u] of [[main, "main"], [second, "second"], [books, "books"]])
    assert.equal((await c("POST", "/api/login", { username: u, password: "staff-pass-1" })).status, 200);

  // Each account only receives the rate it may see.
  const mainView = (await main("GET", "/api/state")).data;
  const secondView = (await second("GET", "/api/state")).data;
  const r101 = (v) => v.rooms.find((x) => x.id === 101);
  const r102 = (v) => v.rooms.find((x) => x.id === 102);
  assert.equal(r101(mainView).rate, 45);
  assert.equal(r101(mainView).secondRate, null);
  assert.equal(r101(secondView).rate, 40);
  assert.equal(r101(secondView).secondRate, 40);
  assert.equal(r102(secondView).rate, 18);
  assert.ok(
    secondView.rooms.every((x) => x.rate === x.secondRate),
    "a Second-only account never receives a Main rate",
  );
  assert.equal(mainView.users[0].username, undefined, "staff do not see usernames");

  const cur0 = () => admin("GET", "/api/state").then((x) => x.data);
  // A Main-only receptionist books room 101: the server stores both rates
  // from the room, whatever the browser sent.
  const id = Date.now();
  const booking = { id, room: 101, name: "Guest One", phone: "012", start: today, end: plus(2), state: 2, rate: 1, secondRate: 1 };
  r = await main("POST", "/api/hotel", { bookings: { put: [booking] }, log: { action: "book", booking: id, guest: "Guest One", room: 101 } });
  assert.equal(r.status, 200);
  let full = (await admin("GET", "/api/state")).data.bookings.find((b) => b.id === id);
  assert.equal(full.rate, 45);
  assert.equal(full.secondRate, 40);
  assert.equal(r.data.bookings.find((b) => b.id === id).secondRate, null);

  // A booking made in Main reaches Second only once an admin approves it.
  assert.equal(full.approved, false);
  assert.ok(!(await second("GET", "/api/state")).data.bookings.some((b) => b.id === id));
  assert.equal((await second("GET", `/api/invoices/${id}`)).status, 404);
  assert.equal((await second("GET", `/api/log?booking=${id}`)).data.events.length, 0);
  assert.equal((await main("POST", "/api/approvals", { ids: [id], approved: true })).status, 403);
  assert.equal((await books("POST", "/api/approvals", { ids: [id], approved: true })).status, 403);
  assert.equal((await admin("POST", "/api/approvals", { ids: [id], approved: "yes" })).status, 400);
  r = await admin("POST", "/api/approvals", { ids: [id], approved: true });
  assert.equal(r.status, 200);
  const approvedNow = r.data.bookings.find((b) => b.id === id);
  // Same record and version: approving never refuses someone's open edit.
  assert.deepEqual([approvedNow.approved, approvedNow.version], [true, full.version]);
  assert.equal((await second("GET", "/api/state")).data.bookings.find((b) => b.id === id).rate, 40);

  // The same dates in the same room are refused, even from a stale screen.
  r = await second("POST", "/api/hotel", { bookings: { put: [{ ...booking, id: id + 1, name: "Guest Two" }] } });
  assert.equal(r.status, 409);
  assert.equal(r.data.problem, "unavailable");
  assert.ok(r.data.state, "a refusal returns the latest data");

  // Two people edit the same booking: the second save is refused.
  const seen = (await main("GET", "/api/state")).data.bookings.find((b) => b.id === id);
  r = await main("POST", "/api/hotel", { bookings: { put: [{ ...seen, phone: "099" }] } });
  assert.equal(r.status, 200);
  r = await second("POST", "/api/hotel", { bookings: { put: [{ ...seen, phone: "011" }] } });
  assert.equal(r.data.problem, "conflict");

  // A new booking can take a payment, saved with it in one step.
  const paidId = Date.now() + 7;
  const paidStay = { id: paidId, room: 102, name: "Paid Ahead", start: plus(60), end: plus(62), state: 2, rate: 1, secondRate: 1 };
  const bookLog = { action: "book", booking: paidId, guest: "Paid Ahead", room: 102 };
  // A bad payment refuses the whole save: no booking without its payment.
  r = await main("POST", "/api/hotel", { bookings: { put: [paidStay] }, log: bookLog, payment: { amount: 1500, method: "gold" } });
  assert.equal(r.status, 400);
  assert.ok(!(await cur0()).bookings.some((b) => b.id === paidId));
  r = await main("POST", "/api/hotel", { bookings: { put: [paidStay] }, log: bookLog, payment: { amount: 1500, method: "card" } });
  assert.equal(r.status, 200);
  r = await main("GET", `/api/invoices/${paidId}`);
  assert.deepEqual(r.data.payments.map((p) => [p.amount, p.method, p.by]), [[1500, "card", "Sok Main"]]);
  r = await main("GET", `/api/log?booking=${paidId}`);
  assert.deepEqual(r.data.events.map((e) => e.action), ["book", "payment"]);
  // Only with a new booking: an edit takes payments on the invoice instead.
  const saved = (await main("GET", "/api/state")).data.bookings.find((b) => b.id === paidId);
  r = await main("POST", "/api/hotel", { bookings: { put: [{ ...saved, phone: "012" }] }, log: { ...bookLog, action: "edit" }, payment: { amount: 100, method: "cash" } });
  assert.equal(r.status, 400);

  // Riel needs the hotel's riel rate; the server converts it to dollars and
  // keeps the riel received.
  r = await main("POST", `/api/invoices/${paidId}/payments`, { riel: 41000, method: "bank" });
  assert.equal(r.status, 400);
  r = await admin("PUT", "/api/profile", { khr: "4100" });
  assert.equal(r.status, 200);
  r = await main("POST", `/api/invoices/${paidId}/payments`, { riel: 41000, method: "bank", amount: 999999 });
  assert.equal(r.status, 200);
  assert.deepEqual(r.data.payments.map((p) => [p.amount, p.riel, p.method]), [[1500, undefined, "card"], [1000, 41000, "bank"]]);
  assert.equal((await main("POST", `/api/invoices/${paidId}/payments`, { riel: -5, method: "cash" })).status, 400);

  // Check-in needs a ready room.
  const cur = cur0;
  s = await cur();
  r = await main("POST", "/api/hotel", { rooms: { put: [{ ...r101(s), state: 3 }] } });
  assert.equal(r.status, 200);
  s = await cur();
  const b1 = s.bookings.find((b) => b.id === id);
  r = await main("POST", "/api/hotel", { bookings: { put: [{ ...b1, state: 1 }] } });
  assert.equal(r.data.problem, "notReady");
  r = await main("POST", "/api/hotel", { rooms: { put: [{ ...r101(s), state: 0 }] } });
  s = await cur();
  r = await main("POST", "/api/hotel", { bookings: { put: [{ ...s.bookings.find((b) => b.id === id), state: 1 }] }, log: { action: "checkin", booking: id } });
  assert.equal(r.status, 200);

  // Reception may change a room's status but not its rate or number.
  s = await cur();
  r = await main("POST", "/api/hotel", { rooms: { put: [{ ...r102(s), rate: 1, num: 999, state: 4 }] } });
  assert.equal(r.status, 200);
  s = await cur();
  assert.deepEqual([r102(s).rate, r102(s).num, r102(s).state], [22, 102, 4]);

  // What each role may not do.
  assert.equal((await main("POST", "/api/hotel", { rooms: { delete: [{ id: 102, version: r102(s).version }] } })).status, 403);
  assert.equal((await books("POST", "/api/hotel", { bookings: { put: [{ ...booking, id: id + 5, room: 103 }] } })).status, 403);
  assert.equal((await main("POST", "/api/users", { name: "Hack", username: "hack", role: "admin", prices: "both", password: "hack-pass-1" })).status, 403);
  assert.equal((await main("POST", "/api/guests/clear")).status, 403);
  assert.equal((await main("PUT", "/api/profile", { address: "x" })).status, 403);
  assert.equal((await books("PUT", "/api/profile", { address: "Street 1", vat: "10" })).status, 200);
  assert.equal((await main("POST", "/api/hotel", { log: { action: "payment", amount: 100 } })).status, 400);

  // Check-out keeps both rates; a payment is logged for the shift report.
  s = await cur();
  const stay = s.bookings.find((b) => b.id === id);
  r = await second("POST", "/api/hotel", {
    bookings: { put: [{ ...stay, state: 5, checkout: today }] },
    rooms: { put: [{ ...r101(s), state: 3 }] },
    log: { action: "checkout", booking: id, amount: 8000 },
  });
  assert.equal(r.status, 200);
  full = (await cur()).bookings.find((b) => b.id === id);
  assert.deepEqual([full.state, full.rate, full.secondRate], [5, 45, 40]);
  r = await books("POST", `/api/invoices/${id}/payments`, { amount: 9000, method: "khqr" });
  assert.equal(r.status, 200);
  assert.equal(r.data.payments.length, 1);
  assert.equal(r.data.payments[0].by, "Vanna Books");
  // The dashboard's payment totals: per Cambodia day and method, for every
  // signed-in role, and only for the dates asked.
  r = await books("POST", `/api/invoices/${id}/payments`, { amount: 2500, method: "cash" });
  assert.equal(r.status, 200);
  for (const c of [main, books, admin]) {
    r = await c("GET", `/api/payments?from=${plus(-3)}&to=${today}`);
    assert.equal(r.status, 200);
    assert.deepEqual(
      r.data.totals.map((t) => [t.day, t.method, t.cents]),
      [[today, "bank", 1000], [today, "card", 1500], [today, "cash", 2500], [today, "khqr", 9000]],
    );
  }
  // The Second view leaves out money on bookings not approved for it
  // (Paid Ahead's card and bank payments).
  for (const [c, q] of [[second, ""], [books, "&view=second"], [main, "&view=second"]]) {
    r = await c("GET", `/api/payments?from=${plus(-3)}&to=${today}${q}`);
    assert.deepEqual(
      r.data.totals.map((t) => [t.method, t.cents]),
      c === main ? [["bank", 1000], ["card", 1500], ["cash", 2500], ["khqr", 9000]] : [["cash", 2500], ["khqr", 9000]],
      "a Main-only account cannot ask for the Second view",
    );
  }
  r = await main("GET", `/api/payments?from=${plus(1)}&to=${plus(2)}`);
  assert.deepEqual(r.data.totals, []);
  assert.equal((await main("GET", `/api/payments?from=nope&to=${today}`)).status, 400);
  assert.equal((await main("GET", `/api/payments?from=${today}&to=${plus(-1)}`)).status, 400);
  assert.equal((await anon("GET", `/api/payments?from=${today}&to=${today}`)).status, 401);
  r = await main("PUT", `/api/invoices/${id}`, { extras: [{ desc: "Laundry", qty: "1", price: "5" }], discount: "2" });
  assert.equal(r.data.extras[0].desc, "Laundry");
  const shift = await books("GET", `/api/log?booking=${id}`);
  assert.deepEqual(
    shift.data.events.map((e) => e.action),
    ["book", "checkin", "checkout", "payment", "payment"],
  );
  assert.equal(shift.data.events[3].name, "Vanna Books");
  // The check-out amount is worked out by the server (1 night: $45 Main,
  // $40 Second), whatever the browser sent, and each account only receives
  // the amount for the rate it may see.
  const out = (events) => events.find((e) => e.action === "checkout");
  assert.deepEqual([out(shift.data.events).amount, out(shift.data.events).secondAmount], [4500, 4000]);
  const seenBy = async (c) => out((await c("GET", `/api/log?date=${today}&shift=${out(shift.data.events).shift}`)).data.events);
  const asSecond = await seenBy(second);
  assert.deepEqual([asSecond.amount, asSecond.secondAmount], [4000, undefined]);
  assert.ok(!JSON.stringify((await second("GET", `/api/log?booking=${id}`)).data).includes("4500"));
  const asMain = await seenBy(main);
  assert.deepEqual([asMain.amount, asMain.secondAmount], [4500, undefined]);

  // Bookings made from the Second view are approved as they are made; a
  // Main-only account cannot claim to be in it.
  const made = async (c, extra, room, off) => {
    const nid = Date.now() + off;
    const res = await c("POST", "/api/hotel", { bookings: { put: [{ id: nid, room, name: "New " + off, start: plus(90), end: plus(91), state: 2, rate: 1 }] }, ...extra });
    assert.equal(res.status, 200);
    return (await cur()).bookings.find((b) => b.id === nid).approved;
  };
  assert.equal(await made(second, {}, 103, 11), true);
  assert.equal(await made(admin, { second: true }, 104, 12), true);
  assert.equal(await made(admin, {}, 105, 13), false);
  assert.equal(await made(main, { second: true }, 106, 14), false);
  r = await admin("POST", "/api/approvals", { ids: [(await cur()).bookings.find((b) => b.name === "New 12").id], approved: false });
  assert.equal(r.data.bookings.find((b) => b.name === "New 12").approved, false);
  for (const name of ["New 11", "New 12", "New 13", "New 14"]) {
    const x = (await cur()).bookings.find((b) => b.name === name);
    await admin("POST", "/api/hotel", { bookings: { delete: [{ id: x.id, version: x.version }] } });
  }

  // Employees and payroll: Admin and Accountant only.
  assert.equal((await main("GET", "/api/employees")).status, 403);
  assert.equal((await second("GET", "/api/payroll?month=2026-12")).status, 403);
  assert.equal((await main("POST", "/api/employees", { name: "X", team: "staff" })).status, 403);
  assert.ok(!JSON.stringify((await main("GET", "/api/state")).data).includes("001238477"));
  r = await books("POST", "/api/employees", { name: "Keo So Phea", team: "staff", phone: "012 111 222", aba: "001238477", idCard: "010203040", start: "2025-03-01", salary: 25000 });
  assert.equal(r.status, 200);
  const keo = r.data.employees.find((e) => e.name === "Keo So Phea");
  assert.deepEqual([keo.aba, keo.idCard, keo.salary, keo.active], ["001238477", "010203040", 25000, true]);
  r = await admin("POST", "/api/employees", { name: "Man Pisey", team: "cleaner", salary: 18000 });
  const pisey = r.data.employees.find((e) => e.name === "Man Pisey");
  assert.equal((await admin("POST", "/api/employees", { name: "Bad", team: "boss" })).status, 400);
  assert.equal((await admin("POST", "/api/employees", { name: "Bad", team: "staff", salary: -1 })).status, 400);
  assert.equal((await admin("POST", "/api/employees", { name: "Bad", team: "staff", start: "1/12/2026" })).status, 400);
  // The month's sheet is saved and read back; staff appear in their groups.
  r = await books("PUT", "/api/payroll", { month: "2026-12", rows: [
    { employee: keo.id, restDays: 4, workDays: 26, holidayDays: 1, holidayPay: 833, salary: 25000, advance: 5000, loan: 1000 },
    { employee: pisey.id, workDays: 30, salary: 18000 },
  ] });
  assert.equal(r.status, 200);
  r = await admin("GET", "/api/payroll?month=2026-12");
  assert.deepEqual(r.data.rows.find((x) => x.employee === keo.id), { employee: keo.id, restDays: 4, workDays: 26, holidayDays: 1, holidayPay: 833, salary: 25000, advance: 5000, loan: 1000 });
  assert.deepEqual((await admin("GET", "/api/payroll?month=2026-11")).data.rows, []);
  assert.equal((await admin("GET", "/api/payroll?month=2026-13")).status, 400);
  assert.equal((await admin("PUT", "/api/payroll", { month: "2026-12", rows: [{ employee: 42, salary: 1 }] })).status, 400);
  assert.equal((await admin("PUT", "/api/payroll", { month: "2026-12", rows: [{ employee: keo.id, salary: 1.5 }] })).status, 400);
  // Someone with salary records is kept; an unused record can be deleted.
  r = await admin("DELETE", "/api/employees/" + keo.id);
  assert.deepEqual([r.status, r.data.problem], [409, "hasPayroll"]);
  r = await admin("POST", "/api/employees", { name: "Temp", team: "staff" });
  const temp = r.data.employees.find((e) => e.name === "Temp");
  r = await admin("DELETE", "/api/employees/" + temp.id);
  assert.ok(!r.data.employees.some((e) => e.name === "Temp"));
  r = await admin("POST", "/api/employees", { ...keo, end: "2026-12-31", active: false });
  assert.equal(r.data.employees.find((e) => e.id === keo.id).active, false);

  // Clear and restore the guest list.
  r = await admin("POST", "/api/guests/clear");
  assert.equal(r.status, 200);
  assert.equal(r.data.bookings.length, 0);
  assert.equal(r.data.recovery[0].bookings.length, 2); // Guest One, Paid Ahead
  r = await admin("POST", "/api/guests/restore");
  assert.equal(r.status, 200);
  assert.equal(r.data.bookings[0].rate, 45);
  // Restoring keeps each booking's approval.
  assert.deepEqual(
    r.data.bookings.map((b) => [b.name, b.approved]),
    [["Guest One", true], ["Paid Ahead", false]],
  );

  // Account rules: the last admin stays; disabling signs a person out.
  const adminId = (await cur()).me.id;
  r = await admin("POST", "/api/users", { id: adminId, name: "Dara Admin", username: "admin", role: "reception", prices: "both" });
  assert.equal(r.data.problem, "lastAdmin");
  assert.equal((await admin("DELETE", "/api/users/" + adminId)).data.problem, "self");
  const mainUser = (await cur()).users.find((u) => u.username === "main");
  r = await admin("POST", "/api/users", { ...mainUser, active: false });
  assert.equal(r.status, 200);
  assert.equal((await main("GET", "/api/state")).status, 401);
  assert.equal((await main("POST", "/api/login", { username: "main", password: "staff-pass-1" })).data.problem, "disabled");

  // Five wrong passwords lock the account for 15 minutes.
  const guess = client();
  for (let i = 0; i < 5; i++)
    assert.equal((await guess("POST", "/api/login", { username: "books", password: "wrong-" + i })).data.problem, "badLogin");
  r = await guess("POST", "/api/login", { username: "books", password: "staff-pass-1" });
  assert.equal(r.status, 429);
  assert.equal(r.data.minutes, 15);

  // Signing out ends the session on the server.
  await admin("POST", "/api/logout");
  assert.equal((await admin("GET", "/api/state")).status, 401);

  console.log("API rules: sign-in, roles, hidden rates, bookings, conflicts, invoices, accounts passed");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
