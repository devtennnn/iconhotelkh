import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { useHotel } from "./context";
import { api } from "./api";
import { Dialog, type Fields } from "./Dialogs";

/* Hotel employees for payroll. They are separate from sign-in accounts:
   cleaners and others may never sign in. Admin and Accountant only. */
export type Team = "staff" | "cleaner";
export interface Employee {
  id: number;
  name: string;
  team: Team;
  position: string;
  phone: string;
  aba: string;
  idCard: string;
  start: string; // "" when not set
  end: string; // the day they stopped working, "" while working
  salary: number; // monthly salary in cents
  note: string;
  active: boolean;
  workStart: string; // usual hours, "08:00"; "" when not fixed
  workEnd: string;
  device: string; // phone linked for clocking in, "" when none
}
export type EmployeeInput = Omit<Employee, "id" | "device"> & { id?: number };

export const money = (cents: number) =>
  "$" +
  (cents / 100).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
/* Dollars typed in a field, as cents; blank is 0, anything else invalid. */
export function toCents(text: string): number | null {
  const s = text.trim().replace(/[$,]/g, "");
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n < 1e8 ? Math.round(n * 100) : null;
}
export const fromCents = (cents: number) =>
  cents ? String(Math.round(cents) / 100) : "";

export function useEmployees() {
  const { report } = useHotel();
  const [list, setList] = useState<Employee[] | null>(null);
  useEffect(() => {
    let current = true;
    api<{ employees: Employee[] }>("GET", "/api/employees")
      .then((r) => current && setList(r.employees))
      .catch((e) => {
        if (!current) return;
        setList([]);
        report(e);
      });
    return () => {
      current = false;
    };
  }, []);
  return [list, setList] as const;
}

export function Employees() {
  const { t, tabs, date, open, report } = useHotel();
  const [list, setList] = useEmployees();
  const [showAll, setShowAll] = useState(false);
  const teams = useTeamNames();
  const shown = (list ?? []).filter((e) => showAll || e.active);
  const hidden =
    (list ?? []).length - (list ?? []).filter((e) => e.active).length;
  function edit(employee?: Employee) {
    open({ kind: "employee", employee, onSaved: setList });
  }
  async function remove(e: Employee) {
    if (!confirm(t(`លុបបុគ្គលិក ${e.name}?`, `Delete ${e.name}?`))) return;
    try {
      const r = await api<{ employees: Employee[] }>(
        "DELETE",
        "/api/employees/" + e.id,
      );
      setList(r.employees);
    } catch (err) {
      report(err);
    }
  }
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>{tabs.employees}</h1>
          <p className="muted">
            {t(
              "ព័ត៌មានបុគ្គលិកសម្រាប់បើកប្រាក់ខែ៖ លេខទូរស័ព្ទ គណនី ABA និងអត្តសញ្ញាណប័ណ្ណ។ មានតែអ្នកគ្រប់គ្រង និងគណនេយ្យករទេដែលមើលឃើញ។",
              "Employee details for payroll: phone, ABA account and ID card. Only Admin and Accountant can see them.",
            )}
          </p>
        </div>
        <button className="primary" onClick={() => edit()}>
          <Plus />
          {t("បន្ថែមបុគ្គលិក", "Add employee")}
        </button>
      </div>
      {hidden > 0 && (
        <div className="tools">
          <label className="check">
            <input
              type="checkbox"
              checked={showAll}
              onChange={(e) => setShowAll(e.target.checked)}
            />
            {t(
              `បង្ហាញអ្នកដែលឈប់ធ្វើការ (${hidden})`,
              `Show former employees (${hidden})`,
            )}
          </label>
        </div>
      )}
      <div className="table">
        <div className="employeeRow head" aria-hidden="true">
          <span>{t("ឈ្មោះ", "Name")}</span>
          <span>{t("ក្រុម", "Group")}</span>
          <span>{t("ទូរស័ព្ទ", "Phone")}</span>
          <span>ABA</span>
          <span>{t("អត្តសញ្ញាណប័ណ្ណ", "ID card")}</span>
          <span>{t("ចូលធ្វើការ", "Started")}</span>
          <span className="num">{t("ប្រាក់ខែ", "Salary")}</span>
          <span />
        </div>
        {list === null && <p className="empty muted">…</p>}
        {list !== null && shown.length === 0 && (
          <p className="empty muted">
            {t("មិនទាន់មានបុគ្គលិកទេ", "No employees yet.")}
          </p>
        )}
        {shown.map((e) => (
          <div
            className={"employeeRow" + (e.active ? "" : " former")}
            key={e.id}
          >
            <span className="who">
              <span>
                <b>{e.name}</b>
                <small className="muted">
                  {e.position}
                  {!e.active &&
                    (e.position ? " · " : "") +
                      t("ឈប់ធ្វើការ", "Left") +
                      (e.end ? " " + date(e.end) : "")}
                </small>
              </span>
            </span>
            <span>
              <span className={"teamTag team-" + e.team}>{teams[e.team]}</span>
            </span>
            <span className="mono">{e.phone || "–"}</span>
            <span className="mono">{e.aba || "–"}</span>
            <span className="mono">{e.idCard || "–"}</span>
            <span className="muted">{e.start ? date(e.start) : "–"}</span>
            <span className="num">{money(e.salary)}</span>
            <span className="userActions">
              <button
                className="ghost"
                aria-label={t("កែ ", "Edit ") + e.name}
                onClick={() => edit(e)}
              >
                <Pencil />
              </button>
              <button
                className="ghost danger"
                aria-label={t("លុប ", "Delete ") + e.name}
                onClick={() => remove(e)}
              >
                <Trash2 />
              </button>
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

export function useTeamNames() {
  const { t } = useHotel();
  return {
    staff: t("បុគ្គលិក", "Staff"),
    cleaner: t("អ្នកសម្អាត", "Cleaner"),
  } as Record<Team, string>;
}

export function EmployeeEditor({
  employee,
  onSaved,
}: {
  employee?: Employee;
  onSaved: (list: Employee[]) => void;
}) {
  const { t, open, report } = useHotel();
  const teams = useTeamNames();
  async function save(d: Fields) {
    const salary = toCents(d.salary);
    if (!d.name.trim()) return alert(t("សូមបំពេញឈ្មោះ", "Enter a name"));
    if (salary === null)
      return alert(t("ប្រាក់ខែមិនត្រឹមត្រូវ", "The salary is not a valid amount"));
    if (d.start && d.end && d.end < d.start)
      return alert(
        t(
          "ថ្ងៃឈប់ធ្វើការ ត្រូវនៅក្រោយថ្ងៃចូលធ្វើការ",
          "The leaving date must be after the start date",
        ),
      );
    const input: EmployeeInput = {
      id: employee?.id,
      name: d.name.trim(),
      team: d.team as Team,
      position: d.position.trim(),
      phone: d.phone.trim(),
      aba: d.aba.trim(),
      idCard: d.idCard.trim(),
      start: d.start,
      end: d.end,
      salary,
      note: d.note.trim(),
      active: d.active === "on",
      workStart: d.workStart,
      workEnd: d.workEnd,
    };
    try {
      const r = await api<{ employees: Employee[] }>(
        "POST",
        "/api/employees",
        input,
      );
      onSaved(r.employees);
      open(null);
    } catch (e) {
      report(e);
    }
  }
  return (
    <Dialog
      title={
        employee
          ? t("កែព័ត៌មានបុគ្គលិក", "Edit employee")
          : t("បន្ថែមបុគ្គលិក", "Add employee")
      }
      save={save}
    >
      <label>
        {t("ឈ្មោះ", "Name")}
        <input name="name" required defaultValue={employee?.name} />
      </label>
      <div className="flex">
        <label>
          {t("ក្រុម", "Group")}
          <select name="team" defaultValue={employee?.team ?? "staff"}>
            <option value="staff">{teams.staff}</option>
            <option value="cleaner">{teams.cleaner}</option>
          </select>
        </label>
        <label>
          {t("តួនាទី", "Position")}
          <input
            name="position"
            placeholder={t("ឧ. អ្នកទទួលភ្ញៀវ", "e.g. Reception")}
            defaultValue={employee?.position}
          />
        </label>
      </div>
      <div className="flex">
        <label>
          {t("លេខទូរស័ព្ទ", "Phone")}
          <input name="phone" type="tel" defaultValue={employee?.phone} />
        </label>
        <label>
          {t("លេខគណនី ABA", "ABA account number")}
          <input
            name="aba"
            inputMode="numeric"
            autoComplete="off"
            defaultValue={employee?.aba}
          />
        </label>
      </div>
      <div className="flex">
        <label>
          {t("លេខអត្តសញ្ញាណប័ណ្ណ", "ID card number")}
          <input
            name="idCard"
            autoComplete="off"
            defaultValue={employee?.idCard}
          />
        </label>
        <label>
          {t("ប្រាក់ខែប្រចាំខែ ($)", "Monthly salary ($)")}
          <input
            name="salary"
            inputMode="decimal"
            defaultValue={employee ? fromCents(employee.salary) : ""}
          />
        </label>
      </div>
      <div className="flex">
        <label>
          {t("ថ្ងៃចូលធ្វើការ", "Start date")}
          <input name="start" type="date" defaultValue={employee?.start} />
        </label>
        <label>
          {t("ថ្ងៃឈប់ធ្វើការ", "Leaving date")}
          <input name="end" type="date" defaultValue={employee?.end} />
        </label>
      </div>
      <div className="flex">
        <label>
          {t("ម៉ោងចូលធ្វើការ", "Work starts")}
          <input
            name="workStart"
            type="time"
            defaultValue={employee?.workStart}
          />
        </label>
        <label>
          {t("ម៉ោងចេញ", "Work ends")}
          <input name="workEnd" type="time" defaultValue={employee?.workEnd} />
        </label>
      </div>
      <label>
        {t("កំណត់សម្គាល់", "Note")}
        <input name="note" defaultValue={employee?.note} />
      </label>
      <label className="check">
        <input
          name="active"
          type="checkbox"
          defaultChecked={employee?.active ?? true}
        />
        {t(
          "កំពុងធ្វើការ (បង្ហាញក្នុងតារាងប្រាក់ខែ)",
          "Currently working (shown on the payroll sheet)",
        )}
      </label>
    </Dialog>
  );
}
