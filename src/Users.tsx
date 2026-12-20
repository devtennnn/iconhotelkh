import { Pencil, Plus, Trash2 } from "lucide-react";
import { useHotel } from "./context";
import { access, pricesOf, type User } from "./auth";
import { shiftHours } from "./shifts";

export const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => [...w][0] ?? "")
    .join("")
    .toUpperCase();

/* True when removing or demoting this account would leave no active admin. */
export const lastAdmin = (users: User[], user: User) =>
  user.role === "admin" &&
  user.active &&
  users.filter((u) => u.role === "admin" && u.active).length === 1;

export function Users() {
  const {
    t,
    tabs,
    roleNames,
    shiftNames,
    users,
    user: me,
    saveUser,
    removeUser,
    open,
  } = useHotel();
  function toggle(u: User) {
    saveUser({
      id: u.id,
      name: u.name,
      username: u.username ?? "",
      role: u.role,
      shift: u.shift,
      prices: pricesOf(u),
      active: !u.active,
    });
  }
  function remove(u: User) {
    if (!confirm(t(`លុបគណនី ${u.name}?`, `Delete the account for ${u.name}?`)))
      return;
    removeUser(u.id);
  }
  const pageNames = (u: User) =>
    access[u.role].pages.map((p) => tabs[p]).join(" · ");
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>{tabs.users}</h1>
          <p className="muted">
            {t(
              "គណនីបុគ្គលិក និងសិទ្ធិប្រើប្រាស់",
              "Staff accounts and what each role can use",
            )}
          </p>
        </div>
        <button className="primary" onClick={() => open({ kind: "user" })}>
          <Plus />
          {t("បន្ថែមអ្នកប្រើ", "Add user")}
        </button>
      </div>
      <div className="table">
        <div className="userRow head" aria-hidden="true">
          <span>{t("ឈ្មោះ", "Name")}</span>
          <span>{t("តួនាទី", "Role")}</span>
          <span>{t("វេនការងារ", "Shift")}</span>
          <span>{t("អាចប្រើ", "Access")}</span>
          <span>{t("ស្ថានភាព", "Status")}</span>
          <span />
        </div>
        {users.map((u) => {
          const self = u.id === me.id;
          const locked = self || lastAdmin(users, u);
          return (
            <div className="userRow" key={u.id}>
              <span className="who">
                <i className={"avatar role-" + u.role} aria-hidden="true">
                  {initials(u.name)}
                </i>
                <span>
                  <b>{u.name}</b>
                  <small>
                    @{u.username}
                    {self && " · " + t("អ្នក", "you")}
                  </small>
                </span>
              </span>
              <span>
                <span className={"roleTag role-" + u.role}>
                  {roleNames[u.role]}
                </span>
              </span>
              <span className="shiftCell">
                {u.shift ? (
                  <>
                    <b>{shiftNames[u.shift]}</b>
                    <small>{shiftHours(u.shift)}</small>
                  </>
                ) : (
                  <small>{t("គ្មានវេនថេរ", "No fixed shift")}</small>
                )}
              </span>
              <span className="muted access">
                {pageNames(u)}
                <small className="priceAccess">
                  {
                    {
                      main: t("តម្លៃ៖ ចម្បង", "Prices: Main"),
                      second: t("តម្លៃ៖ ទីពីរ", "Prices: Second"),
                      both: t("តម្លៃ៖ ចម្បង និងទីពីរ", "Prices: Main and Second"),
                    }[pricesOf(u)]
                  }
                </small>
              </span>
              <span>
                <span className={"badge " + (u.active ? "s0" : "s5")}>
                  {u.active ? t("សកម្ម", "Active") : t("បានបិទ", "Disabled")}
                </span>
              </span>
              <span className="userActions">
                <button
                  className="ghost"
                  aria-label={t("កែ ", "Edit ") + u.name}
                  onClick={() => open({ kind: "user", user: u })}
                >
                  <Pencil />
                </button>
                <button
                  className="ghost"
                  disabled={locked}
                  onClick={() => toggle(u)}
                >
                  {u.active ? t("បិទគណនី", "Disable") : t("បើកគណនី", "Enable")}
                </button>
                <button
                  className="ghost danger"
                  aria-label={t("លុប ", "Delete ") + u.name}
                  disabled={locked}
                  onClick={() => remove(u)}
                >
                  <Trash2 />
                </button>
              </span>
            </div>
          );
        })}
      </div>
      <div className="roleGuide">
        {(["admin", "reception", "accountant"] as const).map((r) => (
          <div key={r}>
            <span className={"roleTag role-" + r}>{roleNames[r]}</span>
            <p>
              {r === "admin" &&
                t(
                  "គ្រប់មុខងារ រួមទាំងបន្ទប់ អ្នកប្រើប្រាស់ និងការកំណត់។",
                  "Everything, including rooms, settings and staff accounts.",
                )}
              {r === "reception" &&
                t(
                  "កក់បន្ទប់ ចូល/ចេញ ស្ថានភាពបន្ទប់ និងវិក្កយបត្រ។ មិនអាចមើលរបាយការណ៍។",
                  "Bookings, check-in/out, room status and invoices. No reports.",
                )}
              {r === "accountant" &&
                t(
                  "របាយការណ៍ ការទូទាត់ និងវិក្កយបត្រ។ មើលការកក់បានតែប៉ុណ្ណោះ។",
                  "Reports, payments and invoices. Bookings are view-only.",
                )}
            </p>
          </div>
        ))}
      </div>
    </>
  );
}
