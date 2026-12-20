import { useState, type ReactNode } from "react";
import {
  BedDouble,
  CalendarDays,
  CalendarCheck,
  CircleCheck,
  Inbox,
  LayoutGrid,
  List,
  Plus,
  Search,
  Sparkles,
  UserRound,
} from "lucide-react";
import {
  findRoom,
  roomInfo,
  live,
  type Room,
  type Booking,
} from "./model";
import { Badge, useHotel } from "./context";

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => [...w][0] ?? "")
    .join("")
    .toUpperCase();

function RoomCard({
  room,
  info,
}: {
  room: Room;
  info: ReturnType<typeof roomInfo>;
}) {
  const { page, t, date, price, open, labels } = useHotel();
  const { current: b, status } = info;
  return (
    <button
      className={"room s" + status}
      aria-label={[room.num, labels[status], room.type, b?.name]
        .filter(Boolean)
        .join(" · ")}
      onClick={() =>
        open({ kind: page === "settings" ? "edit" : "room", room })
      }
    >
      <div className="roomHead">
        <b>{room.num}</b>
        <Badge state={status} />
      </div>
      <div className="flex muted roomType">
        <BedDouble />
        {room.type}
      </div>
      <div className="detail">
        <div className="flex guest">
          {b ? (
            <>
              <UserRound />
              <span>{b.name}</span>
            </>
          ) : (
            <span className="muted">—</span>
          )}
        </div>
        <span className="rate">
          ${price(room)}
          {t(" / យប់", " / night")}
        </span>
      </div>
      {/* On a phone the grid shows small tiles: number and this one line. */}
      <small className="tileNote">{b ? b.name : "$" + price(room)}</small>
      <div className="stayDate muted">
        {b && (
          <>
            <CalendarDays />
            {t(status === 1 ? "ចេញ " : "ចូល ", status === 1 ? "Out " : "In ")}
            {date(status === 1 ? b.end : b.start)}
          </>
        )}
      </div>
    </button>
  );
}

function BookingRow({ booking: b }: { booking: Booking }) {
  const { db, t, date, open } = useHotel();
  return (
    <button
      className="row"
      onClick={() => open({ kind: "detail", booking: b })}
    >
      <span className="who">
        <i className={"avatar s" + b.state} aria-hidden="true">
          {initials(b.name)}
        </i>
        <b>{b.name}</b>
      </span>
      <span className="muted phone">{b.phone || "—"}</span>
      <span className="roomNo">
        {t("បន្ទប់ ", "Room ")}
        {findRoom(db, b.room)?.num ?? b.num}
      </span>
      <span className="dates">
        {date(b.start)} – {date(b.checkout || b.end)}
      </span>
      <Badge state={b.state} />
    </button>
  );
}

function ListActions() {
  const { db, t, page, commit, open, can, restoreGuests } = useHotel();
  const busy = db.bookings.length > 0 || db.rooms.some((r) => r.state);
  const snapshot = db.recovery?.at(-1);
  function restore() {
    if (!snapshot) return;
    if (busy)
      return alert(
        t(
          "សូមសម្អាតបញ្ជីបច្ចុប្បន្នជាមុន",
          "Clear the current list first to preserve it.",
        ),
      );
    if (snapshot.bookings.some((b) => live(b) && !findRoom(db, b.room)))
      return alert(t("បន្ទប់ត្រូវបានលុប", "A required room has been deleted."));
    restoreGuests();
  }
  function removeSamples() {
    if (
      !confirm(
        t(
          "លុបការកក់គំរូ និងបន្ទប់គំរូដែលមិនមានការកក់ផ្ទាល់ខ្លួន?",
          "Remove sample bookings and sample rooms without your own bookings?",
        ),
      )
    )
      return;
    const bookings = db.bookings.filter((b) => b.id >= 1000);
    const rooms = db.rooms.filter(
      (r) => r.id >= 1000 || bookings.some((b) => b.room === r.id),
    );
    commit({ ...db, bookings, rooms });
  }
  let actions: ReactNode = null;
  if (page === "guests" && can("clearGuests") && (busy || snapshot))
    actions = (
      <>
        {busy && (
          <button className="danger" onClick={() => open({ kind: "reset" })}>
            {t("សម្អាតបញ្ជីភ្ញៀវ", "Clear guest list")}
          </button>
        )}
        {snapshot && (
          <button onClick={restore}>
            {t("ស្ដារបញ្ជីភ្ញៀវ", "Restore guest list")}
          </button>
        )}
      </>
    );
  if (
    page === "settings" &&
    can("editRooms") &&
    db.rooms.some((r) => r.id < 1000)
  )
    actions = (
      <button className="danger" onClick={removeSamples}>
        {t("លុបទិន្នន័យគំរូ", "Remove sample data")}
      </button>
    );
  return actions && <div className="listActions">{actions}</div>;
}

export function Dashboard({
  list,
  setList,
}: {
  list: boolean;
  setList: (value: boolean) => void;
}) {
  const { db, t, labels, tabs, page, open, can } = useHotel();
  const [query, search] = useState("");
  const [floor, setFloor] = useState("");
  const [status, setStatus] = useState("");
  const overview = page === "rooms";
  const settings = page === "settings";
  const roomPage = overview || settings;
  const floors = [...new Set(db.rooms.map((r) => r.floor))].sort(
    (a, b) => a - b,
  );
  const rooms = db.rooms.map((room) => ({ room, info: roomInfo(db, room) }));
  const matches = (...parts: unknown[]) =>
    parts.join(" ").toLowerCase().includes(query.trim().toLowerCase());
  const seen = new Set<string>();
  const shownRooms = rooms.filter(
    ({ room: r, info }) =>
      matches(r.num, r.type, info.current?.name) &&
      (!floor || r.floor === Number(floor)) &&
      (!status || info.status === Number(status)),
  );
  const bookings = roomPage
    ? []
    : [...db.bookings].reverse().filter((b) => {
        if (!matches(b.name, b.phone, findRoom(db, b.room)?.num ?? b.num))
          return false;
        const key = JSON.stringify([b.name, b.phone]);
        if (page === "guests" && seen.has(key)) return false;
        seen.add(key);
        return true;
      });
  const count = roomPage ? shownRooms.length : bookings.length;
  const layout = list ? "rows" : "grid";
  const hint = t("ស្វែងរកបន្ទប់ ឬភ្ញៀវ", "Search room or guest");
  const floorName = (f: number) => t("ជាន់ទី ", "Floor ") + f;
  const available = rooms.filter(({ info }) => !info.status).length;
  const subtitle = roomPage
    ? t(
        `បន្ទប់ ${rooms.length} · ${labels[0]} ${available}`,
        `${rooms.length} rooms · ${available} available`,
      )
    : page === "guests"
      ? t("ប្រវត្តិភ្ញៀវ និងព័ត៌មានទំនាក់ទំនង", "Guest history and contacts")
      : t("ការកក់ និងការស្នាក់នៅទាំងអស់", "All reservations and stays");

  let content: ReactNode;
  if (!count)
    content = (
      <div className="empty">
        <Inbox />
        {t("គ្មានលទ្ធផល", "No results")}
      </div>
    );
  else if (roomPage)
    content = floors
      .map((f) => ({ f, items: shownRooms.filter((x) => x.room.floor === f) }))
      .filter(({ items }) => items.length)
      .map(({ f, items }) => (
        <div className="floor" key={f}>
          <h3>
            {floorName(f)}
            <small>{items.length}</small>
          </h3>
          <div className={layout}>
            {items.map(({ room, info }) => (
              <RoomCard key={room.id} room={room} info={info} />
            ))}
          </div>
        </div>
      ));
  else
    content = (
      <div className="table">
        <div className="row head" aria-hidden="true">
          <span>{t("ភ្ញៀវ", "Guest")}</span>
          <span>{t("ទូរសព្ទ", "Phone")}</span>
          <span>{t("បន្ទប់", "Room")}</span>
          <span>{t("កាលបរិច្ឆេទ", "Dates")}</span>
          <span>{t("ស្ថានភាព", "Status")}</span>
        </div>
        {bookings.map((b) => (
          <BookingRow key={b.id} booking={b} />
        ))}
      </div>
    );

  return (
    <>
      <div className="pageHead">
        <div>
          <h1>
            {overview ? t("ទិដ្ឋភាពទូទៅនៃបន្ទប់", "Room overview") : tabs[page]}
          </h1>
          <p className="muted">{subtitle}</p>
        </div>
        {can(settings ? "editRooms" : "book") && (
          <button
            className="primary"
            onClick={() => open({ kind: settings ? "edit" : "book" })}
          >
            <Plus />
            {settings
              ? t("បន្ថែមបន្ទប់", "Add room")
              : t("កក់បន្ទប់ថ្មី", "New booking")}
          </button>
        )}
      </div>
      {overview && (
        <div className="stats overview">
          {[CircleCheck, BedDouble, CalendarCheck, Sparkles].map((Icon, i) => {
            const n = rooms.filter(({ info }) => info.status === i).length;
            const active = status === String(i);
            return (
              <button
                key={i}
                className={"stat s" + i + (active ? " on" : "")}
                aria-pressed={active}
                onClick={() => setStatus(active ? "" : String(i))}
              >
                <i>
                  <Icon />
                </i>
                <span>
                  {labels[i]}
                  <strong>{n}</strong>
                </span>
                <span className="meter">
                  <i
                    style={{
                      width: (100 * n) / Math.max(1, rooms.length) + "%",
                    }}
                  />
                </span>
              </button>
            );
          })}
        </div>
      )}
      <div className="tools">
        <h2>
          {roomPage
            ? t("បន្ទប់ទាំងអស់", "All rooms")
            : page === "guests"
              ? t("ភ្ញៀវទាំងអស់", "All guests")
              : t("ការកក់ទាំងអស់", "All bookings")}
          <small id="count">{count}</small>
        </h2>
        <div className="flex filters">
          <div className="search">
            <Search />
            <input
              type="search"
              aria-label={hint}
              value={query}
              placeholder={hint}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          {overview && (
            <>
              <select
                className="floorSelect"
                aria-label={t("ជាន់", "Floor")}
                value={floor}
                onChange={(e) => setFloor(e.target.value)}
              >
                <option value="">{t("គ្រប់ជាន់", "All floors")}</option>
                {floors.map((f) => (
                  <option key={f} value={f}>
                    {floorName(f)}
                  </option>
                ))}
              </select>
              <select
                aria-label={t("ស្ថានភាព", "Status")}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">{t("គ្រប់ស្ថានភាព", "All statuses")}</option>
                {labels.slice(0, 5).map((label, i) => (
                  <option key={i} value={i}>
                    {label}
                  </option>
                ))}
              </select>
              <div
                className="floorChips"
                role="group"
                aria-label={t("ជាន់", "Floor")}
              >
                {["", ...floors.map(String)].map((f) => (
                  <button
                    key={f}
                    aria-pressed={floor === f}
                    className={floor === f ? "on" : ""}
                    onClick={() => setFloor(f)}
                  >
                    {f ? t("ជាន់ ", "Floor ") + f : t("ទាំងអស់", "All")}
                  </button>
                ))}
              </div>
              <div className="views flex">
                <button
                  aria-label={t("ក្រឡា", "Grid")}
                  aria-pressed={!list}
                  className={list ? "" : "active"}
                  onClick={() => setList(false)}
                >
                  <LayoutGrid />
                </button>
                <button
                  aria-label={t("បញ្ជី", "List")}
                  aria-pressed={list}
                  className={list ? "active" : ""}
                  onClick={() => setList(true)}
                >
                  <List />
                </button>
              </div>
            </>
          )}
        </div>
      </div>
      <div id="content" className={roomPage ? "floors" : "bookings"}>
        {content}
        <ListActions />
      </div>
    </>
  );
}
