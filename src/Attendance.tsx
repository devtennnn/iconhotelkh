import { useEffect, useState } from "react";
import qrcode from "qrcode-generator";
import {
  ArrowLeftRight,
  MapPin,
  PenLine,
  Smartphone,
  Trash2,
} from "lucide-react";
import { useHotel } from "./context";
import { api } from "./api";
import { shifts, type Shift } from "./shifts";
import { download } from "./Reports";
import { useEmployees, type Employee } from "./Employees";
import {
  dayAt,
  summary,
  timeAt,
  type Change,
  type Clock,
  type Kind,
} from "./clock";

/* Staff attendance. Every account can show the QR code that employees scan;
   only Admin and Accountant see records, add missing ones and link phones,
   and only Admin changes the settings. */

export type Records = {
  month: string;
  since: string | null;
  clocks: Clock[];
  changes: Change[];
};
type Settings = {
  lat: number | null;
  lng: number | null;
  radius: number;
  grace: number;
  chat: string;
  bot: boolean;
};
type Tab = "code" | "day" | "month" | "phones" | "settings";
const today = () => dayAt(Date.now()); // the hotel's date, wherever this is

/* The days of a month so far on which an employee was employed, counted from
   the first day attendance was used. */
export function expectedDays(e: Employee, month: string, since: string | null) {
  const out: string[] = [];
  const from = [month + "-01", e.start, since ?? "9999"].sort().at(-1)!;
  for (let d = 1; d <= 31; d++) {
    const date = month + "-" + String(d).padStart(2, "0");
    if (new Date(date + "T12:00Z").getUTCDate() !== d) break;
    if (date >= from && date <= today() && (!e.end || date <= e.end))
      out.push(date);
  }
  return out;
}
export const datesWorked = (clocks: Clock[], employee: number) =>
  new Set(clocks.filter((c) => c.employee === employee).map((c) => c.date));

function Qr({ value, label }: { value: string; label: string }) {
  const qr = qrcode(0, "M");
  qr.addData(value);
  qr.make();
  const n = qr.getModuleCount();
  let path = "";
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++)
      if (qr.isDark(r, c)) path += `M${c + 4} ${r + 4}h1v1h-1z`;
  return (
    <svg
      className="qr"
      viewBox={`0 0 ${n + 8} ${n + 8}`}
      role="img"
      aria-label={label}
      shapeRendering="crispEdges"
    >
      <rect width="100%" height="100%" fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

function CodeScreen() {
  const { t } = useHotel();
  const [code, setCode] = useState("");
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    async function next() {
      let wait = 3000; // after a failure, try again soon
      try {
        const r = await api<{ code: string; expiresIn: number }>(
          "GET",
          "/api/attendance/code",
        );
        if (stopped) return;
        setCode(r.code);
        wait = r.expiresIn + 200;
      } catch {
        if (stopped) return;
        setCode(""); // never leave a code that no longer works
      }
      timer = setTimeout(next, wait);
    }
    next();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearInterval(clock);
    };
  }, []);
  return (
    <div className="codeScreen">
      <strong className="codeTime">{timeAt(now)}</strong>
      {code ? (
        <Qr
          value={`${location.origin}/scan#c=${code}`}
          label={t("QR វត្តមាន", "Attendance QR code")}
        />
      ) : (
        <div className="qr waiting">{t("កំពុងភ្ជាប់…", "Connecting…")}</div>
      )}
      <p>
        {t(
          "ស្កេនដោយកាមេរ៉ាទូរស័ព្ទ ពេលចូល និងពេលចេញ",
          "Scan with your phone camera when you arrive and when you leave",
        )}
      </p>
      <small className="muted">
        {t("QR ប្ដូររៀងរាល់ ៣០ វិនាទី", "The code changes every 30 seconds")}
      </small>
    </div>
  );
}

export function Attendance() {
  const { t, tabs, can } = useHotel();
  const [tab, setTab] = useState<Tab>(can("payroll") ? "day" : "code");
  const names: [Tab, string][] = [
    ["code", t("QR ស្កេន", "QR code")],
    ["day", t("ប្រចាំថ្ងៃ", "Day")],
    ["month", t("ប្រចាំខែ", "Month")],
    ["phones", t("ទូរស័ព្ទ", "Phones")],
  ];
  if (can("attendanceSetup")) names.push(["settings", t("ការកំណត់", "Setup")]);
  return (
    <>
      <div className="pageHead">
        <h1>{tabs.attendance}</h1>
        {can("payroll") && (
          <div className="views flex attendanceTabs">
            {names.map(([id, name]) => (
              <button
                key={id}
                aria-pressed={tab === id}
                className={tab === id ? "active" : ""}
                onClick={() => setTab(id)}
              >
                {name}
              </button>
            ))}
          </div>
        )}
      </div>
      {tab === "code" || !can("payroll") ? (
        <CodeScreen />
      ) : tab === "settings" ? (
        <Setup />
      ) : (
        <Records tab={tab} />
      )}
    </>
  );
}

function Records({ tab }: { tab: "day" | "month" | "phones" }) {
  const { report, stamp } = useHotel();
  const [employees, setEmployees] = useEmployees();
  const [date, setDate] = useState(today());
  const month = date.slice(0, 7);
  const [records, setRecords] = useState<Records | null>(null);
  // `stamp` changes with each background refresh, so new scans appear.
  useEffect(() => {
    let current = true;
    api<Records>("GET", "/api/attendance?month=" + month)
      .then((r) => current && setRecords(r))
      .catch((e) => current && report(e));
    return () => {
      current = false;
    };
  }, [month, stamp]);
  if (!employees) return <p className="empty muted">…</p>;
  if (tab === "phones")
    return <Phones employees={employees} setEmployees={setEmployees} />;
  if (!records || records.month !== month)
    return <p className="empty muted">…</p>;
  const props = { employees, records, date, setDate };
  return tab === "day" ? (
    <DayView {...props} setRecords={setRecords} />
  ) : (
    <MonthView {...props} />
  );
}

const hours = (minutes: number) =>
  `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;

function DayView({
  employees,
  records,
  date,
  setDate,
  setRecords,
}: {
  employees: Employee[];
  records: Records;
  date: string;
  setDate: (date: string) => void;
  setRecords: (r: Records) => void;
}) {
  const { t, report } = useHotel();
  const [adding, setAdding] = useState(false);
  const [changing, setChanging] = useState(0); // employee whose hours are open
  const kinds: Record<Kind, string> = {
    in: t("ចូល", "In"),
    out: t("ចេញ", "Out"),
  };
  const rows = employees
    .map((e) => ({
      e,
      change: records.changes.find(
        (c) => c.employee === e.id && c.date === date,
      ),
      s: summary(
        records.clocks.filter((c) => c.employee === e.id && c.date === date),
      ),
    }))
    .filter(
      ({ e, s, change }) =>
        s.list.length ||
        change ||
        (e.active &&
          (!e.start || e.start <= date) &&
          (!e.end || e.end >= date)),
    );
  async function remove(c: Clock, name: string) {
    if (
      !confirm(
        t(
          `លុប «${kinds[c.kind]} ${timeAt(c.at)}» របស់ ${name}?`,
          `Remove “${kinds[c.kind]} ${timeAt(c.at)}” for ${name}?`,
        ),
      )
    )
      return;
    try {
      setRecords(await api<Records>("DELETE", "/api/attendance/" + c.id));
    } catch (e) {
      report(e);
    }
  }
  return (
    <>
      <div className="tools">
        <label className="monthPick">
          {t("ថ្ងៃ", "Date")}
          <input
            type="date"
            value={date}
            onChange={(e) => e.target.value && setDate(e.target.value)}
          />
        </label>
        <button className="primary" onClick={() => setAdding(!adding)}>
          <PenLine />
          {t("កត់បន្ថែម", "Add by hand")}
        </button>
      </div>
      {adding && (
        <ManualForm
          employees={employees.filter((e) => e.active)}
          date={date}
          onSaved={(r) => {
            setRecords(r);
            setAdding(false);
          }}
        />
      )}
      <div className="table">
        {rows.length === 0 && (
          <p className="empty muted">
            {t(
              "មិនទាន់មានបុគ្គលិកទេ។ សូមបន្ថែមនៅទំព័របុគ្គលិក។",
              "No employees. Add them on the Employees page.",
            )}
          </p>
        )}
        {rows.map(({ e, s, change }) => (
          <section className="clockRow" key={e.id}>
            <div className="clockWho">
              <b>{e.name}</b>
              <small className="muted">
                {change
                  ? `${change.start}–${change.end || "…"}`
                  : e.workStart
                    ? `${e.workStart}–${e.workEnd || "…"}`
                    : t("មិនទាន់កំណត់ម៉ោង", "No fixed hours")}
              </small>
              {change && (
                <small className="clockChanged">
                  {t("ប្ដូរម៉ោងថ្ងៃនេះ", "Hours changed for this day")}
                  {change.note && " · " + change.note} ({change.by})
                </small>
              )}
              {!s.list.length && date > today() ? null : !s.list.length ? (
                <span className="clockTag none">
                  {t("គ្មានកំណត់ត្រា", "No record")}
                </span>
              ) : s.late ? (
                <span className="clockTag late">
                  {t(`យឺត ${s.late} នាទី`, `${s.late} min late`)}
                </span>
              ) : s.off ? (
                <span className="clockTag late">
                  {t("ក្រៅម៉ោងធម្មតា", "Outside usual hours")}
                </span>
              ) : s.first && s.first.late !== null ? (
                <span className="clockTag ok">{t("ទាន់ម៉ោង", "On time")}</span>
              ) : null}
              {s.minutes > 0 && (
                <small>
                  {t("សរុប ", "Total ")}
                  {hours(s.minutes)}
                </small>
              )}
              <button
                className="ghost changeHours"
                aria-expanded={changing === e.id}
                onClick={() => setChanging(changing === e.id ? 0 : e.id)}
              >
                <ArrowLeftRight />
                {t("ប្ដូរម៉ោង", "Change hours")}
              </button>
            </div>
            {changing === e.id && (
              <ChangeForm
                key={e.id + date}
                employee={e}
                date={date}
                change={change}
                onSaved={(r) => {
                  setRecords(r);
                  setChanging(0);
                }}
              />
            )}
            <ul className="clocks">
              {s.list.map((c) => (
                <li key={c.id}>
                  {c.photo && (
                    <a
                      href={`/api/attendance/${c.id}/photo`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <img
                        loading="lazy"
                        src={`/api/attendance/${c.id}/photo`}
                        alt={t("រូបកន្លែងធ្វើការ", "Workplace photo")}
                      />
                    </a>
                  )}
                  <span>
                    <b>
                      {kinds[c.kind]} {timeAt(c.at)}
                    </b>
                    <small className="muted">
                      {c.source === "manual"
                        ? t("កត់ដោយ ", "Added by ") +
                          c.by +
                          (c.note ? " · " + c.note : "")
                        : [c.device, c.ip].filter(Boolean).join(" · ")}
                    </small>
                    {c.lat !== null && (
                      <a
                        href={`https://www.google.com/maps?q=${c.lat},${c.lng}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <MapPin />
                        {c.distance !== null
                          ? t(
                              `${c.distance} ម៉ែត្រពីសណ្ឋាគារ`,
                              `${c.distance} m from the hotel`,
                            )
                          : t("មើលទីតាំង", "Location")}{" "}
                        (±{c.accuracy})
                      </a>
                    )}
                    {c.telegram === "failed" && (
                      <small className="scanError">
                        {t("ផ្ញើ Telegram មិនបាន", "Not sent to Telegram")}
                      </small>
                    )}
                  </span>
                  <button
                    className="ghost danger"
                    aria-label={t("លុប", "Remove")}
                    onClick={() => remove(c, e.name)}
                  >
                    <Trash2 />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

/* Other hours for one employee on the day shown: covering a shift, or a swap. */
function ChangeForm({
  employee,
  date,
  change,
  onSaved,
}: {
  employee: Employee;
  date: string;
  change?: Change;
  onSaved: (r: Records) => void;
}) {
  const { t, report, shiftNames, date: format } = useHotel();
  const [start, setStart] = useState(change?.start ?? employee.workStart);
  const [end, setEnd] = useState(change?.end ?? employee.workEnd);
  const [note, setNote] = useState(change?.note ?? "");
  const [busy, setBusy] = useState(false);
  async function save(from: string) {
    setBusy(true);
    try {
      onSaved(
        await api<Records>("PUT", "/api/attendance/shifts", {
          employee: employee.id,
          date,
          start: from,
          end,
          note,
        }),
      );
    } catch (e) {
      report(e);
      setBusy(false);
    }
  }
  const pad = (h: number) => String(h % 24).padStart(2, "0") + ":00";
  return (
    <form
      className="clockForm changeForm"
      onSubmit={(e) => {
        e.preventDefault();
        save(start);
      }}
    >
      <p className="wide">
        {t(
          `ម៉ោងធ្វើការសម្រាប់ ${format(date)} តែប៉ុណ្ណោះ។ វេនយប់ ចាប់ផ្ដើម 00:00 នៃថ្ងៃនេះ។`,
          `Hours for ${format(date)} only. The night shift starts at 00:00 on this date.`,
        )}
      </p>
      <div className="flex wide changeShifts">
        {shifts.map((s) => (
          <button
            type="button"
            key={s.id}
            className={
              start === pad(s.start) && end === pad(s.end) ? "primary" : "ghost"
            }
            onClick={() => {
              setStart(pad(s.start));
              setEnd(pad(s.end));
            }}
          >
            {shiftNames[s.id as Shift]}
          </button>
        ))}
      </div>
      <label>
        {t("ចូល", "Starts")}
        <input
          name="start"
          type="time"
          required
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
      </label>
      <label>
        {t("ចេញ", "Ends")}
        <input
          name="end"
          type="time"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
      </label>
      <label className="reason">
        {t("មូលហេតុ", "Reason")}
        <input
          name="note"
          maxLength={200}
          value={note}
          placeholder={t("ឧ. ជំនួស សុខា វេនយប់", "e.g. covering the night shift")}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <button className="primary" disabled={busy}>
        {t("រក្សាទុក", "Save")}
      </button>
      {change && (
        <button
          type="button"
          className="ghost"
          disabled={busy}
          onClick={() => save("")}
        >
          {t("ម៉ោងធម្មតាវិញ", "Usual hours")}
        </button>
      )}
    </form>
  );
}

function ManualForm({
  employees,
  date,
  onSaved,
}: {
  employees: Employee[];
  date: string;
  onSaved: (r: Records) => void;
}) {
  const { t, report } = useHotel();
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="clockForm"
      onSubmit={async (ev) => {
        ev.preventDefault();
        const d = Object.fromEntries(new FormData(ev.currentTarget));
        setBusy(true);
        try {
          onSaved(
            await api<Records>("POST", "/api/attendance", {
              ...d,
              employee: Number(d.employee),
            }),
          );
        } catch (e) {
          report(e);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        {t("បុគ្គលិក", "Employee")}
        <select name="employee" required defaultValue="">
          <option value="" disabled />
          {employees.map((e) => (
            <option key={e.id} value={e.id}>
              {e.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("ចូល/ចេញ", "In or out")}
        <select name="kind">
          <option value="in">{t("ចូល", "In")}</option>
          <option value="out">{t("ចេញ", "Out")}</option>
        </select>
      </label>
      <label>
        {t("ថ្ងៃ", "Date")}
        <input
          name="date"
          type="date"
          required
          defaultValue={date}
          max={today()}
        />
      </label>
      <label>
        {t("ម៉ោង", "Time")}
        <input name="time" type="time" required />
      </label>
      <label className="wide">
        {t("មូលហេតុ", "Reason")}
        <input
          name="note"
          maxLength={200}
          placeholder={t("ឧ. ភ្លេចទូរស័ព្ទ", "e.g. forgot phone")}
        />
      </label>
      <button className="primary" disabled={busy}>
        {t("រក្សាទុក", "Save")}
      </button>
    </form>
  );
}

function MonthView({
  employees,
  records,
  date,
  setDate,
}: {
  employees: Employee[];
  records: Records;
  date: string;
  setDate: (date: string) => void;
}) {
  const { t } = useHotel();
  const { month, since, clocks } = records;
  const rows = employees
    .map((e) => {
      const mine = clocks.filter((c) => c.employee === e.id);
      const worked = datesWorked(clocks, e.id);
      const days = [...worked].map((d) =>
        summary(mine.filter((c) => c.date === d)),
      );
      return {
        e,
        worked: worked.size,
        off: expectedDays(e, month, since).filter((d) => !worked.has(d)).length,
        late: days.filter((s) => s.late > 0).length,
        lateMinutes: days.reduce((n, s) => n + s.late, 0),
        minutes: days.reduce((n, s) => n + s.minutes, 0),
        open: days.filter((s) => !s.out || !s.first).length,
      };
    })
    .filter((r) => r.worked || (r.e.active && r.off));
  const head = [
    t("ឈ្មោះ", "Name"),
    t("ថ្ងៃធ្វើការ", "Days worked"),
    t("ថ្ងៃគ្មានកំណត់ត្រា", "Days with no record"),
    t("ចំនួនដងយឺត", "Times late"),
    t("នាទីយឺតសរុប", "Minutes late"),
    t("ម៉ោងសរុប", "Total hours"),
    t("ខ្វះចូល ឬចេញ", "Missing in or out"),
  ];
  const cells = (r: (typeof rows)[number]) => [
    r.e.name,
    r.worked,
    r.off,
    r.late,
    r.lateMinutes,
    hours(r.minutes),
    r.open,
  ];
  return (
    <>
      <div className="tools">
        <label className="monthPick">
          {t("ខែ", "Month")}
          <input
            type="month"
            value={month}
            max={today().slice(0, 7)}
            onChange={(e) => {
              const m = e.target.value;
              if (m) setDate(m === today().slice(0, 7) ? today() : m + "-01");
            }}
          />
        </label>
        <button
          className="ghost"
          onClick={() =>
            download([head, ...rows.map(cells)], `ICON-attendance-${month}.csv`)
          }
        >
          CSV ↓
        </button>
      </div>
      <div className="sheetScroll">
        <table className="payrollSheet attendanceSheet">
          <thead>
            <tr>
              {head.map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.e.id}>
                {cells(r).map((v, i) => (
                  <td key={i} className={i ? "num" : "name"}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="empty muted">
            {t("មិនមានកំណត់ត្រាសម្រាប់ខែនេះទេ", "No records for this month.")}
          </p>
        )}
      </div>
    </>
  );
}

function Phones({
  employees,
  setEmployees,
}: {
  employees: Employee[];
  setEmployees: (list: Employee[]) => void;
}) {
  const { t, report } = useHotel();
  const [link, setLink] = useState<{ e: Employee; token: string } | null>(null);
  // While a linking code is shown, notice when the phone has used it.
  useEffect(() => {
    if (!link) return;
    const timer = setInterval(async () => {
      try {
        const r = await api<{ employees: Employee[]; linking: number[] }>(
          "GET",
          "/api/employees",
        );
        setEmployees(r.employees);
        if (!r.linking.includes(link.e.id)) setLink(null);
      } catch {
        /* try again on the next tick */
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [link]);
  async function start(e: Employee) {
    try {
      const r = await api<{ token: string }>(
        "POST",
        "/api/attendance/phones/" + e.id,
      );
      setLink({ e, token: r.token });
      scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      report(err);
    }
  }
  async function unlink(e: Employee) {
    if (!confirm(t(`ផ្ដាច់ទូរស័ព្ទរបស់ ${e.name}?`, `Unlink ${e.name}'s phone?`)))
      return;
    try {
      const r = await api<{ employees: Employee[] }>(
        "DELETE",
        "/api/attendance/phones/" + e.id,
      );
      setEmployees(r.employees);
    } catch (err) {
      report(err);
    }
  }
  return (
    <>
      {link && (
        <div className="codeScreen linking">
          <h2>{link.e.name}</h2>
          <Qr
            value={`${location.origin}/scan#r=${link.token}`}
            label={t("QR ចុះឈ្មោះទូរស័ព្ទ", "Phone linking code")}
          />
          <p>
            {t(
              `ឱ្យ ${link.e.name} ស្កេន QR នេះ ដោយកាមេរ៉ាទូរស័ព្ទផ្ទាល់ខ្លួន។ ប្រើបានម្ដង ក្នុងរយៈពេល ១៥ នាទី។`,
              `Ask ${link.e.name} to scan this with their own phone camera. It works once, within 15 minutes.`,
            )}
          </p>
          <button className="ghost" onClick={() => setLink(null)}>
            {t("បិទ", "Close")}
          </button>
        </div>
      )}
      <div className="table">
        {employees
          .filter((e) => e.active)
          .map((e) => (
            <div className="phoneRow" key={e.id}>
              <span>
                <b>{e.name}</b>
                <small className="muted">
                  {e.device || t("មិនទាន់ចុះឈ្មោះ", "No phone linked")}
                </small>
              </span>
              <button className="ghost" onClick={() => start(e)}>
                <Smartphone />
                {e.device
                  ? t("ប្ដូរទូរស័ព្ទ", "Change phone")
                  : t("ចុះឈ្មោះទូរស័ព្ទ", "Link phone")}
              </button>
              {e.device && (
                <button
                  className="ghost danger"
                  aria-label={t("ផ្ដាច់ ", "Unlink ") + e.name}
                  onClick={() => unlink(e)}
                >
                  <Trash2 />
                </button>
              )}
            </div>
          ))}
      </div>
    </>
  );
}

function Setup() {
  const { t, report } = useHotel();
  const [form, setForm] = useState<Record<
    "place" | "radius" | "grace" | "chat",
    string
  > | null>(null);
  const [bot, setBot] = useState(false);
  const [note, setNote] = useState("");
  const [chats, setChats] = useState<{ id: string; title: string }[]>([]);
  function show(s: Settings) {
    setBot(s.bot);
    setForm({
      place: s.lat === null ? "" : `${s.lat}, ${s.lng}`,
      radius: String(s.radius),
      grace: String(s.grace),
      chat: s.chat,
    });
  }
  useEffect(() => {
    api<Settings>("GET", "/api/attendance/settings").then(show, report);
  }, []);
  if (!form) return <p className="empty muted">…</p>;
  const field = (name: keyof typeof form) => ({
    name,
    value: form[name],
    onChange: (e: { target: { value: string } }) => {
      setNote("");
      setForm({ ...form, [name]: e.target.value });
    },
  });
  async function save() {
    const place = form!.place.trim()
      ? form!.place.split(",").map((v) => (v.trim() ? Number(v) : NaN))
      : [null, null];
    if (place.length !== 2 || place.some((v) => Number.isNaN(v))) {
      alert(
        t(
          "ទីតាំងត្រូវសរសេរដូច 11.5564, 104.9282",
          "Write the location like 11.5564, 104.9282",
        ),
      );
      return false;
    }
    try {
      show(
        await api<Settings>("PUT", "/api/attendance/settings", {
          lat: place[0],
          lng: place[1],
          radius: Number(form!.radius),
          grace: Number(form!.grace),
          chat: form!.chat.trim(),
        }),
      );
      setNote(t("បានរក្សាទុក", "Saved"));
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  }
  async function find() {
    try {
      const r = await api<{ chats: typeof chats }>(
        "POST",
        "/api/attendance/telegram",
        { action: "find" },
      );
      setChats(r.chats);
      setNote(
        r.chats.length
          ? ""
          : t(
              "រកក្រុមមិនឃើញ។ សូមដក bot ចេញពីក្រុម រួចបន្ថែមវាម្ដងទៀត ហើយចុចរកឡើងវិញ។",
              "No group found. Remove the bot from the group, add it again, then search again.",
            ),
      );
    } catch (e) {
      report(e);
    }
  }
  async function test() {
    if (!(await save())) return;
    try {
      await api("POST", "/api/attendance/telegram", { action: "test" });
      setNote(t("បានផ្ញើសារសាកល្បង", "Test message sent"));
    } catch (e) {
      report(e);
    }
  }
  return (
    <form
      className="setupForm"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h2>{t("ទីតាំង និងម៉ោង", "Location and time")}</h2>
      <label>
        {t("ទីតាំងសណ្ឋាគារ", "Hotel location")}
        <input {...field("place")} placeholder="11.5564, 104.9282" />
      </label>
      <button
        type="button"
        className="ghost"
        onClick={() =>
          navigator.geolocation.getCurrentPosition(
            ({ coords }) => {
              setForm({
                ...form,
                place: `${coords.latitude.toFixed(6)}, ${coords.longitude.toFixed(6)}`,
              });
              setNote(
                t(
                  `ភាពត្រឹមត្រូវ ±${Math.round(coords.accuracy)} ម៉ែត្រ។ សូមចុចរក្សាទុក។`,
                  `Accurate to ±${Math.round(coords.accuracy)} m. Now press Save.`,
                ),
              );
            },
            () => alert(t("រកទីតាំងមិនឃើញ", "Location not available")),
            { enableHighAccuracy: true, timeout: 25_000 },
          )
        }
      >
        <MapPin />
        {t(
          "ប្រើទីតាំងបច្ចុប្បន្ន (ចុចដោយទូរស័ព្ទ នៅសណ្ឋាគារ)",
          "Use my current location (on a phone, at the hotel)",
        )}
      </button>
      {!form.place && (
        <small className="scanError">
          {t(
            "មិនទាន់កំណត់ទីតាំង៖ បុគ្គលិកអាចស្កេនពីគ្រប់កន្លែង។",
            "Not set yet: scans are accepted from anywhere.",
          )}
        </small>
      )}
      <div className="flex">
        <label>
          {t("ចម្ងាយអនុញ្ញាត (ម៉ែត្រ)", "Allowed distance (m)")}
          <input
            {...field("radius")}
            type="number"
            min={20}
            max={5000}
            required
          />
        </label>
        <label>
          {t("រាប់ថាយឺត ចាប់ពី (នាទី)", "Late from (minutes)")}
          <input {...field("grace")} type="number" min={1} max={240} required />
        </label>
      </div>
      <h2>Telegram</h2>
      {bot ? (
        <>
          <label>
            {t("លេខក្រុម (Chat ID)", "Group (chat ID)")}
            <input {...field("chat")} placeholder="-100…" />
          </label>
          <div className="flex setupButtons">
            <button type="button" className="ghost" onClick={find}>
              {t("រកក្រុម", "Find group")}
            </button>
            <button
              type="button"
              className="ghost"
              disabled={!form.chat}
              onClick={test}
            >
              {t("រក្សាទុក និងសាកផ្ញើ", "Save and send a test")}
            </button>
          </div>
          {chats.map((c) => (
            <button
              type="button"
              className="ghost"
              key={c.id}
              onClick={() => {
                setForm({ ...form, chat: c.id });
                setChats([]);
              }}
            >
              {c.title} ({c.id})
            </button>
          ))}
        </>
      ) : (
        <p className="muted">
          {t(
            "មិនទាន់ភ្ជាប់ bot។ សូមដាក់ token ក្នុង Cloudflare ជា Secret ឈ្មោះ TELEGRAM_BOT_TOKEN។",
            "No bot yet. Add its token in Cloudflare as a secret named TELEGRAM_BOT_TOKEN.",
          )}
        </p>
      )}
      <div className="flex setupButtons">
        <button className="primary">{t("រក្សាទុក", "Save")}</button>
        <span role="status">{note}</span>
      </div>
    </form>
  );
}
