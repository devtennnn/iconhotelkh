# ICON Hotel

Open `public/index.html` directly in a current Chrome browser. The production JavaScript, fonts, icons and styling are included. No server or installation is needed to run the app.

## Existing records

Keep using the original file path, browser and browser profile. The app continues to use the browser storage keys `iconHotel`, `hotelView` and `lang`. Moving the file, using a different profile or clearing browser storage can make records unavailable. Invoices also use `iconHotelProfile` (hotel details printed on every invoice) and `iconHotelInvoices` (extra charges, discounts and payments per booking). These are kept apart from the hotel records and never change bookings or reports. The application ZIP contains code and assets only. It does not include the hotel's browser data.

Active bookings use current room rates. Completed stays use the rates saved at checkout. Reports include checked-out stays, calculated by checkout date and a one-night minimum. Revenue is an estimate. The two views are alternative prices for the same stays. Do not add them together.

## Staff sign-in

The first time the app opens in a browser profile, it asks you to create the administrator account. The administrator then adds the other staff on the **Users** page.

| Role | Pages | Can do |
| --- | --- | --- |
| Admin | Everything | All actions, rooms and settings, staff accounts |
| Reception | Rooms, Bookings, Guests | New bookings, check-in and check-out, room status, invoices |
| Accountant | Bookings, Guests, Reports | Reports and CSV, invoice payments and hotel invoice details. Bookings are view-only |

Accounts are stored in this browser under `iconHotelUsers`. Passwords are kept only as salted PBKDF2 hashes. A sign-in lasts until the browser or tab is closed. At least one active admin is always kept. This separates staff duties on a shared computer. It does not protect the data from someone who can use the browser's developer tools or copy the browser profile, so keep the computer itself secured. If every admin password is forgotten, clearing `iconHotelUsers` in the browser storage restarts the first-time setup without touching hotel records.

Each account also has **Prices shown**: Main only, Second only, or Main and Second. New Reception accounts default to Main only. Admin and Accountant accounts default to Main and Second. Only accounts that see both rates get the Main/Second switch. Others always see their one rate, and the other rate is left off their screens, invoices and reports. Admins change this per account under Users → Edit.

## Shifts

The hotel runs three shifts: Morning 08:00–16:00, Afternoon 16:00–00:00 and Night 00:00–08:00. An admin can give each staff account a fixed shift on the Users page. The header always shows the current shift and the staff assigned to it.

Every check-in, new booking, booking edit, check-out, cancellation, room status change and invoice payment is recorded with the staff member, time and shift in `iconHotelLog`. A booking's details window shows its history. Payments are recorded one at a time on the invoice, with the amount and method. Removing a payment is also recorded.

The **Shifts** page is the handover report for any day and shift. It shows check-ins, check-outs, new bookings, payments taken by method, the staff on duty and every recorded action. Print it on A4 for both staff to sign. Actions taken before this feature was added are not in the log. Payments entered on older invoices appear as a single payment without a time or staff name. Night shift work just after midnight belongs to the new date, so the Night shift on 20 December runs from 00:00 to 08:00 on 20 December.

## Development

Use a recent Node.js release with npm. Run these commands in this directory.

- `npm ci` installs the locked dependencies.
- `npm run dev` watches TypeScript changes and rebuilds the local bundle. Reload the page to see changes.
- `npm run build` runs strict type checking and builds the offline production bundle.
- `npm test` runs the booking, storage compatibility and staff sign-in tests with isolated Chrome profiles. Install Google Chrome first.

## Folders

| Folder | Contents |
| --- | --- |
| `public/` | The website exactly as it is served: `index.html`, plus `css/`, `js/` (the built `hotel.bundle.js`), `fonts/`, `images/` and `licenses/` |
| `src/` | React and TypeScript source. `npm run build` bundles it into `public/js/hotel.bundle.js` |
| `tests/` | Browser tests run by `npm test`, and `preview.cjs` for layout screenshots |
| `docs/screenshots/` | Desktop and mobile screenshots of the app |

There is no backend: every record is kept in the browser's storage.

Edit `public/css/base.css` and `public/css/hotel.css` for styles. Regenerate `public/js/hotel.bundle.js` with the build command after editing the source.

## Deployment

Every push to `main` on GitHub deploys the site to Cloudflare at https://iconhotelkh.limchilong-kh.workers.dev. Cloudflare does not rebuild the source: it publishes the committed `public/js/hotel.bundle.js`, so run `npm run build` and commit the bundle before pushing. `wrangler.jsonc` uploads only the `public/` folder. Each browser keeps its own data, so records entered on the website stay in that browser.
