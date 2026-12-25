const { chromium } = require("playwright");
const assert = require("node:assert/strict");

// Staff accounts: first-run admin setup, sign-in, role access, account rules.
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    // The hotel's shifts follow Cambodia time.
    const p = await browser.newPage({ timezoneId: "Asia/Phnom_Penh" });
    p.setDefaultTimeout(4000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    p.on("dialog", (d) => d.accept());
    await p.addInitScript(() => {
      if (!localStorage.lang) localStorage.lang = "en";
    });
    await p.goto(process.env.BASE_URL || "http://127.0.0.1:8799");
    const click = (t) => p.getByText(t, { exact: true }).first().click();
    const nav = () => p.locator("nav button:not(.moreButton)").allInnerTexts();
    const users = () =>
      p.evaluate(() =>
        fetch("/api/state").then((r) => r.json()).then((d) => d.users),
      );
    async function login(username, password) {
      await p.fill(".loginCard [name=username]", username);
      await p.fill(".loginCard [name=password]", password);
      await p.locator(".loginCard .primary").click();
    }
    const logout = () => p.getByLabel("Log out", { exact: true }).click();

    // First run creates the administrator; passwords are stored hashed.
    await p.getByText("Create administrator account").waitFor();
    await p.fill(".loginCard [name=name]", "Dara Admin");
    await p.fill(".loginCard [name=confirm]", "short");
    await login("Admin", "short");
    await p.getByText("Password must be at least 8 characters").waitFor();
    await p.fill(".loginCard [name=password]", "admin-pass-1");
    await p.fill(".loginCard [name=confirm]", "admin-pass-1");
    await p.locator(".loginCard .primary").click();
    await p.locator("main").waitFor();
    let list = await users();
    assert.equal(list.length, 1);
    assert.equal(list[0].username, "admin");
    assert.equal(list[0].role, "admin");
    assert.ok(!JSON.stringify(list).includes("admin-pass-1"));
    assert.deepEqual(await nav(), [
      "Dashboard", "Rooms", "Bookings", "Guests", "Shifts", "Attendance", "Reports", "Employees", "Payroll", "Settings", "Users", "Approve for Second",
    ]);

    // Admin adds a receptionist and an accountant.
    const local = new Date(Date.now() + 7 * 3600e3);
    const hour = local.getUTCHours();
    const today = local.toISOString().slice(0, 10);
    const shiftNow = hour < 8 ? "night" : hour < 16 ? "morning" : "afternoon";
    const shiftLabel = { morning: "Morning", afternoon: "Afternoon", night: "Night" }[shiftNow];
    async function addUser(name, username, role, password, shift = "") {
      await click("Users");
      await click("Add user");
      await p.fill("dialog [name=name]", name);
      await p.fill("dialog [name=username]", username);
      await p.selectOption("dialog [name=role]", role);
      await p.selectOption("dialog [name=shift]", shift);
      await p.fill("dialog [name=password]", password);
      await p.fill("dialog [name=confirm]", password);
      await click("Save");
      await p.locator("dialog[open]").waitFor({ state: "detached" });
    }
    await addUser("Sophea Front", "sophea", "reception", "front-pass-1", shiftNow);
    await addUser("Vanna Books", "vanna", "accountant", "books-pass-1");
    assert.equal((await users()).length, 3);
    assert.equal((await users())[1].shift, shiftNow);
    // Prices shown follow the role: reception Main only, accountant both.
    assert.deepEqual((await users()).map((u) => u.prices), ["both", "main", "both"]);
    const card = () => p.locator(".room", { hasText: "102" }).first().innerText();
    await click("Rooms");
    await click("Main");
    const mainCard = await card();
    await click("Second"); // the admin leaves the Second rates on
    assert.notEqual(await card(), mainCard);
    await click("Users");
    // The header shows the current shift and who is assigned to it.
    await p.locator(".shiftChip", { hasText: shiftLabel }).waitFor();
    await p.locator(".onDuty", { hasText: "Sophea Front" }).waitFor();
    // The last active admin cannot disable or delete themselves.
    const adminRow = p.locator(".userRow", { hasText: "@admin" });
    assert.ok(await adminRow.getByText("Disable").isDisabled());

    // Session survives a reload, then ends on log out.
    await p.reload();
    await p.locator("main").waitFor();
    await logout();
    await login("admin", "wrong-password");
    await p.getByText("Incorrect username or password").waitFor();

    // Reception: front-desk pages only, can book, no reports or settings.
    await login("sophea", "front-pass-1");
    await p.locator("main").waitFor();
    assert.deepEqual(await nav(), ["Dashboard", "Rooms", "Bookings", "Guests", "Shifts", "Attendance"]);
    // Reception starts on Rooms and can open the dashboard, revenue
    // included, at the Main rate only (no Main/Second label).
    await p.getByText("New booking").first().waitFor();
    await click("Dashboard");
    await p.getByText("Occupancy today").waitFor();
    await p.getByText("Room revenue this month", { exact: true }).waitFor();
    await p.getByText("Revenue by room type").waitFor();
    await click("Rooms");
    // Reception never sees the Second rates or the switch.
    assert.equal(await p.locator(".pricing").count(), 0);
    assert.equal(await card(), mainCard);
    await click("102");
    assert.equal(await p.getByText("Edit room").count(), 0);
    await p.locator("dialog .primary").click(); // New booking from the room
    await p.fill("[name=name]", "Walk In");
    await p.selectOption("[name=state]", "1"); // check in now
    await click("Save");
    await p.locator("dialog[open]").waitFor({ state: "detached" });
    // The check-in is logged with the staff member and shift.
    const log = await p.evaluate(
      (q) => fetch("/api/log?" + q).then((r) => r.json()).then((d) => d.events),
      `date=${today}&shift=${shiftNow}`,
    );
    assert.equal(log.length, 1);
    assert.equal(log[0].action, "checkin");
    assert.equal(log[0].name, "Sophea Front");
    assert.equal(log[0].shift, shiftNow);
    // Record a payment on the invoice.
    await click("Bookings");
    await click("Walk In");
    await p.locator(".history", { hasText: "Check-in" }).waitFor();
    await click("Invoice");
    await p.getByLabel("Edit invoice", { exact: true }).click();
    await p.getByLabel("Amount ($)", { exact: true }).fill("20");
    await p.getByLabel("Payment method", { exact: true }).selectOption("khqr");
    await click("Record payment");
    await p.locator(".invoice .payLine", { hasText: "$20.00" }).waitFor();
    await p.keyboard.press("Escape");
    // The handover report for the current shift adds it all up.
    await click("Shifts");
    // The log loads from the server.
    await p.locator(".shiftReport tbody tr", { hasText: "Payment" }).waitFor();
    const stats = await p.locator(".shiftStats").innerText();
    assert.match(stats, /Check-ins\s*1/);
    assert.match(stats, /\$20\.00/);
    await click("Guests");
    assert.equal(await p.getByText("Clear guest list").count(), 0);
    await logout();

    // Accountant: reports and invoices, bookings are view-only.
    await login("vanna", "books-pass-1");
    await p.locator("main").waitFor();
    assert.deepEqual(await nav(), ["Dashboard", "Bookings", "Guests", "Shifts", "Attendance", "Reports", "Employees", "Payroll"]);
    // The Second view (left on by the admin) does not show the walk-in made
    // in Main until an admin approves it.
    await p.getByText("0 of 16 rooms occupied").waitFor();
    await click("Main");
    // The accountant starts on the dashboard: the walk-in is in house.
    await p.getByText("1 of 16 rooms occupied").waitFor();
    await p.locator(".recent", { hasText: "Walk In" }).waitFor();
    assert.match(await p.locator(".statusList").innerText(), /Occupied\s*1\s*6%/);
    assert.equal(await p.getByText("New booking").count(), 0);
    assert.equal(await p.locator(".pricing").count(), 1);
    await click("Walk In");
    assert.equal(await p.getByText("Edit / Check in").count(), 0);
    assert.equal(await p.getByText("Cancel booking").count(), 0);
    await click("Invoice");
    await p.getByLabel("Edit invoice", { exact: true }).click();
    await p.getByText("Hotel details").waitFor();
    // With a riel rate set, each line, the total and the balance show riel.
    await p.getByLabel("Riel rate (៛ per $1)", { exact: true }).fill("4100");
    await p.locator(".invTotals", { hasText: "$1 = ៛4,100" }).waitFor();
    const unit = await p.locator(".invLines tbody tr").first().locator("td").nth(3).innerText();
    const [usd, khr] = unit.split("\n");
    assert.equal(khr, "៛" + Math.round(parseFloat(usd.slice(1)) * 4100).toLocaleString("en-US"));
    await p.locator(".invTotals .riel", { hasText: "Total in riel" }).waitFor();
    await p.keyboard.press("Escape");
    await click("Reports");
    await p.locator(".reportStats").waitFor();
    // The report repeats the revenue in riel at the same rate.
    const revenue = await p.locator(".reportStats .stat").first().innerText();
    const [, dollarsText, rielText] = revenue.split("\n");
    assert.equal(
      rielText,
      "៛" + Math.round(parseFloat(dollarsText.replace(/[$,]/g, "")) * 4100).toLocaleString("en-US"),
    );
    await logout();

    // A disabled account can no longer sign in.
    await login("admin", "admin-pass-1");
    await p.locator("main").waitFor();
    await click("Users");
    await p.locator(".userRow", { hasText: "@vanna" }).getByText("Disable").click();
    await logout();
    await login("vanna", "books-pass-1");
    await p.getByText("This account is disabled").waitFor();

    assert.deepEqual(errors, []);
    console.log("Staff sign-in, roles, permissions and account rules passed");
  } finally {
    await browser.close();
  }
})();
