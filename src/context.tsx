import { createContext, useContext } from "react";
import {
  locale,
  type Page,
  type Hotel,
  type Room,
  type Booking,
  type Rates,
} from "./model";
import type { Action, User } from "./auth";
import type { LogInput } from "./shifts";

export type Panel =
  | { kind: "room"; room: Room }
  | { kind: "edit"; room?: Room }
  | { kind: "book"; room?: Room; booking?: Booking }
  | { kind: "detail"; booking: Booking }
  | { kind: "invoice"; booking: Booking }
  | { kind: "reset" }
  | { kind: "user"; user?: User };

type Session = ReturnType<typeof locale> & {
  db: Hotel;
  page: Page;
  second: boolean;
  mode: string;
  bothPrices: boolean;
  price: (item: Rates) => number;
  open: (panel: Panel | null) => void;
  commit: (db: Hotel, goHome?: boolean) => boolean;
  record: (event: LogInput) => void;
  user: User;
  users: User[];
  can: (action: Action) => boolean;
  saveUsers: (users: User[]) => void;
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
