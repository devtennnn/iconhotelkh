import { EmployeeEditor } from "./Employees";
import { useRef, useLayoutEffect, useState, type ReactNode } from "react";
import {
  Banknote,
  BedDouble,
  CalendarDays,
  ChevronRight,
  FileText,
  Hotel,
  Pencil,
  Phone,
  Plus,
  X,
} from "lucide-react";
import { Badge, useHotel, type Panel } from "./context";
import { Invoice } from "./Invoice";
import { shiftHours, shifts, type Shift } from "./shifts";
import { useLog } from "./api";
import { lastAdmin } from "./Users";
import { PayInput, blankPay, payBody, rielText } from "./PayInput";
import {
  MIN_PASSWORD,
  normalise,
  roles,
  defaultPrices,
  priceOptions,
  pricesOf,
  type Prices,
  type Role,
  type User,
} from "./auth";
import {
  roomInfo,
  day,
  live,
  alternate,
  changeState,
  saveRoom,
  conflicts,
  findRoom,
  nights,
  type Room,
  type Booking,
} from "./model";

export type Fields = Record<string, string>;
export function Dialog({
  title,
  note,
  children,
  save,
}: {
  title: string;
  note?: ReactNode;
  children: ReactNode;
  save?: (fields: Fields) => void | Promise<void>;
}) {
  const { open, t } = useHotel();
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog ref={ref} aria-labelledby="modalTitle" onCancel={() => open(null)}>
      <div className="dialogHead">
        <div>
          <h2 id="modalTitle">{title}</h2>
          {note && <div className="muted">{note}</div>}
        </div>
        <button
          className="close"
          aria-label={t("បិទ", "Close")}
          onClick={() => open(null)}
        >
          <X />
        </button>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          const fields: Fields = {};
          for (const [key, value] of data) fields[key] = String(value);
          setBusy(true);
          Promise.resolve(save?.(fields)).finally(() => setBusy(false));
        }}
      >
        {children}
        {save && (
          <button className="primary" type="submit" disabled={busy}>
            {t("រក្សាទុក", "Save")}
          </button>
        )}
      </form>
    </dialog>
  );
}

function RoomDetail({ room }: { room: Room }) {
  const { db, t, labels, date, price, open, commit, can } = useHotel();
  const { active, status } = roomInfo(db, room);
  return (
    <Dialog
      title={t("បន្ទប់ ", "Room ") + room.num}
      note={<Badge state={status} />}
    >
      <dl className="facts">
        <div>
          <dt>
            <BedDouble />
            {t("ប្រភេទ", "Type")}
          </dt>
          <dd>{room.type}</dd>
        </div>
        <div>
          <dt>
            <Hotel />
            {t("ជាន់", "Floor")}
          </dt>
          <dd>{room.floor}</dd>
        </div>
        <div>
          <dt>
            <Banknote />
            {t("តម្លៃ", "Rate")}
          </dt>
          <dd>
            ${price(room)}
            {t(" / យប់", " / night")}
          </dd>
        </div>
      </dl>
      {active.length > 0 && (
        <div className="stays">
          <h3>{t("ភ្ញៀវ", "Guests")}</h3>
          {active.map((b) => (
            <button
              key={b.id}
              type="button"
              className="stay"
              onClick={() => open({ kind: "detail", booking: b })}
            >
              <span>
                <b>{b.name}</b>
                <small>
                  {date(b.start)} – {date(b.end)}
                </small>
              </span>
              <Badge state={b.state} />
              <ChevronRight />
            </button>
          ))}
        </div>
      )}
      <div className="actions">
        {status !== 1 && can("book") && (
          <button
            type="button"
            className="primary wide"
            onClick={() => open({ kind: "book", room })}
          >
            <Plus />
            {t("កក់បន្ទប់ថ្មី", "New booking")}
          </button>
        )}
        {status !== 1 &&
          can("roomState") &&
          ([0, 3, 4] as const)
            .filter((s) => s !== room.state)
            .map((s) => (
              <button
                type="button"
                key={s}
                className={"state s" + s}
                onClick={() =>
                  commit(changeState(db, room.id, s), false, {
                    log: { action: "room", room: room.num, state: s },
                  })
                }
              >
                {s ? labels[s] : t("បន្ទប់រួចរាល់", "Mark ready")}
              </button>
            ))}
        {can("editRooms") && (
          <button
            type="button"
            className="ghost wide"
            onClick={() => open({ kind: "edit", room })}
          >
            <Pencil />
            {t("កែព័ត៌មានបន្ទប់", "Edit room")}
          </button>
        )}
      </div>
    </Dialog>
  );
}
function RoomEditor({ room }: { room?: Room }) {
  const { db, t, commit, bothPrices, second } = useHotel();
  const [main, setMain] = useState(String(room?.rate ?? 22));
  // An account limited to one rate edits only that rate; the server keeps
  // the other one as it is.
  const showMain = bothPrices || !second;
  const showSecond = bothPrices || second;
  async function save(d: Fields) {
    if (db.rooms.some((r) => r.id !== room?.id && r.num === +d.num))
      return alert(t("លេខបន្ទប់ស្ទួន", "Duplicate room number"));
    const updated: Room = {
      ...room,
      id: room && room.id >= 1000 ? room.id : Date.now(),
      state: room?.state ?? 0,
      num: +d.num,
      floor: +d.floor,
      type: d.type,
      rate: showMain ? +d.rate : (room?.rate ?? +d.secondRate),
      secondRate: !showSecond
        ? (room?.secondRate ?? null)
        : d.secondRate === ""
          ? null
          : +d.secondRate,
    };
    await commit(saveRoom(db, updated, room?.id), false, {
      remap: room && room.id !== updated.id ? [room.id, updated.id] : undefined,
    });
  }
  function remove() {
    if (!room || !confirm(t("លុបបន្ទប់នេះ?", "Delete this room?"))) return;
    commit({
      ...db,
      rooms: db.rooms.filter((r) => r.id !== room.id),
      bookings: db.bookings.map((b) =>
        b.room === room.id ? { ...b, num: room.num } : b,
      ),
    });
  }
  return (
    <Dialog title={t("ព័ត៌មានបន្ទប់", "Room details")} save={save}>
      <div className="flex">
        <label>
          {t("លេខបន្ទប់", "Room number")}
          <input
            name="num"
            type="number"
            required
            min="1"
            defaultValue={room?.num}
          />
        </label>
        <label>
          {t("ជាន់", "Floor")}
          <input
            name="floor"
            type="number"
            required
            defaultValue={room?.floor ?? 1}
          />
        </label>
      </div>
      <label>
        {t("ប្រភេទ", "Type")}
        <input name="type" required defaultValue={room?.type} />
      </label>
      <div className="flex">
        {showMain && (
          <label>
            {t("ចម្បង", "Main")} ($)
            <input
              type="number"
              name="rate"
              required
              min="0"
              step=".01"
              value={main}
              onChange={(e) => setMain(e.target.value)}
            />
          </label>
        )}
        {showSecond && (
          <label>
            {t("ទីពីរ", "Second")} ($)
            <input
              type="number"
              name="secondRate"
              min="0"
              step=".01"
              required={!showMain}
              defaultValue={room?.secondRate ?? ""}
              placeholder={showMain ? String(alternate({ rate: +main })) : ""}
            />
          </label>
        )}
      </div>
      {showMain && showSecond && (
        <small className="hint">
          {t(
            "ទុកទទេដើម្បីប្រើតម្លៃចម្បង លើកលែងតែ $22 បង្ហាញជា $18។",
            "Leave Second blank to match Main, except $22 becomes $18.",
          )}
        </small>
      )}
      {room && !roomInfo(db, room).current && (
        <button type="button" className="danger" onClick={remove}>
          {t("លុបបន្ទប់", "Delete room")}
        </button>
      )}
    </Dialog>
  );
}
function BookingEditor({ room, booking }: { room?: Room; booking?: Booking }) {
  const { db, t, price, labels, tabs, commit, can, profile } = useHotel();
  // A new booking can take a payment (a deposit, or the whole stay) at once,
  // in dollars or riel.
  const takesPayment = !booking && can("invoiceEdit");
  const khr = Math.max(0, parseFloat(profile.khr ?? "") || 0);
  const [pay, setPay] = useState(blankPay);
  // Any room can be reserved for later dates, including one being cleaned or
  // repaired. Checking in still needs a ready room (checked on save).
  const rooms = db.rooms;
  const selected =
    booking?.room ??
    room?.id ??
    rooms.find((r) => !r.state && !roomInfo(db, r).current)?.id ??
    rooms[0]?.id;
  // The stay as chosen so far, for the amount to pay.
  const [stay, setStay] = useState({
    room: selected,
    start: booking?.start || day(),
    end: booking?.end || day(1),
  });
  const stayRoom = findRoom(db, stay.room);
  const stayNights =
    stay.end > stay.start
      ? Math.round((Date.parse(stay.end) - Date.parse(stay.start)) / 864e5)
      : 0;
  const due = stayRoom ? Math.round(price(stayRoom) * 100) * stayNights : 0;
  async function save(d: Fields) {
    const target = findRoom(db, +d.room);
    if (!target) return;
    const state = d.state === "1" ? 1 : 2;
    if (
      !d.name.trim() ||
      d.end <= d.start ||
      d.end <= day() ||
      // A reservation whose arrival has passed can still be edited, as long
      // as its arrival date is kept. Checking in always starts today.
      (state === 1
        ? d.start !== day()
        : d.start < day() && d.start !== booking?.start)
    )
      return alert(
        t(
          "សូមពិនិត្យឈ្មោះ និងកាលបរិច្ឆេទ",
          "Check guest name and dates. Check-in must start today.",
        ),
      );
    const updated: Booking = {
      ...booking,
      id: booking?.id ?? Date.now(),
      room: target.id,
      name: d.name,
      phone: d.phone,
      start: d.start,
      end: d.end,
      state,
      rate: target.rate,
      secondRate: alternate(target),
    };
    if (state === 1 && target.state)
      return alert(
        t(
          "បន្ទប់មិនទាន់រួចរាល់សម្រាប់ចូលស្នាក់នៅ។ សូមចុច “បន្ទប់រួចរាល់” ជាមុនសិន។",
          "Room is not ready for check-in. Mark it ready first.",
        ),
      );
    if (conflicts(db, updated))
      return alert(t("បន្ទប់មិនទំនេរ", "Room unavailable for these dates"));
    const payment = takesPayment ? payBody(pay, khr) : null;
    if (payment === "invalid")
      return alert(t("សូមពិនិត្យចំនួនប្រាក់", "Check the payment amount"));
    if (updated.id < 1000) updated.id = Date.now();
    const bookings = booking
      ? db.bookings.map((b) => (b.id === booking.id ? updated : b))
      : [...db.bookings, updated];
    await commit({ ...db, bookings }, false, {
      log: {
        action:
          state === 1 && booking?.state !== 1
            ? "checkin"
            : booking
              ? "edit"
              : "book",
        booking: updated.id,
        guest: updated.name,
        room: target.num,
      },
      ...(payment ? { payment } : {}),
    });
  }
  return (
    <Dialog title={t("ព័ត៌មានការកក់", "Booking details")} save={save}>
      <label>
        {tabs.rooms}
        <select
          name="room"
          defaultValue={selected}
          onChange={(e) => setStay({ ...stay, room: +e.target.value })}
        >
          {rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.num} · {r.type} · ${price(r)}
              {r.state ? " · " + labels[r.state] : ""}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("ឈ្មោះភ្ញៀវ", "Guest name")}
        <input name="name" required defaultValue={booking?.name} />
      </label>
      <label>
        {t("លេខទូរសព្ទ", "Phone")}
        <input name="phone" type="tel" defaultValue={booking?.phone} />
      </label>
      <div className="flex">
        <label>
          {t("ថ្ងៃចូល", "Arrival")}
          <input
            type="date"
            name="start"
            required
            defaultValue={booking?.start || day()}
            onChange={(e) => setStay({ ...stay, start: e.target.value })}
          />
        </label>
        <label>
          {t("ថ្ងៃចេញ", "Departure")}
          <input
            type="date"
            name="end"
            required
            defaultValue={booking?.end || day(1)}
            onChange={(e) => setStay({ ...stay, end: e.target.value })}
          />
        </label>
      </div>
      <label>
        {t("ស្ថានភាព", "Status")}
        <select name="state" defaultValue={booking?.state ?? 2}>
          <option value={2}>{labels[2]}</option>
          <option value={1}>{t("ចូលស្នាក់នៅឥឡូវនេះ", "Check in now")}</option>
        </select>
      </label>
      {takesPayment && (
        <fieldset className="payBox">
          <legend>{t("បង់ប្រាក់", "Payment")}</legend>
          {due > 0 && (
            <p className="stayTotal">
              <span>
                {stayNights} {t("យប់", stayNights === 1 ? "night" : "nights")} ×
                ${price(stayRoom!)}
              </span>
              <b>
                ${(due / 100).toFixed(2)}
                {khr > 0 && <small> · {rielText((due / 100) * khr)}</small>}
              </b>
            </p>
          )}
          <PayInput draft={pay} setDraft={setPay} due={due} khr={khr} />
          <small className="muted">
            {t(
              "ទុកទទេ ប្រសិនបើភ្ញៀវមិនទាន់បង់។",
              "Leave empty if the guest has not paid yet.",
            )}
          </small>
        </fieldset>
      )}
    </Dialog>
  );
}
function BookingDetail({ booking: b }: { booking: Booking }) {
  const {
    db,
    t,
    price,
    mode,
    bothPrices,
    date,
    open,
    commit,
    can,
    actionNames,
    shiftNames,
    stamp,
  } = useHotel();
  const room = findRoom(db, b.room);
  const history = useLog("booking=" + b.id, stamp);
  const rate = price(live(b) && room ? room : b);
  const n = nights(b);
  async function finish(state: 5 | 6) {
    if (
      !confirm(
        state === 5
          ? t("បញ្ជាក់ការចាកចេញ?", "Confirm checkout?")
          : t("លុបចោលការកក់?", "Cancel booking?"),
      )
    )
      return;
    const final: Booking = {
      ...b,
      state,
      rate: room?.rate ?? b.rate,
      secondRate: alternate(room ?? b),
    };
    if (state === 5) final.checkout = day();
    const next = state === 5 ? changeState(db, b.room, 3) : db;
    await commit(
      {
        ...next,
        bookings: db.bookings.map((item) => (item.id === b.id ? final : item)),
      },
      false,
      {
        log: {
          action: state === 5 ? "checkout" : "cancel",
          booking: b.id,
          guest: b.name,
          room: room?.num ?? b.num,
          // The server adds the check-out amount from the stored rates.
        },
      },
    );
  }
  return (
    <Dialog title={b.name} note={<Badge state={b.state} />}>
      <dl className="facts">
        <div>
          <dt>
            <BedDouble />
            {t("បន្ទប់", "Room")}
          </dt>
          <dd>{room?.num ?? b.num}</dd>
        </div>
        <div>
          <dt>
            <Phone />
            {t("ទូរសព្ទ", "Phone")}
          </dt>
          <dd>{b.phone || "—"}</dd>
        </div>
        <div>
          <dt>
            <CalendarDays />
            {t("កាលបរិច្ឆេទ", "Dates")}
          </dt>
          <dd>
            {date(b.start)} – {date(b.checkout || b.end)}
          </dd>
        </div>
      </dl>
      <div className="total">
        <span className="muted">{bothPrices ? mode : ""}</span>
        <b>
          {n}
          {t(" យប់", " nights")} × ${rate} = ${(n * rate).toFixed(2)}
        </b>
      </div>
      {b.state === 2 && can("book") && (
        <div className="actions">
          <button
            type="button"
            className="primary wide"
            onClick={() => open({ kind: "book", room, booking: b })}
          >
            {t("កែការកក់ / ចូលស្នាក់នៅ", "Edit / Check in")}
          </button>
          <button
            type="button"
            className="danger wide"
            onClick={() => finish(6)}
          >
            {t("លុបចោលការកក់", "Cancel booking")}
          </button>
        </div>
      )}
      {b.state === 1 && can("book") && (
        <button type="button" className="primary" onClick={() => finish(5)}>
          {t("ចាកចេញ", "Check out")}
        </button>
      )}
      {history.length > 0 && (
        <div className="history">
          <h3>{t("ប្រវត្តិ", "History")}</h3>
          <ol>
            {history.map((e) => (
              <li key={e.id}>
                <b>{actionNames[e.action]}</b>
                <span>
                  {e.name} · {shiftNames[e.shift]} · {date(e.date)}{" "}
                  {new Date(e.at).toLocaleTimeString("en-GB", {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
      {b.state !== 6 && (
        <button
          type="button"
          className={b.state === 5 ? "primary" : "ghost"}
          onClick={() => open({ kind: "invoice", booking: b })}
        >
          <FileText />
          {t("វិក្កយបត្រ", "Invoice")}
        </button>
      )}
    </Dialog>
  );
}
function UserEditor({ user }: { user?: User }) {
  const { t, roleNames, shiftNames, users, saveUser, open } = useHotel();
  const locked = !!user && lastAdmin(users, user);
  const [prices, setPrices] = useState<Prices>(() =>
    user ? pricesOf(user) : defaultPrices("reception"),
  );
  const priceNames: Record<Prices, string> = {
    main: t("តម្លៃចម្បងតែប៉ុណ្ណោះ", "Main only"),
    second: t("តម្លៃទីពីរតែប៉ុណ្ណោះ", "Second only"),
    both: t("ចម្បង និងទីពីរ", "Main and Second"),
  };
  async function save(d: Fields) {
    const username = normalise(d.username);
    if (!d.name.trim() || !username)
      return alert(t("សូមបំពេញឈ្មោះ", "Enter a name and username"));
    if (users.some((u) => u.username === username && u.id !== user?.id))
      return alert(
        t("ឈ្មោះអ្នកប្រើនេះមានរួចហើយ", "That username is already taken"),
      );
    if ((!user || d.password) && d.password.length < MIN_PASSWORD)
      return alert(
        t(
          `ពាក្យសម្ងាត់ត្រូវមានយ៉ាងហោចណាស់ ${MIN_PASSWORD} តួ`,
          `Password must be at least ${MIN_PASSWORD} characters`,
        ),
      );
    if (d.password !== d.confirm)
      return alert(t("ពាក្យសម្ងាត់មិនដូចគ្នា", "Passwords do not match"));
    const role = (locked ? "admin" : d.role) as Role;
    const shift = (d.shift || undefined) as Shift | undefined;
    const choice = d.prices as Prices;
    const saved = await saveUser({
      id: user?.id,
      name: d.name.trim(),
      username,
      role,
      shift,
      prices: choice,
      active: user?.active ?? true,
      password: d.password || undefined,
    });
    if (saved) open(null);
  }
  return (
    <Dialog
      title={user ? t("កែអ្នកប្រើ", "Edit user") : t("បន្ថែមអ្នកប្រើ", "Add user")}
      save={save}
    >
      <label>
        {t("ឈ្មោះពេញ", "Full name")}
        <input name="name" required defaultValue={user?.name} />
      </label>
      <div className="flex">
        <label>
          {t("ឈ្មោះអ្នកប្រើ", "Username")}
          <input
            name="username"
            required
            autoCapitalize="none"
            spellCheck={false}
            autoComplete="off"
            defaultValue={user?.username}
          />
        </label>
        <label>
          {t("តួនាទី", "Role")}
          <select
            name="role"
            defaultValue={user?.role ?? "reception"}
            disabled={locked}
            onChange={(e) => setPrices(defaultPrices(e.target.value as Role))}
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleNames[r]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex">
        <label>
          {t("តម្លៃដែលអាចមើលឃើញ", "Prices shown")}
          <select
            name="prices"
            value={prices}
            onChange={(e) => setPrices(e.target.value as Prices)}
          >
            {priceOptions.map((p) => (
              <option key={p} value={p}>
                {priceNames[p]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("វេនការងារ", "Shift")}
          <select name="shift" defaultValue={user?.shift ?? ""}>
            <option value="">{t("គ្មានវេនថេរ", "No fixed shift")}</option>
            {shifts.map((x) => (
              <option key={x.id} value={x.id}>
                {shiftNames[x.id]} · {shiftHours(x.id)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex">
        <label>
          {user ? t("ពាក្យសម្ងាត់ថ្មី", "New password") : t("ពាក្យសម្ងាត់", "Password")}
          <input
            name="password"
            type="password"
            autoComplete="new-password"
            required={!user}
            placeholder={user ? t("ទុកទទេ = មិនប្ដូរ", "Leave blank to keep") : ""}
          />
        </label>
        <label>
          {t("បញ្ជាក់ពាក្យសម្ងាត់", "Confirm password")}
          <input name="confirm" type="password" autoComplete="new-password" />
        </label>
      </div>
      {locked && (
        <small className="hint">
          {t(
            "ត្រូវមានអ្នកគ្រប់គ្រងសកម្មយ៉ាងហោចណាស់ម្នាក់។",
            "At least one active admin is required, so this role cannot change.",
          )}
        </small>
      )}
    </Dialog>
  );
}

export function Dialogs({ panel }: { panel: Panel }) {
  const { t, clearGuests } = useHotel();
  switch (panel.kind) {
    case "room":
      return <RoomDetail room={panel.room} />;
    case "edit":
      return <RoomEditor room={panel.room} />;
    case "detail":
      return <BookingDetail booking={panel.booking} />;
    case "invoice":
      return <Invoice booking={panel.booking} />;
    case "user":
      return <UserEditor user={panel.user} />;
    case "employee":
      return (
        <EmployeeEditor employee={panel.employee} onSaved={panel.onSaved} />
      );
    case "book":
      return <BookingEditor room={panel.room} booking={panel.booking} />;
    case "reset":
      return (
        <Dialog title={t("សម្អាតបញ្ជីភ្ញៀវ", "Clear guest list")}>
          <p className="muted">
            {t(
              "ការកក់នឹងត្រូវដកចេញពីរបាយការណ៍។ បន្ទប់ទាំងអស់នឹងទំនេរ។ អ្នកអាចស្ដារបញ្ជីភ្ញៀវវិញបាន។",
              "Cleared bookings will leave reports. All rooms will become available. You can restore the guest list later.",
            )}
          </p>
          <button type="button" className="primary" onClick={clearGuests}>
            {t("បញ្ជាក់", "Confirm")}
          </button>
        </Dialog>
      );
  }
}
