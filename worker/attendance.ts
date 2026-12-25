/* Clocking in and out. The hotel screen shows a QR code that changes every
   30 seconds. An employee scans it with the one phone linked to them, and the
   phone sends its location and a photo of the workplace. The time is always
   the server's. Every entry is also sent to the hotel's Telegram group. */
import {
  dayAt,
  isTime,
  metres,
  moment,
  schedule,
  timeAt,
  type Change,
  type Clock,
  type Kind,
} from "../src/clock";
import {
  body,
  fail,
  hex,
  isDay,
  isInt,
  json,
  oneOf,
  sameText,
  sha256,
  text,
  type Env,
} from "./lib";

const WINDOW = 30_000; // how long each QR code is shown
const TICKET = 5 * 60_000; // time to take the photo after scanning
const LINK = 15 * 60_000;
const HOUR = 3_600_000;
const PHOTO_DAYS = 90;
const MAX_PHOTO = 900_000; // base64 characters
const KINDS = ["in", "out"] as const;
const COOKIE = "icon_phone";

interface Settings {
  secret: string;
  lat: number | null;
  lng: number | null;
  radius: number;
  grace: number;
  chat: string;
}
const load = async (env: Env) =>
  (await env.DB.prepare("SELECT * FROM attendance_settings WHERE id = 1").first<Settings>())!;

async function sign(secret: string, value: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}
const newToken = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const isToken = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v);

/* ---------- the QR code on the hotel screen ---------- */

const codeFor = async (secret: string, n: number) => (await sign(secret, "code:" + n)).slice(0, 24);
export async function clockCode(env: Env) {
  const now = Date.now();
  const n = Math.floor(now / WINDOW);
  return { code: await codeFor((await load(env)).secret, n), expiresIn: (n + 1) * WINDOW - now };
}

/* ---------- linking phones ---------- */

export async function linkPhone(env: Env, employee: number) {
  const found = await env.DB.prepare("SELECT id FROM employees WHERE id = ? AND active = 1").bind(employee).first();
  if (!found) fail(404, "notFound");
  const token = newToken();
  await env.DB.prepare(
    `INSERT INTO attendance_links (employee, token_hash, expires_at) VALUES (?, ?, ?)
     ON CONFLICT (employee) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at`,
  )
    .bind(employee, await sha256(token), Date.now() + LINK)
    .run();
  return { token, minutes: LINK / 60_000 };
}
export async function unlinkPhone(env: Env, employee: number) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM attendance_devices WHERE employee = ?").bind(employee),
    env.DB.prepare("DELETE FROM attendance_links WHERE employee = ?").bind(employee),
  ]);
}

/* ---------- requests from employees' phones ---------- */

interface Phone {
  employee: number;
  token_hash: string;
  name: string;
  work_start: string;
}
async function phoneOf(req: Request, env: Env): Promise<Phone> {
  const token = (req.headers.get("Cookie") ?? "")
    .split(";")
    .map((part) => part.trim().split("="))
    .find(([k]) => k === COOKIE)?.[1];
  if (!isToken(token)) return fail(403, "phoneNotLinked");
  const row = await env.DB.prepare(
    `SELECT d.employee, d.token_hash, e.name, e.work_start FROM attendance_devices d
     JOIN employees e ON e.id = d.employee WHERE d.token_hash = ? AND e.active = 1`,
  )
    .bind(await sha256(token))
    .first<Phone>();
  return row ?? fail(403, "phoneNotLinked");
}
/* The latest entry, unless it is too old to belong to the current day of
   work (someone forgot to clock out yesterday). */
const latest = (env: Env, employee: number, before: number) =>
  env.DB.prepare(
    `SELECT kind, at, date FROM attendance WHERE employee = ? AND removed_by IS NULL
     AND at <= ? AND at > ? ORDER BY at DESC, id DESC LIMIT 1`,
  )
    .bind(employee, before, before - 16 * HOUR)
    .first<{ kind: Kind; at: number; date: string }>();

export async function publicScan(req: Request, env: Env, ctx: ExecutionContext, path: string): Promise<Response> {
  if (Number(req.headers.get("Content-Length") ?? 0) > MAX_PHOTO + 10_000) fail(413, "invalid");
  const data = await body(req);

  if (path === "/api/scan/link") {
    if (!isToken(data.token)) fail(400, "linkExpired");
    // Deleting the code is what claims it, so it can only be used once.
    const link = await env.DB.prepare(
      "DELETE FROM attendance_links WHERE token_hash = ? AND expires_at > ? RETURNING employee",
    )
      .bind(await sha256(data.token), Date.now())
      .first<{ employee: number }>();
    if (!link) return fail(410, "linkExpired");
    const token = newToken();
    await env.DB.prepare(
      `INSERT INTO attendance_devices (employee, token_hash, device, linked_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (employee) DO UPDATE SET token_hash = excluded.token_hash,
         device = excluded.device, linked_at = excluded.linked_at`,
    )
      .bind(link.employee, await sha256(token), text(data.device, 120) || "?", Date.now())
      .run();
    const e = await env.DB.prepare("SELECT name FROM employees WHERE id = ?").bind(link.employee).first<{ name: string }>();
    return json({ name: e!.name }, 200, {
      "Set-Cookie": `${COOKIE}=${token}; Path=/api/scan; HttpOnly; Secure; SameSite=Strict; Max-Age=34560000`,
    });
  }

  const phone = await phoneOf(req, env);
  const set = await load(env);

  /* Right after scanning: swap the QR code, which is about to change, for a
     ticket that leaves time to take the photo. Only this phone can use it. */
  if (path === "/api/scan/open") {
    const n = Math.floor(Date.now() / WINDOW);
    const codes = await Promise.all([codeFor(set.secret, n), codeFor(set.secret, n - 1)]);
    const code = text(data.code, 64);
    if (!codes.some((c) => sameText(c, code))) fail(410, "codeExpired");
    const expires = Date.now() + TICKET;
    const last = await latest(env, phone.employee, Date.now());
    return json({
      name: phone.name,
      ticket: `${expires}.${await sign(set.secret, `ticket:${phone.token_hash}:${expires}`)}`,
      next: last?.kind === "in" ? "out" : "in",
    });
  }

  if (path === "/api/scan/clock") {
    const [expires, signature = ""] = text(data.ticket, 120).split(".");
    if (
      !(Number(expires) > Date.now()) ||
      !sameText(signature, await sign(set.secret, `ticket:${phone.token_hash}:${expires}`))
    )
      fail(410, "codeExpired");
    const kind = oneOf(data.kind, KINDS);
    const image = photoInput(data.photo);
    const finite = (v: unknown, max: number): v is number =>
      typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max;
    if (!finite(data.lat, 90) || !finite(data.lng, 180) || !finite(data.accuracy, 1e8)) fail(400, "noLocation");
    const here = { lat: data.lat as number, lng: data.lng as number };
    let distance: number | null = null;
    if (set.lat !== null && set.lng !== null) {
      distance = Math.round(metres(here, { lat: set.lat, lng: set.lng }));
      // Indoors a phone can be off by its stated accuracy; allow some of it.
      if (distance > set.radius + Math.min(data.accuracy, 100)) fail(403, "tooFar", { distance });
    }
    const now = Date.now();
    const last = await latest(env, phone.employee, now);
    if (last?.kind === kind) fail(422, "alreadyDone", { time: timeAt(last.at) });
    const entry = await insert(env, set, {
      employee: phone.employee,
      start: phone.work_start,
      kind,
      at: now,
      open: last,
      source: "scan",
      by: "",
      note: "",
      ...here,
      accuracy: Math.round(data.accuracy),
      distance,
      ip: req.headers.get("CF-Connecting-IP") ?? "",
      device: text(data.device, 120),
    });
    await env.DB.batch([
      env.DB.prepare("INSERT INTO attendance_photos (attendance, at, data) VALUES (?, ?, ?)").bind(entry.id, now, image),
      env.DB.prepare("DELETE FROM attendance_photos WHERE at < ?").bind(now - PHOTO_DAYS * 24 * HOUR),
    ]);
    ctx.waitUntil(notify(env, set, entry, phone.name, image));
    return json({ name: phone.name, kind, time: timeAt(now), late: entry.late });
  }
  return fail(404, "notFound");
}

function photoInput(v: unknown): Uint8Array {
  if (typeof v !== "string" || !v || v.length > MAX_PHOTO) return fail(400, "invalid");
  let raw = "";
  try {
    raw = atob(v);
  } catch {
    fail(400, "invalid");
  }
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) fail(400, "invalid"); // JPEG only
  return bytes;
}

/* ---------- saving entries ---------- */

type Entry = Omit<Clock, "id" | "date" | "late" | "off" | "telegram" | "photo"> & {
  start: string;
  open: { kind: Kind; date: string } | null; // the entry just before this one
};
type Placed = Pick<Entry, "kind" | "at" | "open" | "start">;
/* The working day, lateness and "outside their hours" of one entry. */
function place(e: Placed, changed: Record<string, string>, grace: number) {
  const plan = schedule(e.at, e.start, changed);
  // Clocking out belongs to the day that was begun.
  if (e.kind === "out") return { date: e.open?.kind === "in" ? e.open.date : plan.date, late: 0, off: false };
  const late = plan.minutes === null ? null : plan.minutes >= grace ? plan.minutes : 0;
  return { date: plan.date, late, off: plan.off };
}
async function changedStarts(env: Env, employee: number, at: number) {
  const rows = await env.DB.prepare(
    "SELECT date, work_start FROM attendance_shifts WHERE employee = ? AND date BETWEEN ? AND ?",
  )
    .bind(employee, dayAt(at - 72 * HOUR), dayAt(at + 72 * HOUR))
    .all<{ date: string; work_start: string }>();
  return Object.fromEntries(rows.results.map((r) => [r.date, r.work_start]));
}
async function insert(env: Env, set: Settings, e: Entry) {
  const placed = place(e, await changedStarts(env, e.employee, e.at), set.grace);
  const { date } = placed;
  const earlier = await env.DB.prepare(
    "SELECT 1 FROM attendance WHERE employee = ? AND date = ? AND kind = 'in' AND at < ? AND removed_by IS NULL LIMIT 1",
  )
    .bind(e.employee, date, e.at)
    .first();
  // Coming back from a break is neither late nor outside their hours.
  const late = earlier ? 0 : placed.late;
  const off = placed.off && !earlier;
  // A double tap must not record twice.
  const row = await env.DB.prepare(
    `INSERT INTO attendance (employee, kind, at, date, late, source, by_name, note, lat, lng, accuracy, distance, ip, device, off)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15
     WHERE (SELECT kind FROM attendance WHERE employee = ?1 AND removed_by IS NULL
       AND at BETWEEN ?3 - 5000 AND ?3 + 5000 ORDER BY at DESC, id DESC LIMIT 1) IS NOT ?2
     RETURNING id`,
  )
    .bind(e.employee, e.kind, e.at, date, late, e.source, e.by, e.note, e.lat, e.lng, e.accuracy, e.distance, e.ip, e.device, off ? 1 : 0)
    .first<{ id: number }>();
  if (!row) return fail(422, "alreadyDone", { time: timeAt(e.at) });
  return { ...e, id: row.id, date, late, off };
}

/* Different hours for one day (covering a shift, swapping). They can be set
   before or after the work: entries around that day are worked out again. */
export async function saveChange(env: Env, by: string, data: Record<string, any>) {
  if (!isInt(data.employee) || !isDay(data.date) || dayAt(moment(data.date, "12:00")) !== data.date) fail(400, "invalid");
  const who = await env.DB.prepare("SELECT work_start FROM employees WHERE id = ?")
    .bind(data.employee)
    .first<{ work_start: string }>();
  if (!who) return fail(404, "notFound");
  if (!data.start)
    await env.DB.prepare("DELETE FROM attendance_shifts WHERE employee = ? AND date = ?").bind(data.employee, data.date).run();
  else {
    if (!isTime(data.start) || (data.end && !isTime(data.end))) fail(400, "invalid");
    await env.DB.prepare(
      `INSERT INTO attendance_shifts (employee, date, work_start, work_end, note, by_name) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (employee, date) DO UPDATE SET work_start = excluded.work_start, work_end = excluded.work_end,
         note = excluded.note, by_name = excluded.by_name`,
    )
      .bind(data.employee, data.date, data.start, data.end || "", text(data.note, 200), by)
      .run();
  }
  const from = moment(data.date, "00:00") - 24 * HOUR;
  const to = moment(data.date, "00:00") + 48 * HOUR;
  const { grace } = await load(env);
  const changed = await changedStarts(env, data.employee, moment(data.date, "12:00"));
  const rows = await env.DB.prepare(
    "SELECT id, kind, at FROM attendance WHERE employee = ? AND at BETWEEN ? AND ? AND removed_by IS NULL ORDER BY at, id",
  )
    .bind(data.employee, from, to)
    .all<{ id: number; kind: Kind; at: number }>();
  let open: { kind: Kind; at: number; date: string } | null = await latest(env, data.employee, from - 1);
  const begun = new Set<string>(open ? [open.date] : []);
  const updates = rows.results.map((r) => {
    if (open && r.at - open.at >= 16 * HOUR) open = null;
    const p = place({ ...r, open, start: who.work_start }, changed, grace);
    const again = begun.has(p.date);
    if (r.kind === "in") begun.add(p.date);
    open = { kind: r.kind, at: r.at, date: p.date };
    return env.DB.prepare("UPDATE attendance SET date = ?, late = ?, off = ? WHERE id = ?").bind(
      p.date, again ? 0 : p.late, p.off && !again ? 1 : 0, r.id,
    );
  });
  if (updates.length) await env.DB.batch(updates);
  return attendance(env, data.date.slice(0, 7));
}

/* Admin or Accountant records it for someone (no phone, or forgot). */
export async function saveManual(env: Env, ctx: ExecutionContext, by: string, data: Record<string, any>) {
  if (!isInt(data.employee) || !isDay(data.date) || !isTime(data.time)) fail(400, "invalid");
  const at = moment(data.date, data.time);
  if (!Number.isFinite(at) || dayAt(at) !== data.date || at > Date.now() + 60_000) fail(400, "invalid");
  const who = await env.DB.prepare("SELECT name, work_start FROM employees WHERE id = ?")
    .bind(data.employee)
    .first<{ name: string; work_start: string }>();
  if (!who) return fail(404, "notFound");
  const set = await load(env);
  const entry = await insert(env, set, {
    employee: data.employee,
    start: who.work_start,
    kind: oneOf(data.kind, KINDS),
    at,
    open: await latest(env, data.employee, at),
    source: "manual",
    by,
    note: text(data.note, 200),
    lat: null,
    lng: null,
    accuracy: null,
    distance: null,
    ip: "",
    device: "",
  });
  ctx.waitUntil(notify(env, set, entry, who.name));
  return attendance(env, entry.date.slice(0, 7));
}

/* A wrong entry is hidden, not erased: who removed it stays recorded. */
export async function removeClock(env: Env, ctx: ExecutionContext, by: string, id: number) {
  const row = await env.DB.prepare(
    "UPDATE attendance SET removed_by = ? WHERE id = ? AND removed_by IS NULL RETURNING employee, kind, at, date",
  )
    .bind(by, id)
    .first<{ employee: number; kind: Kind; at: number; date: string }>();
  if (!row) return fail(404, "notFound");
  const who = await env.DB.prepare("SELECT name FROM employees WHERE id = ?").bind(row.employee).first<{ name: string }>();
  const set = await load(env);
  if (set.chat && env.TELEGRAM_BOT_TOKEN)
    ctx.waitUntil(
      telegram(env, "sendMessage", {
        chat_id: set.chat,
        text: `🗑 លុបកំណត់ត្រា «${kindName[row.kind]}»\n👤 ${who?.name}\n🕗 ${when(row.at)}\n✍️ ដោយ ${by}`,
      }).catch(() => {}),
    );
  return attendance(env, row.date.slice(0, 7));
}

/* ---------- records ---------- */

export async function attendance(env: Env, month: string) {
  const [rows, first, shifts] = await env.DB.batch([
    env.DB.prepare(
      `SELECT a.*, p.attendance IS NOT NULL AS photo FROM attendance a
       LEFT JOIN attendance_photos p ON p.attendance = a.id
       WHERE a.date BETWEEN ? AND ? AND a.removed_by IS NULL ORDER BY a.at, a.id`,
    ).bind(month + "-01", month + "-31"),
    env.DB.prepare("SELECT MIN(date) AS since FROM attendance WHERE removed_by IS NULL"),
    env.DB.prepare(
      `SELECT employee, date, work_start AS start, work_end AS "end", note, by_name AS "by"
       FROM attendance_shifts WHERE date BETWEEN ? AND ?`,
    ).bind(month + "-01", month + "-31"),
  ]);
  return {
    month,
    since: (first.results[0] as { since: string | null }).since,
    changes: shifts.results as unknown as Change[],
    clocks: (rows.results as unknown as (Omit<Clock, "by" | "photo"> & { by_name: string; photo: number })[]).map(
      (r): Clock => ({
        id: r.id,
        employee: r.employee,
        kind: r.kind,
        at: r.at,
        date: r.date,
        late: r.late,
        off: !!r.off,
        source: r.source,
        by: r.by_name,
        note: r.note,
        lat: r.lat,
        lng: r.lng,
        accuracy: r.accuracy,
        distance: r.distance,
        ip: r.ip,
        device: r.device,
        telegram: r.telegram,
        photo: !!r.photo,
      }),
    ),
  };
}
export async function photo(env: Env, id: number) {
  const row = await env.DB.prepare("SELECT data FROM attendance_photos WHERE attendance = ?").bind(id).first<{ data: number[] }>();
  if (!row) return fail(404, "notFound");
  return new Response(new Uint8Array(row.data), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}

/* ---------- settings ---------- */

export async function settings(env: Env) {
  const { lat, lng, radius, grace, chat } = await load(env);
  return { lat, lng, radius, grace, chat, bot: !!env.TELEGRAM_BOT_TOKEN };
}
export async function saveSettings(env: Env, data: Record<string, any>) {
  const { lat, lng, radius, grace } = data;
  const none = lat === null && lng === null;
  const ok = (v: unknown, max: number) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= max;
  if (!none && !(ok(lat, 90) && ok(lng, 180))) fail(400, "invalid");
  if (!isInt(radius) || radius < 20 || radius > 5000 || !isInt(grace) || grace < 1 || grace > 240) fail(400, "invalid");
  const chat = text(data.chat, 40);
  if (chat && !/^(-?\d+|@\w+)$/.test(chat)) fail(400, "invalid");
  await env.DB.prepare("UPDATE attendance_settings SET lat = ?, lng = ?, radius = ?, grace = ?, chat = ? WHERE id = 1")
    .bind(lat, lng, radius, grace, chat)
    .run();
  return settings(env);
}

/* ---------- Telegram ---------- */

/* The bot token is part of the address, so errors never include the address. */
async function telegram(env: Env, method: string, data: Record<string, unknown> | FormData): Promise<any> {
  let reply: { ok: boolean; result?: unknown; description?: string };
  try {
    const res = await fetch(`${env.TELEGRAM_API ?? "https://api.telegram.org"}/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
      method: "POST",
      ...(data instanceof FormData
        ? { body: data }
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) }),
      signal: AbortSignal.timeout(15_000),
    });
    reply = await res.json();
  } catch {
    throw Error("no answer from Telegram");
  }
  if (!reply.ok) throw Error(reply.description ?? "refused");
  return reply.result;
}

const kindName = { in: "ចូលធ្វើការ", out: "ចេញពីធ្វើការ" };
const when = (at: number) => `${timeAt(at)} · ${dayAt(at).split("-").reverse().join("/")}`;
async function notify(
  env: Env,
  set: Settings,
  e: Entry & { id: number; late: number | null; off: boolean },
  name: string,
  image?: Uint8Array,
) {
  if (!set.chat || !env.TELEGRAM_BOT_TOKEN) return;
  const lines = [
    `${e.kind === "in" ? "🟢" : "🔴"} ${kindName[e.kind]}`,
    `👤 ${name}`,
    `🕗 ${when(e.at)}`,
    e.kind === "in" && e.late ? `⚠️ យឺត ${e.late} នាទី` : "",
    e.off ? "🔄 ក្រៅម៉ោងធម្មតា (អាចជំនួសវេន)" : "",
    e.source === "manual" ? `✍️ កត់ដោយ ${e.by}${e.note ? " – " + e.note : ""}` : "",
    e.device ? `📱 ${e.device}` : "",
    e.ip ? `🌐 IP: ${e.ip}` : "",
    e.lat !== null
      ? `📍 ${e.distance !== null ? `${e.distance} ម៉ែត្រពីសណ្ឋាគារ ` : ""}(±${e.accuracy} ម៉ែត្រ)\nhttps://www.google.com/maps?q=${e.lat},${e.lng}`
      : "",
  ];
  const message = lines.filter(Boolean).join("\n");
  let status = "sent";
  try {
    if (image) {
      const form = new FormData();
      form.append("chat_id", set.chat);
      form.append("caption", message);
      form.append("photo", new Blob([image as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }), "workplace.jpg");
      await telegram(env, "sendPhoto", form);
    } else await telegram(env, "sendMessage", { chat_id: set.chat, text: message });
  } catch (error) {
    status = "failed";
    console.error("Telegram:", (error as Error).message);
  }
  await env.DB.prepare("UPDATE attendance SET telegram = ? WHERE id = ?").bind(status, e.id).run();
}

/* Setup help: list the groups the bot was added to, or send a test message. */
export async function telegramTool(env: Env, data: Record<string, any>) {
  const action = oneOf(data.action, ["find", "test"] as const);
  if (!env.TELEGRAM_BOT_TOKEN) fail(400, "telegram", { detail: "TELEGRAM_BOT_TOKEN" });
  try {
    if (action === "test") {
      await telegram(env, "sendMessage", {
        chat_id: (await load(env)).chat,
        text: "✅ ICON Hotel: ការជូនដំណឹងវត្តមានបុគ្គលិកដំណើរការហើយ។",
      });
      return { ok: true };
    }
    const updates = (await telegram(env, "getUpdates", { allowed_updates: ["message", "my_chat_member"] })) as Record<
      string,
      { chat?: { id: number; type: string; title?: string } }
    >[];
    const chats = new Map<number, string>();
    for (const u of updates) {
      const chat = (u.message ?? u.my_chat_member)?.chat;
      if (chat && chat.type !== "private") chats.set(chat.id, chat.title ?? "");
    }
    return { chats: [...chats].map(([id, title]) => ({ id: String(id), title })) };
  } catch (e) {
    return fail(400, "telegram", { detail: (e as Error).message });
  }
}
