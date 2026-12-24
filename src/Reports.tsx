import { Info } from "lucide-react";
import { alternate, day, nights, findRoom, type Booking } from "./model";
import { useHotel } from "./context";

type Range = { from: string; to: string };
export function period(today: boolean): Range {
  const to = day();
  return { from: today ? to : to.slice(0, 8) + "01", to };
}
const dollars = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});
const usd = (cents: number) => dollars.format(cents / 100);
type Cell = string | number;
export function download(rows: Cell[][], filename: string) {
  const cell = (v: Cell) =>
    '"' +
    String(v)
      .replace(/^(\s*[=+@-])/, "'$1")
      .replaceAll('"', '""') +
    '"';
  const csv = rows.map((row) => row.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function Reports({
  range,
  setRange,
}: {
  range: Range;
  setRange: (range: Range) => void;
}) {
  const { db, t, mode, second, price, date, bothPrices, profile } = useHotel();
  // Riel rate from the hotel invoice details; riel is shown only when set.
  const khr = Math.max(0, parseFloat(profile.khr ?? "") || 0);
  const riel = (cents: number) =>
    khr > 0
      ? "៛" + Math.round((cents / 100) * khr).toLocaleString("en-US")
      : "";
  const { from, to } = range;
  function change(next: Range) {
    if (!next.from || !next.to || next.from > next.to)
      return alert(t("សូមពិនិត្យកាលបរិច្ឆេទ", "Check the date range"));
    setRange(next);
  }
  const departure = (b: Booking) => b.checkout || b.end;
  const stays = db.bookings
    .filter((b) => b.state === 5 && departure(b) >= from && departure(b) <= to)
    .sort((a, b) => departure(b).localeCompare(departure(a)));
  const total = (rate: (b: Booking) => number) =>
    stays.reduce((sum, b) => sum + nights(b) * Math.round(rate(b) * 100), 0);
  const main = total((b) => b.rate),
    other = total(alternate);
  const title = t("របាយការណ៍ហិរញ្ញវត្ថុ", "Financial report");
  const roomNights = t("ចំនួនយប់", "Room nights");
  const shown = second ? other : main;
  const summary: Cell[][] = [
    [
      t("ចំណូលបន្ទប់ប៉ាន់ស្មាន", "Estimated room revenue"),
      usd(shown),
      ...(khr > 0 ? [riel(shown)] : []),
    ],
    [roomNights, stays.reduce((sum, b) => sum + nights(b), 0)],
  ];
  const headers = [
    t("ថ្ងៃចេញ", "Checkout"),
    t("បន្ទប់", "Room"),
    roomNights,
    t("តម្លៃក្នុងមួយយប់", "Nightly rate"),
    t("សរុប", "Total"),
  ];
  const rielHeader = t("សរុប (៛)", "Total (៛)");
  const lines = stays.map((b) => {
    const cents = Math.round(price(b) * 100);
    return [
      departure(b),
      findRoom(db, b.room)?.num ?? b.num ?? "—",
      nights(b),
      usd(cents),
      usd(cents * nights(b)),
    ];
  });
  const rielTotals = stays.map((b) =>
    riel(Math.round(price(b) * 100) * nights(b)),
  );
  const comparison = [
    [t("ចម្បង", "Main"), usd(main), riel(main)],
    [t("ទីពីរ", "Second"), usd(other), riel(other)],
    [t("ផលខុសគ្នា", "Difference"), usd(main - other), riel(main - other)],
  ];
  const note = t(
    "គិតតាមថ្ងៃចេញ។ ការស្នាក់នៅក្នុងថ្ងៃតែមួយគិតមួយយប់។ មិនរាប់ការកក់ ភ្ញៀវកំពុងស្នាក់នៅ ឬការកក់ដែលបានសម្អាតទេ។ ចំណូលនេះមិនបញ្ជាក់ថាបានទទួលប្រាក់ទេ។",
    "Includes stays checked out in this period, with a one-night minimum. Reservations, current guests and cleared records are excluded. Estimates do not confirm payment.",
  );
  function exportReport() {
    download(
      [
        [
          "ICON Hotel",
          title,
          ...(bothPrices ? [mode] : []),
          "USD",
          ...(khr > 0 ? ["$1 = ៛" + khr.toLocaleString("en-US")] : []),
        ],
        [from, to],
        [note],
        ...summary,
        ...(bothPrices
          ? [comparison.flatMap(([l, v, r]) => (khr > 0 ? [l, v, r] : [l, v]))]
          : []),
        [],
        khr > 0 ? [...headers, rielHeader] : headers,
        ...lines.map((line, i) => (khr > 0 ? [...line, rielTotals[i]] : line)),
      ],
      "ICON-" +
        (bothPrices ? (second ? "Second-" : "Main-") : "") +
        from +
        "-" +
        to +
        ".csv",
    );
  }
  const today = period(true),
    month = period(false);
  const preset = (r: Range) => (from === r.from && to === r.to ? "active" : "");
  return (
    <>
      <div className="pageHead">
        <div>
          <h1>
            {title}
            {bothPrices && " · " + mode}
          </h1>
          <p className="muted">
            {date(from)} – {date(to)}
          </p>
        </div>
        <button className="primary" onClick={exportReport}>
          CSV ↓
        </button>
      </div>
      <div className="reportFilters">
        <div className="views flex">
          <button
            className={preset(today)}
            aria-pressed={!!preset(today)}
            onClick={() => setRange(today)}
          >
            {t("ថ្ងៃនេះ", "Today")}
          </button>
          <button
            className={preset(month)}
            aria-pressed={!!preset(month)}
            onClick={() => setRange(month)}
          >
            {t("ខែនេះ", "This month")}
          </button>
        </div>
        <label>
          {t("ចាប់ពី", "From")}
          <input
            name="from"
            type="date"
            required
            value={from}
            onChange={(e) => change({ from: e.target.value, to })}
          />
        </label>
        <label>
          {t("ដល់", "To")}
          <input
            name="to"
            type="date"
            required
            value={to}
            onChange={(e) => change({ from, to: e.target.value })}
          />
        </label>
      </div>
      <div className="stats reportStats">
        {summary.map(([label, value, inRiel], i) => (
          <div key={label} className={"stat s" + (i + 1)}>
            {label}
            <strong>{value}</strong>
            {inRiel && <small className="khrSub">{inRiel}</small>}
          </div>
        ))}
      </div>
      {bothPrices && (
        <div className="comparison">
          {comparison.map(([label, value, inRiel]) => (
            <div key={label}>
              <span>{label}</span>
              <b>
                {value}
                {inRiel && <small className="khrSub">{inRiel}</small>}
              </b>
            </div>
          ))}
        </div>
      )}
      <p className="note muted">
        <Info />
        {note}
      </p>
      <div className="reportBox">
        <h2>
          {t("ការចាកចេញ", "Checked-out stays")}
          <small>{lines.length}</small>
        </h2>
        {lines.length ? (
          <table>
            <thead>
              <tr>
                {headers.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {lines.map((line, i) => (
                <tr key={stays[i].id}>
                  {line.map((cell, j) => (
                    <td key={headers[j]}>
                      {j ? cell : date(String(cell))}
                      {j === line.length - 1 && rielTotals[i] && (
                        <small className="khrSub">{rielTotals[i]}</small>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">
            {t("គ្មានទិន្នន័យក្នុងរយៈពេលនេះ", "No entries for these dates")}
          </p>
        )}
      </div>
    </>
  );
}
