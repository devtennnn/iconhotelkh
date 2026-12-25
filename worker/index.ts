/* ICON Hotel API: a Cloudflare Worker in front of the D1 database.
   Requests to /api/* come here; everything else is served from public/.

   The server is the authority: it checks the session and the role on every
   request, sets booking rates from the room (as the app always did), never
   sends a rate an account may not see, and applies each change atomically,
   refusing it if someone else changed the same rows first. */
import {
  alternate,
  initialHotel,
  live,
  nights,
  type Booking,
  type Rates,
  type Room,
} from "../src/model";
import {
  access,
  defaultPrices,
  MIN_PASSWORD,
  normalise,
  roles,
  type Action,
  type Prices,
  type Role,
} from "../src/auth";
import type { LogAction, Shift } from "../src/shifts";
import {
  body,
  Fail,
  fail,
  hex,
  isDay,
  isInt,
  isNum,
  json,
  oneOf,
  sameText,
  sha256,
  text,
  type Env,
} from "./lib";
import {
  attendance,
  clockCode,
  linkPhone,
  photo,
  publicScan,
  removeClock,
  saveChange,
  saveManual,
  saveSettings,
  settings,
  telegramTool,
  unlinkPhone,
} from "./attendance";
import { isTime } from "../src/clock";


/* ---------- time and shifts (Cambodia, UTC+7, no daylight saving) ---------- */

function shiftKey(now = new Date()) {
  const local = new Date(now.getTime() + 7 * 3600_000);
  const h = local.getUTCHours();
  const shift: Shift = h < 8 ? "night" : h < 16 ? "morning" : "afternoon";
  return { date: local.toISOString().slice(0, 10), shift };
}

/* ---------- passwords and sessions ---------- */

// 100,000 is the most PBKDF2 iterations Cloudflare Workers allow.
async function hashPassword(password: string, salt: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: new TextEncoder().encode(salt),
      iterations: 100_000,
    },
    key,
    256,
  );
  return hex(bits);
}
const SESSION_HOURS = 12;
const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;
const COOKIE = "icon_session";

function cookieValue(req: Request) {
  const raw = req.headers.get("Cookie") ?? "";
  for (const part of raw.split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === COOKIE) return v.join("=");
  }
  return "";
}
// A browser-session cookie: it also ends when the browser is closed.
const sessionCookie = (token: string) =>
  `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Strict`;
const clearCookie = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

async function newSession(env: Env, userId: number) {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const statement = env.DB.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
  ).bind(await sha256(token), userId, Date.now() + SESSION_HOURS * 3600_000);
  return { token, statement };
}

interface UserRow {
  id: number;
  name: string;
  username: string;
  role: Role;
  salt: string;
  hash: string;
  active: number;
  shift: Shift | null;
  prices: Prices;
  failed_logins: number;
  locked_until: number;
}
interface Me {
  id: number;
  name: string;
  username: string;
  role: Role;
  shift: Shift | null;
  prices: Prices;
  tokenHash: string;
}

async function currentUser(req: Request, env: Env): Promise<Me> {
  const token = cookieValue(req);
  if (!/^[0-9a-f]{64}$/.test(token)) fail(401, "signedOut");
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(
    `SELECT u.*, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1`,
  )
    .bind(tokenHash, Date.now())
    .first<UserRow & { expires_at: number }>();
  if (!row) return fail(401, "signedOut");
  // Keep a session in use alive; an idle one ends 6 to 12 hours later.
  if (row.expires_at - Date.now() < (SESSION_HOURS / 2) * 3600_000)
    await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE token_hash = ?")
      .bind(Date.now() + SESSION_HOURS * 3600_000, tokenHash)
      .run();
  return {
    id: row.id,
    name: row.name,
    username: row.username,
    role: row.role,
    shift: row.shift,
    prices: row.prices,
    tokenHash,
  };
}
const can = (me: Me, action: Action) => access[me.role].actions.includes(action);
function need(me: Me, action: Action) {
  if (!can(me, action)) fail(403, "forbidden");
}

/* ---------- rows and what each account may see ---------- */

interface RoomRow {
  id: number;
  num: number;
  floor: number;
  type: string;
  rate: number;
  second_rate: number | null;
  state: Room["state"];
  version: number;
}
interface BookingRow {
  id: number;
  room: number;
  num: number | null;
  name: string;
  phone: string;
  start: string;
  end: string;
  checkout: string | null;
  state: Booking["state"];
  rate: number;
  second_rate: number | null;
  version: number;
  approved: number;
}
const roomOf = (r: RoomRow): Room => ({
  id: r.id,
  num: r.num,
  floor: r.floor,
  type: r.type,
  rate: r.rate,
  secondRate: r.second_rate,
  state: r.state,
  version: r.version,
});
function bookingOf(b: BookingRow): Booking {
  const out: Booking = {
    id: b.id,
    room: b.room,
    name: b.name,
    phone: b.phone,
    start: b.start,
    end: b.end,
    state: b.state,
    rate: b.rate,
    secondRate: b.second_rate,
    version: b.version,
    approved: !!b.approved,
  };
  if (b.num !== null) out.num = b.num;
  if (b.checkout) out.checkout = b.checkout;
  return out;
}
/* An account limited to one rate receives only that rate. A Second-only
   account gets the Second rate in both fields, so every screen shows it. */
function visible<T extends Rates>(item: T, prices: Prices): T {
  if (prices === "both") return item;
  if (prices === "main") return { ...item, secondRate: null };
  const second = alternate(item);
  return { ...item, rate: second, secondRate: second };
}

const PROFILE_KEYS = [
  "address",
  "phone",
  "email",
  "website",
  "tin",
  "bank",
  "note",
  "vat",
  "khr",
] as const;

async function load(env: Env) {
  const [rooms, bookings] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM rooms ORDER BY num"),
    env.DB.prepare("SELECT * FROM bookings ORDER BY id"),
  ]);
  return {
    rooms: (rooms.results as unknown as RoomRow[]).map(roomOf),
    bookings: (bookings.results as unknown as BookingRow[]).map(bookingOf),
  };
}

/* Everything the app needs after sign-in, filtered for this account. */
async function state(env: Env, me: Me) {
  const [rooms, bookings, snapshot, users, profile] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM rooms ORDER BY num"),
    env.DB.prepare("SELECT * FROM bookings ORDER BY id"),
    env.DB.prepare("SELECT rooms, bookings FROM snapshots ORDER BY id DESC LIMIT 1"),
    env.DB.prepare(
      "SELECT id, name, username, role, active, shift, prices FROM users ORDER BY id",
    ),
    env.DB.prepare("SELECT data FROM profile WHERE id = 1"),
  ]);
  const p = me.prices;
  // A Second-only account never receives bookings an admin has not approved.
  const shown = (b: Booking) => p !== "second" || !!b.approved;
  const last = snapshot.results[0] as { rooms: string; bookings: string } | undefined;
  const admin = me.role === "admin";
  return {
    me: {
      id: me.id,
      name: me.name,
      username: me.username,
      role: me.role,
      active: true,
      prices: me.prices,
      ...(me.shift ? { shift: me.shift } : {}),
    },
    rooms: (rooms.results as unknown as RoomRow[]).map((r) => visible(roomOf(r), p)),
    bookings: (bookings.results as unknown as BookingRow[])
      .map(bookingOf)
      .filter(shown)
      .map((b) => visible(b, p)),
    recovery: last
      ? [
          {
            rooms: (JSON.parse(last.rooms) as Room[]).map((r) => visible(r, p)),
            bookings: (JSON.parse(last.bookings) as Booking[])
              .filter(shown)
              .map((b) => visible(b, p)),
          },
        ]
      : [],
    // Staff see each other's names and shifts; only admins see usernames
    // and price settings.
    users: (
      users.results as unknown as Pick<
        UserRow,
        "id" | "name" | "username" | "role" | "active" | "shift" | "prices"
      >[]
    ).map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      active: !!u.active,
      ...(u.shift ? { shift: u.shift } : {}),
      ...(admin ? { username: u.username, prices: u.prices } : {}),
    })),
    profile: profile.results[0]
      ? JSON.parse((profile.results[0] as { data: string }).data)
      : {},
  };
}

/* ---------- activity log ---------- */

const LOG_ACTIONS: LogAction[] = [
  "book",
  "checkin",
  "edit",
  "checkout",
  "cancel",
  "payment",
  "paymentRemoved",
  "room",
];
interface LogInput {
  action: LogAction;
  booking?: number;
  guest?: string;
  room?: number | string;
  amount?: number;
  secondAmount?: number;
  method?: string;
  state?: number;
}
function logInput(v: unknown): LogInput | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== "object") return fail(400, "invalid");
  const e = v as Record<string, unknown>;
  const out: LogInput = { action: oneOf(e.action, LOG_ACTIONS) };
  if (e.booking !== undefined) out.booking = isInt(e.booking) ? e.booking : fail(400, "invalid");
  if (e.guest !== undefined) out.guest = text(e.guest);
  if (e.room !== undefined)
    out.room =
      isInt(e.room) || typeof e.room === "string" ? String(e.room).slice(0, 20) : fail(400, "invalid");
  // Check-out amounts are worked out by the server from the stored rates.
  if (e.amount !== undefined && out.action !== "checkout")
    out.amount = isInt(e.amount) ? e.amount : fail(400, "invalid");
  if (e.method !== undefined) out.method = text(e.method, 20);
  if (e.state !== undefined) out.state = isInt(e.state) ? e.state : fail(400, "invalid");
  return out;
}
function logStatement(env: Env, me: Me, e: LogInput) {
  const now = new Date();
  const { date, shift } = shiftKey(now);
  return env.DB.prepare(
    `INSERT INTO log (at, date, shift, user, name, role, action, booking, guest,
     room, amount, second_amount, method, state)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    now.toISOString(),
    date,
    shift,
    me.id,
    me.name,
    me.role,
    e.action,
    e.booking ?? null,
    e.guest ?? null,
    e.room === undefined ? null : String(e.room),
    e.amount ?? null,
    e.secondAmount ?? null,
    e.method ?? null,
    e.state ?? null,
  );
}
interface LogRow {
  id: number;
  at: string;
  date: string;
  shift: Shift;
  user: number;
  name: string;
  role: Role;
  action: LogAction;
  booking: number | null;
  guest: string | null;
  room: string | null;
  amount: number | null;
  second_amount: number | null;
  method: string | null;
  state: number | null;
}
/* A check-out amount depends on the rate, so each account receives only the
   amount for the prices it may see. Payments are real money and are shown as
   recorded. */
const eventOf = (prices: Prices) => (r: LogRow) => {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(r)) if (v !== null && k !== "second_amount") out[k] = v;
  if (r.room !== null && /^\d+$/.test(r.room)) out.room = Number(r.room);
  if (r.action === "checkout") {
    if (prices === "second") {
      if (r.second_amount === null) delete out.amount;
      else out.amount = r.second_amount;
    } else if (prices === "both" && r.second_amount !== null) out.secondAmount = r.second_amount;
  }
  return out;
};

/* ---------- atomic writes ---------- */

/* Run statements as one transaction. Guard statements insert 1 when a
   condition holds and 0 when it does not; a 0 violates the CHECK on the guard
   table, so D1 rolls the whole batch back. */
async function atomic(env: Env, statements: D1PreparedStatement[]) {
  try {
    await env.DB.batch([...statements, env.DB.prepare("DELETE FROM guard")]);
  } catch (e) {
    if (String(e).includes("CHECK constraint failed")) fail(409, "conflict");
    if (String(e).includes("UNIQUE constraint failed")) fail(409, "conflict");
    throw e;
  }
}
const guard = (env: Env, sql: string, ...values: unknown[]) =>
  env.DB.prepare(`INSERT INTO guard (ok) ${sql}`).bind(...values);
const sameVersion = (env: Env, table: "rooms" | "bookings", id: number, version: number) =>
  guard(env, `SELECT COUNT(*) FROM ${table} WHERE id = ? AND version = ?`, id, version);

/* ---------- hotel records ---------- */

type Change<T> = { put?: T[]; delete?: { id: number; version: number }[] };

function roomInput(v: unknown) {
  if (!v || typeof v !== "object") return fail(400, "invalid");
  const r = v as Record<string, unknown>;
  if (!isInt(r.id) || !isInt(r.num) || r.num < 1 || !isInt(r.floor)) fail(400, "invalid");
  if (r.version !== undefined && !isInt(r.version)) fail(400, "invalid");
  return {
    id: r.id as number,
    num: r.num as number,
    floor: r.floor as number,
    type: text(r.type, 60, true),
    rate: isNum(r.rate) ? r.rate : null,
    secondRate: r.secondRate === null || r.secondRate === undefined ? null : isNum(r.secondRate) ? r.secondRate : fail(400, "invalid"),
    state: [0, 3, 4].includes(r.state as number) ? (r.state as Room["state"]) : fail(400, "invalid"),
    version: r.version as number | undefined,
  };
}
function bookingInput(v: unknown) {
  if (!v || typeof v !== "object") return fail(400, "invalid");
  const b = v as Record<string, unknown>;
  if (!isInt(b.id) || !isInt(b.room) || !isDay(b.start) || !isDay(b.end)) fail(400, "invalid");
  if ((b.end as string) <= (b.start as string)) fail(400, "invalid");
  if (b.checkout !== undefined && b.checkout !== null && !isDay(b.checkout)) fail(400, "invalid");
  if (b.num !== undefined && b.num !== null && !isInt(b.num)) fail(400, "invalid");
  if (b.version !== undefined && !isInt(b.version)) fail(400, "invalid");
  return {
    id: b.id as number,
    room: b.room as number,
    num: (b.num ?? null) as number | null,
    name: text(b.name, 120, true),
    phone: text(b.phone, 40),
    start: b.start as string,
    end: b.end as string,
    checkout: (b.checkout ?? null) as string | null,
    state: [1, 2, 5, 6].includes(b.state as number) ? (b.state as Booking["state"]) : fail(400, "invalid"),
    version: b.version as number | undefined,
  };
}
const list = (v: unknown) => (v === undefined ? [] : Array.isArray(v) ? v : fail(400, "invalid"));
function deletions(v: unknown) {
  return list(v).map((d) =>
    d && isInt(d.id) && isInt(d.version) ? { id: d.id as number, version: d.version as number } : fail(400, "invalid"),
  );
}

/* Apply one save from the app: rooms and bookings added, changed or removed,
   with the log entry for it. Returns the new state. */
async function saveHotel(env: Env, me: Me, data: Record<string, any>) {
  const roomChange = (data.rooms ?? {}) as Change<unknown>;
  const bookingChange = (data.bookings ?? {}) as Change<unknown>;
  const roomPuts = list(roomChange.put).map(roomInput);
  const roomDeletes = deletions(roomChange.delete);
  const bookingPuts = list(bookingChange.put).map(bookingInput);
  const bookingDeletes = deletions(bookingChange.delete);
  const event = logInput(data.log);
  const remap = data.remap;
  if (remap !== undefined && !(Array.isArray(remap) && remap.length === 2 && remap.every(isInt)))
    fail(400, "invalid");

  const admin = me.role === "admin";
  // A log entry is only kept together with the change it describes.
  if (event && !roomPuts.length && !bookingPuts.length && !roomDeletes.length && !bookingDeletes.length)
    fail(400, "invalid");
  if (!admin && (roomDeletes.length || bookingDeletes.length || remap)) fail(403, "forbidden");
  if (bookingPuts.length) need(me, "book");
  if (roomPuts.length && !can(me, "roomState") && !can(me, "editRooms")) fail(403, "forbidden");

  const current = await load(env);
  // A booking made from the Second view is approved for Second as it is made.
  const madeInSecond = me.prices === "second" || (me.prices === "both" && data.second === true);
  const roomsById = new Map(current.rooms.map((r) => [r.id, r]));
  const bookingsById = new Map(current.bookings.map((b) => [b.id, b]));
  const statements: D1PreparedStatement[] = [];

  // Every row the app changes must still be as the app last saw it.
  const check = (table: "rooms" | "bookings", existing: { version?: number } | undefined, version?: number, id?: number) => {
    if (existing ? existing.version !== version : version !== undefined) fail(409, "conflict");
    statements.push(
      existing
        ? sameVersion(env, table, id!, version!)
        : guard(env, `SELECT COUNT(*) = 0 FROM ${table} WHERE id = ?`, id),
    );
  };

  const nextRooms = new Map(roomsById);
  for (const d of roomDeletes) {
    check("rooms", roomsById.get(d.id), d.version, d.id);
    nextRooms.delete(d.id);
    statements.push(env.DB.prepare("DELETE FROM rooms WHERE id = ?").bind(d.id));
  }
  for (const r of roomPuts) {
    const old = roomsById.get(r.id);
    check("rooms", old, r.version, r.id);
    if (!admin) {
      // Reception only changes a room's status.
      if (!old) fail(403, "forbidden");
      need(me, "roomState");
      nextRooms.set(r.id, { ...old!, state: r.state });
      statements.push(
        env.DB.prepare("UPDATE rooms SET state = ?, version = version + 1 WHERE id = ?").bind(r.state, r.id),
      );
      continue;
    }
    // A rate this admin cannot see is kept as it is.
    let rate = old?.rate ?? null;
    let second = old?.secondRate ?? null;
    if (me.prices !== "second") rate = r.rate;
    if (me.prices === "both") second = r.secondRate;
    if (me.prices === "second") {
      if (r.secondRate !== null) second = r.secondRate;
      rate ??= second;
    }
    if (rate === null) fail(400, "invalid");
    const room: Room = { id: r.id, num: r.num, floor: r.floor, type: r.type, rate: rate!, secondRate: second, state: r.state };
    nextRooms.set(r.id, room);
    statements.push(
      old
        ? env.DB.prepare(
            "UPDATE rooms SET num = ?, floor = ?, type = ?, rate = ?, second_rate = ?, state = ?, version = version + 1 WHERE id = ?",
          ).bind(room.num, room.floor, room.type, room.rate, room.secondRate ?? null, room.state, room.id)
        : env.DB.prepare(
            "INSERT INTO rooms (id, num, floor, type, rate, second_rate, state) VALUES (?, ?, ?, ?, ?, ?, ?)",
          ).bind(room.id, room.num, room.floor, room.type, room.rate, room.secondRate ?? null, room.state),
    );
  }
  const nums = [...nextRooms.values()].map((r) => r.num);
  if (new Set(nums).size !== nums.length) fail(409, "duplicateRoom");

  const nextBookings = new Map(bookingsById);
  for (const d of bookingDeletes) {
    check("bookings", bookingsById.get(d.id), d.version, d.id);
    nextBookings.delete(d.id);
    statements.push(env.DB.prepare("DELETE FROM bookings WHERE id = ?").bind(d.id));
  }
  const written: Booking[] = [];
  for (const b of bookingPuts) {
    const old = bookingsById.get(b.id);
    // A Second-only account cannot see, so cannot change, an unapproved booking.
    if (old && me.prices === "second" && !old.approved) fail(404, "notFound");
    check("bookings", old, b.version, b.id);
    const room = nextRooms.get(b.room);
    // Rates come from the room while a stay is active and when it ends, so
    // a finished stay keeps the rates it ended with.
    let rate = old?.rate;
    let second = old?.secondRate ?? null;
    if (room && (live(b as Booking) || (old && live(old)))) {
      rate = room.rate;
      second = alternate(room);
    }
    if (rate === undefined) fail(409, "roomDeleted");
    if (live(b as Booking) && !room) fail(409, "roomDeleted");
    if (b.state === 1 && old?.state !== 1 && room?.state) fail(409, "notReady");
    const approved = old ? !!old.approved : madeInSecond;
    const booking: Booking = { ...b, num: b.num ?? undefined, checkout: b.checkout ?? undefined, rate: rate!, secondRate: second, approved };
    nextBookings.set(b.id, booking);
    written.push(booking);
    statements.push(
      env.DB.prepare(
        `INSERT INTO bookings (id, room, num, name, phone, start, end, checkout, state, rate, second_rate, approved)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET room = excluded.room, num = excluded.num,
           name = excluded.name, phone = excluded.phone, start = excluded.start,
           end = excluded.end, checkout = excluded.checkout, state = excluded.state,
           rate = excluded.rate, second_rate = excluded.second_rate,
           version = bookings.version + 1`,
      ).bind(b.id, b.room, b.num, b.name, b.phone, b.start, b.end, b.checkout, b.state, rate, second, approved ? 1 : 0),
    );
  }

  // The same overlap rule as the app, checked again on the saved data.
  const all = [...nextBookings.values()];
  for (const b of written)
    if (
      live(b) &&
      all.some(
        (x) => x.id !== b.id && x.room === b.room && live(x) &&
          ((x.start < b.end && b.start < x.end) || (x.state === 1 && b.state === 1)),
      )
    )
      fail(409, "unavailable");
  for (const id of roomDeletes.map((d) => d.id))
    if (all.some((b) => b.room === id && live(b))) fail(409, "roomInUse");
  for (const b of written)
    if (live(b))
      statements.push(
        guard(
          env,
          `SELECT COUNT(*) = 0 FROM bookings x WHERE x.id <> ? AND x.room = ? AND x.state IN (1, 2)
           AND ((x.start < ? AND ? < x.end) OR (x.state = 1 AND ? = 1))`,
          b.id, b.room, b.end, b.start, b.state,
        ),
      );
  if (roomPuts.length) statements.push(guard(env, "SELECT COUNT(*) = COUNT(DISTINCT num) FROM rooms"));

  // An edited sample room gets a permanent ID: saved guest lists follow it.
  if (remap) {
    const [from, to] = remap as [number, number];
    const snaps = await env.DB.prepare("SELECT id, rooms, bookings FROM snapshots").all<{ id: number; rooms: string; bookings: string }>();
    for (const s of snaps.results) {
      const rooms = (JSON.parse(s.rooms) as Room[]).map((r) => (r.id === from ? { ...r, id: to } : r));
      const bookings = (JSON.parse(s.bookings) as Booking[]).map((b) => (b.room === from ? { ...b, room: to } : b));
      statements.push(
        env.DB.prepare("UPDATE snapshots SET rooms = ?, bookings = ? WHERE id = ?").bind(JSON.stringify(rooms), JSON.stringify(bookings), s.id),
      );
    }
  }
  if (event?.action === "checkout") {
    // The amount at each rate, from the rates the server stored for the stay.
    const stay = written.find((b) => b.id === event.booking && b.state === 5);
    if (stay) {
      event.amount = Math.round(stay.rate * 100) * nights(stay);
      event.secondAmount = Math.round(alternate(stay) * 100) * nights(stay);
    }
  }
  if (event) statements.push(logStatement(env, me, event));
  // A payment taken with a new booking is saved with it, or not at all.
  if (data.payment !== undefined) {
    need(me, "invoiceEdit");
    const pay = await paymentInput(env, data.payment as Record<string, unknown>);
    const stay = written.find((b) => b.id === event?.booking);
    if (!stay || bookingsById.has(stay.id) || (event?.action !== "book" && event?.action !== "checkin")) fail(400, "invalid");
    statements.push(
      paymentStatement(env, me, stay!.id, pay),
      logStatement(env, me, { action: "payment", amount: pay.amount, method: pay.method, booking: stay!.id, guest: stay!.name, room: nextRooms.get(stay!.room)?.num ?? undefined }),
    );
  }
  if (statements.length) await atomic(env, statements);
  return state(env, me);
}

/* Clear guest list: keep every room and booking in a snapshot, then empty
   the bookings and mark every room ready. */
async function clearGuests(env: Env, me: Me) {
  need(me, "clearGuests");
  const rooms = await env.DB.prepare("SELECT * FROM rooms").all<RoomRow>();
  const bookings = await env.DB.prepare("SELECT * FROM bookings").all<BookingRow>();
  const sum = (rows: { version: number }[]) => rows.reduce((s, r) => s + r.version, 0);
  await atomic(env, [
    // Nothing may change between reading and clearing.
    guard(env, "SELECT COUNT(*) = ? AND COALESCE(SUM(version), 0) = ? FROM bookings", bookings.results.length, sum(bookings.results)),
    guard(env, "SELECT COUNT(*) = ? AND COALESCE(SUM(version), 0) = ? FROM rooms", rooms.results.length, sum(rooms.results)),
    env.DB.prepare("INSERT INTO snapshots (rooms, bookings, at) VALUES (?, ?, ?)").bind(
      JSON.stringify(rooms.results.map(roomOf)),
      JSON.stringify(bookings.results.map(bookingOf)),
      new Date().toISOString(),
    ),
    env.DB.prepare("DELETE FROM bookings"),
    env.DB.prepare("UPDATE rooms SET state = 0, version = version + 1 WHERE state <> 0"),
  ]);
  return state(env, me);
}

async function restoreGuests(env: Env, me: Me) {
  need(me, "clearGuests");
  const snap = await env.DB.prepare("SELECT * FROM snapshots ORDER BY id DESC LIMIT 1").first<{ id: number; rooms: string; bookings: string }>();
  if (!snap) return fail(409, "nothingToRestore");
  const current = await load(env);
  if (current.bookings.length || current.rooms.some((r) => r.state)) fail(409, "busy");
  const rooms = JSON.parse(snap.rooms) as Room[];
  const bookings = JSON.parse(snap.bookings) as Booking[];
  const ids = new Set(current.rooms.map((r) => r.id));
  if (bookings.some((b) => live(b) && !ids.has(b.room))) fail(409, "roomDeleted");
  const statements = [
    guard(env, "SELECT COUNT(*) = 0 FROM bookings"),
    guard(env, "SELECT COUNT(*) = 1 FROM snapshots WHERE id = ?", snap.id),
    ...bookings.map((b) =>
      env.DB.prepare(
        `INSERT INTO bookings (id, room, num, name, phone, start, end, checkout, state, rate, second_rate, version, approved)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(b.id, b.room, b.num ?? null, b.name, b.phone ?? "", b.start, b.end, b.checkout ?? null, b.state, b.rate, b.secondRate ?? null, (b.version ?? 1) + 1, b.approved ? 1 : 0),
    ),
    ...rooms
      .filter((r) => r.state && ids.has(r.id))
      .map((r) => env.DB.prepare("UPDATE rooms SET state = ?, version = version + 1 WHERE id = ?").bind(r.state, r.id)),
    env.DB.prepare("DELETE FROM snapshots WHERE id = ?").bind(snap.id),
  ];
  await atomic(env, statements);
  return state(env, me);
}

/* ---------- invoices ---------- */

const METHODS = ["cash", "bank", "khqr", "card"];
/* A payment from the app: dollars as `amount` (cents), or riel as `riel`,
   which the server converts at the riel rate in the hotel details. */
async function paymentInput(env: Env, data: Record<string, unknown>) {
  const method = oneOf(data?.method, METHODS);
  if (data?.riel !== undefined) {
    const riel = isInt(data.riel) && (data.riel as number) > 0 && (data.riel as number) < 1e13 ? (data.riel as number) : fail(400, "invalid");
    const row = await env.DB.prepare("SELECT data FROM profile WHERE id = 1").first<{ data: string }>();
    const rate = Math.max(0, parseFloat(row ? JSON.parse(row.data).khr : "") || 0);
    if (!rate) fail(400, "invalid");
    const amount = Math.round((riel / rate) * 100);
    if (amount < 1) fail(400, "invalid");
    return { amount, method, riel };
  }
  const amount = isInt(data?.amount) && (data.amount as number) > 0 && (data.amount as number) < 1e10 ? (data.amount as number) : fail(400, "invalid");
  return { amount, method, riel: null as number | null };
}
function paymentStatement(env: Env, me: Me, booking: number, pay: { amount: number; method: string; riel: number | null }) {
  const now = new Date();
  return env.DB.prepare("INSERT INTO payments (id, booking_id, amount, method, at, by_name, shift, riel) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(
    now.getTime() * 1000 + Math.floor(Math.random() * 1000), booking, pay.amount, pay.method, now.toISOString(), me.name, shiftKey(now).shift, pay.riel,
  );
}
async function invoiceBooking(env: Env, me: Me, id: number) {
  const b = await env.DB.prepare("SELECT * FROM bookings WHERE id = ?").bind(id).first<BookingRow>();
  // A Second-only account has no access to bookings not approved for Second.
  if (!b || (me.prices === "second" && !b.approved)) return fail(404, "notFound");
  return b;
}
async function sheet(env: Env, id: number) {
  const [inv, pay] = await env.DB.batch([
    env.DB.prepare("SELECT extras, discount FROM invoices WHERE booking_id = ?").bind(id),
    env.DB.prepare("SELECT id, amount, method, at, by_name, shift, riel FROM payments WHERE booking_id = ? ORDER BY id").bind(id),
  ]);
  const row = inv.results[0] as { extras: string; discount: string } | undefined;
  return {
    extras: row ? JSON.parse(row.extras) : [],
    discount: row?.discount ?? "",
    payments: (pay.results as { id: number; amount: number; method: string; at: string; by_name: string; shift: Shift | null; riel: number | null }[]).map((p) => ({
      id: p.id,
      amount: p.amount,
      method: p.method,
      at: p.at,
      by: p.by_name,
      ...(p.shift ? { shift: p.shift } : {}),
      ...(p.riel ? { riel: p.riel } : {}),
    })),
  };
}
function extrasInput(v: unknown) {
  return list(v)
    .slice(0, 100)
    .map((x) =>
      x && typeof x === "object"
        ? { desc: text(x.desc, 200), qty: text(x.qty, 20), price: text(x.price, 20) }
        : fail(400, "invalid"),
    );
}

/* ---------- Second view approval ---------- */

/* Admin approves bookings for the Second view, or takes approval back. The
   booking itself is unchanged (same record, same version), so nobody's open
   edit is refused because of an approval. */
async function setApproval(env: Env, me: Me, data: Record<string, any>) {
  need(me, "approve");
  const ids = list(data.ids);
  if (!ids.length || ids.length > 2000 || !ids.every(isInt) || typeof data.approved !== "boolean") fail(400, "invalid");
  const flag = data.approved ? 1 : 0;
  const statements = [...new Set(ids as number[])].map((id) =>
    env.DB.prepare("UPDATE bookings SET approved = ? WHERE id = ?").bind(flag, id),
  );
  await env.DB.batch(statements);
  return state(env, me);
}

/* ---------- employees and payroll (Admin and Accountant) ---------- */

/* Employees are hotel staff for payroll, separate from sign-in accounts.
   Their phone, bank account and ID card are only sent to roles with the
   "payroll" action. */
interface EmployeeRow {
  id: number;
  name: string;
  team: "staff" | "cleaner";
  position: string;
  phone: string;
  aba: string;
  id_card: string;
  start: string | null;
  end: string | null;
  salary: number;
  note: string;
  active: number;
  work_start: string;
  work_end: string;
  device: string | null;
}
const employeeOf = (e: EmployeeRow) => ({
  id: e.id,
  name: e.name,
  team: e.team,
  position: e.position,
  phone: e.phone,
  aba: e.aba,
  idCard: e.id_card,
  start: e.start ?? "",
  end: e.end ?? "",
  salary: e.salary,
  note: e.note,
  active: !!e.active,
  workStart: e.work_start,
  workEnd: e.work_end,
  device: e.device ?? "", // the phone linked for clocking in
});
async function employees(env: Env) {
  const rows = await env.DB.prepare(
    `SELECT e.*, d.device FROM employees e LEFT JOIN attendance_devices d ON d.employee = e.id
     ORDER BY e.team = 'cleaner', e.id`,
  ).all<EmployeeRow>();
  const links = await env.DB.prepare("SELECT employee FROM attendance_links WHERE expires_at > ?").bind(Date.now()).all<{ employee: number }>();
  return { employees: rows.results.map(employeeOf), linking: links.results.map((l) => l.employee) };
}
const cents = (v: unknown) => (isInt(v) && v >= 0 && v < 1e10 ? v : fail(400, "invalid"));
const days = (v: unknown) => (isNum(v) && v <= 366 ? v : fail(400, "invalid"));
const dayOrNull = (v: unknown) => (v === undefined || v === null || v === "" ? null : isDay(v) ? v : fail(400, "invalid"));

async function saveEmployee(env: Env, me: Me, data: Record<string, any>) {
  need(me, "payroll");
  const id = data.id === undefined ? Date.now() : isInt(data.id) ? (data.id as number) : fail(400, "invalid");
  const e = {
    name: text(data.name, 120, true),
    team: oneOf(data.team, ["staff", "cleaner"] as const),
    position: text(data.position, 60),
    phone: text(data.phone, 40),
    aba: text(data.aba, 40),
    idCard: text(data.idCard, 40),
    start: dayOrNull(data.start),
    end: dayOrNull(data.end),
    salary: cents(data.salary ?? 0),
    note: text(data.note, 500),
    active: data.active === undefined ? true : !!data.active,
    workStart: data.workStart ? (isTime(data.workStart) ? data.workStart : fail(400, "invalid")) : "",
    workEnd: data.workEnd ? (isTime(data.workEnd) ? data.workEnd : fail(400, "invalid")) : "",
  };
  await env.DB.prepare(
    `INSERT INTO employees (id, name, team, position, phone, aba, id_card, start, end, salary, note, active, work_start, work_end)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (id) DO UPDATE SET name = excluded.name, team = excluded.team,
       position = excluded.position, phone = excluded.phone, aba = excluded.aba,
       id_card = excluded.id_card, start = excluded.start, end = excluded.end,
       salary = excluded.salary, note = excluded.note, active = excluded.active,
       work_start = excluded.work_start, work_end = excluded.work_end`,
  )
    .bind(id, e.name, e.team, e.position, e.phone, e.aba, e.idCard, e.start, e.end, e.salary, e.note, e.active ? 1 : 0, e.workStart, e.workEnd)
    .run();
  return employees(env);
}

/* An employee with salary or attendance history is kept: disable them instead. */
async function deleteEmployee(env: Env, me: Me, id: number) {
  need(me, "payroll");
  const used = await env.DB.prepare(
    "SELECT (SELECT COUNT(*) FROM payroll WHERE employee = ?1) + (SELECT COUNT(*) FROM attendance WHERE employee = ?1) AS n",
  ).bind(id).first<{ n: number }>();
  if (used?.n) fail(409, "hasPayroll");
  await env.DB.prepare("DELETE FROM employees WHERE id = ?").bind(id).run();
  return employees(env);
}

const isMonth = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
interface PayRow {
  employee: number;
  rest_days: number;
  work_days: number;
  holiday_days: number;
  holiday_pay: number;
  salary: number;
  advance: number;
  loan: number;
}
async function payroll(env: Env, month: string) {
  const rows = await env.DB.prepare("SELECT * FROM payroll WHERE month = ?").bind(month).all<PayRow>();
  return {
    month,
    rows: rows.results.map((r) => ({
      employee: r.employee,
      restDays: r.rest_days,
      workDays: r.work_days,
      holidayDays: r.holiday_days,
      holidayPay: r.holiday_pay,
      salary: r.salary,
      advance: r.advance,
      loan: r.loan,
    })),
  };
}
async function savePayroll(env: Env, me: Me, data: Record<string, any>) {
  need(me, "payroll");
  const month = isMonth(data.month) ? data.month : fail(400, "invalid");
  const rows = list(data.rows);
  if (rows.length > 500) fail(400, "invalid");
  const ids = new Set(
    (await env.DB.prepare("SELECT id FROM employees").all<{ id: number }>()).results.map((r) => r.id),
  );
  const statements = rows.map((r: Record<string, unknown>) => {
    if (!r || !isInt(r.employee) || !ids.has(r.employee)) fail(400, "invalid");
    return env.DB.prepare(
      `INSERT INTO payroll (month, employee, rest_days, work_days, holiday_days, holiday_pay, salary, advance, loan)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (month, employee) DO UPDATE SET rest_days = excluded.rest_days,
         work_days = excluded.work_days, holiday_days = excluded.holiday_days,
         holiday_pay = excluded.holiday_pay, salary = excluded.salary,
         advance = excluded.advance, loan = excluded.loan`,
    ).bind(
      month, r.employee, days(r.restDays ?? 0), days(r.workDays ?? 0), days(r.holidayDays ?? 0),
      cents(r.holidayPay ?? 0), cents(r.salary ?? 0), cents(r.advance ?? 0), cents(r.loan ?? 0),
    );
  });
  if (statements.length) await env.DB.batch(statements);
  return payroll(env, month);
}

/* ---------- staff accounts ---------- */

async function saveUser(env: Env, me: Me, data: Record<string, any>) {
  need(me, "users");
  const id = data.id === undefined ? undefined : isInt(data.id) ? (data.id as number) : fail(400, "invalid");
  const users = (await env.DB.prepare("SELECT * FROM users").all<UserRow>()).results;
  const old = id === undefined ? undefined : users.find((u) => u.id === id) ?? fail(404, "notFound");
  const role = oneOf(data.role, roles);
  const next = {
    id: old?.id ?? Date.now(),
    name: text(data.name, 80, true),
    username: normalise(text(data.username, 40, true)),
    role,
    active: data.active === undefined ? (old ? !!old.active : true) : !!data.active,
    shift: data.shift ? oneOf(data.shift, ["morning", "afternoon", "night"] as const) : null,
    prices: data.prices ? oneOf(data.prices, ["main", "second", "both"] as const) : defaultPrices(role),
  };
  const password = data.password ? text(data.password, 200) : "";
  if ((!old || data.password) && (data.password ?? "").length < MIN_PASSWORD) fail(400, "invalid");
  if (users.some((u) => u.username === next.username && u.id !== next.id)) fail(409, "usernameTaken");
  if (old && old.id === me.id && !next.active) fail(409, "self");
  const after = users.filter((u) => u.id !== next.id).map((u) => ({ role: u.role, active: !!u.active }));
  after.push({ role: next.role, active: next.active });
  if (!after.some((u) => u.role === "admin" && u.active)) fail(409, "lastAdmin");

  let salt = old?.salt;
  let hash = old?.hash;
  if (password) {
    salt = hex(crypto.getRandomValues(new Uint8Array(16)));
    hash = await hashPassword(data.password, salt);
  }
  const statements = [
    old
      ? env.DB.prepare(
          "UPDATE users SET name = ?, username = ?, role = ?, active = ?, shift = ?, prices = ?, salt = ?, hash = ?, failed_logins = 0, locked_until = 0 WHERE id = ?",
        ).bind(next.name, next.username, next.role, next.active ? 1 : 0, next.shift, next.prices, salt, hash, next.id)
      : env.DB.prepare(
          "INSERT INTO users (id, name, username, role, active, shift, prices, salt, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        ).bind(next.id, next.name, next.username, next.role, next.active ? 1 : 0, next.shift, next.prices, salt, hash),
    // Keep at least one active admin, even if two admins save at once.
    guard(env, "SELECT COUNT(*) > 0 FROM users WHERE role = 'admin' AND active = 1"),
  ];
  // A disabled account or a new password signs that person out everywhere
  // (except this admin's own session when changing their own password).
  if (old && (!next.active || password))
    statements.push(
      env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?").bind(next.id, me.tokenHash),
    );
  await atomic(env, statements);
  return state(env, me.id === next.id ? { ...me, name: next.name, username: next.username, role: next.role, shift: next.shift, prices: next.prices } : me);
}

async function deleteUser(env: Env, me: Me, id: number) {
  need(me, "users");
  if (id === me.id) fail(409, "self");
  const target = await env.DB.prepare("SELECT id FROM users WHERE id = ?").bind(id).first();
  if (!target) fail(404, "notFound");
  await atomic(env, [
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(id),
    env.DB.prepare("DELETE FROM users WHERE id = ?").bind(id),
    guard(env, "SELECT COUNT(*) > 0 FROM users WHERE role = 'admin' AND active = 1"),
  ]);
  return state(env, me);
}

/* ---------- sign-in ---------- */

async function login(env: Env, data: Record<string, any>) {
  const username = normalise(text(data.username, 40));
  const password = typeof data.password === "string" ? data.password.slice(0, 200) : "";
  const user = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(username).first<UserRow>();
  const now = Date.now();
  if (user && user.locked_until > now)
    fail(429, "locked", { minutes: Math.ceil((user.locked_until - now) / 60_000) });
  // Hash even for an unknown name, so timing does not reveal valid usernames.
  const hash = await hashPassword(password, user?.salt ?? "0".repeat(32));
  if (!user || !sameText(hash, user.hash)) {
    if (user) {
      const failures = user.failed_logins + 1;
      await env.DB.prepare("UPDATE users SET failed_logins = ?, locked_until = ? WHERE id = ?")
        .bind(failures >= LOCK_AFTER ? 0 : failures, failures >= LOCK_AFTER ? now + LOCK_MINUTES * 60_000 : 0, user.id)
        .run();
    }
    return fail(401, "badLogin");
  }
  if (!user.active) return fail(403, "disabled");
  const session = await newSession(env, user.id);
  await env.DB.batch([
    env.DB.prepare("UPDATE users SET failed_logins = 0, locked_until = 0 WHERE id = ?").bind(user.id),
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
    session.statement,
  ]);
  return session.token;
}

/* First run: create the administrator and the sample rooms. */
async function setup(env: Env, data: Record<string, any>) {
  const name = text(data.name, 80, true);
  const username = normalise(text(data.username, 40, true));
  const password = typeof data.password === "string" ? data.password : "";
  if (password.length < MIN_PASSWORD || password.length > 200) fail(400, "invalid");
  const exists = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
  if (exists?.n) fail(409, "setupDone");
  const id = Date.now();
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const session = await newSession(env, id);
  const rooms = (await env.DB.prepare("SELECT COUNT(*) AS n FROM rooms").first<{ n: number }>())?.n
    ? []
    : initialHotel().rooms;
  try {
    await atomic(env, [
      guard(env, "SELECT COUNT(*) = 0 FROM users"),
      env.DB.prepare(
        "INSERT INTO users (id, name, username, role, active, prices, salt, hash) VALUES (?, ?, ?, 'admin', 1, 'both', ?, ?)",
      ).bind(id, name, username, salt, await hashPassword(password, salt)),
      ...rooms.map((r) =>
        env.DB.prepare("INSERT INTO rooms (id, num, floor, type, rate, second_rate, state) VALUES (?, ?, ?, ?, ?, ?, ?)").bind(
          r.id, r.num, r.floor, r.type, r.rate, r.secondRate ?? null, r.state,
        ),
      ),
      session.statement,
    ]);
  } catch (e) {
    if (e instanceof Fail) fail(409, "setupDone");
    throw e;
  }
  return session.token;
}

/* ---------- routing ---------- */

async function handle(req: Request, env: Env, url: URL, ctx: ExecutionContext): Promise<Response> {
  const path = url.pathname.replace(/\/+$/, "");
  const method = req.method;
  const route = (m: string, p: string) => method === m && path === p;

  if (route("POST", "/api/setup")) {
    const token = await setup(env, await body(req));
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token) });
  }
  if (route("POST", "/api/login")) {
    const token = await login(env, await body(req));
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token) });
  }
  if (route("POST", "/api/logout")) {
    const token = cookieValue(req);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
    return json({ ok: true }, 200, { "Set-Cookie": clearCookie });
  }

  // Employees' phones: no sign-in, but a phone linked by the hotel.
  if (method === "POST" && path.startsWith("/api/scan/")) return publicScan(req, env, ctx, path);

  let me: Me;
  try {
    me = await currentUser(req, env);
  } catch (e) {
    // The sign-in screen needs to know whether to show first-time setup.
    if (e instanceof Fail && route("GET", "/api/state")) {
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
      return json({ problem: "signedOut", setup: !n?.n }, 401);
    }
    throw e;
  }

  if (route("GET", "/api/state")) return json(await state(env, me));
  if (route("POST", "/api/hotel")) return json(await saveHotel(env, me, await body(req)));
  if (route("POST", "/api/guests/clear")) return json(await clearGuests(env, me));
  if (route("POST", "/api/guests/restore")) return json(await restoreGuests(env, me));
  if (route("POST", "/api/approvals")) return json(await setApproval(env, me, await body(req)));

  // Second view: Second-only accounts always, other accounts when they ask
  // for it. Activity and payments of unapproved bookings are left out.
  const secondView = me.prices === "second" || (me.prices === "both" && url.searchParams.get("view") === "second");

  if (route("PUT", "/api/profile")) {
    need(me, "hotelDetails");
    const data = await body(req);
    const profile = Object.fromEntries(PROFILE_KEYS.map((k) => [k, text(data[k], 2000)]));
    await env.DB.prepare("INSERT INTO profile (id, data) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET data = excluded.data")
      .bind(JSON.stringify(profile))
      .run();
    return json({ profile });
  }

  if (route("GET", "/api/log")) {
    const booking = url.searchParams.get("booking");
    const date = url.searchParams.get("date");
    const shift = url.searchParams.get("shift");
    const rows = booking
      ? await env.DB.prepare("SELECT * FROM log WHERE booking = ? ORDER BY id").bind(Number(booking)).all<LogRow>()
      : isDay(date) && shift
        ? await env.DB.prepare("SELECT * FROM log WHERE date = ? AND shift = ? ORDER BY id").bind(date, shift).all<LogRow>()
        : fail(400, "invalid");
    let events = rows.results;
    if (secondView) {
      const hidden = new Set(
        (await env.DB.prepare("SELECT id FROM bookings WHERE approved = 0").all<{ id: number }>()).results.map((r) => r.id),
      );
      events = events.filter((e) => e.booking === null || !hidden.has(e.booking));
    }
    return json({ events: events.map(eventOf(me.prices)) });
  }

  /* Money taken on invoices, per Cambodia day and method, for the
     dashboard. Payments are real money, so every role sees them. */
  if (route("GET", "/api/payments")) {
    const from = url.searchParams.get("from");
    const to = url.searchParams.get("to");
    if (!isDay(from) || !isDay(to) || from > to) fail(400, "invalid");
    const rows = await env.DB.prepare(
      `SELECT date(at, '+7 hours') AS day, method, SUM(amount) AS cents
       FROM payments WHERE date(at, '+7 hours') BETWEEN ? AND ?
       ${secondView ? "AND booking_id NOT IN (SELECT id FROM bookings WHERE approved = 0)" : ""}
       GROUP BY day, method ORDER BY day, method`,
    )
      .bind(from, to)
      .all<{ day: string; method: string; cents: number }>();
    return json({ totals: rows.results });
  }

  let m = path.match(/^\/api\/invoices\/(\d+)$/);
  if (m) {
    const id = Number(m[1]);
    const b = await invoiceBooking(env, me, id);
    if (method === "GET") return json(await sheet(env, id));
    if (method === "PUT") {
      need(me, "invoiceEdit");
      const data = await body(req);
      await env.DB.prepare(
        "INSERT INTO invoices (booking_id, extras, discount) VALUES (?, ?, ?) ON CONFLICT (booking_id) DO UPDATE SET extras = excluded.extras, discount = excluded.discount",
      )
        .bind(b.id, JSON.stringify(extrasInput(data.extras)), text(data.discount, 20))
        .run();
      return json(await sheet(env, id));
    }
  }
  m = path.match(/^\/api\/invoices\/(\d+)\/payments(?:\/(\d+))?$/);
  if (m) {
    need(me, "invoiceEdit");
    const b = await invoiceBooking(env, me, Number(m[1]));
    const roomNum = (await env.DB.prepare("SELECT num FROM rooms WHERE id = ?").bind(b.room).first<{ num: number }>())?.num ?? b.num;
    const entry = { booking: b.id, guest: b.name, room: roomNum ?? undefined };
    if (method === "POST" && !m[2]) {
      const pay = await paymentInput(env, await body(req));
      await atomic(env, [
        paymentStatement(env, me, b.id, pay),
        logStatement(env, me, { action: "payment", amount: pay.amount, method: pay.method, ...entry }),
      ]);
      return json(await sheet(env, b.id));
    }
    if (method === "DELETE" && m[2]) {
      const p = await env.DB.prepare("SELECT * FROM payments WHERE id = ? AND booking_id = ?").bind(Number(m[2]), b.id).first<{ amount: number; method: string }>();
      if (!p) fail(409, "conflict");
      await atomic(env, [
        guard(env, "SELECT COUNT(*) = 1 FROM payments WHERE id = ?", Number(m[2])),
        env.DB.prepare("DELETE FROM payments WHERE id = ?").bind(Number(m[2])),
        logStatement(env, me, { action: "paymentRemoved", amount: p!.amount, method: p!.method, ...entry }),
      ]);
      return json(await sheet(env, b.id));
    }
  }

  if (route("GET", "/api/employees")) {
    need(me, "payroll");
    return json(await employees(env));
  }
  if (route("POST", "/api/employees")) return json(await saveEmployee(env, me, await body(req)));
  m = path.match(/^\/api\/employees\/(\d+)$/);
  if (m && method === "DELETE") return json(await deleteEmployee(env, me, Number(m[1])));
  if (route("GET", "/api/payroll")) {
    need(me, "payroll");
    const month = url.searchParams.get("month");
    return json(await payroll(env, isMonth(month) ? month : fail(400, "invalid")));
  }
  if (route("PUT", "/api/payroll")) return json(await savePayroll(env, me, await body(req)));

  // Every account may show the QR code; records are for Admin and Accountant.
  if (route("GET", "/api/attendance/code")) return json(await clockCode(env));
  if (path === "/api/attendance" || path.startsWith("/api/attendance/")) {
    need(me, "payroll");
    if (route("GET", "/api/attendance")) {
      const month = url.searchParams.get("month");
      return json(await attendance(env, isMonth(month) ? month : fail(400, "invalid")));
    }
    if (route("POST", "/api/attendance")) return json(await saveManual(env, ctx, me.name, await body(req)));
    if (route("PUT", "/api/attendance/shifts")) return json(await saveChange(env, me.name, await body(req)));
    m = path.match(/^\/api\/attendance\/(\d+)$/);
    if (m && method === "DELETE") return json(await removeClock(env, ctx, me.name, Number(m[1])));
    m = path.match(/^\/api\/attendance\/(\d+)\/photo$/);
    if (m && method === "GET") return photo(env, Number(m[1]));
    m = path.match(/^\/api\/attendance\/phones\/(\d+)$/);
    if (m && method === "POST") return json(await linkPhone(env, Number(m[1])));
    if (m && method === "DELETE") {
      await unlinkPhone(env, Number(m[1]));
      return json(await employees(env));
    }
    if (route("GET", "/api/attendance/settings")) return json(await settings(env));
    if (route("PUT", "/api/attendance/settings")) {
      need(me, "attendanceSetup");
      return json(await saveSettings(env, await body(req)));
    }
    if (route("POST", "/api/attendance/telegram")) {
      need(me, "attendanceSetup");
      return json(await telegramTool(env, await body(req)));
    }
  }

  if (route("POST", "/api/users")) return json(await saveUser(env, me, await body(req)));
  m = path.match(/^\/api\/users\/(\d+)$/);
  if (m && method === "DELETE") return json(await deleteUser(env, me, Number(m[1])));

  return fail(404, "notFound");
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      return await handle(req, env, url, ctx);
    } catch (e) {
      if (e instanceof Fail) {
        // A refused change comes back with the latest data to show.
        if (e.status === 409 && e.problem !== "setupDone" && e.problem !== "usernameTaken")
          try {
            const me = await currentUser(req, env);
            return json({ problem: e.problem, ...e.extra, state: await state(env, me) }, 409);
          } catch {
            /* fall through */
          }
        return json({ problem: e.problem, ...e.extra }, e.status, e.problem === "signedOut" ? { "Set-Cookie": clearCookie } : {});
      }
      console.error(e);
      return json({ problem: "server" }, 500);
    }
  },
};
