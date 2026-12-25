import type { Page } from "./model";
import type { Shift } from "./shifts";

/* Staff accounts. They live in the database; passwords are checked and
   hashed on the server, so the browser never receives a password hash.
   Shared by the app and the server (worker/), which enforces these rules. */
export type Role = "admin" | "reception" | "accountant";
export interface User {
  id: number;
  name: string;
  username?: string; // admins only: other staff see names, not usernames
  role: Role;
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
  | "users" //        manage staff accounts
  | "approve" //      approve Main bookings for the Second view
  | "payroll" //      employees, their bank details, attendance and salaries
  | "attendanceSetup"; // hotel location, late limit and Telegram group

export const roles: Role[] = ["admin", "reception", "accountant"];
/* Each role's pages; the first is where the role starts (reception starts
   on Rooms). The menu always lists pages in the same order. */
export const access: Record<Role, { pages: Page[]; actions: Action[] }> = {
  admin: {
    pages: [
      "dashboard",
      "rooms",
      "bookings",
      "guests",
      "shifts",
      "attendance",
      "reports",
      "employees",
      "payroll",
      "settings",
      "users",
      "approvals",
    ],
    actions: [
      "book",
      "roomState",
      "editRooms",
      "clearGuests",
      "invoiceEdit",
      "hotelDetails",
      "users",
      "approve",
      "payroll",
      "attendanceSetup",
    ],
  },
  reception: {
    pages: ["rooms", "dashboard", "bookings", "guests", "shifts", "attendance"],
    actions: ["book", "roomState", "invoiceEdit"],
  },
  accountant: {
    pages: [
      "dashboard",
      "bookings",
      "guests",
      "shifts",
      "attendance",
      "reports",
      "employees",
      "payroll",
    ],
    actions: ["invoiceEdit", "hotelDetails", "payroll"],
  },
};

export const normalise = (username: string) => username.trim().toLowerCase();
export const MIN_PASSWORD = 8;
