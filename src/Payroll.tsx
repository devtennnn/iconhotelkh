import { useEffect, useState } from "react";
import { CalendarCheck, FileText, Printer } from "lucide-react";
import { useHotel } from "./context";
import { api, useAutosave } from "./api";
import { day } from "./model";
import { download } from "./Reports";
import { datesWorked, expectedDays, type Records } from "./Attendance";
import {
  fromCents,
  money,
  toCents,
  useEmployees,
  useTeamNames,
  type Employee,
} from "./Employees";

/* The monthly salary sheet, laid out like the hotel's paper form. For each
   employee: days off, days worked, national-holiday days and the extra pay
   for them, the salary, the advance already paid, what remains, the loan
   repaid and the amount to pay. Paid = salary + holiday pay - advance - loan. */
type Line = {
  employee: number;
  restDays: number;
  workDays: number;
  holidayDays: number;
  holidayPay: number; // cents
  salary: number; // cents
  advance: number; // cents
  loan: number; // cents
};
type Sheet = { month: string; rows: Line[] };
// What is typed in each field, kept as text until it is valid.
type Draft = Record<number, Record<Exclude<keyof Line, "employee">, string>>;
const DAY_FIELDS = ["restDays", "workDays", "holidayDays"] as const;
const MONEY_FIELDS = ["holidayPay", "salary", "advance", "loan"] as const;

function toDays(text: string): number | null {
  const s = text.trim();
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 366 ? n : null;
}
const lastDay = (month: string) => {
  const [y, m] = month.split("-").map(Number);
  return month + "-" + String(new Date(y, m, 0).getDate()).padStart(2, "0");
};
/* Who belongs on a month's sheet: anyone already on it, and anyone working
   at some point in that month. */
function onSheet(e: Employee, month: string, saved: Set<number>) {
  if (saved.has(e.id)) return true;
  if (e.start && e.start > lastDay(month)) return false;
  if (e.end) return e.end >= month + "-01";
  return e.active;
}

export function Payroll() {
  const { t, tabs, report, date } = useHotel();
  const teams = useTeamNames();
  const [month, setMonth] = useState(day().slice(0, 7));
  const [employees] = useEmployees();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<"" | "saving" | "saved" | "error">("");

  useEffect(() => {
    let current = true;
    setSheet(null);
    api<Sheet>("GET", "/api/payroll?month=" + month)
      .then((r) => current && setSheet(r))
      .catch((e) => current && report(e));
    return () => {
      current = false;
    };
  }, [month]);

  const saved = new Set(sheet?.rows.map((r) => r.employee) ?? []);
  const people = (employees ?? []).filter((e) => onSheet(e, month, saved));
  // Start each month from what was saved, or the employee's salary.
  useEffect(() => {
    if (!sheet || !employees) return;
    const next: Draft = {};
    for (const e of people) {
      const r = sheet.rows.find((x) => x.employee === e.id);
      next[e.id] = {
        restDays: r?.restDays ? String(r.restDays) : "",
        workDays: r?.workDays ? String(r.workDays) : "",
        holidayDays: r?.holidayDays ? String(r.holidayDays) : "",
        holidayPay: fromCents(r?.holidayPay ?? 0),
        salary: fromCents(r ? r.salary : e.salary),
        advance: fromCents(r?.advance ?? 0),
        loan: fromCents(r?.loan ?? 0),
      };
    }
    setDraft(next);
    setDirty(false);
    setStatus("");
  }, [sheet, employees]);

  // The numbers for one person, or null while something typed is not valid.
  function line(id: number): Line | null {
    const d = draft[id];
    if (!d) return null;
    const out: Record<string, number> = { employee: id };
    for (const k of DAY_FIELDS) {
      const v = toDays(d[k]);
      if (v === null) return null;
      out[k] = v;
    }
    for (const k of MONEY_FIELDS) {
      const v = toCents(d[k]);
      if (v === null) return null;
      out[k] = v;
    }
    return out as Line;
  }
  const remaining = (l: Line) => l.salary + l.holidayPay - l.advance;
  const paid = (l: Line) => remaining(l) - l.loan;

  useAutosave(draft, dirty, async (value) => {
    const rows: Line[] = [];
    for (const id of Object.keys(value).map(Number)) {
      const l = line(id);
      if (!l) {
        setStatus("error");
        return;
      }
      rows.push(l);
    }
    setStatus("saving");
    try {
      await api<Sheet>("PUT", "/api/payroll", { month, rows });
      setStatus("saved");
    } catch (e) {
      setStatus("error");
      report(e);
    }
  });

  function change(id: number, field: keyof Draft[number], value: string) {
    setDraft((d) => ({ ...d, [id]: { ...d[id], [field]: value } }));
    setDirty(true);
  }

  const lines = people.map((e) => ({ e, l: line(e.id) }));
  const sum = (f: (l: Line) => number) =>
    lines.reduce((s, x) => s + (x.l ? f(x.l) : 0), 0);
  const totals = {
    holidayPay: sum((l) => l.holidayPay),
    salary: sum((l) => l.salary),
    advance: sum((l) => l.advance),
    remaining: sum(remaining),
    loan: sum((l) => l.loan),
    paid: sum(paid),
  };
  // "1 December 2026" without the day: the month in the current language.
  const monthName = date(month + "-01").replace(/^\d+\s*/, "");

  const head = [
    "No",
    t("ឈ្មោះ", "Name"),
    "ABA ID",
    t("ថ្ងៃចូលធ្វើការ", "Start date"),
    t("ថ្ងៃឈប់ធ្វើការ", "Leaving date"),
    t("ថ្ងៃឈប់សម្រាក", "Days off"),
    t("ថ្ងៃសម្រាប់", "Days worked"),
    t("ថ្ងៃធ្វើបុណ្យជាតិ", "Holiday days worked"),
    t("ប្រាក់បូកថ្ងៃបុណ្យជាតិ", "Holiday pay"),
    t("ចំនួនប្រាក់ខែ", "Salary"),
    t("បើកប្រាក់ខែមុន", "Advance paid"),
    t("នៅសល់", "Remaining"),
    t("សងលុយខ្ចី", "Loan repaid"),
    t("ទូទាត់សរុប", "Total to pay"),
  ];
  function exportCsv() {
    const rows: (string | number)[][] = [head];
    let n = 0;
    for (const { e, l } of lines) {
      if (!l) continue;
      rows.push([
        ++n,
        e.name,
        e.aba,
        e.start,
        e.end,
        l.restDays,
        l.workDays,
        l.holidayDays,
        l.holidayPay / 100,
        l.salary / 100,
        l.advance / 100,
        remaining(l) / 100,
        l.loan / 100,
        paid(l) / 100,
      ]);
    }
    rows.push([
      "",
      "TOTAL",
      "",
      "",
      "",
      "",
      "",
      "",
      totals.holidayPay / 100,
      totals.salary / 100,
      totals.advance / 100,
      totals.remaining / 100,
      totals.loan / 100,
      totals.paid / 100,
    ]);
    download(rows, `ICON-payroll-${month}.csv`);
  }

  let n = 0;
  const groups = (["staff", "cleaner"] as const).map((team) => ({
    team,
    items: lines.filter((x) => x.e.team === team),
  }));
  const cell = (
    id: number,
    field: keyof Draft[number],
    label: string,
    money = false,
  ) => (
    <input
      aria-label={label}
      inputMode="decimal"
      className={money ? "money" : "days"}
      value={draft[id]?.[field] ?? ""}
      onChange={(ev) => change(id, field, ev.target.value)}
    />
  );
  const loading = !sheet || !employees;
  /* Days worked and days off from attendance; they can still be edited. */
  async function fillDays() {
    try {
      const r = await api<Records>("GET", "/api/attendance?month=" + month);
      const next = { ...draft };
      let found = 0;
      for (const e of people) {
        const worked = datesWorked(r.clocks, e.id);
        if (!worked.size || !next[e.id]) continue;
        found++;
        const off = expectedDays(e, month, r.since).filter(
          (d) => !worked.has(d),
        ).length;
        next[e.id] = {
          ...next[e.id],
          workDays: String(worked.size),
          restDays: String(off),
        };
      }
      if (!found)
        return alert(
          t(
            "មិនមានកំណត់ត្រាវត្តមានសម្រាប់ខែនេះទេ",
            "There is no attendance for this month.",
          ),
        );
      if (
        !confirm(
          t(
            `ជំនួស “ថ្ងៃសម្រាប់” និង “ថ្ងៃឈប់សម្រាក” របស់បុគ្គលិក ${found} នាក់?`,
            `Replace “Days worked” and “Days off” for ${found} employees?`,
          ),
        )
      )
        return;
      setDraft(next);
      setDirty(true);
    } catch (e) {
      report(e);
    }
  }
  /* A blank form keeps the names, ABA numbers and dates but leaves every
     amount empty, to fill in by hand. */
  function printBlank() {
    const root = document.querySelector(".payroll")!;
    root.classList.add("blank");
    addEventListener("afterprint", () => root.classList.remove("blank"), {
      once: true,
    });
    print();
  }
  return (
    <div className="payroll">
      <div className="pageHead noPrint">
        <div>
          <h1>{tabs.payroll}</h1>
          <p className="muted">
            {t(
              "ទូទាត់សរុប = ប្រាក់ខែ + ប្រាក់បូកថ្ងៃបុណ្យជាតិ − បើកប្រាក់ខែមុន − សងលុយខ្ចី។ រក្សាទុកដោយស្វ័យប្រវត្តិ។",
              "Total to pay = salary + holiday pay − advance − loan repaid. Saved automatically.",
            )}
          </p>
        </div>
        <div className="flex payrollActions">
          <button className="ghost" onClick={exportCsv} disabled={loading}>
            CSV ↓
          </button>
          <button className="ghost" onClick={printBlank} disabled={loading}>
            <FileText />
            {t("បោះពុម្ពទម្រង់ទទេ", "Print blank form")}
          </button>
          <button
            className="primary"
            onClick={() => print()}
            disabled={loading}
          >
            <Printer />
            {t("បោះពុម្ព", "Print")}
          </button>
        </div>
      </div>
      <div className="tools noPrint">
        <label className="monthPick">
          {t("ខែ", "Month")}
          <input
            type="month"
            value={month}
            required
            onChange={(e) => e.target.value && setMonth(e.target.value)}
          />
        </label>
        <button className="ghost" onClick={fillDays} disabled={loading}>
          <CalendarCheck />
          {t("យកថ្ងៃពីវត្តមាន", "Fill days from attendance")}
        </button>
        <span className={"saveState " + status} role="status">
          {status === "saving" && t("កំពុងរក្សាទុក…", "Saving…")}
          {status === "saved" && t("បានរក្សាទុក", "Saved")}
          {status === "error" &&
            t(
              "មិនទាន់រក្សាទុក៖ សូមពិនិត្យលេខដែលបានវាយ",
              "Not saved: check the numbers typed",
            )}
        </span>
      </div>
      <div className="payrollTitle">
        <img src="images/logo.png" alt="" />
        <div>
          <h2>ICON HOTEL</h2>
          <p>
            {t("តារាងបើកប្រាក់ខែ", "Payroll")} · {monthName}
          </p>
        </div>
      </div>
      {loading ? (
        <p className="empty muted">…</p>
      ) : people.length === 0 ? (
        <p className="empty muted">
          {t(
            "មិនមានបុគ្គលិកសម្រាប់ខែនេះទេ។ សូមបន្ថែមនៅទំព័របុគ្គលិក។",
            "No employees for this month. Add them on the Employees page.",
          )}
        </p>
      ) : (
        <div className="sheetScroll">
          <table className="payrollSheet">
            <thead>
              <tr>
                {head.map((h, i) => (
                  <th key={i}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map(
                ({ team, items }) =>
                  items.length > 0 && [
                    team === "cleaner" && groups[0].items.length > 0 && (
                      <tr key={team} className="teamHead">
                        <td />
                        <td colSpan={13}>{teams.cleaner.toUpperCase()}</td>
                      </tr>
                    ),
                    ...items.map(({ e, l }) => (
                      <tr key={e.id} className={l ? "" : "invalid"}>
                        <td className="no">{++n}</td>
                        <td className="name">{e.name}</td>
                        <td className="mono">{e.aba}</td>
                        <td className="date">{e.start ? date(e.start) : ""}</td>
                        <td className="date">{e.end ? date(e.end) : ""}</td>
                        <td>{cell(e.id, "restDays", head[5])}</td>
                        <td>{cell(e.id, "workDays", head[6])}</td>
                        <td>{cell(e.id, "holidayDays", head[7])}</td>
                        <td>{cell(e.id, "holidayPay", head[8], true)}</td>
                        <td>{cell(e.id, "salary", head[9], true)}</td>
                        <td>{cell(e.id, "advance", head[10], true)}</td>
                        <td className="num">{l ? money(remaining(l)) : "–"}</td>
                        <td>{cell(e.id, "loan", head[12], true)}</td>
                        <td className="num payTotal">
                          {l ? money(paid(l)) : "–"}
                        </td>
                      </tr>
                    )),
                  ],
              )}
            </tbody>
            <tfoot>
              <tr>
                <td />
                <td colSpan={7}>TOTAL</td>
                <td className="num">{money(totals.holidayPay)}</td>
                <td className="num">{money(totals.salary)}</td>
                <td className="num">{money(totals.advance)}</td>
                <td className="num">{money(totals.remaining)}</td>
                <td className="num">{money(totals.loan)}</td>
                <td className="num payTotal">{money(totals.paid)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <div className="signatures">
        <div>
          <span />
          {t("អ្នកបើកប្រាក់ខែ", "Paid by")}
        </div>
        <div>
          <span />
          {t("អ្នកអនុម័ត", "Approved by")}
        </div>
      </div>
    </div>
  );
}
