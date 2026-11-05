# DriveEasy — Car Rental Frontend (CP317A Sprint 1)

Plain **HTML, CSS and JavaScript**. There's no npm, framework or build step.
It talks to the **Flask backend** in the `Backend` folder.

| Story | What's built | Page |
|---|---|---|
| **UI-1** Vehicle Availability | Pick pickup/return dates → see only cars free for the whole trip. Max rental 30 days; past dates and return-before-pickup are rejected. Shows daily rate, trip total and required licence class. | `index.html` |
| **UI-2** Filter by Vehicle Type | Type buttons (All / Sedan / SUV / Coupe / Truck) + max price per day. | `index.html` |
| **UI-3** Sign In and Book | Customers sign in or create an account, then reserve a car. Booked cars disappear from search. | `login.html`, `index.html` |
| **REP-2** Vehicle Status Management | Staff sign in, then see each car's status today (Available / On Hold / Rented / Maintenance), check out a reservation, check in a rental, flag maintenance (with note), mark repaired, and toggle Ready / Not ready. | `staff.html` |

## Run it (2 steps)

1. **Start the backend** (Terminal, inside the `Backend` folder). For the first run:
   ```
   pip3 install -r requirements.txt
   cp .env.example .env
   echo "DB_MODE=sqlite" >> .env
   ```
   Then every time:
   ```
   python3 app.py
   ```
   Leave that window open. Check http://127.0.0.1:5000/api/health shows `ok`.
   (For MySQL instead of the test database, see the backend README.)
2. **Open the frontend**: double-click **`index.html`**.
   If your browser blocks it, run `python3 -m http.server 8000` inside the `Frontend` folder and open http://localhost:8000.

## Try the whole flow

1. Browse cars → **Sign in** → **Create an account** (licence number like `A1234-56789-01234`, password with a letter and a number).
2. Search dates, filter by type, click **Reserve this car**. The car disappears from the results.
3. To check a car out today: reserve it with a **pickup date of today**, sign out, then sign in as staff on the **Staff** tab (test database only: `Prashant.upad@rental.com` / `Floor123!`).
4. On **Staff · Fleet**: the car shows **On Hold** → **Check out** → **Rented** → **Check in**.
5. Flag a car for maintenance with a note: it vanishes from customer search until **Mark repaired**.

## Backend or sample data

At the top of **`js/api.js`**:

```js
var API_URL = 'http://127.0.0.1:5000/api';   // uses the Flask backend
var API_URL = '';                             // uses sample data saved in the browser
```

Sample-data mode works without the backend (search, filter and staff pages only; sign-in and booking need the backend). `tests.html` always runs on the sample data.

`js/api.js` is the only file that talks to the backend. It translates the pages' simple calls into the Flask endpoints:

| Page action | Backend call |
|---|---|
| Search / filter | `GET /api/vehicles/available?start_date&end_date&vehicle_type&max_daily_rate` |
| Sign in / register | `POST /api/auth/login`, `POST /api/auth/register` |
| Reserve | `POST /api/rentals` |
| Staff fleet list | `GET /api/vehicles/status` |
| Check out / Check in | `POST /api/rentals/{id}/check-out`, `/check-in` |
| Flag maintenance / Mark repaired | `POST /api/vehicles/{plate}/maintenance`, `/repaired` |
| Ready toggle | `PATCH /api/vehicles/{plate}/ready` |

## Files

```
Frontend/
  index.html        customer page (UI-1, UI-2, UI-3)
  login.html        sign in / create account (UI-3)
  staff.html        staff page (REP-2)
  tests.html        acceptance tests on the sample data, open in a browser
  css/styles.css    all styling
  js/rules.js       business rules: dates, availability, filters, status changes
  js/mockData.js    sample rows (used only when API_URL is empty)
  js/api.js         the only file that talks to the backend (+ sign-in state, shared helpers)
  js/browse.js      code for index.html
  js/login.js       code for login.html
  js/staff.js       code for staff.html
```

## Notes for the Sprint 1 report
- **Testing:** `tests.html` runs 17 acceptance tests on the sample data (dates, 30-day max, overlap, hidden cars, filters, status changes). The backend has 34 automated API tests (`python3 -m unittest discover -s tests -t .`). Manual end-to-end test: reserve a car on the customer page, search the same dates again, and confirm it is gone.
- **Known limits:** the staff page has no "recent availability entries" list (the backend has no such endpoint, so the panel is hidden); **Release hold** is not supported by the backend; check-out needs a customer reservation (no walk-ups); rental history and cancelling are Sprint 2 (UI-4, UI-5).
