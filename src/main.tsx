import { useState, useEffect } from "react";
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
} from "lucide-react";
import {
  type Page,
  type Hotel,
  locale,
  initialHotel,
  alternate,
  day,
} from "./model";
import { HotelContext, type Panel } from "./context";
import { Dashboard } from "./Dashboard";
import { Dialogs } from "./Dialogs";
import { Reports, period } from "./Reports";
import { Users as UsersPage, initials } from "./Users";
import { Login } from "./Login";
import { ShiftReport } from "./ShiftReport";
import { appendLog, shiftHours, shiftOf, type LogInput } from "./shifts";
import {
  access,
  endSession,
  loadUsers,
  sessionUser,
  startSession,
  storeUsers,
  type User,
  pricesOf,
} from "./auth";

const navigation = {
  rooms: BedDouble,
  bookings: CalendarDays,
  guests: Users,
  shifts: Clock,
  reports: ChartColumn,
  settings: Settings,
  users: UserCog,
};
const pages = Object.keys(navigation) as Page[];

function App({
  initial,
  stored,
  user,
  users,
  saveUsers,
  logout,
}: {
  initial: Hotel;
  stored: string | null;
  user: User;
  users: User[];
  saveUsers: (users: User[]) => void;
  logout: () => void;
}) {
  const allowed = pages.filter((p) => access[user.role].pages.includes(p));
  const can = (action: (typeof access)["admin"]["actions"][number]) =>
    access[user.role].actions.includes(action);
  const [db, setDb] = useState(initial);
  const [saved, setSaved] = useState(stored);
  const [en, setEnglish] = useState(localStorage.lang === "en");
  const prices = pricesOf(user);
  const [chosen, setSecond] = useState(localStorage.hotelView === "second");
  // Accounts limited to one rate never see the other one or the switch.
  const second = prices === "both" ? chosen : prices === "second";
  const [chosenPage, setPage] = useState<Page>(allowed[0]);
  // If this account's role changes, leave pages the new role cannot use.
  const page = allowed.includes(chosenPage) ? chosenPage : allowed[0];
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
  function commit(next: Hotel, goHome = false) {
    try {
      if (localStorage.getItem("iconHotel") !== saved) {
        alert(
          t(
            "ទិន្នន័យបានផ្លាស់ប្ដូរ។ សូមផ្ទុកទំព័រឡើងវិញ។",
            "Hotel data changed in another tab. Reload before saving.",
          ),
        );
        return false;
      }
      const data = JSON.stringify(next);
      localStorage.setItem("iconHotel", data);
      setSaved(data);
      setDb(next);
      setPanel(null);
      if (goHome) go(allowed[0]);
      return true;
    } catch {
      alert(
        t(
          "រក្សាទុកមិនបាន។ សូមពិនិត្យទំហំផ្ទុក។",
          "Could not save changes. Check browser storage.",
        ),
      );
      return false;
    }
  }
  function record(event: LogInput) {
    if (!appendLog(user, event))
      alert(
        t(
          "មិនអាចកត់ត្រាសកម្មភាពបានទេ។ សូមពិនិត្យទំហំផ្ទុក។",
          "Could not save the activity log. Check browser storage.",
        ),
      );
  }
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
        commit,
        record,
        user,
        users,
        can,
        saveUsers,
      }}
    >
      <header>
        <section>
          <div className="brand flex">
            <svg
              viewBox="0 0 44 48"
              fill="none"
              stroke="#ac853e"
              strokeWidth="2.8"
              aria-hidden="true"
            >
              <path d="M3 42V14L22 3l19 11v28M10 42V18l12-7 12 7v24M17 42V22l5-3 5 3v20M0 43h44" />
            </svg>
            <div>
              ICON<small>HOTEL</small>
            </div>
          </div>
          <div className="rail">
            <nav>
              {allowed.map((p) => {
                const Icon = navigation[p];
                return (
                  <button
                    key={p}
                    className={page === p ? "active" : ""}
                    aria-current={page === p ? "page" : undefined}
                    onClick={() => go(p)}
                  >
                    <Icon />
                    {tabs[p]}
                  </button>
                );
              })}
            </nav>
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
                onClick={logout}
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
        {page === "reports" ? (
          <Reports range={range} setRange={setRange} />
        ) : page === "users" ? (
          <UsersPage />
        ) : page === "shifts" ? (
          <ShiftReport />
        ) : (
          <Dashboard key={revision} list={list} setList={setList} />
        )}
      </main>
      {panel && <Dialogs key={panel.kind} panel={panel} />}
    </HotelContext.Provider>
  );
}

/* Shows the sign-in screen until a staff member is signed in. */
function Root({ initial, stored }: { initial: Hotel; stored: string | null }) {
  const [users, setUsers] = useState(loadUsers);
  const [user, setUser] = useState(() => sessionUser(users));
  function saveUsers(next: User[]) {
    try {
      storeUsers(next);
      setUsers(next);
      // Sign out at once if the current account was disabled or removed.
      const me = next.find((u) => u.id === user?.id && u.active);
      if (!me) logout();
      else setUser(me);
    } catch {
      alert("Could not save user accounts. Check browser storage.");
    }
  }
  function login(next: User) {
    startSession(next);
    setUser(next);
  }
  function logout() {
    endSession();
    setUser(null);
  }
  if (!user)
    return (
      <Login
        users={users}
        onLogin={login}
        onCreate={(admin) => {
          storeUsers([admin]);
          setUsers([admin]);
          login(admin);
        }}
      />
    );
  // The stored records are re-read at sign-in, so a new session sees the
  // latest data saved by the previous user.
  const latest = localStorage.getItem("iconHotel");
  return (
    <App
      key={user.id}
      initial={
        latest === stored || latest === null ? initial : JSON.parse(latest)
      }
      stored={latest}
      user={user}
      users={users}
      saveUsers={saveUsers}
      logout={logout}
    />
  );
}

const root = createRoot(document.getElementById("root")!);
try {
  const stored = localStorage.getItem("iconHotel");
  const initial: Hotel = stored === null ? initialHotel() : JSON.parse(stored);
  if (!Array.isArray(initial.rooms) || !Array.isArray(initial.bookings))
    throw Error("Invalid hotel data");
  root.render(<Root initial={initial} stored={stored} />);
} catch {
  root.render(
    <main>
      <h1>ICON Hotel</h1>
      <p>មិនអាចបើកទិន្នន័យបានទេ។ ទិន្នន័យចាស់មិនបានផ្លាស់ប្ដូរទេ។</p>
      <p>
        Could not read hotel data. Existing records have been left untouched.
      </p>
    </main>,
  );
}
