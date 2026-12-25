import { useEffect, useRef, useState } from "react";
import type { Hotel } from "./model";
import type { User } from "./auth";
import type { LogEvent } from "./shifts";
import type { Problem } from "./problems";

/* Talking to the server (worker/index.ts). Every request carries the
   sign-in cookie; the server checks it and the account's role each time. */

export type Profile = {
  address: string;
  phone: string;
  email: string;
  website: string;
  tin: string;
  bank: string;
  note: string;
  vat: string;
  khr: string;
};
/* Everything the app shows after sign-in, already filtered for this account. */
export interface State extends Hotel {
  me: User;
  users: User[];
  profile: Partial<Profile>;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public problem: Problem | "offline" | "server",
    public data: Record<string, any> = {},
  ) {
    super(problem);
  }
}

export async function api<T = State>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "offline");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data.problem ?? "server", data);
  return data as T;
}

/* The message for a refused request, in the current language. */
export function message(
  e: unknown,
  t: (km: string, en: string) => string,
): string {
  const problem = e instanceof ApiError ? e.problem : "server";
  const minutes = e instanceof ApiError ? e.data.minutes : 0;
  switch (problem) {
    case "offline":
      return t(
        "មិនអាចភ្ជាប់ទៅម៉ាស៊ីនមេបានទេ។ សូមពិនិត្យ internet ហើយសាកម្ដងទៀត។ មិនទាន់បានរក្សាទុកទេ។",
        "Cannot reach the server. Check the internet connection and try again. Nothing was saved.",
      );
    case "conflict":
      return t(
        "បុគ្គលិកម្នាក់ទៀតទើបតែបានកែទិន្នន័យនេះ។ ទិន្នន័យថ្មីត្រូវបានផ្ទុកហើយ សូមធ្វើម្ដងទៀត។",
        "Someone else just changed this. The latest data is now shown; please try again.",
      );
    case "unavailable":
      return t("បន្ទប់មិនទំនេរ", "Room unavailable for these dates");
    case "notReady":
      return t(
        "បន្ទប់មិនទាន់រួចរាល់សម្រាប់ចូលស្នាក់នៅ។ សូមចុច “បន្ទប់រួចរាល់” ជាមុនសិន។",
        "Room is not ready for check-in. Mark it ready first.",
      );
    case "duplicateRoom":
      return t("លេខបន្ទប់ស្ទួន", "Duplicate room number");
    case "roomInUse":
      return t("បន្ទប់នេះមានការកក់សកម្ម", "This room has an active booking.");
    case "busy":
      return t(
        "សូមសម្អាតបញ្ជីបច្ចុប្បន្នជាមុន",
        "Clear the current list first to preserve it.",
      );
    case "roomDeleted":
      return t("បន្ទប់ត្រូវបានលុប", "A required room has been deleted.");
    case "nothingToRestore":
      return t("គ្មានបញ្ជីភ្ញៀវដើម្បីស្ដារទេ", "There is no guest list to restore.");
    case "lastAdmin":
      return t(
        "ត្រូវមានអ្នកគ្រប់គ្រងសកម្មយ៉ាងហោចណាស់ម្នាក់។",
        "At least one active admin is required.",
      );
    case "self":
      return t(
        "អ្នកមិនអាចបិទ ឬលុបគណនីរបស់ខ្លួនឯងបានទេ។",
        "You cannot disable or delete your own account.",
      );
    case "usernameTaken":
      return t("ឈ្មោះអ្នកប្រើនេះមានរួចហើយ", "That username is already taken");
    case "badLogin":
      return t(
        "ឈ្មោះអ្នកប្រើ ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវ",
        "Incorrect username or password",
      );
    case "disabled":
      return t("គណនីនេះត្រូវបានបិទ", "This account is disabled");
    case "locked":
      return t(
        `វាយខុសច្រើនដងពេក។ សូមរង់ចាំ ${minutes} នាទី។`,
        `Too many failed attempts. Try again in ${minutes} minutes.`,
      );
    case "setupDone":
      return t(
        "គណនីអ្នកគ្រប់គ្រងត្រូវបានបង្កើតរួចហើយ។ សូមចូលប្រព័ន្ធ។",
        "The administrator account already exists. Please sign in.",
      );
    case "forbidden":
      return t("អ្នកមិនមានសិទ្ធិធ្វើសកម្មភាពនេះទេ", "Your role cannot do this.");
    case "signedOut":
      return t(
        "អ្នកបានចេញពីប្រព័ន្ធ។ សូមចូលម្ដងទៀត។",
        "You have been signed out. Please sign in again.",
      );
    case "hasPayroll":
      return t(
        "បុគ្គលិកនេះមានប្រវត្តិប្រាក់ខែ ឬវត្តមាន ដូច្នេះមិនអាចលុបបានទេ។ សូមកំណត់ថា “ឈប់ធ្វើការ” ជំនួសវិញ។",
        "This employee has salary or attendance records, so they cannot be deleted. Mark them as no longer working instead.",
      );
    case "phoneNotLinked":
      return t(
        "ទូរស័ព្ទនេះមិនទាន់បានចុះឈ្មោះទេ។ សូមទាក់ទងអ្នកគ្រប់គ្រង ឬគណនេយ្យករ។",
        "This phone is not linked yet. Ask the admin or accountant to link it.",
      );
    case "linkExpired":
      return t(
        "QR ចុះឈ្មោះនេះហួសពេល ឬប្រើរួចហើយ។ សូមសុំ QR ថ្មី។",
        "This linking code has expired or was already used. Ask for a new one.",
      );
    case "codeExpired":
      return t(
        "QR នេះហួសពេលហើយ។ សូមស្កេន QR លើអេក្រង់ម្ដងទៀត។",
        "This QR code has expired. Scan the one on the screen again.",
      );
    case "noLocation":
      return t(
        "ត្រូវការទីតាំង។ សូមបើក Location ហើយចុចអនុញ្ញាត។",
        "Your location is needed. Turn on Location and allow it.",
      );
    case "tooFar": {
      const m = e instanceof ApiError ? e.data.distance : 0;
      return t(
        `អ្នកនៅឆ្ងាយពីសណ្ឋាគារ ${m} ម៉ែត្រ។ បើអ្នកនៅសណ្ឋាគារ សូមបើក “Precise location” ហើយសាកម្ដងទៀត។`,
        `You are ${m} m from the hotel. If you are at the hotel, turn on “Precise location” and try again.`,
      );
    }
    case "alreadyDone": {
      const at = e instanceof ApiError ? e.data.time : "";
      return t(`បានកត់ត្រារួចហើយ នៅម៉ោង ${at}។`, `Already recorded at ${at}.`);
    }
    case "telegram":
      return (
        t("Telegram មិនដំណើរការ៖ ", "Telegram did not work: ") +
        (e instanceof ApiError ? e.data.detail : "")
      );
    case "invalid":
      return t("ព័ត៌មានមិនត្រឹមត្រូវ", "Some details are not valid.");
    default:
      return t(
        "រក្សាទុកមិនបាន។ សូមសាកម្ដងទៀត។",
        "Could not save. Please try again.",
      );
  }
}

/* Activity log entries for a shift or a booking. `stamp` changes after each
   save, so the list follows the latest changes. */
export function useLog(query: string, stamp: number) {
  const [events, setEvents] = useState<LogEvent[]>([]);
  useEffect(() => {
    let current = true;
    api<{ events: LogEvent[] }>("GET", "/api/log?" + query)
      .then((r) => current && setEvents(r.events))
      .catch(() => current && setEvents([]));
    return () => {
      current = false;
    };
  }, [query, stamp]);
  return events;
}

/* Saves `value` a moment after the last change (typing), and once more when
   the component closes, so nothing typed is lost. */
export function useAutosave<T>(
  value: T,
  dirty: boolean,
  save: (value: T) => Promise<unknown>,
) {
  const latest = useRef({ value, dirty, save });
  latest.current = { value, dirty, save };
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => {
      latest.current.dirty = false;
      save(value);
    }, 600);
    return () => clearTimeout(timer);
  }, [value, dirty]);
  useEffect(
    () => () => {
      if (latest.current.dirty) latest.current.save(latest.current.value);
    },
    [],
  );
}
