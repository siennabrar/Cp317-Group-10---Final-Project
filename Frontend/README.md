# DriveEasy — Frontend (CP317A Group 10)

Plain **HTML, CSS and JavaScript**, connected to the Flask backend in `../backend`.

| Story | What's built | Page |
|---|---|---|
| **UI-1** Vehicle Availability | Search by pickup/return date; only cars free for the whole trip are shown, with daily rate and trip total. Max 30 days. | `index.html` |
| **UI-2** Filter by Vehicle Type | Type buttons + max price per day. | `index.html` |
| **UI-3** Sign in and Book | Sign in (customer or staff), create a customer account, reserve a car from the search results. Cars the customer's licence class can't drive are blocked. | `login.html`, `index.html` |
| **UI-4** Rental History | The customer's own rentals grouped as **Upcoming**, **Current** and **Past**. | `my-rentals.html` |
| **UI-5** Cancel Booking *(pulled forward)* | Cancel an upcoming reservation; the car becomes available again. | `my-rentals.html` |
| **REP-1** Staff Dashboard | Staff-only daily view: summary tiles, pickups (with Check out), returns (with Check in), cars on rent right now, upcoming reservations for the next 7 days, and cancelled bookings. Pick any day with the date box. | `dashboard.html` |
| **ADM-1** M-Rental Report | Manager-only: pick a day and see its totals (pickups, returns, cars on rent, cancellations, revenue). No customer names. | `reports.html` → Daily rentals |
| **M-Vehicle Utilization** | Manager-only: pick a date range; utilization %, rentals, days rented and revenue per vehicle type, most-rented type highlighted. | `reports.html` → Vehicle utilization |
| **M-Customer Preferences** | Manager-only: rentals by vehicle type, most rented models, and which types repeat customers (2+ rentals) prefer. Busiest rental periods: bookings and revenue per month for a chosen year, busiest month highlighted. Totals only, no individual customers shown. | `reports.html` → Customer preferences |
| **Staff: change a booking** | Staff and managers search bookings by customer name, email or plate and status. A reserved booking's dates or car can be changed with a live price preview; the backend checks availability and licence class and recalculates the price. Bookings can also be cancelled here. | `bookings.html` |
| **REP-2** Vehicle Status Management | Staff-only fleet table: check out, check in, flag maintenance (note + return date), mark repaired, ready/not ready. | `staff.html` |

## Run it

**1. Start the backend** (from the repo folder):
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python app.py
```
No MySQL on your computer? Put `DB_MODE=sqlite` in `backend/.env` first. It creates a test database with the sample data.

Check it's running: http://127.0.0.1:5000/api/health

**2. Open the frontend** (in a second terminal):
```bash
cd Frontend
python3 -m http.server 8000
```
Then go to http://localhost:8000. Double-clicking `index.html` also works.

If the backend runs somewhere else, change `API_BASE` in `js/config.js`.

## Demo accounts (sample data)

| Who | Email | Password | Sign in as |
|---|---|---|---|
| Customer (G licence) | emily.t@gmail.com | pass1 | Customer |
| Customer (G2 licence) | noah.s@gmail.com | pass2 | Customer |
| Staff | prashant.upad@rental.com | Floor123! | Staff |
| Manager (sees **Reports**) | sienna.brar@rental.com | Manager123! | Staff |

## Files

```
index.html        search + reserve (UI-1, UI-2, UI-3)
login.html        sign in / create account (UI-3)
my-rentals.html   rental history + cancel (UI-4, UI-5)
dashboard.html    daily dashboard, staff only (REP-1)
reports.html      manager reports, manager only (ADM-1, utilization, preferences + busiest months)
bookings.html     find, change or cancel bookings, staff only
staff.html        fleet status, staff only (REP-2)
tests.html        frontend tests + live API checks
css/styles.css
js/config.js      API_BASE (backend address)
js/api.js         every call to the backend + the login session
js/helpers.js     date rules, licence check, rental grouping (tested in tests.html)
js/nav.js         top menu, sign-out, page access checks
js/browse.js  js/login.js  js/rentals.js  js/dashboard.js  js/staff.js  js/reports.js  js/bookings.js   one script per page
```

## How the frontend talks to the backend

- Every request goes through `apiRequest()` in `js/api.js`.
- After sign-in, the backend's token is saved in the browser and sent as `Authorization: Bearer <token>`.
- Errors from the backend (`{"error": "...", "field": "..."}`) are shown on the page, and the matching form field is highlighted.
- If the token expires (401), the user is sent back to sign in.
- Pages check who is signed in: `my-rentals.html` needs a customer; `dashboard.html` and `staff.html` need an employee. Staff land on the dashboard after signing in. The backend also checks this on every request.

| Page action | Endpoint |
|---|---|
| Search | `GET /api/vehicles/available?start_date&end_date&vehicle_type&max_daily_rate` |
| Sign in / create account | `POST /api/auth/login`, `POST /api/auth/register` |
| Reserve | `POST /api/rentals` |
| My rentals / cancel | `GET /api/rentals/mine`, `POST /api/rentals/{id}/cancel` |
| Fleet table | `GET /api/vehicles/status` |
| Daily dashboard | `GET /api/reports/daily-rentals?date=` (selected day + next 7 days), `GET /api/vehicles/status` |
| Manager: daily rentals | `GET /api/reports/daily-rentals?date=` (only the totals are shown) |
| Manager: vehicle utilization | `GET /api/reports/vehicle-utilization?start_date&end_date` |
| Manager: customer preferences | `GET /api/reports/customer-preferences` |
| Manager: busiest months | `GET /api/reports/busiest-periods?year=` |
| Staff: find bookings | `GET /api/rentals?status=&q=` |
| Staff: change a booking | `PATCH /api/rentals/{id}` with any of `pickup_date`, `return_date`, `license_plate` |
| Staff: cancel a booking | `POST /api/rentals/{id}/cancel` |
| Check out / check in | `POST /api/rentals/{id}/check-out`, `POST /api/rentals/{id}/check-in` |
| Flag / repaired / ready | `POST /api/vehicles/{plate}/maintenance`, `POST /api/vehicles/{plate}/repaired`, `PATCH /api/vehicles/{plate}/ready` |

## Testing

- **`tests.html`**: 23 tests of the page logic (date rules, licence check, Upcoming/Current/Past grouping, who can cancel, report totals with no customer names, booking changes and price preview). When the backend is running, it also runs 11 live API checks, including floor staff being refused the manager reports and customers being refused the staff booking search. Expected: **34 passed, 0 failed**.
- **Manual test cases** (all passed against the backend in SQLite mode):

| # | Story | Steps | Expected |
|---|---|---|---|
| 1 | UI-3 | Search while signed out, click "Sign in to reserve" | Goes to sign-in, then back to the same search |
| 2 | UI-3 | Sign in with a wrong password | "Invalid email or password." |
| 3 | UI-3 | Create an account with password "short" | Password rule error, field highlighted |
| 4 | UI-3 | As Emily (G), look at the F-750 (needs D) | Button says "Needs a D licence (you have G)" |
| 5 | UI-3 | As Emily, reserve the Corolla | "Booked! Reservation #…", car disappears from search |
| 6 | UI-4 | Open My rentals | New booking under Upcoming, older ones under Current/Past |
| 7 | UI-5 | Cancel the upcoming booking | Moves to Past as Cancelled; car is searchable again |
| 8 | Security | Open `staff.html` as a customer | Sent to staff sign-in |
| 9 | REP-2 | As staff, check out a booking that starts today | Status On Hold → Rented |
| 10 | REP-2 | Check it back in | Status Available, marked Not ready |
| 11 | REP-2 | Flag a car for maintenance | Status Maintenance, note shown, car hidden from search |
| 12 | REP-2 | Mark it repaired | Back to Available |
| 13 | REP-1 | Sign in as staff | Lands on the dashboard with today's pickups, returns, cars on rent and upcoming reservations |
| 14 | REP-1 | Click Check out on today's pickup, then Check in on today's return | Pickup shows On rent; return shows Returned |
| 15 | REP-1 | Change the day to 3 days ahead | That day's pickups shown; "On rent right now" hidden |
| 16 | REP-1 | Open `dashboard.html` as a customer | Sent to staff sign-in |
| 17 | Manager | Sign in as the manager | Menu shows **Reports**; menu says "(manager)" |
| 18 | ADM-1 | Reports → Daily rentals, pick a day | That day's totals; no customer names |
| 19 | Utilization | Reports → Vehicle utilization, change the dates, Update | Table and bars refresh; most-rented type highlighted; "To" before "From" shows an error |
| 20 | Preferences | Reports → Customer preferences | Rentals by type, top models, repeat-customer preferences; no names |
| 21 | Security | Open `reports.html` as floor staff, then as a customer | Staff: back to dashboard with "Reports are for manager accounts only"; customer: sent to staff sign-in |
| 22 | Bookings | As staff, Bookings → search "emily" → Change → pick the CR-V and add 2 days | Price preview updates; after saving: "Price $110 → $320" and the row shows the new car and dates |
| 23 | Bookings | Change Emily's booking to the F-750 (needs a D licence) | Error: licence class G does not permit this vehicle; nothing saved |
| 24 | Bookings | Open Change and save without changing anything | "Nothing has changed yet" |
| 25 | Bookings | Cancel a reserved booking | Toast "Booking #… cancelled"; it leaves the Reserved list |
| 26 | Busiest | As manager, Reports → Customer preferences | Busiest rental periods for 2026 shows July highlighted (4 bookings) |
| 27 | Security | Open `bookings.html` as a customer | Sent to staff sign-in |
