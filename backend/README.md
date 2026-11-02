# Car Rental System - Backend (CP317A)

Flask + MySQL REST API. JSON in, JSON out. After login, send `Authorization: Bearer <token>`.

## Setup
```bash
python -m venv .venv && source .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -r requirements.txt
# Build the database first: run car_rental.sql, then additions.sql (WARNING: car_rental.sql drops/recreates car_rental)
cp .env.example .env                                   # edit DB_PASSWORD and SECRET_KEY
python app.py                                          # check http://127.0.0.1:5000/api/health
```
Needs MySQL 8.0.16+. Tests (no MySQL needed): `python -m unittest discover -s tests -t .`

## Endpoints
| Method & path | Who | Purpose |
|---|---|---|
| POST /api/auth/register | public | Customer sign-up |
| POST /api/auth/login | public | `{email, password, account_type: "customer" or "employee"}` -> token |
| GET /api/auth/me | logged in | Current user |
| GET /api/vehicles/available | public | Search cars: `start_date`, `end_date`, optional `vehicle_type`, `max_daily_rate`. Returns daily rate, total cost, licence requirement |
| POST /api/rentals | customer | Reserve: `license_plate`, `pickup_date`, `return_date` |
| GET /api/rentals/mine | customer | Rental history |
| GET /api/vehicles/status | staff | Every vehicle's status today (Available / On Hold / Rented / Maintenance) |
| POST /api/rentals/{id}/check-out | staff | Reserved -> Active |
| POST /api/rentals/{id}/check-in | staff | Active -> Completed (car becomes "not ready") |
| POST /api/vehicles/{plate}/maintenance | staff | Flag for maintenance: optional `note`, `start_date`, `end_date` (default 30 days) |
| POST /api/vehicles/{plate}/repaired | staff | End maintenance (record kept as history) |
| PATCH /api/vehicles/{plate}/ready | staff | `{"ready_to_rent": true/false}` |
| GET /api/reports/daily-rentals | manager | Daily rentals (`?date=`) |
| GET /api/reports/vehicle-utilization | manager | Utilisation by vehicle type (`?start_date&end_date`) |
| GET /api/reports/customer-preferences | manager | Most-rented types/models, each customer's favourite type |

Errors: `{"error": "message"}` with status 400/401/403/404/409.

If the frontend is opened as a file (index.html), set `CORS_ORIGINS=*` in `.env`.

## Rules
* Licence: G2 < G < D < AZ; a higher class can rent anything a lower class can.
* Cost = `daily_rate` x days (return - pickup; same day = 1 day). Maximum rental: 30 days.
* A car is unavailable if a Reserved/Active rental or a non-"Available" row in `vehicle_availability` overlaps the dates. The return day counts as occupied.
* Double booking is prevented by locking the vehicle row during booking.
* Passwords are salted hashes; the SHA2 sample passwords are upgraded on first login.
