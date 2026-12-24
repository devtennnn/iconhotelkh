import { useState } from "react";
import {
  BedDouble,
  CalendarCheck,
  CalendarPlus,
  LogOut,
  Printer,
  Wallet,
} from "lucide-react";
import { useHotel } from "./context";
import { day, roomInfo } from "./model";
import { useLog } from "./api";
import {
  shiftHours,
  shiftKey,
  shifts,
  type LogEvent,
  type Shift,
} from "./shifts";

const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const usd = (cents: number) => dollars.format(cents / 100);
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });

/* Handover report: everything recorded on one shift of one day. */
export function ShiftReport() {
  const {
    db,
    t,
    date,
    labels,
    users,
    roleNames,
    shiftNames,
    actionNames,
    methodNames,
    stamp,
    second,
  } = useHotel();
  // A check-out amount follows the Main/Second switch, like every other price.
  const amountOf = (e: LogEvent) =>
    second && e.secondAmount !== undefined ? e.secondAmount : e.amount;
  const current = shiftKey(new Date());
  const [when, setWhen] = useState(current.date);
  const [shift, setShift] = useState<Shift>(current.shift);
  const live = when === current.date && shift === current.shift;

  const events = useLog(
    `date=${when}&shift=${shift}${second ? "&view=second" : ""}`,
    stamp,
  );
  const count = (action: LogEvent["action"]) =>
    events.filter((e) => e.action === action).length;
  const byMethod = new Map<string, number>();
  for (const e of events)
    if (e.action === "payment" || e.action === "paymentRemoved") {
      const sign = e.action === "payment" ? 1 : -1;
      const key = e.method || "";
      byMethod.set(key, (byMethod.get(key) ?? 0) + sign * (e.amount ?? 0));
    }
  const taken = [...byMethod.values()].reduce((a, b) => a + b, 0);
  const assigned = users.filter((u) => u.active && u.shift === shift);
  const worked = [...new Map(events.map((e) => [e.user, e])).values()];

  const today = day();
  const rooms = db.rooms.map((r) => roomInfo(db, r).status);
  const now = [
    [t("បន្ទប់មានភ្ញៀវ", "Occupied rooms"), rooms.filter((s) => s === 1).length],
    [
      t("ភ្ញៀវមកដល់ថ្ងៃនេះ", "Arrivals due today"),
      db.bookings.filter((b) => b.state === 2 && b.start === today).length,
    ],
    [
      t("ភ្ញៀវចេញថ្ងៃនេះ", "Departures due today"),
      db.bookings.filter((b) => b.state === 1 && b.end <= today).length,
    ],
    [t("បន្ទប់ត្រូវសម្អាត", "Rooms to clean"), rooms.filter((s) => s === 3).length],
  ] as const;

  const stats = [
    [CalendarCheck, t("ចូលស្នាក់នៅ", "Check-ins"), count("checkin"), "s1"],
    [LogOut, t("ចាកចេញ", "Check-outs"), count("checkout"), "s5"],
    [CalendarPlus, t("ការកក់ថ្មី", "New bookings"), count("book"), "s2"],
    [Wallet, t("ប្រាក់ទទួលបាន", "Payments taken"), usd(taken), "s0"],
  ] as const;

  return (
    <div className="shiftReport">
      <div className="pageHead">
        <div>
          <h1>{t("របាយការណ៍ប្រគល់វេន", "Shift handover")}</h1>
          <p className="muted">
            {shiftNames[shift]} · {shiftHours(shift)} · {date(when, true)}
            {live && (
              <span className="liveTag">
                {t("វេនបច្ចុប្បន្ន", "Current shift")}
              </span>
            )}
          </p>
        </div>
        <button className="primary noPrint" onClick={() => window.print()}>
          <Printer />
          {t("បោះពុម្ព", "Print")}
        </button>
      </div>

      <div className="reportFilters noPrint">
        <div className="views flex">
          {shifts.map((s) => (
            <button
              key={s.id}
              className={shift === s.id ? "active" : ""}
              aria-pressed={shift === s.id}
              onClick={() => setShift(s.id)}
            >
              {shiftNames[s.id]}
              <small>{shiftHours(s.id)}</small>
            </button>
          ))}
        </div>
        <label>
          {t("កាលបរិច្ឆេទ", "Date")}
          <input
            type="date"
            name="shiftDate"
            value={when}
            max={current.date}
            onChange={(e) => e.target.value && setWhen(e.target.value)}
          />
        </label>
      </div>

      <div className="stats shiftStats">
        {stats.map(([Icon, label, value, tone]) => (
          <div key={label} className={"stat " + tone}>
            <i>
              <Icon />
            </i>
            <span>
              {label}
              <strong>{value}</strong>
            </span>
          </div>
        ))}
      </div>

      <div className="shiftGrid">
        <section className="reportBox">
          <h2>{t("បុគ្គលិកក្នុងវេននេះ", "Staff on this shift")}</h2>
          <dl className="facts pad">
            <div>
              <dt>{t("បានកំណត់", "Assigned")}</dt>
              <dd>
                {assigned.length
                  ? assigned
                      .map((u) => u.name + " (" + roleNames[u.role] + ")")
                      .join(", ")
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>{t("បានធ្វើការ", "Recorded work")}</dt>
              <dd>
                {worked.length ? worked.map((e) => e.name).join(", ") : "—"}
              </dd>
            </div>
          </dl>
        </section>
        <section className="reportBox">
          <h2>{t("ការបង់ប្រាក់តាមវិធី", "Payments by method")}</h2>
          <dl className="facts pad">
            {byMethod.size ? (
              [...byMethod].map(([m, amount]) => (
                <div key={m}>
                  <dt>{methodNames[m] ?? "—"}</dt>
                  <dd>{usd(amount)}</dd>
                </div>
              ))
            ) : (
              <div>
                <dt>{t("មិនមានការបង់ប្រាក់", "No payments")}</dt>
                <dd>{usd(0)}</dd>
              </div>
            )}
            <div className="sum">
              <dt>{t("សរុប", "Total")}</dt>
              <dd>{usd(taken)}</dd>
            </div>
          </dl>
        </section>
        {live && (
          <section className="reportBox">
            <h2>
              <BedDouble />
              {t("ស្ថានភាពឥឡូវនេះ", "Right now")}
            </h2>
            <dl className="facts pad">
              {now.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>

      <div className="reportBox">
        <h2>
          {t("សកម្មភាព", "Activity")}
          <small>{events.length}</small>
        </h2>
        {events.length ? (
          <table>
            <thead>
              <tr>
                <th>{t("ម៉ោង", "Time")}</th>
                <th>{t("បុគ្គលិក", "Staff")}</th>
                <th>{t("សកម្មភាព", "Action")}</th>
                <th>{t("ភ្ញៀវ", "Guest")}</th>
                <th>{t("បន្ទប់", "Room")}</th>
                <th>{t("ទឹកប្រាក់", "Amount")}</th>
              </tr>
            </thead>
            <tbody>
              {events.map((e) => (
                <tr key={e.id}>
                  <td>{time(e.at)}</td>
                  <td>
                    {e.name}
                    <small className="muted"> · {roleNames[e.role]}</small>
                  </td>
                  <td>
                    {actionNames[e.action]}
                    {e.action === "room" && e.state !== undefined && (
                      <small className="muted"> → {labels[e.state]}</small>
                    )}
                    {e.method && (
                      <small className="muted">
                        {" "}
                        · {methodNames[e.method]}
                      </small>
                    )}
                  </td>
                  <td>{e.guest ?? "—"}</td>
                  <td>{e.room ?? "—"}</td>
                  <td>
                    {amountOf(e) === undefined
                      ? "—"
                      : (e.action === "paymentRemoved" ? "−" : "") +
                        usd(amountOf(e)!)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">
            {t(
              "មិនមានសកម្មភាពបានកត់ត្រាក្នុងវេននេះទេ",
              "No activity recorded on this shift",
            )}
          </p>
        )}
      </div>

      <div className="invSign handover">
        <div>{t("អ្នកប្រគល់វេន", "Handed over by")}</div>
        <div>{t("អ្នកទទួលវេន", "Received by")}</div>
      </div>
    </div>
  );
}
