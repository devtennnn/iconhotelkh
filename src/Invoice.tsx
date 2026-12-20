import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Building2,
  Mail,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Printer,
  Globe,
  Trash2,
  X,
} from "lucide-react";
import { Badge, useHotel } from "./context";
import { day, findRoom, live, nights, type Booking } from "./model";
import type { Shift } from "./shifts";
import { api, useAutosave, type Profile } from "./api";

type Extra = { desc: string; qty: string; price: string };
/* Each payment keeps who took it and on which shift, for the handover. */
type Payment = {
  id: number;
  amount: number; // cents
  method: string;
  at: string; // ISO time, empty for payments entered before shifts existed
  by: string;
  shift?: Shift;
};
type Sheet = {
  extras: Extra[];
  discount: string;
  payments: Payment[];
};
const blankProfile: Profile = {
  address: "",
  phone: "",
  email: "",
  website: "",
  tin: "",
  bank: "",
  note: "",
  vat: "",
  khr: "",
};
const blankSheet: Sheet = { extras: [], discount: "", payments: [] };

const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const usd = (cents: number) => dollars.format(cents / 100);
/* Shrink a slightly-too-tall invoice so it prints on one A4 sheet.
   Below this scale it is clearer to continue on a second page. */
const MIN_FIT = 0.7;
function fitToA4(dialog: HTMLDialogElement) {
  const sheet = dialog.querySelector<HTMLElement>(".invoice");
  if (!sheet) return;
  const probe = document.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;height:297mm";
  document.body.append(probe);
  const page = probe.getBoundingClientRect().height;
  probe.remove();
  sheet.style.cssText = "";
  dialog.classList.add("fitting");
  const height = sheet.scrollHeight;
  dialog.classList.remove("fitting");
  const scale = page / height;
  if (scale < 1 && scale >= MIN_FIT)
    sheet.style.cssText =
      `zoom:${scale};width:calc(210mm / ${scale});` +
      `min-height:calc(297mm / ${scale})`;
}

const cents = (v: string) =>
  Math.max(0, Math.round((parseFloat(v) || 0) * 100));
const count = (v: string) => Math.max(0, parseFloat(v) || 0);
/* Bookings made before 20 Dec 2026 (Cambodia time) keep their short number,
   so invoices already printed still match. The short number repeats every
   ~17 minutes of booking IDs, so newer bookings use the full booking ID. */
const SHORT_NUMBERS_BEFORE = 1797699600000;
export const invoiceNumber = (b: Booking) =>
  "INV-" +
  (b.id < SHORT_NUMBERS_BEFORE
    ? String(b.id).slice(-6).padStart(6, "0")
    : String(b.id));

export function Invoice({ booking: b }: { booking: Booking }) {
  const {
    db,
    t,
    date,
    price,
    open,
    can,
    user,
    methodNames,
    shiftNames,
    profile: savedProfile,
    saveProfile,
    report,
  } = useHotel();
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("cash");
  // Charges and payments load from the server; editing waits for them.
  const [ready, setReady] = useState(false);
  const editSheet = can("invoiceEdit") && ready;
  const editHotel = can("hotelDetails");
  const ref = useRef<HTMLDialogElement>(null);
  const [profile, setProfile] = useState<Profile>(() => ({
    ...blankProfile,
    ...savedProfile,
  }));
  const [sheet, setSheet] = useState<Sheet>(blankSheet);
  // Typed changes save a moment after typing stops, and when closing.
  const [profileDirty, setProfileDirty] = useState(false);
  const [sheetDirty, setSheetDirty] = useState(false);
  useAutosave(profile, profileDirty, saveProfile);
  useAutosave(sheet, sheetDirty, (s) =>
    api("PUT", `/api/invoices/${b.id}`, {
      extras: s.extras,
      discount: s.discount,
    }).catch(report),
  );
  useEffect(() => {
    api<Sheet>("GET", `/api/invoices/${b.id}`)
      .then((s) => {
        setSheet(s);
        setReady(true);
      })
      .catch(report);
  }, []);
  const [editing, setEditing] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  useEffect(() => {
    const el = ref.current!;
    const before = () => fitToA4(el);
    const after = () => {
      el.querySelector<HTMLElement>(".invoice")!.style.cssText = "";
    };
    window.addEventListener("beforeprint", before);
    window.addEventListener("afterprint", after);
    return () => {
      window.removeEventListener("beforeprint", before);
      window.removeEventListener("afterprint", after);
    };
  }, []);

  function updateProfile(key: keyof Profile, value: string) {
    setProfile({ ...profile, [key]: value });
    setProfileDirty(true);
  }
  function updateSheet(next: Sheet) {
    setSheet(next);
    setSheetDirty(true);
  }
  // Payments are saved, and logged for the shift report, by the server.
  // Only the payment list is replaced, so charges being typed are kept.
  async function payments(request: () => Promise<Sheet>) {
    try {
      const saved = await request();
      setSheet((s) => ({ ...s, payments: saved.payments }));
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  }
  function updateExtra(i: number, key: keyof Extra, value: string) {
    updateSheet({
      ...sheet,
      extras: sheet.extras.map((x, j) =>
        j === i ? { ...x, [key]: value } : x,
      ),
    });
  }

  const room = findRoom(db, b.room);
  const rate = Math.round(price(live(b) && room ? room : b) * 100);
  const n = nights(b);
  const departure = b.checkout || b.end;
  const number = invoiceNumber(b);
  const roomName =
    t("បន្ទប់ ", "Room ") +
    (room?.num ?? b.num ?? "—") +
    (room ? " · " + room.type : "");

  type Line = { desc: string; note?: string; qty: number; unit: number };
  const lines: Line[] = [
    {
      desc: t("ថ្លៃស្នាក់នៅ", "Accommodation") + " · " + roomName,
      note:
        date(b.start) +
        " – " +
        date(departure) +
        " · " +
        n +
        t(" យប់", n === 1 ? " night" : " nights"),
      qty: n,
      unit: rate,
    },
  ];
  for (const x of sheet.extras)
    if (x.desc.trim() || cents(x.price))
      lines.push({
        desc: x.desc.trim() || "—",
        qty: count(x.qty || "1"),
        unit: cents(x.price),
      });

  const subtotal = lines.reduce((s, l) => s + Math.round(l.qty * l.unit), 0);
  const discount = Math.min(cents(sheet.discount), subtotal);
  const vatRate = count(profile.vat);
  const vat = Math.round(((subtotal - discount) * vatRate) / 100);
  const total = subtotal - discount + vat;
  const paid = sheet.payments.reduce((sum, p) => sum + p.amount, 0);
  const balance = total - paid;
  const khr = count(profile.khr);
  // Riel amounts use the rate in the hotel details; shown only when it is set.
  const inRiel = (cents: number) =>
    "៛" + Math.round((cents / 100) * khr).toLocaleString("en-US");
  const rielNote = (cents: number) =>
    khr > 0 && <small className="khr">{inRiel(cents)}</small>;
  const methods = methodNames;
  const roomNum = room?.num ?? b.num;
  const when = (iso: string) =>
    iso
      ? date(new Date(iso).toLocaleDateString("sv-SE")) +
        " " +
        new Date(iso).toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
        })
      : "";
  async function addPayment() {
    const amount = cents(payAmount);
    if (!amount) return alert(t("សូមបញ្ចូលចំនួនទឹកប្រាក់", "Enter an amount"));
    if (
      await payments(() =>
        api("POST", `/api/invoices/${b.id}/payments`, {
          amount,
          method: payMethod,
        }),
      )
    )
      setPayAmount("");
  }
  async function removePayment(p: Payment) {
    if (!confirm(t("លុបការបង់ប្រាក់នេះ?", "Remove this payment?"))) return;
    await payments(() =>
      api("DELETE", `/api/invoices/${b.id}/payments/${p.id}`),
    );
  }

  function print() {
    const title = document.title;
    document.title = number + " " + b.name;
    window.print();
    document.title = title;
  }

  const field = (key: keyof Profile, label: string, wide = false) => (
    <label className={wide ? "wide" : ""}>
      {label}
      {key === "bank" || key === "note" ? (
        <textarea
          rows={3}
          value={profile[key]}
          onChange={(e) => updateProfile(key, e.target.value)}
        />
      ) : (
        <input
          value={profile[key]}
          onChange={(e) => updateProfile(key, e.target.value)}
          inputMode={key === "vat" || key === "khr" ? "decimal" : undefined}
        />
      )}
    </label>
  );

  return (
    <dialog
      ref={ref}
      className="invoiceDialog"
      aria-labelledby="invoiceTitle"
      onCancel={() => open(null)}
    >
      <div className="invoiceBar noPrint">
        <button
          className="ghost"
          aria-label={t("ត្រឡប់", "Back")}
          onClick={() => open({ kind: "detail", booking: b })}
        >
          <ArrowLeft />
          <span className="lbl">{t("ត្រឡប់", "Back")}</span>
        </button>
        <div className="flex">
          {(editSheet || editHotel) && (
            <button
              className={editing ? "ghost on" : "ghost"}
              aria-expanded={editing}
              aria-label={t("កែវិក្កយបត្រ", "Edit invoice")}
              onClick={() => setEditing(!editing)}
            >
              <Pencil />
              <span className="lbl">{t("កែវិក្កយបត្រ", "Edit invoice")}</span>
            </button>
          )}
          <button className="primary" onClick={print}>
            <Printer />
            {t("បោះពុម្ព / PDF", "Print / PDF")}
          </button>
          <button
            className="close"
            aria-label={t("បិទ", "Close")}
            onClick={() => open(null)}
          >
            <X />
          </button>
        </div>
      </div>

      {editing && (
        <div className="invEdit noPrint">
          {editSheet && (
            <section>
              <h3>{t("វិក្កយបត្រនេះ", "This invoice")}</h3>
              <div className="extras">
                {sheet.extras.map((x, i) => (
                  <div className="extra" key={i}>
                    <input
                      aria-label={t("ការពិពណ៌នា", "Description")}
                      placeholder={t(
                        "ឧ. អាហារពេលព្រឹក",
                        "e.g. Breakfast, laundry",
                      )}
                      value={x.desc}
                      onChange={(e) => updateExtra(i, "desc", e.target.value)}
                    />
                    <input
                      aria-label={t("ចំនួន", "Qty")}
                      placeholder="1"
                      inputMode="decimal"
                      value={x.qty}
                      onChange={(e) => updateExtra(i, "qty", e.target.value)}
                    />
                    <input
                      aria-label={t("តម្លៃឯកតា ($)", "Unit price ($)")}
                      placeholder="$0.00"
                      inputMode="decimal"
                      value={x.price}
                      onChange={(e) => updateExtra(i, "price", e.target.value)}
                    />
                    <button
                      className="close"
                      aria-label={t("លុប", "Remove")}
                      onClick={() =>
                        updateSheet({
                          ...sheet,
                          extras: sheet.extras.filter((_, j) => j !== i),
                        })
                      }
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
                <button
                  className="ghost add"
                  onClick={() =>
                    updateSheet({
                      ...sheet,
                      extras: [
                        ...sheet.extras,
                        { desc: "", qty: "1", price: "" },
                      ],
                    })
                  }
                >
                  <Plus />
                  {t("បន្ថែមថ្លៃបន្ថែម", "Add extra charge")}
                </button>
              </div>
              <div className="fields">
                <label>
                  {t("បញ្ចុះតម្លៃ ($)", "Discount ($)")}
                  <input
                    inputMode="decimal"
                    value={sheet.discount}
                    onChange={(e) =>
                      updateSheet({ ...sheet, discount: e.target.value })
                    }
                  />
                </label>
              </div>
              <div className="payments">
                <h4>{t("ការបង់ប្រាក់", "Payments")}</h4>
                {sheet.payments.map((p) => (
                  <div className="payment" key={p.id}>
                    <span>
                      <b>{usd(p.amount)}</b> · {methods[p.method] ?? "—"}
                    </span>
                    <small>
                      {[when(p.at), p.by, p.shift && shiftNames[p.shift]]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                    <button
                      className="close"
                      aria-label={t("លុបការបង់ប្រាក់", "Remove payment")}
                      onClick={() => removePayment(p)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
                <div className="payNew">
                  <input
                    aria-label={t("ចំនួនទឹកប្រាក់ ($)", "Amount ($)")}
                    placeholder={
                      balance > 0 ? (balance / 100).toFixed(2) : "$0.00"
                    }
                    inputMode="decimal"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                  <select
                    aria-label={t("វិធីបង់ប្រាក់", "Payment method")}
                    value={payMethod}
                    onChange={(e) => setPayMethod(e.target.value)}
                  >
                    {Object.entries(methods).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <button className="primary" onClick={addPayment}>
                    <Plus />
                    {t("កត់ត្រាការបង់ប្រាក់", "Record payment")}
                  </button>
                </div>
              </div>
            </section>
          )}
          {editHotel && (
            <section>
              <h3>
                {t("ព័ត៌មានសណ្ឋាគារ", "Hotel details")}
                <small>{t("ប្រើលើគ្រប់វិក្កយបត្រ", "Used on every invoice")}</small>
              </h3>
              <div className="fields">
                {field("address", t("អាសយដ្ឋាន", "Address"), true)}
                {field("phone", t("ទូរសព្ទ", "Phone"))}
                {field("email", t("អ៊ីមែល", "Email"))}
                {field("website", t("គេហទំព័រ", "Website"))}
                {field("tin", t("លេខ VATTIN", "VAT TIN"))}
                {field("vat", t("អាករ VAT (%)", "VAT (%)"))}
                {field("khr", t("អត្រាប្ដូរ (៛ ក្នុង $1)", "Riel rate (៛ per $1)"))}
                {field(
                  "bank",
                  t("ព័ត៌មានធនាគារ", "Bank / payment details"),
                  true,
                )}
                {field("note", t("កំណត់សម្គាល់ខាងក្រោម", "Footer note"), true)}
              </div>
            </section>
          )}
        </div>
      )}

      <article className="invoice">
        <div className="invHead">
          <div className="invFrom">
            <div className="invBrand">
              <img src="images/logo.png" alt="ICON Hotel" />
            </div>
            <ul className="invContact">
              {profile.address && (
                <li>
                  <MapPin />
                  {profile.address}
                </li>
              )}
              {profile.phone && (
                <li>
                  <Phone />
                  {profile.phone}
                </li>
              )}
              {profile.email && (
                <li>
                  <Mail />
                  {profile.email}
                </li>
              )}
              {profile.website && (
                <li>
                  <Globe />
                  {profile.website}
                </li>
              )}
              {profile.tin && (
                <li>
                  <Building2 />
                  VATTIN {profile.tin}
                </li>
              )}
            </ul>
          </div>
          <div className="invTitle">
            <h2 id="invoiceTitle">{t("វិក្កយបត្រ", "Invoice")}</h2>
            <dl>
              <div>
                <dt>{t("លេខវិក្កយបត្រ", "Invoice no.")}</dt>
                <dd>{number}</dd>
              </div>
              <div>
                <dt>{t("កាលបរិច្ឆេទ", "Issue date")}</dt>
                <dd>{date(b.checkout || day())}</dd>
              </div>
              <div>
                <dt>{t("លេខកក់", "Booking ref.")}</dt>
                <dd>#{b.id}</dd>
              </div>
              <div>
                <dt>{t("ស្ថានភាព", "Status")}</dt>
                <dd>
                  <Badge state={b.state} />
                </dd>
              </div>
            </dl>
          </div>
        </div>

        <div className="invParties">
          <div>
            <h3>{t("ចេញជូន", "Bill to")}</h3>
            <b>{b.name}</b>
            {b.phone && <span>{b.phone}</span>}
          </div>
          <div>
            <h3>{t("ព័ត៌មានការស្នាក់នៅ", "Stay details")}</h3>
            <dl className="invStay">
              <div>
                <dt>{t("បន្ទប់", "Room")}</dt>
                <dd>{roomName}</dd>
              </div>
              {room && (
                <div>
                  <dt>{t("ជាន់", "Floor")}</dt>
                  <dd>{room.floor}</dd>
                </div>
              )}
              <div>
                <dt>{t("ថ្ងៃចូល", "Check-in")}</dt>
                <dd>{date(b.start, true)}</dd>
              </div>
              <div>
                <dt>{t("ថ្ងៃចេញ", "Check-out")}</dt>
                <dd>{date(departure, true)}</dd>
              </div>
              <div>
                <dt>{t("ចំនួនយប់", "Nights")}</dt>
                <dd>{n}</dd>
              </div>
            </dl>
          </div>
        </div>

        <table className="invLines">
          <thead>
            <tr>
              <th>#</th>
              <th>{t("ការពិពណ៌នា", "Description")}</th>
              <th>{t("ចំនួន", "Qty")}</th>
              <th>{t("តម្លៃឯកតា", "Unit price")}</th>
              <th>{t("ចំនួនទឹកប្រាក់", "Amount")}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>
                  <b>{l.desc}</b>
                  {l.note && <small>{l.note}</small>}
                </td>
                <td>{l.qty}</td>
                <td>
                  {usd(l.unit)}
                  {rielNote(l.unit)}
                </td>
                <td>
                  {usd(Math.round(l.qty * l.unit))}
                  {rielNote(Math.round(l.qty * l.unit))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="invBottom">
          <div className="invPay">
            {sheet.payments.length > 0 && (
              <div>
                <h3>{t("ការទូទាត់", "Payments")}</h3>
                {sheet.payments.map((p) => (
                  <span key={p.id} className="payLine">
                    {[when(p.at), methods[p.method]]
                      .filter(Boolean)
                      .join(" · ")}
                    <b>{usd(p.amount)}</b>
                  </span>
                ))}
              </div>
            )}
            {profile.bank && (
              <div>
                <h3>{t("ព័ត៌មានធនាគារ", "Bank details")}</h3>
                <span className="pre">{profile.bank}</span>
              </div>
            )}
          </div>
          <div className="invTotals">
            <div>
              <span>{t("សរុបរង", "Subtotal")}</span>
              <span>{usd(subtotal)}</span>
            </div>
            {discount > 0 && (
              <div>
                <span>{t("បញ្ចុះតម្លៃ", "Discount")}</span>
                <span>−{usd(discount)}</span>
              </div>
            )}
            {vatRate > 0 && (
              <div>
                <span>VAT ({vatRate}%)</span>
                <span>{usd(vat)}</span>
              </div>
            )}
            <div className="grand">
              <span>{t("សរុប (USD)", "Total (USD)")}</span>
              <b>{usd(total)}</b>
            </div>
            {khr > 0 && (
              <div className="riel">
                <span>{t("សរុបជារៀល", "Total in riel")}</span>
                <span>{inRiel(total)}</span>
              </div>
            )}
            {paid > 0 && (
              <>
                <div>
                  <span>{t("បានបង់", "Paid")}</span>
                  <span>−{usd(paid)}</span>
                </div>
                <div className="due">
                  <span>
                    {balance > 0
                      ? t("ប្រាក់នៅជំពាក់", "Balance due")
                      : t("ប្រាក់អាប់", "Change / credit")}
                  </span>
                  <b>{usd(Math.abs(balance))}</b>
                </div>
                {khr > 0 && balance !== 0 && (
                  <div className="riel">
                    <span>{t("ជារៀល", "In riel")}</span>
                    <span>{inRiel(Math.abs(balance))}</span>
                  </div>
                )}
              </>
            )}
            {khr > 0 && (
              <small className="rate">
                $1 = ៛{khr.toLocaleString("en-US")}
              </small>
            )}
          </div>
        </div>

        <div className="invSign">
          <div>{t("ហត្ថលេខាភ្ញៀវ", "Guest signature")}</div>
          <div>
            {t("ហត្ថលេខាអ្នកគិតលុយ", "Cashier signature")}
            <small>{user.name}</small>
          </div>
        </div>

        <div className="invFoot">
          {profile.note && <p className="pre">{profile.note}</p>}
          <p>
            {t(
              "សូមអរគុណសម្រាប់ការស្នាក់នៅជាមួយ ICON Hotel។",
              "Thank you for staying with ICON Hotel.",
            )}
          </p>
        </div>
      </article>
    </dialog>
  );
}
