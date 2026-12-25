export type Page =
  | "dashboard"
  | "rooms"
  | "bookings"
  | "guests"
  | "settings"
  | "reports"
  | "users"
  | "shifts"
  | "approvals"
  | "employees"
  | "payroll"
  | "attendance";
export type Rates = { rate: number; secondRate?: number | null };
export interface Room extends Rates {
  id: number;
  num: number;
  floor: number;
  type: string;
  state: 0 | 3 | 4;
  version?: number; // set by the server; used to detect concurrent edits
}
export interface Booking extends Rates {
  id: number;
  room: number;
  num?: number;
  name: string;
  phone: string;
  start: string;
  end: string;
  checkout?: string;
  state: 1 | 2 | 5 | 6;
  version?: number;
  approved?: boolean; // set by the server: shown in the Second view
}
export type Snapshot = { rooms: Room[]; bookings: Booking[] };
export interface Hotel extends Snapshot {
  recovery?: Snapshot[];
}

export function initialHotel(): Hotel {
  const rooms = Array.from({ length: 16 }, (_, i): Room => {
    const id = 101 + 100 * Math.floor(i / 8) + (i % 8);
    return {
      id,
      num: id,
      floor: Math.floor(id / 100),
      type: ["Deluxe King", "Standard Twin", "Deluxe Twin", "Family Suite"][
        i % 4
      ],
      rate: i === 1 ? 22 : [45, 35, 50, 85][i % 4],
      state: 0,
    };
  });
  return { rooms, bookings: [] };
}

export function day(offset = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}

export function locale(en: boolean) {
  const t = (km: string, english: string) => (en ? english : km);
  const labels = en
    ? [
        "Available",
        "Occupied",
        "Reserved",
        "Cleaning",
        "Maintenance",
        "Checked out",
        "Cancelled",
      ]
    : [
        "ទំនេរ",
        "កំពុងស្នាក់នៅ",
        "បានកក់",
        "កំពុងសម្អាត",
        "ជួសជុល",
        "បានចាកចេញ",
        "បានលុបចោល",
      ];
  const tabs = {
    dashboard: t("ផ្ទាំងគ្រប់គ្រង", "Dashboard"),
    rooms: t("បន្ទប់", "Rooms"),
    bookings: t("ការកក់", "Bookings"),
    guests: t("ភ្ញៀវ", "Guests"),
    reports: t("របាយការណ៍", "Reports"),
    settings: t("ការកំណត់", "Settings"),
    users: t("អ្នកប្រើប្រាស់", "Users"),
    shifts: t("វេនការងារ", "Shifts"),
    approvals: t("យល់ព្រមទៅទីពីរ", "Approve for Second"),
    employees: t("បុគ្គលិក", "Employees"),
    payroll: t("ប្រាក់ខែ", "Payroll"),
    attendance: t("វត្តមាន", "Attendance"),
  };
  const shiftNames = {
    morning: t("វេនព្រឹក", "Morning"),
    afternoon: t("វេនរសៀល", "Afternoon"),
    night: t("វេនយប់", "Night"),
  };
  const actionNames = {
    book: t("កក់បន្ទប់", "New booking"),
    checkin: t("ចូលស្នាក់នៅ", "Check-in"),
    edit: t("កែការកក់", "Booking edited"),
    checkout: t("ចាកចេញ", "Check-out"),
    cancel: t("លុបចោលការកក់", "Cancelled"),
    payment: t("ទទួលប្រាក់", "Payment"),
    paymentRemoved: t("លុបការបង់ប្រាក់", "Payment removed"),
    room: t("ស្ថានភាពបន្ទប់", "Room status"),
  };
  const methodNames: Record<string, string> = {
    cash: t("សាច់ប្រាក់", "Cash"),
    bank: t("ផ្ទេរតាមធនាគារ", "Bank transfer"),
    khqr: "KHQR",
    card: t("កាត", "Card"),
  };
  const roleNames = {
    admin: t("អ្នកគ្រប់គ្រង", "Admin"),
    reception: t("អ្នកទទួលភ្ញៀវ", "Reception"),
    accountant: t("គណនេយ្យករ", "Accountant"),
  };
  function date(value: string, full = false) {
    const dt = new Date(value + "T12:00");
    if (en)
      return dt.toLocaleDateString(
        "en-GB",
        full
          ? { dateStyle: "full" }
          : { day: "numeric", month: "short", year: "numeric" },
      );
    const months =
      "មករា កុម្ភៈ មីនា មេសា ឧសភា មិថុនា កក្កដា សីហា កញ្ញា តុលា វិច្ឆិកា ធ្នូ".split(" ");
    const days = "អាទិត្យ ចន្ទ អង្គារ ពុធ ព្រហស្បតិ៍ សុក្រ សៅរ៍".split(" ");
    return (
      (full ? "ថ្ងៃ" + days[dt.getDay()] + " ទី" : "") +
      dt.getDate() +
      " " +
      months[dt.getMonth()] +
      " " +
      dt.getFullYear()
    );
  }
  return {
    t,
    labels,
    tabs,
    roleNames,
    shiftNames,
    actionNames,
    methodNames,
    date,
  };
}
export const alternate = (r: Rates) =>
  r.secondRate ?? (r.rate === 22 ? 18 : r.rate);
export const live = (b: Booking) => b.state === 1 || b.state === 2;
export const nights = (b: Booking) =>
  Math.max(
    1,
    (Date.parse(b.checkout || b.end) - Date.parse(b.start)) / 86400000,
  );
export const findRoom = (db: Hotel, id: number) =>
  db.rooms.find((r) => r.id === id);

export function roomInfo(db: Hotel, room: Room) {
  const active = db.bookings
    .filter((b) => b.room === room.id && live(b))
    .sort((a, b) => a.state - b.state || a.start.localeCompare(b.start));
  return {
    active,
    current: active[0],
    status: room.state || active[0]?.state || 0,
  };
}
export function conflicts(db: Hotel, b: Booking) {
  return db.bookings.some(
    (x) =>
      x.id !== b.id &&
      x.room === b.room &&
      live(x) &&
      ((x.start < b.end && b.start < x.end) ||
        (x.state === 1 && b.state === 1)),
  );
}
export function changeState(
  db: Hotel,
  id: number,
  state: Room["state"],
): Hotel {
  return {
    ...db,
    rooms: db.rooms.map((r) => (r.id === id ? { ...r, state } : r)),
  };
}
// Customized starter rooms receive a permanent ID, including in saved guest lists.
export function saveRoom(db: Hotel, room: Room, oldId?: number): Hotel {
  const rooms = db.rooms
    .filter((r) => r.id !== oldId)
    .concat(room)
    .sort((a, b) => a.num - b.num);
  if (oldId === undefined || oldId === room.id) return { ...db, rooms };
  const remap = (bookings: Booking[]) =>
    bookings.map((b) => (b.room === oldId ? { ...b, room: room.id } : b));
  return {
    ...db,
    rooms,
    bookings: remap(db.bookings),
    recovery: db.recovery?.map((s) => ({
      rooms: s.rooms.map((r) => (r.id === oldId ? { ...r, id: room.id } : r)),
      bookings: remap(s.bookings),
    })),
  };
}
export function clearList(db: Hotel): Hotel {
  return {
    ...db,
    rooms: db.rooms.map((r) => ({ ...r, state: 0 })),
    bookings: [],
    recovery: [
      ...(db.recovery ?? []),
      { rooms: db.rooms, bookings: db.bookings },
    ],
  };
}
export function restoreList(db: Hotel, snapshot: Snapshot): Hotel {
  return {
    ...db,
    rooms: db.rooms.map((r) => ({
      ...r,
      state: snapshot.rooms.find((x) => x.id === r.id)?.state ?? 0,
    })),
    bookings: snapshot.bookings,
    recovery: db.recovery?.slice(0, -1),
  };
}
