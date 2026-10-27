# DriveEasy — Car Rental Frontend (CP317A Sprint 1)

React + Vite frontend for the Sprint 1 stories, built against the team's `car_rental` MySQL schema.

| Story | What's built | Page |
|---|---|---|
| **UI-1** Vehicle Availability | Pick pickup/return dates → see only cars free for the whole trip. Max rental 30 days; past dates and return-before-pickup are rejected. Shows daily rate, trip total and required licence class. | `/` |
| **UI-2** Filter by Vehicle Type | Type pills (All / Sedan / SUV / Coupe / Truck) + max price per day, cheapest first. | `/` |
| **REP-2** Vehicle Status Management | Staff table with each car's status today (Available / On Hold / Rented / Maintenance) and a Ready / Not ready toggle (`ready_to_rent`). Check out, check in, release hold, flag maintenance (with note), mark repaired. Recent `vehicle_availability` entries listed. | `/staff` |

Booking/sign-in (UI-3) is Sprint 2, so **Reserve** is shown but disabled.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # 17 unit tests, one or more per acceptance criterion
npm run build      # production build in dist/
```

Requires Node 18+.

## Mock data vs. real backend

All backend calls live in **`src/api/client.js`**.

- **No `.env`** → uses an in-browser copy of the sample rows from `car_rental.sql` (`src/api/mockData.js`). Changes are saved in localStorage, so flagging a car on `/staff` removes it from `/` right away. "reset" in the footer restores the sample data.
- **Real backend** → copy `.env.example` to `.env`, set `VITE_API_URL=http://localhost:3000/api`, restart `npm run dev`. The Express server needs `cors()` enabled for `http://localhost:5173`.

## Database additions

Run **`../Database/frontend-additions.sql`** after `car_rental.sql`. It adds two columns:

1. `vehicle.daily_rate`: the schema has no price, but customers need to see one and `rental.total_cost` has to be calculated from something. Sample values are taken from the sample `total_cost` rows (e.g. Corolla $275 / 5 days = $55).
2. `vehicle_availability.note` (optional): the reason a car was flagged for maintenance.

If the team doesn't want `daily_rate`, the frontend still works and shows "Rate shown at booking".

## API contract (for the Node/Express backend)

The API returns **MySQL column names as-is** (snake_case), so the backend can `res.json(rows)`. Dates are `YYYY-MM-DD`. Errors use a non-2xx status with `{ "error": "message" }`.

### `GET /vehicles/available?start=&end=&type=&maxPrice=` (UI-1, UI-2)
Returns `vehicle` rows. Validate first (`400` if `end <= start`, `start` in the past, or more than 30 days).

```sql
SELECT v.*
FROM vehicle v
WHERE v.ready_to_rent = TRUE
  AND (? IS NULL OR v.vehicle_type = ?)                 -- type
  AND (? IS NULL OR v.daily_rate <= ?)                  -- maxPrice
  -- an Available row covers the whole trip
  AND EXISTS (SELECT 1 FROM vehicle_availability a
              WHERE a.license_plate = v.license_plate AND a.status = 'Available'
                AND a.start_date <= :start AND a.end_date >= :end)
  -- no On Hold / Rented / Maintenance row overlaps the trip
  AND NOT EXISTS (SELECT 1 FROM vehicle_availability a
              WHERE a.license_plate = v.license_plate AND a.status <> 'Available'
                AND a.start_date <= :end AND a.end_date >= :start)
  -- no Reserved / Active rental overlaps the trip
  AND NOT EXISTS (SELECT 1 FROM rental r
              WHERE r.license_plate = v.license_plate
                AND r.rental_status IN ('Reserved', 'Active')
                AND r.pickup_date <= :end AND r.return_date >= :start)
ORDER BY v.daily_rate;
```

### `GET /vehicles` (REP-2)
Every vehicle plus its status today:
```sql
SELECT v.*, COALESCE(a.status, 'Unscheduled') AS current_status, a.note AS status_note
FROM vehicle v
LEFT JOIN vehicle_availability a
  ON a.license_plate = v.license_plate AND CURDATE() BETWEEN a.start_date AND a.end_date;
```

### `PATCH /vehicles/:plate/status` (REP-2)
Body `{ "status": "Maintenance", "note": "Brake pads worn" }` → returns the updated vehicle (same shape as `GET /vehicles`).

Allowed changes (anything else → `400`):

| From (status today) | To |
|---|---|
| Available | Rented, Maintenance |
| On Hold | Rented, Available |
| Rented | Available, Maintenance |
| Maintenance | Available |
| Unscheduled (no row covers today) | Available |

How to store it (keeps history; run in a transaction):
1. Find the row covering today (query above).
2. If it started before today, set its `end_date = CURDATE() - INTERVAL 1 DAY`; if it started today, delete it.
3. `INSERT INTO vehicle_availability (license_plate, start_date, end_date, status, note) VALUES (:plate, CURDATE(), :oldEndDate /* or '2026-12-31' */, :status, :note);`

### `PATCH /vehicles/:plate/ready` (REP-2)
Body `{ "ready_to_rent": false }` → `UPDATE vehicle SET ready_to_rent = ? WHERE license_plate = ?`, returns the updated vehicle.

### `GET /availability/recent`
```sql
SELECT * FROM vehicle_availability ORDER BY availability_id DESC LIMIT 10;
```

The same rules are written in plain JavaScript in `src/lib/availability.js`, so the backend can check its results against them.

## Project structure
```
../Database/frontend-additions.sql   daily_rate + note columns
src/
  api/client.js             backend switch (mock ↔ real), the only file doing fetch
  api/mockData.js           sample rows from car_rental.sql
  lib/availability.js       business rules (dates, overlap, filters, status changes)
  lib/availability.test.js
  pages/BrowseVehicles.jsx  UI-1 + UI-2
  pages/StaffVehicles.jsx   REP-2
  components/               VehicleCard, StatusBadge
```

## Notes for the Sprint 1 report
- **Testing:** `npm test` runs on the real sample data: date validation, the 30-day max, inclusive overlap, Rented/Maintenance/not-ready cars hidden, Reserved/Active rentals blocking dates, type and price filters, allowed and blocked status changes. Manual test: flag the CR-V on `/staff`, then confirm it's gone from `/`.
- **Known data limit:** sample availability rows end 2026-12-31, so searches past that date return nothing until more rows are added.
- **Deferred:** staff-only access (needs UI-3 sign-in with the `employee` table, Sprint 2) and the Reserve button (UI-3).
