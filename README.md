# ICON Hotel

Open https://iconhotelkh.limchilong-kh.workers.dev in a current browser. Every computer and phone sees the same hotel records, which are kept in a Cloudflare D1 database. An internet connection is needed: without one, nothing can be saved and the app says so. The browser itself only remembers the language and the Main/Second choice.

## Records

The database holds rooms, bookings, invoice charges and payments, the hotel details printed on invoices, staff accounts and the activity log. When two staff members change the same booking or room at the same time, the second save is refused, the latest data is shown, and that person tries again. The server also refuses a double booking of the same room, even from a screen that is out of date. Each screen refreshes every 30 seconds while no window is open.

Active bookings use current room rates. Completed stays use the rates saved at checkout. Reports include checked-out stays, calculated by checkout date and a one-night minimum. Revenue is an estimate. The two views are alternative prices for the same stays. Do not add them together.

## Staff sign-in

The first time the app opens with an empty database, it asks you to create the administrator account and adds 16 sample rooms. The administrator then adds the other staff on the **Users** page.

| Role | Pages | Can do |
| --- | --- | --- |
| Admin | Everything | All actions, rooms and settings, staff accounts |
| Reception | Rooms, Dashboard, Bookings, Guests, Shifts, Attendance (QR code only) | New bookings, check-in and check-out, room status, invoices |
| Accountant | Dashboard, Bookings, Guests, Shifts, Attendance, Reports, Employees, Payroll | Reports and CSV, invoice payments and hotel invoice details. Bookings are view-only |

Accounts are stored in the database. The server checks passwords, which are kept only as salted PBKDF2 hashes, and checks the role on every request, so the rules hold even for someone using the browser's developer tools. After five wrong passwords an account is locked for 15 minutes. A sign-in ends when the browser is closed, after about 12 hours without use, or when an admin disables the account or changes its password. At least one active admin is always kept, and admins cannot disable or delete their own account.

Each account also has **Prices shown**: Main only, Second only, or Main and Second. New Reception accounts default to Main only. Admin and Accountant accounts default to Main and Second. Only accounts that see both rates get the Main/Second switch. Others always see their one rate: the server never sends them the other one. Booking rates are always taken from the room by the server. The server also works out each check-out amount in the shift log at both rates, and sends each account only the one it may see. Admins change this per account under Users → Edit.

## Dashboard

Admin and Accountant accounts open on the **Dashboard**. Reception starts on Rooms and can also open the Dashboard. The Dashboard shows:
- **Today:** occupancy and arrivals.
- **This month so far:** room nights and room revenue, each compared with the same days of last month.
- **Rooms taken each night:** a chart for the whole month. Nights still to come count current guests and reservations.
- **Payments received:** money recorded on invoices, today and this month, split into Cash and KHQR / Bank. Card appears only once a card payment has been taken that month.
- **Recent bookings.**
- **Room status now.**
- **Rooms and revenue by room type.**

Revenue counts checked-out stays, exactly as on the Reports page, at the rate the account sees (Main or Second).

## Shifts

The hotel runs three shifts: Morning 08:00–16:00, Afternoon 16:00–00:00 and Night 00:00–08:00. An admin can give each staff account a fixed shift on the Users page. The header always shows the current shift and the staff assigned to it.

Every check-in, new booking, booking edit, check-out, cancellation, room status change and invoice payment is recorded by the server with the staff member, time and shift (Cambodia time), together with the change itself. A booking's details window shows its history. Payments are recorded one at a time on the invoice, with the amount and method. Removing a payment is also recorded.

The **Shifts** page is the handover report for any day and shift. It shows check-ins, check-outs, new bookings, payments taken by method, the staff on duty and every recorded action. Print it on A4 for both staff to sign. Night shift work just after midnight belongs to the new date, so the Night shift on 20 December runs from 00:00 to 08:00 on 20 December.

## Attendance

Employees record when they arrive and leave with their own phone. They have no sign-in account.

1. **Link a phone once:** Attendance → Phones → Link phone. The employee scans the code with their phone camera. It works once, within 15 minutes. Each employee has one phone; linking a new one replaces the old one. Always scan with the same camera app, because the link is kept in the browser that app opens.
2. **Each day:** show Attendance → QR code on the reception screen. The employee scans it, takes a photo of the workplace and presses In or Out. The code changes every 30 seconds. After scanning there are 5 minutes to finish.

The server checks the linked phone, the code and the distance from the hotel, and uses its own clock. Arriving 15 minutes or more after the employee's start time counts as late (the hours are set on the Employees page, the limit under Attendance → Setup). Each entry keeps the IP address, phone model, location and photo. A browser cannot read a phone's name: Android gives the model, an iPhone only "iPhone". Photos are deleted from the database after 90 days; copies already sent to Telegram stay there.

**Covering another shift:** on the Day tab, open the date, press Change hours next to the employee and choose the shift they work that day. It can be done before or after the work; lateness is worked out again. If nobody has done this yet, arriving more than 4 hours from the usual start is marked "Outside usual hours", not late. The night shift belongs to the date it ends on, so choose that date.

Reception can only show the QR code. Admin and Accountant see the records, add missing ones by hand and remove wrong ones; both are recorded with their name. Only Admin changes the setup. On the Payroll page, **Fill days from attendance** fills in days worked and days off.

**Telegram:** create a bot with @BotFather and add it to the staff group. In Cloudflare, open the Worker → Settings → Variables and Secrets and add a **Secret** named `TELEGRAM_BOT_TOKEN`. Then use Find group and Save and send a test under Attendance → Setup.

## Development

Use a recent Node.js release with npm. Run these commands in this directory.

- `npm ci` installs the locked dependencies.
- `npm start` runs the site and API on this computer at http://localhost:8787 with a local, empty database. Apply the schema to it first with `npx wrangler d1 migrations apply DB --local`.
- `npm run dev` watches TypeScript changes and rebuilds the bundle. Reload the page to see changes.
- `npm run build` type-checks the app and the server, then builds `public/js/hotel.bundle.js` and `public/js/scan.bundle.js` (the page employees open by scanning).
- `npm test` runs the API rules, booking and staff sign-in tests. Each test starts its own local server with a fresh database, so the real data is never touched. Install Google Chrome first.

## Folders

| Folder | Contents |
| --- | --- |
| `public/` | The website exactly as it is served: `index.html`, plus `css/`, `js/` (the built `hotel.bundle.js`), `fonts/`, `images/` and `licenses/` |
| `src/` | React and TypeScript source. `npm run build` bundles it into `public/js/hotel.bundle.js`. `model.ts` and `auth.ts` are shared with the server |
| `worker/` | The backend: a Cloudflare Worker that serves `/api/*`, checks sign-in and roles, and reads and writes the database |
| `migrations/` | The database tables, as numbered SQL files |
| `tests/` | `api.cjs` (server rules), browser tests, `run.cjs` (runs them all) and `preview.cjs` for layout screenshots |
| `docs/screenshots/` | Desktop and mobile screenshots of the app |

Edit `public/css/base.css` and `public/css/hotel.css` for styles. Regenerate `public/js/hotel.bundle.js` with the build command after editing the source.

## Deployment

Every push to `main` on GitHub deploys to Cloudflare at https://iconhotelkh.limchilong-kh.workers.dev: it applies any new files in `migrations/` to the database, then deploys the Worker and the `public/` folder. Cloudflare does not rebuild the app: it publishes the committed `public/js/hotel.bundle.js`, so run `npm run build` and commit the bundles before pushing. `npm run deploy` does the same deployment from this computer.

Never edit a migration that has already been applied. Add a new numbered file instead. Cloudflare D1 keeps a history of the database (30 days on the paid Workers plan, 7 days on the free plan), so it can be restored to any minute in that time with `npx wrangler d1 time-travel restore iconhotel-db --timestamp=<time>`.
