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
(async () => {
  let browser = await chromium.launch({ channel: "chrome" });
  try {
    let p = await browser.newPage({ timezoneId: "Asia/Phnom_Penh" });
    p.on("pageerror", console.error);
    p.on("dialog", (d) => {
      console.log(d.message());
      d.accept();
    });
    await p.goto(process.env.BASE_URL || "http://127.0.0.1:8799");
    p.setDefaultTimeout(5000);
    await signIn(p);
    let click = (t) => p.getByText(t, { exact: true }).first().click();
    // Saving goes to the server; the window closes once it is stored.
    let save = async () => {
      await click("Save");
      await p.locator("dialog[open]").waitFor({ state: "detached" });
    };
    console.log(
      await p.locator(".room").count(),
      await p.evaluate(async () => {
        await document.fonts.ready;
        return [...document.fonts].map((f) => f.status);
      }),
    );
    await click("English");
    async function setRates(second) {
      await click("Settings");
      await click("102");
      await p.fill("[name=rate]", "22");
      await p.fill("[name=secondRate]", second);
      await save();
      await click("Rooms");
    }
    await setRates("22");
    await click("102");
    await p.locator("dialog .primary").click();
    await p.fill("[name=name]", "Guest Test");
    await p.selectOption("[name=state]", "1");
    await save();
    await p.reload();
    await click("Rooms"); // admin starts on the dashboard
    // A booking made in Main is not in Second until an admin approves it.
    await click("Second");
    await p.locator(".room").first().waitFor();
    if (await p.locator(".room").filter({ hasText: "Guest Test" }).count())
      throw Error("an unapproved booking is shown in Second");
    await click("Approve for Second");
    await p.locator(".approveRow").filter({ hasText: "Guest Test" }).waitFor();
    await click("Approve all");
    await p.getByText("No bookings are waiting for approval.").waitFor();
    await click("Approved (1)");
    await p.locator(".approveRow").filter({ hasText: "Guest Test" }).waitFor();
    await click("Rooms");
    await p
      .locator(".room")
      .filter({ hasText: "Guest Test" })
      .getByText("$22 / night")
      .waitFor();
    await setRates("18");
    for (const [view, amount] of [
      ["Second", 18],
      ["Main", 22],
    ]) {
      await click(view);
      await p.reload();
      await click("Rooms");
      await p
        .locator(".room")
        .filter({ hasText: "Guest Test" })
        .getByText("$" + amount + " / night")
        .click();
      await p
        .locator("dialog button")
        .filter({ hasText: "Guest Test" })
        .click();
      await p.getByText("= $" + amount + ".00").waitFor();
      console.log(view, amount);
      await p.keyboard.press("Escape");
    }
    await click("New booking");
    await p.selectOption("[name=room]", { index: 1 });
    await p.fill("[name=name]", "Conflict");
    await click("Save");
    await p.locator("dialog[open]").waitFor();
    await p.keyboard.press("Escape");
    await click("Guest Test");
    await p.locator("dialog button").filter({ hasText: "Guest Test" }).click();
    await click("Check out");
    await p.locator("dialog[open]").waitFor({ state: "detached" });
    await click("Reports");
    await click("Today");
    if (/expense|balance/i.test(await p.locator("main").innerText()))
      throw Error("unexpected expense controls");
    const stats = () => p.locator(".reportStats").innerText();
    console.log(await stats());
    if (!(await stats()).includes("$22.00")) throw Error("Main");
    await click("Second");
    console.log(await stats());
    if (!(await stats()).includes("$18.00")) throw Error("Second");
    const download = p.waitForEvent("download");
    await click("CSV ↓");
    const csv = require("fs").readFileSync(
      await (await download).path(),
      "utf8",
    );
    if (/expense|balance/i.test(csv) || !csv.includes("$18.00"))
      throw Error("csv");
    // The dashboard counts the same checked-out revenue, at the rate shown.
    await click("Dashboard");
    await p.locator(".kpis", { hasText: "$18.00" }).waitFor();
    await click("Main");
    await p.locator(".kpis", { hasText: "$22.00" }).waitFor();
    await click("Second");
    await p.reload();
    await click("Reports");
    await p.setViewportSize({ width: 375, height: 800 });
    await click("ខ្មែរ");
    console.log(
      await stats(),
      await p.evaluate(() => document.body.scrollWidth),
    );
    await click("English");
    await click("Rooms");
    await click("102");
    await click("Mark ready");
    await p.setViewportSize({ width: 375, height: 800 });
    // On a phone the bar holds five pages; Settings is under More.
    await p.locator("nav .moreButton").click();
    await p.locator(".moreMenu").getByText("Settings", { exact: true }).click();
    await p.locator(".moreMenu").waitFor({ state: "detached" });
    await click("Remove sample data");
    await p.locator(".room").first().waitFor();
    await click("Rooms");
    await p.locator(".room").waitFor();
    console.log(await p.locator(".room").count());
    await click("ខ្មែរ");
    console.log(await p.evaluate(() => document.body.scrollWidth));
  } finally {
    await browser.close();
  }
})();
