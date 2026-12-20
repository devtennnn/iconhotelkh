import type { Role, User } from "./auth";

/* The hotel's three 8-hour shifts. A shift belongs to the calendar date it
   starts on; the night shift starts at midnight. */
export type Shift = "morning" | "afternoon" | "night";
export const shifts: { id: Shift; start: number; end: number }[] = [
  { id: "morning", start: 8, end: 16 },
  { id: "afternoon", start: 16, end: 24 },
  { id: "night", start: 0, end: 8 },
];
const pad = (h: number) => String(h % 24).padStart(2, "0") + ":00";
export const shiftHours = (id: Shift) => {
  const s = shifts.find((x) => x.id === id)!;
  return pad(s.start) + "–" + pad(s.end);
};
export function shiftOf(time: Date): Shift {
  const h = time.getHours();
  return shifts.find((s) => h >= s.start && h < s.end)!.id;
}
const isoDay = (d: Date) => d.toLocaleDateString("sv-SE");
/* The date and shift a moment belongs to, e.g. 02:00 on the 5th is the
   night shift of the 5th. */
export const shiftKey = (time: Date) => ({
  date: isoDay(time),
  shift: shiftOf(time),
});

/* Activity log: who did what, when and on which shift. Stored apart from the
   hotel records under "iconHotelLog" and only ever appended to. */
export type LogAction =
  | "book"
  | "checkin"
  | "edit"
  | "checkout"
  | "cancel"
  | "payment"
  | "paymentRemoved"
  | "room";
export interface LogEvent {
  id: number;
  at: string; // ISO time
  date: string; // shift date, YYYY-MM-DD
  shift: Shift;
  user: number;
  name: string;
  role: Role;
  action: LogAction;
  booking?: number;
  guest?: string;
  room?: number | string;
  amount?: number; // cents
  method?: string;
  state?: number; // new room status for "room"
}
export type LogInput = Omit<
  LogEvent,
  "id" | "at" | "date" | "shift" | "user" | "name" | "role"
>;

const LOG = "iconHotelLog";
export function loadLog(): LogEvent[] {
  try {
    const list = JSON.parse(localStorage.getItem(LOG) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export function appendLog(user: User, input: LogInput): LogEvent | null {
  const now = new Date();
  const event: LogEvent = {
    ...input,
    id: now.getTime() + Math.random(),
    at: now.toISOString(),
    ...shiftKey(now),
    user: user.id,
    name: user.name,
    role: user.role,
  };
  try {
    // Re-read first so entries written by another open tab are kept.
    localStorage.setItem(LOG, JSON.stringify([...loadLog(), event]));
    return event;
  } catch {
    return null;
  }
}
