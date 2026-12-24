import { createContext, useContext } from "react";
import {
  locale,
  type Page,
  type Hotel,
  type Room,
  type Booking,
  type Rates,
} from "./model";
import type { Action, Prices, Role, User } from "./auth";
import type { LogInput, Shift } from "./shifts";
import type { Profile } from "./api";
import type { PayBody } from "./PayInput";
import type { Employee } from "./Employees";

export type Panel =
  | { kind: "room"; room: Room }
  | { kind: "edit"; room?: Room }
  | { kind: "book"; room?: Room; booking?: Booking }
  | { kind: "detail"; booking: Booking }
  | { kind: "invoice"; booking: Booking }
  | { kind: "reset" }
  | { kind: "user"; user?: User }
  | {
      kind: "employee";
      employee?: Employee;
      onSaved: (list: Employee[]) => void;
    };

type Session = ReturnType<typeof locale> & {
  db: Hotel;
  page: Page;
  second: boolean;
  mode: string;
  bothPrices: boolean;
  price: (item: Rates) => number;
  open: (panel: Panel | null) => void;
  go: (page: Page) => void; // switch to another page of the app
  /* Saves the changed rooms and bookings, with the log entry for the
     change. Resolves false when the server refused it (already reported). */
  commit: (db: Hotel, goHome?: boolean, extra?: Extra) => Promise<boolean>;
  clearGuests: () => Promise<boolean>;
  restoreGuests: () => Promise<boolean>;
  /* Admin: approve bookings for the Second view, or take approval back. */
  approve: (ids: number[], approved: boolean) => Promise<boolean>;
  user: User;
  users: User[];
  can: (action: Action) => boolean;
  saveUser: (user: UserInput) => Promise<boolean>;
  removeUser: (id: number) => Promise<boolean>;
  profile: Partial<Profile>;
  saveProfile: (profile: Profile) => Promise<boolean>;
  /* Shows why a request failed (and signs out if the session ended). */
  report: (error: unknown) => void;
  stamp: number; // changes whenever newer data arrives
};
export type Extra = {
  log?: LogInput;
  remap?: [number, number];
  // A payment taken with a new booking, saved together with it.
  payment?: PayBody;
};
export type UserInput = {
  id?: number;
  name: string;
  username: string;
  role: Role;
  shift?: Shift;
  prices: Prices;
  active?: boolean;
  password?: string;
};
export const HotelContext = createContext<Session | null>(null);
export function useHotel() {
  const session = useContext(HotelContext);
  if (!session) throw Error("Missing hotel session");
  return session;
}
export function Badge({ state }: { state: number }) {
  const { labels } = useHotel();
  return <span className={"badge s" + state}>{labels[state]}</span>;
}
