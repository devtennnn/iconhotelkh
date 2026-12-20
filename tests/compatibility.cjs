const { chromium } = require("playwright");
// The app opens on the sign-in screen. A new browser profile has no staff
// accounts yet, so the first run creates the administrator.
async function signIn(p) {
  await p.locator(".loginCard").waitFor();
  if (await p.locator(".loginCard [name=confirm]").count()) {
    await p.fill(".loginCard [name=name]", "Test Admin");
    await p.fill(".loginCard [name=confirm]", "test-pass-1234");
  }
  await p.fill(".loginCard [name=username]", "admin");
  await p.fill(".loginCard [name=password]", "test-pass-1234");
  await p.locator(".loginCard .primary").click();
  await p.locator("main").waitFor();
}
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");
const today = new Date().toLocaleDateString("sv-SE");
const rooms = [
  {
    id: 102,
    num: 102,
    floor: 1,
    type: "Twin",
    rate: 22,
    secondRate: 18,
    state: 0,
  },
  {
    id: 201,
    num: 201,
    floor: 2,
    type: "Suite",
    rate: 68,
    secondRate: 52,
    state: 4,
  },
];
const legacy = {
  rooms,
  bookings: [
    {
      id: 2000,
      name: "Fixture A",
      phone: "123",
      room: 102,
      state: 2,
      start: today,
      end: "2099-01-01",
      rate: 22,
      secondRate: 22,
    },
    {
      id: 2001,
      name: "Fixture B",
      phone: "456",
      room: 201,
      state: 5,
      start: "2025-12-30",
      end: "2026-01-03",
      checkout: "2026-01-02",
      rate: 50,
      secondRate: 40,
    },
  ],
  recovery: [{ rooms, bookings: [] }],
  expenses: [{ id: 100, note: "preserve", cents: 500 }],
};
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const p = await browser.newPage();
    p.setDefaultTimeout(3000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => d.accept());
    await p.addInitScript((data) => {
      if (localStorage.iconHotel) return;
      localStorage.iconHotel = JSON.stringify(data);
      localStorage.hotelView = "second";
      localStorage.lang = "en";
    }, legacy);
    await p.goto(
      pathToFileURL(path.resolve(process.env.ENTRY || "public/index.html")).href,
    );
    await signIn(p);
    const read = () => p.evaluate(() => JSON.parse(localStorage.iconHotel));
    const click = (text) => p.getByText(text, { exact: true }).first().click();
    await p.getByText("$18 / night").waitFor();
    assert.deepEqual(await read(), legacy);
    await p.getByLabel("Floor", { exact: true }).selectOption("2");
    assert.equal(await p.locator(".room").count(), 1);
    await p.getByLabel("List", { exact: true }).click();
    await p.locator(".rows .room").waitFor();
    await p.getByLabel("Status", { exact: true }).selectOption("4");
    await click("201");
    await click("Mark ready");
    assert.equal(await p.locator(".room").count(), 0);
    await click("Bookings");
    await click("Fixture A");
    await click("Edit / Check in");
    await p.fill("[name=phone]", "222");
    await click("Save");
    await click("Guests");
    await click("Clear guest list");
    await click("Confirm");
    assert.equal((await read()).bookings.length, 0);
    await p.reload();
    await click("Guests");
    await click("Restore guest list");
    const restored = await read();
    assert.equal(restored.bookings[0].phone, "222");
    assert.deepEqual(restored.expenses, legacy.expenses);
    assert.deepEqual(restored.recovery, legacy.recovery);
    await click("Reports");
    await p.fill("[name=from]", "2026-01-01");
    await p.fill("[name=to]", "2026-01-02");
    assert.match(await p.locator(".reportStats").innerText(), /\$120\.00/);
    await click("Main");
    assert.match(await p.locator(".reportStats").innerText(), /\$150\.00/);
    await click("Bookings");
    await click("Fixture A");
    await click("Cancel booking");
    assert.equal((await read()).bookings[0].state, 6);
    await click("Settings");
    await click("Add room");
    await p.fill("[name=num]", "301");
    await p.fill("[name=type]", "Studio");
    await click("Save");
    await click("301");
    await click("Delete room");
    assert.equal((await read()).rooms.length, 2);
    assert.deepEqual(errors, []);
    console.log(
      "Legacy storage, recovery, filters, maintenance, editing, historic rates, cancellation and room changes passed",
    );
  } finally {
    await browser.close();
  }
})();
