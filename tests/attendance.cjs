// Clocking in and out: linked phones, the changing QR code, location, photo,
// lateness, manual entries, permissions and Telegram (a local stand-in).
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const http = require("node:http");
const jsQR = require("jsqr");
const { PNG } = require("pngjs");
const BASE = process.env.BASE_URL;
const HOTEL = { latitude: 11.5564, longitude: 104.9282 };

const sent = [];
let refuse = false;
const telegram = http.createServer((req, res) => {
  const parts = [];
  req.on("data", (d) => parts.push(d));
  req.on("end", () => {
    const body = Buffer.concat(parts).toString("utf8");
    sent.push({ url: req.url, body });
    res.setHeader("Content-Type", "application/json");
    if (refuse) return res.end(JSON.stringify({ ok: false, description: "chat not found" }));
    res.end(JSON.stringify({ ok: true, result: req.url.endsWith("getUpdates")
      ? [{ update_id: 1, my_chat_member: { chat: { id: -1001, type: "supergroup", title: "ICON Staff" } } }] : {} }));
  });
});
const until = async (what, f) => {
  for (let i = 0; i < 60; i++) {
    const v = await f();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw Error("Timed out: " + what);
};
function client() {
  const jar = {};
  return async (method, path, body) => {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        Cookie: Object.entries(jar).map((x) => x.join("=")).join("; "),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) {
      const [k, v] = c.split(";")[0].split("=");
      jar[k] = v;
    }
    const type = res.headers.get("content-type");
    return { status: res.status, type, data: type.includes("json") ? await res.json() : await res.arrayBuffer() };
  };
}
// What a phone camera would read from the QR code as drawn on the screen.
async function read(qr) {
  await qr.waitFor();
  const png = PNG.sync.read(await qr.screenshot());
  assert.ok(png.width >= 250, `QR code is only ${png.width}px wide`);
  return jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data;
}
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString("base64");
const local = (ms = Date.now()) => new Date(ms + 7 * 3600e3).toISOString();
const month = () => local().slice(0, 7);

(async () => {
  await new Promise((r) => telegram.listen(8899, "127.0.0.1", r));
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const admin = client(), books = client(), desk = client(), phone = client(), other = client();
    await admin("POST", "/api/setup", { name: "Dara", username: "admin", password: "admin-pass-1" });
    for (const [name, role] of [["books", "accountant"], ["desk", "reception"]])
      await admin("POST", "/api/users", { name, username: name, role, password: "staff-pass-1" });
    await books("POST", "/api/login", { username: "books", password: "staff-pass-1" });
    await desk("POST", "/api/login", { username: "desk", password: "staff-pass-1" });

    // Started 40 minutes ago (late), or in 20 minutes (on time).
    const hm = (min) => local(Date.now() + min * 60e3).slice(11, 16);
    let r = await admin("POST", "/api/employees", { name: "Keo So Phea", team: "staff", workStart: hm(-40), workEnd: hm(400) });
    const keo = r.data.employees[0].id;
    r = await admin("POST", "/api/employees", { name: "Man Pisey", team: "cleaner", workStart: hm(20) });
    const pisey = r.data.employees.find((e) => e.name === "Man Pisey").id;
    assert.equal((await admin("POST", "/api/employees", { name: "X", team: "staff", workStart: "25:00" })).status, 400);

    // Reception may only show the code; the accountant cannot change the setup.
    assert.equal((await client()("GET", "/api/attendance/code")).status, 401);
    assert.equal((await desk("GET", "/api/attendance/code")).status, 200);
    for (const [m, p, b] of [["GET", "/api/attendance?month=" + month()], ["POST", "/api/attendance", {}], ["DELETE", "/api/attendance/1"],
      ["GET", "/api/attendance/1/photo"], ["POST", "/api/attendance/phones/" + keo, {}], ["GET", "/api/attendance/settings"]])
      assert.equal((await desk(m, p, b)).status, 403, p);
    const place = { lat: HOTEL.latitude, lng: HOTEL.longitude, radius: 150, grace: 15, chat: "-1001" };
    assert.equal((await books("PUT", "/api/attendance/settings", place)).status, 403);
    assert.equal((await admin("PUT", "/api/attendance/settings", { ...place, radius: 1 })).status, 400);
    r = await admin("PUT", "/api/attendance/settings", place);
    assert.deepEqual(r.data, { ...place, bot: true });
    assert.ok(!("secret" in r.data));
    r = await admin("POST", "/api/attendance/telegram", { action: "find" });
    assert.deepEqual(r.data.chats, [{ id: "-1001", title: "ICON Staff" }]);

    // A phone must be linked; the linking code works once.
    const code = async () => (await desk("GET", "/api/attendance/code")).data.code;
    r = await phone("POST", "/api/scan/open", { code: await code() });
    assert.deepEqual([r.status, r.data.problem], [403, "phoneNotLinked"]);
    const { token } = (await books("POST", "/api/attendance/phones/" + keo)).data;
    r = await phone("POST", "/api/scan/link", { token, device: "Pixel 9" });
    assert.deepEqual([r.status, r.data.name], [200, "Keo So Phea"]);
    assert.equal((await other("POST", "/api/scan/link", { token })).status, 410);

    // The code must be the current one, and the ticket belongs to one phone.
    assert.equal((await phone("POST", "/api/scan/open", { code: "0".repeat(24) })).data.problem, "codeExpired");
    r = await phone("POST", "/api/scan/open", { code: await code() });
    assert.deepEqual([r.data.name, r.data.next], ["Keo So Phea", "in"]);
    const { ticket } = r.data;
    const scan = { ticket, kind: "in", photo: JPEG, device: "Pixel 9", lat: 11.5565, lng: 104.9282, accuracy: 12 };
    const link2 = (await admin("POST", "/api/attendance/phones/" + pisey)).data.token;
    await other("POST", "/api/scan/link", { token: link2, device: "iPhone" });
    assert.equal((await other("POST", "/api/scan/clock", scan)).data.problem, "codeExpired");
    assert.equal((await phone("POST", "/api/scan/clock", { ...scan, ticket: Date.now() + 9e6 + "." + ticket.split(".")[1] })).data.problem, "codeExpired");
    assert.equal((await phone("POST", "/api/scan/clock", { ...scan, lat: undefined })).data.problem, "noLocation");
    r = await phone("POST", "/api/scan/clock", { ...scan, lat: 11.58, accuracy: 5000 });
    assert.deepEqual([r.status, r.data.problem], [403, "tooFar"]);
    assert.ok(r.data.distance > 2500);
    assert.equal((await phone("POST", "/api/scan/clock", { ...scan, photo: "" })).status, 400);
    assert.equal((await phone("POST", "/api/scan/clock", { ...scan, photo: btoa("<html>") })).status, 400);

    // Late from 15 minutes; pressing twice records once.
    const both = await Promise.all([phone("POST", "/api/scan/clock", scan), phone("POST", "/api/scan/clock", scan)]);
    assert.deepEqual(both.map((x) => x.status).sort(), [200, 422]);
    assert.ok([40, 41].includes(both.find((x) => x.status === 200).data.late));
    const records = async () => {
      // Either month: the working day may be yesterday's or tomorrow's.
      const all = [];
      for (const m of new Set([-1, 0, 1].map((d) => local(Date.now() + d * 86400e3).slice(0, 7))))
        all.push(...(await books("GET", "/api/attendance?month=" + m)).data.clocks);
      return all;
    };
    const first = await until("Telegram status", async () => (await records()).find((c) => c.telegram === "sent"));
    assert.deepEqual([first.employee, first.kind, first.source, first.device, first.distance, first.photo], [keo, "in", "scan", "Pixel 9", 11, true]);
    const post = sent.find((x) => x.url.endsWith("/sendPhoto"));
    for (const part of ["-1001", "Keo So Phea", "Pixel 9", "IP:", "យឺត", "maps?q=11.5565,104.9282", "workplace.jpg"])
      assert.ok(post.body.includes(part), part);
    const image = await books("GET", `/api/attendance/${first.id}/photo`);
    assert.equal(image.type, "image/jpeg");
    assert.equal(Buffer.from(image.data).toString("base64"), JPEG);

    // Leaving; and Telegram failing never loses the record.
    refuse = true;
    r = await phone("POST", "/api/scan/open", { code: await code() });
    assert.equal(r.data.next, "out");
    r = await phone("POST", "/api/scan/clock", { ...scan, ticket: r.data.ticket, kind: "out" });
    assert.equal(r.status, 200);
    const out = await until("failed status", async () => (await records()).find((c) => c.telegram === "failed"));
    assert.deepEqual([out.kind, out.date], ["out", first.date]);
    r = await admin("POST", "/api/attendance/telegram", { action: "test" });
    assert.deepEqual([r.status, r.data.detail], [400, "chat not found"]);
    refuse = false;

    // Added by hand, on fixed dates: 14 minutes is on time, 15 is late, and a
    // 00:00 start belongs to the next date when arriving just before.
    const byHand = (employee, date, time, kind = "in") => books("POST", "/api/attendance", { employee, date, time, kind, note: "forgot phone" });
    await admin("POST", "/api/employees", { id: pisey, name: "Man Pisey", team: "cleaner", workStart: "08:00", workEnd: "17:00" });
    const at = (x, date, kind = "in") => x.data.clocks.find((c) => c.employee === pisey && c.date === date && c.kind === kind);
    assert.equal(at(await byHand(pisey, "2026-10-05", "08:14"), "2026-10-05").late, 0);
    assert.equal(at(await byHand(pisey, "2026-10-06", "08:15"), "2026-10-06").late, 15);
    await byHand(pisey, "2026-10-05", "12:00", "out");
    r = await byHand(pisey, "2026-10-05", "13:00"); // back from a break: not late
    assert.deepEqual(r.data.clocks.filter((c) => c.date === "2026-10-05").map((c) => c.late), [0, 0, 0]);
    await admin("POST", "/api/employees", { id: pisey, name: "Man Pisey", team: "cleaner", workStart: "00:00", workEnd: "08:00" });
    r = await byHand(pisey, "2026-10-09", "23:50");
    assert.equal(at(r, "2026-10-10").late, 0);
    r = await byHand(pisey, "2026-10-10", "08:05", "out");
    const manual = at(r, "2026-10-10", "out");
    assert.deepEqual([manual.source, manual.by, manual.note], ["manual", "books", "forgot phone"]);
    assert.equal((await byHand(pisey, "2099-01-01", "08:00")).status, 400);
    assert.equal((await byHand(pisey, "2026-02-31", "08:00")).status, 400);

    // Covering a shift. Pisey works 08:00–16:00 and covers the night of the
    // 21st: arriving at 23:55 is outside usual hours, never "late".
    await admin("POST", "/api/employees", { id: pisey, name: "Man Pisey", team: "cleaner", workStart: "08:00", workEnd: "16:00" });
    const cover = (date, start, end = "") => books("PUT", "/api/attendance/shifts", { employee: pisey, date, start, end, note: "night cover" });
    const list = (x) => x.data.clocks.filter((c) => c.employee === pisey && c.date >= "2026-10-19" && c.date <= "2026-10-23")
      .map((c) => [c.date.slice(8), c.kind, c.late, c.off]);
    await byHand(pisey, "2026-10-20", "08:00");
    await byHand(pisey, "2026-10-20", "16:00", "out");
    await byHand(pisey, "2026-10-22", "13:30"); // more than 4 hours after 08:00
    r = await byHand(pisey, "2026-10-22", "16:00", "out");
    assert.deepEqual(list(r).slice(-2), [["22", "in", null, true], ["22", "out", 0, false]]);
    await byHand(pisey, "2026-10-20", "23:55");
    r = await byHand(pisey, "2026-10-21", "08:00", "out");
    const own = [["20", "in", 0, false], ["20", "out", 0, false]], rest = [["22", "in", null, true], ["22", "out", 0, false]];
    assert.deepEqual(list(r), [...own, ["20", "in", 0, false], ["20", "out", 0, false], ...rest]);
    // Set afterwards, the night moves to its own date; undoing puts it back.
    r = await cover("2026-10-21", "00:00", "08:00");
    assert.deepEqual(list(r), [...own, ["21", "in", 0, false], ["21", "out", 0, false], ...rest]);
    assert.deepEqual(r.data.changes, [{ employee: pisey, date: "2026-10-21", start: "00:00", end: "08:00", note: "night cover", by: "books" }]);
    r = await cover("2026-10-22", "13:00", "16:00");
    assert.deepEqual(list(r).at(-2), ["22", "in", 30, false]);
    await cover("2026-10-22", "");
    assert.deepEqual(list(await cover("2026-10-21", "")), [...own, ["20", "in", 0, false], ["20", "out", 0, false], ...rest]);
    // Set in advance, someone late for the covered shift is late.
    await cover("2026-10-14", "00:00", "08:00");
    r = await byHand(pisey, "2026-10-14", "00:20");
    assert.equal(at(r, "2026-10-14").late, 20);
    await books("DELETE", "/api/attendance/" + at(r, "2026-10-14").id);
    // On the 16th nobody set it: outside usual hours, and Telegram says so.
    r = await byHand(pisey, "2026-10-15", "23:55");
    assert.deepEqual([at(r, "2026-10-15").late, at(r, "2026-10-15").off], [null, true]);
    await until("cover notice", () => sent.some((x) => x.body.includes("ក្រៅម៉ោងធម្មតា")));
    for (const c of r.data.clocks.filter((c) => c.employee === pisey && c.date > "2026-10-10")) await books("DELETE", "/api/attendance/" + c.id);
    assert.equal((await cover("2026-10-21", "24:00")).status, 400);
    assert.equal((await desk("PUT", "/api/attendance/shifts", {})).status, 403);

    // Removing hides the entry and tells the group who did it.
    r = await books("DELETE", "/api/attendance/" + manual.id);
    assert.ok(!r.data.clocks.some((c) => c.id === manual.id));
    await until("removal message", () => sent.some((x) => x.body.includes("លុប") && x.body.includes("books")));
    assert.equal((await admin("DELETE", "/api/employees/" + keo)).data.problem, "hasPayroll");

    // An unlinked phone, or a former employee's phone, stops working.
    await admin("DELETE", "/api/attendance/phones/" + keo);
    assert.equal((await phone("POST", "/api/scan/open", { code: await code() })).status, 403);

    /* ---------- in the browser ---------- */
    const errors = [];
    const watch = (p) => { p.setDefaultTimeout(8000); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept()); };
    const desktop = await browser.newContext({ timezoneId: "Asia/Phnom_Penh", viewport: { width: 1440, height: 900 } });
    await desktop.addInitScript(() => { if (!localStorage.lang) localStorage.lang = "en"; });
    const p = await desktop.newPage();
    watch(p);
    await p.goto(BASE);
    await p.fill(".loginCard [name=username]", "admin");
    await p.fill(".loginCard [name=password]", "admin-pass-1");
    await p.locator(".loginCard .primary").click();
    const go = (name) => p.locator("nav button", { hasText: name }).first().click();
    const tab = (name) => p.locator(".attendanceTabs button", { hasText: name }).click();
    await go("Attendance");
    await tab("Phones");
    await p.locator(".phoneRow", { hasText: "Keo So Phea" }).getByText("Link phone").click();
    const linkUrl = await read(p.locator(".linking .qr"));

    const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
      geolocation: { ...HOTEL, accuracy: 9 }, permissions: ["geolocation"], timezoneId: "Asia/Phnom_Penh" });
    await mobile.addInitScript(() => { if (location.protocol !== "about:" && !localStorage.lang) localStorage.lang = "en"; });
    const m = await mobile.newPage();
    watch(m);
    await m.goto(linkUrl);
    await m.getByText("Agree and link").click();
    await m.getByText("This phone is linked.").waitFor();
    await p.locator(".linking").waitFor({ state: "detached" }); // the screen notices
    await tab("QR code");
    const shots = process.env.SHOTS;
    await p.locator(".codeScreen .qr[aria-label]").waitFor();
    if (shots) await p.screenshot({ path: shots + "/a-code.png" });
    const scanUrl = await read(p.locator(".codeScreen .qr[aria-label]"));
    await m.goto("about:blank");
    await m.goto(scanUrl);
    await m.getByText("Location found").waitFor();
    assert.ok(await m.getByRole("button", { name: "Out", exact: true }).isDisabled()); // no photo yet
    await m.setInputFiles("input[type=file]", "public/images/logo.png");
    await m.locator(".scanPhoto img").waitFor();
    if (shots) await m.screenshot({ path: shots + "/a-scan.png" });
    await m.getByRole("button", { name: "In", exact: true }).click();
    await m.locator(".scanDone, .scanError").first().waitFor();
    assert.match(await m.locator(".scanCard").innerText(), /Clocked in/);
    if (shots) await m.screenshot({ path: shots + "/a-done.png" });
    assert.equal(await m.evaluate(() => document.documentElement.scrollWidth), 390);

    await tab("Day");
    await p.fill(".tools input[type=date]", first.date);
    const row = p.locator(".clockRow", { hasText: "Keo So Phea" });
    await row.locator(".clocks li").nth(2).waitFor();
    assert.match(await row.innerText(), /4[01] min late/);
    if (shots) await p.screenshot({ path: shots + "/a-day.png" });
    await p.fill(".tools input[type=date]", "2026-10-28");
    const cleaner = p.locator(".clockRow", { hasText: "Man Pisey" });
    await cleaner.getByText("Change hours").click();
    await cleaner.getByRole("button", { name: "Night", exact: true }).click();
    await cleaner.locator("[name=note]").fill("covering for Sokha");
    if (shots) await p.screenshot({ path: shots + "/a-cover.png" });
    await cleaner.getByRole("button", { name: "Save", exact: true }).click();
    await cleaner.getByText("Hours changed for this day").waitFor();
    assert.match(await cleaner.innerText(), /00:00–08:00[\s\S]*covering for Sokha/);
    await p.fill(".tools input[type=date]", first.date);
    await tab("Month");
    await p.locator(".attendanceSheet").waitFor();
    if (shots) await p.screenshot({ path: shots + "/a-month.png" });
    await tab("Setup");
    await p.getByText("Find group").click();
    await p.getByText("ICON Staff (-1001)").click();
    if (shots) await p.screenshot({ path: shots + "/a-setup.png" });

    // Payroll takes the days from attendance: October has three of Pisey's.
    await go("Payroll");
    await p.fill("input[type=month]", "2026-10");
    await p.locator(".payrollSheet").waitFor();
    await p.getByText("Fill days from attendance").click();
    await p.getByText("Saved", { exact: true }).waitFor();
    const line = p.locator(".payrollSheet tbody tr", { hasText: "Man Pisey" });
    assert.equal(await line.getByLabel("Days worked", { exact: true }).inputValue(), "3");
    assert.equal(await line.getByLabel("Days off", { exact: true }).inputValue(), "24"); // 5–31 October

    if (shots) {
      await p.setViewportSize({ width: 390, height: 844 });
      await p.evaluate(() => (localStorage.lang = "km"));
      await p.reload();
      await p.locator(".moreButton").click();
      await p.locator(".moreMenu button", { hasText: "វត្តមាន" }).click();
      await p.locator(".clockRow").first().waitFor();
      await p.screenshot({ path: shots + "/a-day-mobile.png" });
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
    }
    assert.deepEqual(errors, []);
    console.log("Attendance: phones, QR code, location, lateness, manual entries, Telegram, payroll days passed");
  } finally {
    await browser.close();
    telegram.close();
  }
})().catch((e) => { console.error(e); process.exit(1); });
