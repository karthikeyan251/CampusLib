# CampusLib

CampusLib is a local web application for a campus library. Students can find and reserve books, library staff can issue and return them, and administrators can manage student access and view reports.

## Run CampusLib

Install Node.js 24 or newer. Open PowerShell in the CampusLib folder and run:

```powershell
Copy-Item .env.example .env
# Set LIBRARIAN_PASSWORD and ADMIN_PASSWORD privately in .env.
npm.cmd ci
npm.cmd start
```

Open [CampusLib](http://localhost:3000). Select a role before signing in. Students can choose **Create student account** and enter their own details. The librarian signs in as `librarian@gmail.com` and the admin signs in as `admin@gmail.com`, using the passwords configured on the server. Use **Back** to change roles.

The sample catalog contains twelve books when `SEED_CATALOG=1` and the database is empty. Local changes persist in `data/campuslib.sqlite`.

## Features by area

| Area | What CampusLib does |
| --- | --- |
| Accounts | Student registration and editable profile. JWT access cookies, bcrypt password hashing, rotating refresh tokens, sign-out across devices, student blocking and reactivation, and single-use password reset links by email when SMTP is configured. |
| Catalog | Staff can add, edit, or archive books, with title, author, ISBN, category, publication year, shelf, copy count, and optional HTTPS cover image. Search covers title, author, ISBN, and category. Filters, sorting, pagination, CSV import, ISBN lookup, and a reference-only flag are available. Archiving preserves existing loan and fine history. |
| Lending | Staff enter a roll number and ISBN to issue a 14-day loan. A student can borrow up to three books. Issuing is blocked by an overdue loan or a pending fine balance above ₹50. An eligible loan can be renewed once for seven days. Another student's reservation prevents renewal. |
| Reservations | When there are zero available copies, students can join an ordered queue. A returned copy goes on hold for the first eligible student, with a 48-hour collection window. Students can view their position or cancel. Expiry and cancellation release the hold to the next student. |
| Fines | Returns cost ₹2 per started day overdue. CampusLib uses demo penalties of ₹100 for damage and ₹300 for loss. A lost copy is removed from inventory. Staff can record payment, admins can waive a fine with a reason, and paid fines have downloadable PDF receipts. |
| Dashboards | Students see loans, history, reservations, and fines. Staff see today's issues and returns, overdue loans, and the pickup queue. Admins see usage charts, active student and collected-fine totals, CSV export, and the audit log. Active students are unblocked student accounts. |
| Notifications | In-app reminders for loans due within two days, overdue loans, and reservation pickups. With SMTP enabled, node-cron checks for email reminders every 15 minutes and emails librarians an overdue report at 08:00 library time. |
| Extras | Student reviews and ratings, category-based recommendations from borrowing history, new arrivals, dark mode, and requests for missing books. |

## Optional connections

Copy `.env.example` to `.env` and edit it for your setup. Run `npm.cmd start` to use those settings. Keep the app running for scheduled jobs.

- **SMTP.** Set `SMTP_URL`, `MAIL_FROM`, and `APP_URL`. Reset links last 30 minutes. Successful reset revokes existing sessions.
- **Google Books.** Click **Look up ISBN** on the Add or Edit Book form. This needs internet access. Set `GOOGLE_BOOKS_KEY` if needed for your API quota. [Google Books API documentation](https://developers.google.com/books/docs/v1/using)
- **Razorpay.** Set `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` with test credentials and enable capture in the Razorpay test dashboard. Checkout verifies the signature and captured payment before updating the fine. [Razorpay Standard Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/)
- **ISBN scanning.** A USB scanner can type an ISBN into the issue or return search field. The camera buttons require a browser with BarcodeDetector and camera permission. Return scanning finds matching active loans so staff can choose the right borrower.
- **Fresh library.** Set `SEED_CATALOG=0` and use a new `DB_PATH`. To create a staff account on startup, set `STAFF_EMAIL`, `STAFF_PASSWORD`, `STAFF_ROLE` and optionally `STAFF_NAME`. Change the staff variables to create another account and restart. Use a stable random `JWT_SECRET` for sessions across restarts.

## How the code fits together

- `public/` contains the responsive interface, including catalog, forms, dark mode, and dashboards.
- `server.mjs` routes HTTP requests and checks the user's role before running an action.
- `auth.mjs` hashes passwords and manages JWT access, refresh sessions, and reset links.
- `db.mjs` defines the SQLite schema and optional demo data. SQLite runs inside Node.js. This build uses application-side one-edit typo matching, including adjacent transpositions, in place of MySQL FULLTEXT. Search scans the catalog, which suits a small local deployment.
- `circulation.mjs` applies lending, inventory, reservation, and fine rules. Related database updates run in a transaction.
- `models.mjs` handles catalog validation, CSV imports, dashboard queries, and reporting.
- `integrations.mjs` handles scheduled mail, ISBN lookup, checkout, and PDF generation.

Run `npm.cmd test` for the integration test. It starts a temporary database and tests data access across all three roles, circulation, reservation expiry, fines, paid receipts, account blocking, and sign-out from all devices.

## Deploy a public demo on Render

The repository contains a Render Blueprint in `render.yaml`. In a Render workspace, choose **New → Blueprint** and connect this GitHub repository. The Blueprint starts the Node.js server with HTTPS-only cookies and a generated JWT secret. Render supplies the public origin through `RENDER_EXTERNAL_URL`.

Set `LIBRARIAN_PASSWORD` and `ADMIN_PASSWORD` in the Render service environment to enable the fixed staff accounts. Keep these passwords out of Git. Students create their own accounts. It uses an in-memory SQLite database that resets when the service restarts. Keep real student data and external integration credentials out of this demo. A persistent deployment requires a separate configuration with a persistent disk or database. Render's free services can also sleep after inactivity, so the first request may take about a minute.

[Render Blueprint documentation](https://render.com/docs/blueprint-spec) · [Free service limits](https://render.com/docs/free)
