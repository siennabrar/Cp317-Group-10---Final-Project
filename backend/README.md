# Car Rental Backend (CP317A)

Python (Flask) API for the car rental system. Data is stored in MySQL.

## Run
1. Build the database in MySQL: run `../Database/Database.sql` (it creates the tables and sample data in one go).
2. Copy `.env.example` to `.env` and fill in `DB_PASSWORD` and `SECRET_KEY`.
3. Install and start:

```
python3 -m venv .venv
source .venv/bin/activate        (Windows: .venv\Scripts\activate)
pip install -r requirements.txt
python app.py
```

Check: http://127.0.0.1:5000/api/health

No MySQL? Add `DB_MODE=sqlite` to `.env`. A local file database with the same sample data is created on first run (testing only).

Tests: `python -m unittest discover -s tests -t .`

## Sample logins
| Who | Email | Password |
|---|---|---|
| Manager | sienna.brar@rental.com | Manager123! |
| Floor staff | prashant.upad@rental.com | Floor123! |
| Floor staff | saiel.green@rental.com | Floor456! |
| Customer | emily.t@gmail.com | pass1 |

## Endpoints
| Method and path | Who | What it does |
|---|---|---|
| POST /api/auth/register | public | Customer sign-up |
| POST /api/auth/login | public | Login (`account_type`: customer or employee) |
| GET /api/auth/me | logged in | Current user |
| GET /api/vehicles/available | public | Search by `start_date`, `end_date`, `vehicle_type`, `max_daily_rate` |
| POST /api/rentals | customer | Reserve a car |
| GET /api/rentals | staff | Find bookings (`?status=Reserved&q=` name, email or plate) |
| PATCH /api/rentals/{id} | staff | Change a reserved booking's dates or car |
| POST /api/rentals/{id}/cancel | customer, staff | Cancel a reserved booking |
| GET /api/vehicles/status | staff | Status of every car today |
| POST /api/rentals/{id}/check-out | staff | Hand the car to the customer |
| POST /api/rentals/{id}/check-in | staff | Car returned |
| POST /api/vehicles/{plate}/maintenance | staff | Flag for maintenance |
| POST /api/vehicles/{plate}/repaired | staff | End maintenance |
| PATCH /api/vehicles/{plate}/ready | staff | Mark ready or not ready |
| GET /api/reports/daily-rentals | staff | Daily rentals (`?date=`) |
| GET /api/reports/vehicle-utilization | manager | Utilization by vehicle type |
| GET /api/reports/customer-preferences | manager | Customer preferences (totals only, no names) |
| GET /api/reports/busiest-periods | manager | Bookings per month and the busiest month (`?year=`) |
