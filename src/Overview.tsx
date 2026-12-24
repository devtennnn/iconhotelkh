import { useEffect, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  BedDouble,
  ChevronRight,
  DoorOpen,
  Moon,
  Wallet,
} from "lucide-react";
import { Badge, useHotel } from "./context";
import { api } from "./api";
import { day, findRoom, nights, roomInfo, type Booking } from "./model";
import { initials } from "./Users";

/* Dashboard: today's occupancy, this month so far
   compared with the same days last month, nightly occupancy for the month,
   recent bookings, and rooms and revenue by room type. Every figure comes
   from the same records as the Rooms and Reports pages, and revenue follows
   the rate this account sees (Main or Second). */

const pad = (n: number) => String(n).padStart(2, "0");
const iso = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (date: string, n: number) => {
  const d = new Date(date + "T12:00");
  d.setDate(d.getDate() + n);
  return iso(d);
};
const departure = (b: Booking) => b.checkout || b.end;
const money = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const usd = (cents: number) => money.format(cents / 100);

type Paid = { day: string; method: string; cents: number };
const riel = (cents: number, rate: number) =>
  "៛" + Math.round((cents / 100) * rate).toLocaleString("en-US");
const sumOf = (
  rows: { today: number; month: number }[],
  key: "today" | "month",
) => rows.reduce((sum, row) => sum + row[key], 0);

// Status order chosen so neighbouring colours stay apart for colour-blind
// readers: Available, Occupied, Cleaning, Reserved, Maintenance.
const STATUS_ORDER = [0, 1, 3, 2, 4];

export function Overview() {
  const {
    db,
    t,
    labels,
    date,
    price,
    open,
    go,
    mode,
    bothPrices,
    methodNames,
    stamp,
    profile,
    second,
  } = useHotel();
  // Riel rate from the hotel invoice details (Settings › invoice).
  const khr = Math.max(0, parseFloat(profile.khr ?? "") || 0);
  const [tip, setTip] = useState<number | null>(null);
  const today = day();
  const tomorrow = addDays(today, 1);
  const total = db.rooms.length;

  /* Rooms taken on the night of `night`: stays already over count only if
     the guest stayed (checked in or out); tonight and later count guests in
     house and reservations. A same-day stay counts its first night. */
  function taken(night: string) {
    const past = night < today;
    return db.bookings.filter((b) => {
      const counted = past
        ? b.state === 1 || b.state === 5
        : b.state === 1 || b.state === 2;
      if (!counted || b.start > night) return false;
      let end = departure(b);
      if (end <= b.start) end = addDays(b.start, 1);
      if (b.state === 1 && end <= today) end = tomorrow; // still in house
      return night < end;
    }).length;
  }

  // This month so far, and the same days of last month.
  const [y, m, d] = today.split("-").map(Number);
  const monthStart = today.slice(0, 8) + "01";
  const daysInMonth = new Date(y, m, 0).getDate();
  const lastStart = iso(new Date(y, m - 2, 1));
  const lastDays = new Date(y, m - 1, 0).getDate();
  const lastSameDay = addDays(lastStart, Math.min(d, lastDays) - 1);

  const roomNights = (from: string, days: number) => {
    let sum = 0;
    for (let i = 0; i < days; i++) sum += taken(addDays(from, i));
    return sum;
  };
  const nightsNow = roomNights(monthStart, d - 1); // nights before tonight
  const nightsBefore = roomNights(lastStart, Math.min(d, lastDays) - 1);

  // Revenue as on the Reports page: stays checked out in the period.
  const stays = (from: string, to: string) =>
    db.bookings.filter(
      (b) => b.state === 5 && departure(b) >= from && departure(b) <= to,
    );
  const revenueOf = (list: Booking[]) =>
    list.reduce((sum, b) => sum + nights(b) * Math.round(price(b) * 100), 0);
  const monthStays = stays(monthStart, today);
  const revenueNow = revenueOf(monthStays);
  const revenueBefore = revenueOf(stays(lastStart, lastSameDay));

  const info = db.rooms.map((room) => ({
    room,
    status: roomInfo(db, room).status,
  }));
  const occupied = info.filter((r) => r.status === 1).length;
  const occupancy = total ? Math.round((100 * occupied) / total) : 0;
  const arrivals = db.bookings.filter(
    (b) => b.state === 2 && b.start === today,
  ).length;
  const departures = db.bookings.filter(
    (b) => b.state === 1 && b.end <= today,
  ).length;

  function Trend({ now, before }: { now: number; before: number }) {
    if (!before)
      return (
        <span className="trend muted">
          {t("គ្មានទិន្នន័យខែមុន", "No figures for last month")}
        </span>
      );
    const change = Math.round((100 * (now - before)) / before);
    const Icon = change < 0 ? ArrowDownRight : ArrowUpRight;
    return (
      <span className={"trend " + (change < 0 ? "down" : "up")}>
        <Icon aria-hidden="true" />
        {Math.abs(change)}%
        <small>{t(" ធៀបនឹងថ្ងៃដូចគ្នាខែមុន", " vs same days last month")}</small>
      </span>
    );
  }

  const kpis = [
    {
      icon: BedDouble,
      label: t("អត្រាស្នាក់នៅថ្ងៃនេះ", "Occupancy today"),
      value: occupancy + "%",
      sub: t(
        `${occupied} ក្នុងចំណោម ${total} បន្ទប់`,
        `${occupied} of ${total} rooms occupied`,
      ),
      meter: occupancy,
    },
    {
      icon: DoorOpen,
      label: t("ភ្ញៀវមកដល់ថ្ងៃនេះ", "Arrivals today"),
      value: String(arrivals),
      sub: t(`ចេញថ្ងៃនេះ ${departures}`, `Departures due: ${departures}`),
    },
    {
      icon: Moon,
      label: t("ចំនួនយប់ខែនេះ", "Room nights this month"),
      value: String(nightsNow),
      trend: <Trend now={nightsNow} before={nightsBefore} />,
    },
    {
      icon: Wallet,
      label:
        t("ចំណូលបន្ទប់ខែនេះ", "Room revenue this month") +
        (bothPrices ? " · " + mode : ""),
      value: usd(revenueNow),
      trend: <Trend now={revenueNow} before={revenueBefore} />,
    },
  ];

  // Nightly occupancy for every night of this month.
  const month = Array.from({ length: daysInMonth }, (_, i) => {
    const night = addDays(monthStart, i);
    return { night, n: Math.min(total, taken(night)), ahead: night >= today };
  });
  const top = Math.max(1, total);
  const shown = tip === null ? null : month[tip];

  const recent = [...db.bookings].sort((a, b) => b.id - a.id).slice(0, 6);

  const byStatus = STATUS_ORDER.map((s) => ({
    s,
    n: info.filter((r) => r.status === s).length,
  }));

  const types = [...new Set(db.rooms.map((r) => r.type))]
    .map((type) => {
      const rooms = info.filter((r) => r.room.type === type);
      return {
        type,
        total: rooms.length,
        taken: rooms.filter((r) => r.status === 1).length,
      };
    })
    .sort((a, b) => b.total - a.total || a.type.localeCompare(b.type));

  const revenueByType = [
    ...monthStays.reduce((map, b) => {
      const type = findRoom(db, b.room)?.type ?? "—";
      return map.set(type, (map.get(type) ?? 0) + revenueOf([b]));
    }, new Map<string, number>()),
  ].sort((a, b) => b[1] - a[1]);
  const topRevenue = Math.max(1, ...revenueByType.map(([, v]) => v));

  // Money taken this month, from the payments recorded on invoices.
  const [paid, setPaid] = useState<Paid[] | null>(null);
  useEffect(() => {
    let current = true;
    api<{ totals: Paid[] }>(
      "GET",
      `/api/payments?from=${monthStart}&to=${today}${second ? "&view=second" : ""}`,
    )
      .then((r) => current && setPaid(r.totals))
      .catch(() => current && setPaid([]));
    return () => {
      current = false;
    };
  }, [stamp, monthStart, today, second]);
  const group = (method: string) =>
    method === "cash" ? "cash" : method === "card" ? "card" : "khqr";
  const payRows = [
    { key: "cash", label: methodNames.cash },
    { key: "khqr", label: "KHQR / " + t("ធនាគារ", "Bank") },
    { key: "card", label: methodNames.card },
  ]
    .map((row) => {
      const mine = (paid ?? []).filter((p) => group(p.method) === row.key);
      return {
        ...row,
        today: mine
          .filter((p) => p.day === today)
          .reduce((sum, p) => sum + p.cents, 0),
        month: mine.reduce((sum, p) => sum + p.cents, 0),
      };
    })
    // Card only appears once a card payment has been taken this month.
    .filter((row) => row.key !== "card" || row.month);

  return (
    <>
      <div className="pageHead">
        <div>
          <h1>{t("ផ្ទាំងគ្រប់គ្រង", "Dashboard")}</h1>
          <p className="muted">{date(today, true)}</p>
        </div>
      </div>

      <div className="dash">
        <div
          className="kpis"
          style={{ "--n": kpis.length } as React.CSSProperties}
        >
          {kpis.map(({ icon: Icon, label, value, sub, meter, trend }) => (
            <div className="card kpi" key={label}>
              <div className="kpiHead">
                <i aria-hidden="true">
                  <Icon />
                </i>
                <span>{label}</span>
              </div>
              <strong>{value}</strong>
              {meter !== undefined && (
                <span className="meter" aria-hidden="true">
                  <i style={{ width: meter + "%" }} />
                </span>
              )}
              {sub && <span className="muted kpiSub">{sub}</span>}
              {trend}
            </div>
          ))}
        </div>

        <section className="card nightly">
          <div className="cardHead">
            <h2>{t("បន្ទប់មានភ្ញៀវក្នុងខែនេះ", "Rooms taken each night")}</h2>
            <div className="legend" aria-hidden="true">
              <span>
                <i className="key stayed" />
                {t("បានស្នាក់", "Stayed")}
              </span>
              <span>
                <i className="key ahead" />
                {t("កក់ទុក", "Booked ahead")}
              </span>
            </div>
          </div>
          <div className="chart" onPointerLeave={() => setTip(null)}>
            <div className="yAxis" aria-hidden="true">
              <span>{top}</span>
              <span>{Math.round(top / 2)}</span>
              <span>0</span>
            </div>
            <div className="plot" aria-hidden="true">
              {month.map(({ night, n, ahead }, i) => (
                <div
                  key={night}
                  className={
                    "col" +
                    (ahead ? " ahead" : "") +
                    (night === today ? " today" : "") +
                    (tip === i ? " on" : "")
                  }
                  onPointerEnter={() => setTip(i)}
                  onClick={() => setTip(i)}
                >
                  <i style={{ height: (100 * n) / top + "%" }} />
                  <span className="xLabel">
                    {night === today
                      ? t("ថ្ងៃនេះ", "Today")
                      : [1, 8, 15, 22, 29].includes(i + 1) &&
                          Math.abs(i + 1 - d) > 2 // keep clear of "Today"
                        ? i + 1
                        : ""}
                  </span>
                </div>
              ))}
              {shown && (
                <div
                  className="tip"
                  style={{
                    left: (100 * ((tip ?? 0) + 0.5)) / month.length + "%",
                  }}
                >
                  <b>{date(shown.night)}</b>
                  {t(
                    `${shown.n} បន្ទប់ · ${Math.round((100 * shown.n) / top)}%`,
                    `${shown.n} rooms · ${Math.round((100 * shown.n) / top)}%`,
                  )}
                </div>
              )}
            </div>
          </div>
          <table className="srOnly">
            <caption>
              {t("បន្ទប់មានភ្ញៀវក្នុងមួយយប់", "Rooms taken each night")}
            </caption>
            <thead>
              <tr>
                <th>{t("យប់", "Night")}</th>
                <th>{t("បន្ទប់", "Rooms")}</th>
              </tr>
            </thead>
            <tbody>
              {month.map(({ night, n, ahead }) => (
                <tr key={night}>
                  <td>
                    {date(night)}
                    {ahead ? " (" + t("កក់ទុក", "booked ahead") + ")" : ""}
                  </td>
                  <td>{n}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="card recent">
          <div className="cardHead">
            <h2>{t("ការកក់ថ្មីៗ", "Recent bookings")}</h2>
            <button className="link" onClick={() => go("bookings")}>
              {t("មើលទាំងអស់", "View all")}
              <ChevronRight />
            </button>
          </div>
          {recent.length ? (
            <ul>
              {recent.map((b) => {
                const room = findRoom(db, b.room);
                return (
                  <li key={b.id}>
                    <button
                      onClick={() => open({ kind: "detail", booking: b })}
                    >
                      <i className={"avatar s" + b.state} aria-hidden="true">
                        {initials(b.name)}
                      </i>
                      <span className="who">
                        <b>{b.name}</b>
                        <small className="muted">
                          {t("បន្ទប់ ", "Room ")}
                          {room?.num ?? b.num}
                          {room && " · " + room.type}
                        </small>
                      </span>
                      <span className="when">
                        <small className="muted">{date(b.start)}</small>
                        <Badge state={b.state} />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="muted empty">
              {t("មិនទាន់មានការកក់", "No bookings yet")}
            </p>
          )}
        </section>

        <section className="card cashIn">
          <div className="cardHead">
            <h2>{t("ប្រាក់ដែលបានទទួល", "Payments received")}</h2>
            <small className="muted">
              {t("តាមវិធីបង់ប្រាក់", "by payment method")}
            </small>
          </div>
          <table className="payTable">
            <thead>
              <tr>
                <td />
                <th scope="col">{t("ថ្ងៃនេះ", "Today")}</th>
                <th scope="col">{t("ខែនេះ", "This month")}</th>
              </tr>
            </thead>
            <tbody>
              {payRows.map(({ key, label, today: a, month: b }) => (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  <td>{paid ? usd(a) : "…"}</td>
                  <td>{paid ? usd(b) : "…"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{t("សរុប", "Total")}</th>
                <td>{paid ? usd(sumOf(payRows, "today")) : "…"}</td>
                <td>{paid ? usd(sumOf(payRows, "month")) : "…"}</td>
              </tr>
              {khr > 0 && (
                <tr className="rielRow">
                  <th scope="row">{t("ជារៀល", "In riel")}</th>
                  <td>{paid ? riel(sumOf(payRows, "today"), khr) : "…"}</td>
                  <td>{paid ? riel(sumOf(payRows, "month"), khr) : "…"}</td>
                </tr>
              )}
            </tfoot>
          </table>
          <p className="muted payNote">
            {t(
              "ប្រាក់ដែលបានកត់ត្រាលើវិក្កយបត្រ តាមថ្ងៃដែលទទួល។",
              "Payments recorded on invoices, by the day they were taken.",
            )}
            {khr > 0 && " $1 = ៛" + khr.toLocaleString("en-US")}
          </p>
        </section>

        <section className="card revenueType">
          <div className="cardHead">
            <h2>
              {t("ចំណូលតាមប្រភេទបន្ទប់", "Revenue by room type")}
              {bothPrices && <small className="muted"> · {mode}</small>}
            </h2>
            <small className="muted">{t("ខែនេះ", "this month")}</small>
          </div>
          {revenueByType.length ? (
            <ul className="meters ranked">
              {revenueByType.map(([type, cents]) => (
                <li key={type}>
                  <span>{type}</span>
                  <b>{usd(cents)}</b>
                  <span className="meter" aria-hidden="true">
                    <i style={{ width: (100 * cents) / topRevenue + "%" }} />
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted empty">
              {t(
                "មិនទាន់មានភ្ញៀវចាកចេញក្នុងខែនេះ",
                "No checked-out stays this month yet",
              )}
            </p>
          )}
        </section>

        <section className="card">
          <div className="cardHead">
            <h2>{t("ស្ថានភាពបន្ទប់ឥឡូវ", "Room status now")}</h2>
            <small className="muted">
              {total} {t("បន្ទប់", "rooms")}
            </small>
          </div>
          <div className="segments" aria-hidden="true">
            {byStatus
              .filter(({ n }) => n)
              .map(({ s, n }) => (
                <i key={s} className={"s" + s} style={{ flexGrow: n }} />
              ))}
          </div>
          <ul className="statusList">
            {byStatus.map(({ s, n }) => (
              <li key={s} className={"s" + s}>
                <i aria-hidden="true" />
                <span>{labels[s]}</span>
                <b>{n}</b>
                <small className="muted">
                  {total ? Math.round((100 * n) / total) : 0}%
                </small>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <div className="cardHead">
            <h2>{t("បន្ទប់តាមប្រភេទ", "Rooms by type")}</h2>
            <small className="muted">
              {t("មានភ្ញៀវ / សរុប", "occupied / total")}
            </small>
          </div>
          <ul className="meters">
            {types.map(({ type, total: all, taken: n }) => (
              <li key={type}>
                <span>{type}</span>
                <b>
                  {n} / {all}
                </b>
                <span className="meter" aria-hidden="true">
                  <i style={{ width: (100 * n) / Math.max(1, all) + "%" }} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
