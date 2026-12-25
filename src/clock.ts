/* Clocking in and out: the rules shared by the app and the server. */
export type Kind = "in" | "out";
export interface Clock {
  id: number;
  employee: number;
  kind: Kind;
  at: number; // milliseconds
  date: string; // the working day it belongs to
  late: number | null; // minutes late, 0 on time, null without fixed hours
  off: boolean; // far outside their hours
  source: "scan" | "manual";
  by: string;
  note: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  distance: number | null; // metres from the hotel
  ip: string;
  device: string;
  telegram: "" | "sent" | "failed";
  photo: boolean;
}

/* Different hours for one employee on one day. */
export interface Change {
  employee: number;
  date: string;
  start: string;
  end: string;
  note: string;
  by: string;
}

const MINUTE = 60_000;
const DAY = 86_400_000;
const CAMBODIA = 7 * 3_600_000; // UTC+7, no daylight saving
const local = (at: number) => new Date(at + CAMBODIA).toISOString();
export const dayAt = (at: number) => local(at).slice(0, 10);
export const timeAt = (at: number) => local(at).slice(11, 16);
export const isTime = (v: unknown): v is string =>
  typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
export const moment = (date: string, time: string) =>
  Date.parse(`${date}T${time}:00Z`) - CAMBODIA;

/* The working day a moment belongs to, and the minutes since work started.
   Coming up to 4 hours early counts for the coming start, so someone on the
   00:00 shift who arrives at 23:50 belongs to the next date. `changed` holds
   different start times for single days. More than 4 hours after the start is
   not called late but `off`: most likely they are covering another shift. */
export function schedule(
  at: number,
  start: string,
  changed: Record<string, string> = {},
) {
  const near = [DAY, 0, -DAY].flatMap((offset) => {
    const date = dayAt(at + offset);
    const time = changed[date] ?? start;
    return time ? [{ date, begin: moment(date, time) }] : [];
  });
  const found = near.find((x) => at >= x.begin - 4 * 60 * MINUTE);
  if (!found) return { date: dayAt(at), minutes: null, off: false };
  const minutes = Math.floor((at - found.begin) / MINUTE);
  // Without fixed hours, a changed day says nothing about the next one.
  if (minutes > 4 * 60 && !start)
    return { date: dayAt(at), minutes: null, off: false };
  return minutes > 4 * 60
    ? { date: found.date, minutes: null, off: true }
    : { date: found.date, minutes, off: false };
}

export function metres(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) *
      Math.cos(b.lat * rad) *
      Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/* One employee's working day: the first arrival decides whether they were
   late (coming back from a break does not), and hours add up each in-out pair. */
export function summary(clocks: Clock[]) {
  const list = [...clocks].sort((a, b) => a.at - b.at || a.id - b.id);
  let since: number | null = null;
  let worked = 0;
  for (const c of list) {
    if (c.kind === "in") since ??= c.at;
    else if (since !== null) {
      worked += c.at - since;
      since = null;
    }
  }
  const first = list.find((c) => c.kind === "in");
  const last = list.at(-1);
  return {
    list,
    first,
    out: last?.kind === "out" ? last : undefined,
    late: first?.late ?? 0,
    off: !!first?.off,
    minutes: Math.floor(worked / MINUTE),
  };
}
