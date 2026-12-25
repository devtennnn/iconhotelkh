import { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  BedDouble,
  CalendarDays,
  Users,
  Settings,
  ChartColumn,
  Globe,
  CalendarDays as Today,
  LogOut,
  UserCog,
  Clock,
  LayoutDashboard,
  Ellipsis,
  ListChecks,
  IdCard,
  Banknote,
  ScanLine,
} from "lucide-react";
import { type Page, type Hotel, locale, alternate, day } from "./model";
import {
  HotelContext,
  type Extra,
  type Panel,
  type UserInput,
} from "./context";
import { Dashboard } from "./Dashboard";
import { Overview } from "./Overview";
import { Dialogs } from "./Dialogs";
import { Reports, period } from "./Reports";
import { Users as UsersPage, initials } from "./Users";
import { Login } from "./Login";
import { ShiftReport } from "./ShiftReport";
import { Approvals } from "./Approvals";
import { Employees } from "./Employees";
import { Payroll } from "./Payroll";
import { Attendance } from "./Attendance";
import { shiftHours, shiftOf } from "./shifts";
import { access, pricesOf } from "./auth";
import { api, ApiError, message, type Profile, type State } from "./api";

const navigation = {
  dashboard: LayoutDashboard,
  rooms: BedDouble,
  bookings: CalendarDays,
  guests: Users,
  shifts: Clock,
  attendance: ScanLine,
  reports: ChartColumn,
  employees: IdCard,
  payroll: Banknote,
  settings: Settings,
  users: UserCog,
  approvals: ListChecks,
};
const pages = Object.keys(navigation) as Page[];
/* On phones and tablets the menu is a bar along the bottom with five
   places: every page when they fit, otherwise four pages and "More". */
const SLOTS = 5;

/* Rooms and bookings that differ between two versions of the hotel, as
   the server expects them: each with the version this screen last saw. */
function changes(before: Hotel, after: Hotel) {
  function diff<T extends { id: number; version?: number }>(a: T[], b: T[]) {
    const old = new Map(a.map((x) => [x.id, x]));
    const kept = new Set(b.map((x) => x.id));
    return {
      put: b
        .filter((x) => JSON.stringify(old.get(x.id)) !== JSON.stringify(x))
        .map((x) => ({ ...x, version: old.get(x.id)?.version })),
      delete: a
        .filter((x) => !kept.has(x.id))
        .map((x) => ({ id: x.id, version: x.version })),
    };
  }
  return {
    rooms: diff(before.rooms, after.rooms),
    bookings: diff(before.bookings, after.bookings),
  };
}

function App({
  state,
  stamp,
  onState,
  logout,
}: {
  state: State;
  stamp: number;
  onState: (next: State) => void;
  logout: (expired?: boolean) => void;
}) {
  const { me: user, users, profile } = state;
  const allowed = pages.filter((p) => access[user.role].pages.includes(p));
  const home = access[user.role].pages[0];
  const can = (action: (typeof access)["admin"]["actions"][number]) =>
    access[user.role].actions.includes(action);
  const [en, setEnglish] = useState(localStorage.lang === "en");
  const prices = pricesOf(user);
  const [chosen, setSecond] = useState(localStorage.hotelView === "second");
  // Accounts limited to one rate never see the other one or the switch.
  const second = prices === "both" ? chosen : prices === "second";
  // The Second view shows only bookings an admin approved for it (the server
  // already leaves the others out for Second-only accounts). The Approve page
  // always works on every booking.
  const [chosenPage, setPage] = useState<Page>(home);
  const page = allowed.includes(chosenPage) ? chosenPage : home;
  const forSecond = second && page !== "approvals";
  const approvedOnly = (list: Hotel["bookings"]) =>
    forSecond ? list.filter((b) => b.approved) : list;
  const db: Hotel = {
    rooms: state.rooms,
    bookings: approvedOnly(state.bookings),
    recovery: state.recovery?.map((s) => ({
      ...s,
      bookings: approvedOnly(s.bookings),
    })),
  };
  const [more, setMore] = useState(false); // the "More" menu on the bottom bar
  const onBar = allowed.length > SLOTS ? SLOTS - 1 : allowed.length;
  useEffect(() => {
    if (!more) return;
    // Escape, or a tap anywhere outside the menu and its button, closes it.
    const key = (e: KeyboardEvent) => e.key === "Escape" && setMore(false);
    const tap = (e: PointerEvent) =>
      !(e.target as Element).closest?.(".moreMenu, .moreButton") &&
      setMore(false);
    addEventListener("keydown", key);
    addEventListener("pointerdown", tap);
    return () => {
      removeEventListener("keydown", key);
      removeEventListener("pointerdown", tap);
    };
  }, [more]);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [range, setRange] = useState(() => period(false));
  const [list, setList] = useState(false);
  const [revision, setRevision] = useState(0);
  const language = locale(en);
  const { t, tabs, date, roleNames, shiftNames } = language;
  const mode = second ? t("ទីពីរ", "Second") : t("ចម្បង", "Main");
  useEffect(() => {
    document.documentElement.lang = en ? "en" : "km";
  }, [en]);
  function go(next: Page) {
    setPage(next);
    setRevision((v) => v + 1);
    setPanel(null);
  }
  function report(e: unknown) {
    if (e instanceof ApiError && e.status === 401) {
      alert(message(e, t));
      return logout(true);
    }
    // A refused change comes back with the latest data: show it.
    if (e instanceof ApiError && e.data.state) {
      onState(e.data.state);
      if (e.problem === "conflict") setPanel(null);
    }
    alert(message(e, t));
  }
  // One save at a time, so a double click cannot save twice.
  const saving = useRef(false);
  async function send(request: () => Promise<State>) {
    if (saving.current) return false;
    saving.current = true;
    try {
      onState(await request());
      return true;
    } catch (e) {
      report(e);
      return false;
    } finally {
      saving.current = false;
    }
  }
  async function commit(next: Hotel, goHome = false, extra: Extra = {}) {
    const ok = await send(() =>
      api("POST", "/api/hotel", {
        ...changes(db, next),
        ...extra,
        // New bookings made in the Second view are approved for it at once.
        ...(forSecond ? { second: true } : {}),
      }),
    );
    if (ok) {
      setPanel(null);
      if (goHome) go(home);
    }
    return ok;
  }
  async function guests(action: "clear" | "restore") {
    const ok = await send(() => api("POST", "/api/guests/" + action));
    if (ok) go(home);
    return ok;
  }
  const approve = (ids: number[], approved: boolean) =>
    send(() => api("POST", "/api/approvals", { ids, approved }));
  const saveUser = (input: UserInput) =>
    send(() => api("POST", "/api/users", input));
  const removeUser = (id: number) =>
    send(() => api("DELETE", "/api/users/" + id));
  const latest = useRef(state);
  latest.current = state;
  async function saveProfile(next: Profile) {
    try {
      await api("PUT", "/api/profile", next);
      onState({ ...latest.current, profile: next });
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  }
  // Show other staff's changes: refresh while no window is open.
  const idle = useRef(true);
  idle.current = !panel;
  useEffect(() => {
    async function refresh() {
      if (!idle.current || saving.current || document.hidden) return;
      try {
        onState(await api("GET", "/api/state"));
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) logout(true);
      }
    }
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  // Keep the current shift in the header up to date.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30000);
    return () => clearInterval(timer);
  }, []);
  const shift = shiftOf(now);
  const onDuty = users.filter((u) => u.active && u.shift === shift);
  function open(next: Panel | null) {
    // Each dialog that changes data needs the matching permission.
    const needs = {
      book: "book",
      edit: "editRooms",
      reset: "clearGuests",
      user: "users",
      employee: "payroll",
    } as const;
    if (
      next &&
      next.kind in needs &&
      !can(needs[next.kind as keyof typeof needs])
    )
      return;
    if (next?.kind === "book" && !db.rooms.length) {
      alert(t("សូមបន្ថែមបន្ទប់ជាមុន", "Add a room first"));
      return;
    }
    setPanel(next);
  }
  function switchPrice(value: boolean) {
    localStorage.hotelView = value ? "second" : "main";
    setSecond(value);
  }
  return (
    <HotelContext.Provider
      value={{
        ...language,
        db,
        page,
        second,
        mode,
        bothPrices: prices === "both",
        price: (r) => (second ? alternate(r) : r.rate),
        open,
        go,
        commit,
        clearGuests: () => guests("clear"),
        restoreGuests: () => guests("restore"),
        approve,
        user,
        users,
        can,
        saveUser,
        removeUser,
        profile,
        saveProfile,
        report,
        stamp,
      }}
    >
      <header>
        <section>
          <div className="brand flex">
            <img src="images/emblem.png" alt="ICON Hotel" />
          </div>
          <div className="rail">
            <nav>
              {allowed.map((p, i) => {
                const Icon = navigation[p];
                const inMore = i >= onBar;
                return (
                  <button
                    key={p}
                    className={
                      (page === p ? "active" : "") + (inMore ? " inMore" : "")
                    }
                    aria-current={page === p ? "page" : undefined}
                    onClick={() => {
                      setMore(false);
                      go(p);
                    }}
                  >
                    <Icon />
                    {tabs[p]}
                  </button>
                );
              })}
              {allowed.length > onBar && (
                <button
                  className={
                    "moreButton" +
                    (more || allowed.indexOf(page) >= onBar ? " active" : "")
                  }
                  aria-expanded={more}
                  aria-controls="moreMenu"
                  onClick={() => setMore(!more)}
                >
                  <Ellipsis />
                  {t("ច្រើនទៀត", "More")}
                </button>
              )}
            </nav>
            {more && (
              <>
                <div id="moreMenu" className="moreMenu" role="menu">
                  {allowed.slice(onBar).map((p) => {
                    const Icon = navigation[p];
                    return (
                      <button
                        key={p}
                        role="menuitem"
                        className={page === p ? "active" : ""}
                        aria-current={page === p ? "page" : undefined}
                        onClick={() => {
                          setMore(false);
                          go(p);
                        }}
                      >
                        <Icon />
                        {tabs[p]}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            <div className="facade" aria-hidden="true" />
          </div>
          <div className="crumb flex">
            <Today />
            {date(day(), true)}
            <span className={"shiftChip shift-" + shift}>
              <Clock />
              {shiftNames[shift]} · {shiftHours(shift)}
            </span>
            {onDuty.length > 0 && (
              <span className="onDuty">
                {t("កំពុងបំពេញការងារ៖ ", "On duty: ")}
                {onDuty.map((u) => u.name).join(", ")}
              </span>
            )}
          </div>
          <div className="flex controls">
            <button
              className="lang"
              onClick={() => {
                localStorage.lang = en ? "km" : "en";
                setEnglish(!en);
              }}
            >
              <Globe />
              {t("English", "ខ្មែរ")}
            </button>
            <div className="account">
              <i className={"avatar role-" + user.role} aria-hidden="true">
                {initials(user.name)}
              </i>
              <span>
                <b>{user.name}</b>
                <small>{roleNames[user.role]}</small>
              </span>
              <button
                className="ghost"
                aria-label={t("ចេញពីប្រព័ន្ធ", "Log out")}
                title={t("ចេញពីប្រព័ន្ធ", "Log out")}
                onClick={() => logout()}
              >
                <LogOut />
              </button>
            </div>
            {prices === "both" && (
              <div className="views flex pricing">
                <button
                  aria-pressed={!second}
                  className={second ? "" : "active"}
                  onClick={() => switchPrice(false)}
                >
                  {t("ចម្បង", "Main")}
                </button>
                <button
                  aria-pressed={second}
                  className={second ? "active" : ""}
                  onClick={() => switchPrice(true)}
                >
                  {t("ទីពីរ", "Second")}
                </button>
              </div>
            )}
          </div>
        </section>
      </header>
      <main>
        {page === "dashboard" ? (
          <Overview key={revision} />
        ) : page === "reports" ? (
          <Reports range={range} setRange={setRange} />
        ) : page === "users" ? (
          <UsersPage />
        ) : page === "shifts" ? (
          <ShiftReport />
        ) : page === "approvals" ? (
          <Approvals />
        ) : page === "employees" ? (
          <Employees />
        ) : page === "payroll" ? (
          <Payroll />
        ) : page === "attendance" ? (
          <Attendance />
        ) : (
          <Dashboard key={revision} list={list} setList={setList} />
        )}
      </main>
      {panel && <Dialogs key={panel.kind} panel={panel} />}
    </HotelContext.Provider>
  );
}

/* Loads the hotel from the server, or shows the sign-in screen. */
function Root() {
  const [state, setState] = useState<State | null>(null);
  const [stamp, setStamp] = useState(0);
  // null while loading; then whether first-time setup is needed.
  const [setup, setSetup] = useState<boolean | null>(null);
  const [offline, setOffline] = useState(false);
  function show(next: State) {
    setState(next);
    setStamp((n) => n + 1);
  }
  async function load() {
    setOffline(false);
    try {
      show(await api("GET", "/api/state"));
      setSetup(false);
    } catch (e) {
      setState(null);
      if (e instanceof ApiError && e.status === 401) setSetup(!!e.data.setup);
      else setOffline(true);
    }
  }
  useEffect(() => {
    load();
  }, []);
  async function logout(expired = false) {
    if (!expired) await api("POST", "/api/logout").catch(() => {});
    setState(null);
    setSetup(false);
  }
  if (offline)
    return (
      <div className="login">
        <div className="loginCard">
          <p>
            មិនអាចភ្ជាប់ទៅម៉ាស៊ីនមេបានទេ។ សូមពិនិត្យ internet។
            <br />
            Cannot reach the server. Check the internet connection.
          </p>
          <button className="primary" onClick={load}>
            ព្យាយាមម្ដងទៀត · Try again
          </button>
        </div>
      </div>
    );
  if (!state)
    return setup === null ? (
      <div className="login" aria-busy="true" />
    ) : (
      <Login setup={setup} onDone={load} />
    );
  return (
    <App
      key={state.me.id}
      state={state}
      stamp={stamp}
      onState={show}
      logout={logout}
    />
  );
}

createRoot(document.getElementById("root")!).render(<Root />);
