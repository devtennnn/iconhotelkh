import type { Page } from "./model";
import type { Shift } from "./shifts";

/* Staff accounts. Stored in this browser under "iconHotelUsers", apart from
   the hotel records. Passwords are never stored: only a salted PBKDF2 hash.
   This separates staff duties on a shared computer. It is not protection
   against someone who can open the browser's developer tools. */
export type Role = "admin" | "reception" | "accountant";
export interface User {
  id: number;
  name: string;
  username: string;
  role: Role;
  salt: string;
  hash: string;
  active: boolean;
  shift?: Shift;
  prices?: Prices;
}
/* Which room rates an account may see: the Main rate, the Second rate, or
   both with the Main/Second switch. Accounts saved earlier follow their role. */
export type Prices = "main" | "second" | "both";
export const priceOptions: Prices[] = ["main", "second", "both"];
export const defaultPrices = (role: Role): Prices =>
  role === "reception" ? "main" : "both";
export const pricesOf = (u: User): Prices => u.prices ?? defaultPrices(u.role);
export type Action =
  | "book" //        create, edit, check in, check out, cancel bookings
  | "roomState" //   mark rooms ready, cleaning or maintenance
  | "editRooms" //   add, edit and delete rooms, remove sample data
  | "clearGuests" // clear and restore the guest list
  | "invoiceEdit" // extra charges, discounts and payments on invoices
  | "hotelDetails" // hotel details printed on every invoice
  | "users"; //       manage staff accounts

export const roles: Role[] = ["admin", "reception", "accountant"];
export const access: Record<Role, { pages: Page[]; actions: Action[] }> = {
  admin: {
    pages: [
      "rooms",
      "bookings",
      "guests",
      "shifts",
      "reports",
      "settings",
      "users",
    ],
    actions: [
      "book",
      "roomState",
      "editRooms",
      "clearGuests",
      "invoiceEdit",
      "hotelDetails",
      "users",
    ],
  },
  reception: {
    pages: ["rooms", "bookings", "guests", "shifts"],
    actions: ["book", "roomState", "invoiceEdit"],
  },
  accountant: {
    pages: ["bookings", "guests", "shifts", "reports"],
    actions: ["invoiceEdit", "hotelDetails"],
  },
};

const USERS = "iconHotelUsers";
const SESSION = "iconHotelSession";

export function loadUsers(): User[] {
  try {
    const list = JSON.parse(localStorage.getItem(USERS) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export function storeUsers(users: User[]) {
  localStorage.setItem(USERS, JSON.stringify(users));
}
/* The session lasts until the browser (or tab) is closed. */
export const sessionUser = (users: User[]) => {
  const id = Number(sessionStorage.getItem(SESSION));
  return users.find((u) => u.id === id && u.active) ?? null;
};
export const startSession = (user: User) =>
  sessionStorage.setItem(SESSION, String(user.id));
export const endSession = () => sessionStorage.removeItem(SESSION);

const hex = (bytes: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(bytes)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
export async function hashPassword(password: string, salt: string) {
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
      iterations: 210000,
    },
    key,
    256,
  );
  return hex(bits);
}
export async function makeUser(
  fields: {
    name: string;
    username: string;
    role: Role;
    password: string;
    shift?: Shift;
    prices?: Prices;
  },
  id = Date.now(),
): Promise<User> {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  return {
    id,
    name: fields.name.trim(),
    username: normalise(fields.username),
    role: fields.role,
    ...(fields.shift ? { shift: fields.shift } : {}),
    ...(fields.prices ? { prices: fields.prices } : {}),
    salt,
    hash: await hashPassword(fields.password, salt),
    active: true,
  };
}
export async function verify(user: User, password: string) {
  return (await hashPassword(password, user.salt)) === user.hash;
}
export const normalise = (username: string) => username.trim().toLowerCase();
export const MIN_PASSWORD = 8;
