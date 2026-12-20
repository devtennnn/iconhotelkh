import { useHotel } from "./context";

/* Taking a payment, in dollars or in riel, used by the new booking form and
   the invoice. Riel is offered once the hotel details have a riel rate; the
   server converts riel to dollars at that rate and keeps the riel received. */
export type PayDraft = {
  currency: "usd" | "khr";
  amount: string;
  method: string;
};
export const blankPay: PayDraft = {
  currency: "usd",
  amount: "",
  method: "cash",
};
export type PayBody =
  { amount: number; method: string } | { riel: number; method: string };

const number = (text: string) => Number(text.replace(/[,\s$៛]/g, ""));
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const usd = (cents: number) => dollars.format(cents / 100);
export const rielText = (riel: number) =>
  "៛" + Math.round(riel).toLocaleString("en-US");

/* What to send for a draft: null when no amount was entered, "invalid" when
   the amount is not a positive number. */
export function payBody(d: PayDraft, khr: number): PayBody | null | "invalid" {
  if (!d.amount.trim()) return null;
  const n = number(d.amount);
  if (!Number.isFinite(n) || n <= 0) return "invalid";
  if (d.currency === "khr" && khr > 0) {
    const riel = Math.round(n);
    return riel >= khr / 100 ? { riel, method: d.method } : "invalid";
  }
  const amount = Math.round(n * 100);
  return amount > 0 ? { amount, method: d.method } : "invalid";
}

export function PayInput({
  draft,
  setDraft,
  due,
  khr,
}: {
  draft: PayDraft;
  setDraft: (draft: PayDraft) => void;
  due: number; // cents still to pay; 0 hides "Pay in full"
  khr: number; // riel per dollar, 0 when not set
}) {
  const { t, methodNames } = useHotel();
  const set = (change: Partial<PayDraft>) => setDraft({ ...draft, ...change });
  const riel = draft.currency === "khr" && khr > 0;
  const n = number(draft.amount);
  const dueRiel = Math.round((due / 100) * khr);
  const other =
    n > 0 && khr > 0
      ? riel
        ? "= " + usd(Math.round((n / khr) * 100))
        : "= " + rielText(n * khr)
      : "";
  return (
    <div className="payInput">
      {khr > 0 && (
        <div
          className="views"
          role="group"
          aria-label={t("រូបិយប័ណ្ណ", "Currency")}
        >
          {(["usd", "khr"] as const).map((c) => (
            <button
              key={c}
              type="button"
              className={draft.currency === c ? "active" : ""}
              aria-pressed={draft.currency === c}
              onClick={() => set({ currency: c, amount: "" })}
            >
              {c === "usd"
                ? "$ " + t("ដុល្លារ", "Dollars")
                : "៛ " + t("រៀល", "Riel")}
            </button>
          ))}
        </div>
      )}
      <div className="payRow">
        <div className="money">
          <i aria-hidden="true">{riel ? "៛" : "$"}</i>
          <input
            aria-label={
              riel
                ? t("ចំនួនទឹកប្រាក់ (៛)", "Amount (៛)")
                : t("ចំនួនទឹកប្រាក់ ($)", "Amount ($)")
            }
            inputMode={riel ? "numeric" : "decimal"}
            placeholder={riel ? "0" : "0.00"}
            value={draft.amount}
            onChange={(e) => set({ amount: e.target.value })}
          />
        </div>
        <select
          aria-label={t("វិធីបង់ប្រាក់", "Payment method")}
          value={draft.method}
          onChange={(e) => set({ method: e.target.value })}
        >
          {Object.entries(methodNames).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {(due > 0 || other) && (
        <div className="payQuick">
          {due > 0 && (
            <button
              type="button"
              onClick={() =>
                set({
                  amount: riel ? String(dueRiel) : (due / 100).toFixed(2),
                })
              }
            >
              {t("បង់គ្រប់", "Pay in full")} ·{" "}
              {riel ? rielText(dueRiel) : usd(due)}
            </button>
          )}
          {other && (
            <small className="muted">
              {other}
              {riel && ` ($1 = ${rielText(khr)})`}
            </small>
          )}
        </div>
      )}
    </div>
  );
}
