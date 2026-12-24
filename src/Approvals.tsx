import { useState } from "react";
import { Check, Undo2 } from "lucide-react";
import { useHotel, Badge } from "./context";
import { alternate, nights, type Booking } from "./model";

/* Admin only: bookings made in Main reach the Second view only once an
   admin approves them here. Approved bookings are the same records, so they
   stay editable from either view; approval can be taken back. */
export function Approvals() {
  const { t, tabs, db, date, approve } = useHotel();
  const [tab, setTab] = useState<"waiting" | "approved">("waiting");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const waiting = db.bookings.filter((b) => !b.approved);
  const approved = db.bookings.filter((b) => b.approved);
  const shown = (tab === "waiting" ? waiting : approved)
    .slice()
    .sort((a, b) =>
      a.start < b.start ? 1 : a.start > b.start ? -1 : b.id - a.id,
    );
  const chosen = shown.filter((b) => picked.has(b.id));
  const roomNum = (b: Booking) =>
    db.rooms.find((r) => r.id === b.room)?.num ?? b.num ?? "–";
  const usd = (n: number) => "$" + n.toFixed(2);
  function flip(id: number) {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  }
  async function send(list: Booking[]) {
    if (!list.length) return;
    if (
      await approve(
        list.map((b) => b.id),
        tab === "waiting",
      )
    )
      setPicked(new Set());
  }
  function switchTab(next: "waiting" | "approved") {
    setTab(next);
    setPicked(new Set());
  }
  const all = shown.length > 0 && chosen.length === shown.length;
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>{tabs.approvals}</h1>
          <p className="muted">
            {t(
              "ការកក់ពីតម្លៃចម្បង បង្ហាញនៅក្នុងតម្លៃទីពីរ លុះត្រាតែអ្នកគ្រប់គ្រងយល់ព្រម។ ការកក់ដែលបានយល់ព្រមនៅតែកែបានដូចធម្មតា។",
              "Bookings made in Main appear in Second only after an admin approves them. Approved bookings can still be edited as usual.",
            )}
          </p>
        </div>
      </div>
      <div className="tools">
        <div className="views flex">
          <button
            aria-pressed={tab === "waiting"}
            className={tab === "waiting" ? "active" : ""}
            onClick={() => switchTab("waiting")}
          >
            {t("រង់ចាំការយល់ព្រម", "Waiting")} ({waiting.length})
          </button>
          <button
            aria-pressed={tab === "approved"}
            className={tab === "approved" ? "active" : ""}
            onClick={() => switchTab("approved")}
          >
            {t("បានយល់ព្រម", "Approved")} ({approved.length})
          </button>
        </div>
        {tab === "waiting" ? (
          <div className="flex approveActions">
            <button
              className="ghost"
              disabled={!chosen.length}
              onClick={() => send(chosen)}
            >
              <Check />
              {t("យល់ព្រមដែលបានជ្រើស", "Approve selected")}
              {chosen.length > 0 && ` (${chosen.length})`}
            </button>
            <button
              className="primary"
              disabled={!shown.length}
              onClick={() => send(shown)}
            >
              <Check />
              {t("យល់ព្រមទាំងអស់", "Approve all")}
            </button>
          </div>
        ) : (
          <div className="flex approveActions">
            <button
              className="ghost danger"
              disabled={!chosen.length}
              onClick={() =>
                confirm(
                  t(
                    "ដកការកក់ដែលបានជ្រើសចេញពីតម្លៃទីពីរ? វានៅតែមាននៅក្នុងតម្លៃចម្បង។",
                    "Remove the selected bookings from Second? They stay in Main.",
                  ),
                ) && send(chosen)
              }
            >
              <Undo2 />
              {t("ដកចេញពីតម្លៃទីពីរ", "Remove from Second")}
              {chosen.length > 0 && ` (${chosen.length})`}
            </button>
          </div>
        )}
      </div>
      <div className="table">
        <div className="approveRow head">
          <span>
            <input
              type="checkbox"
              aria-label={t("ជ្រើសទាំងអស់", "Select all")}
              checked={all}
              disabled={!shown.length}
              onChange={() =>
                setPicked(all ? new Set() : new Set(shown.map((b) => b.id)))
              }
            />
          </span>
          <span>{t("ភ្ញៀវ", "Guest")}</span>
          <span>{t("បន្ទប់", "Room")}</span>
          <span>{t("កាលបរិច្ឆេទ", "Dates")}</span>
          <span>{t("ស្ថានភាព", "Status")}</span>
          <span className="num">{t("ចម្បង", "Main")}</span>
          <span className="num">{t("ទីពីរ", "Second")}</span>
        </div>
        {shown.length === 0 && (
          <p className="empty muted">
            {tab === "waiting"
              ? t(
                  "គ្មានការកក់រង់ចាំការយល់ព្រមទេ",
                  "No bookings are waiting for approval.",
                )
              : t(
                  "មិនទាន់មានការកក់ដែលបានយល់ព្រមទេ",
                  "No bookings have been approved yet.",
                )}
          </p>
        )}
        {shown.map((b) => {
          const n = nights(b);
          return (
            <label className="approveRow" key={b.id}>
              <span>
                <input
                  type="checkbox"
                  checked={picked.has(b.id)}
                  onChange={() => flip(b.id)}
                />
              </span>
              <span className="who">
                <span>
                  <b>{b.name}</b>
                  {b.phone && <small className="muted">{b.phone}</small>}
                </span>
              </span>
              <span>{roomNum(b)}</span>
              <span className="muted">
                {date(b.start)} → {date(b.checkout ?? b.end)}
                <small>
                  {" · "}
                  {n} {t("យប់", n === 1 ? "night" : "nights")}
                </small>
              </span>
              <span>
                <Badge state={b.state} />
              </span>
              <span className="num">
                <small className="mobileLabel">{t("ចម្បង", "Main")} </small>
                {usd(b.rate * n)}
              </span>
              <span className="num">
                <small className="mobileLabel">{t("ទីពីរ", "Second")} </small>
                {usd(alternate(b) * n)}
              </span>
            </label>
          );
        })}
      </div>
    </>
  );
}
