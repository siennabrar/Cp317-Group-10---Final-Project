from datetime import date, datetime
from decimal import ROUND_HALF_UP, Decimal

from . import db
from .errors import ApiError

LICENSE_RANK = {"G2": 1, "G": 2, "D": 3, "AZ": 4}
BLOCKING_RENTAL_STATUSES = ("Reserved", "Active")
MAX_RENTAL_DAYS = 30


def today():
    return date.today()


def to_date(value):
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(str(value)[:10])


def money(value):
    if value is None:
        return None
    return float(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def can_drive(customer_class, required_class):
    return LICENSE_RANK[customer_class] >= LICENSE_RANK[required_class]


def rental_days(pickup, return_):
    return max(1, (return_ - pickup).days)


def compute_cost(daily_rate, pickup, return_):
    cost = Decimal(str(daily_rate)) * rental_days(pickup, return_)
    return cost.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def validate_rental_window(pickup, return_):
    if return_ < pickup:
        raise ApiError(400, "Return date cannot be before the pickup date.", "return_date")
    if pickup < today():
        raise ApiError(400, "Pickup date cannot be in the past.", "pickup_date")
    if (return_ - pickup).days > MAX_RENTAL_DAYS:
        raise ApiError(400, f"Rentals cannot be longer than {MAX_RENTAL_DAYS} days.", "return_date")


def vehicle_out(row, start=None, end=None):
    out = {
        "license_plate": row["license_plate"],
        "vehicle_type": row["vehicle_type"],
        "license_requirement": row["license_requirement"],
        "make": row["make"],
        "model": row["model"],
        "year": row["year"],
        "daily_rate": money(row["daily_rate"]),
    }
    if start and end:
        out["rental_days"] = rental_days(start, end)
        out["total_cost"] = float(compute_cost(row["daily_rate"], start, end))
    return out


RENTAL_SELECT = """
SELECT r.rental_id, r.customer_id, c.first_name AS customer_first_name,
       c.last_name AS customer_last_name, r.license_plate, v.make, v.model,
       v.vehicle_type, v.year, r.employee_id, r.pickup_date, r.return_date,
       r.total_cost, r.rental_status
FROM rental r
JOIN customer c ON c.customer_id = r.customer_id
JOIN vehicle  v ON v.license_plate = r.license_plate
"""


def rental_out(row):
    return {
        "rental_id": row["rental_id"],
        "customer_id": row["customer_id"],
        "customer_name": f"{row['customer_first_name']} {row['customer_last_name']}",
        "license_plate": row["license_plate"],
        "vehicle": f"{row['year']} {row['make']} {row['model']}",
        "make": row["make"],
        "model": row["model"],
        "vehicle_type": row["vehicle_type"],
        "employee_id": row["employee_id"],
        "pickup_date": to_date(row["pickup_date"]).isoformat(),
        "return_date": to_date(row["return_date"]).isoformat(),
        "total_cost": money(row["total_cost"]),
        "rental_status": row["rental_status"],
    }


def get_rental(rental_id):
    row = db.query_one(RENTAL_SELECT + " WHERE r.rental_id = %s", (rental_id,))
    return rental_out(row) if row else None


def rental_conflicts(plate, start, end, exclude_rental_id=None):
    sql = ("SELECT rental_id FROM rental WHERE license_plate = %s "
           "AND rental_status IN ('Reserved', 'Active') "
           "AND pickup_date <= %s AND return_date >= %s")
    params = [plate, end.isoformat(), start.isoformat()]
    if exclude_rental_id is not None:
        sql += " AND rental_id <> %s"
        params.append(exclude_rental_id)
    return db.query_all(sql, params)


def block_conflicts(plate, start, end):
    return db.query_all(
        "SELECT availability_id FROM vehicle_availability WHERE license_plate = %s "
        "AND status <> 'Available' AND start_date <= %s AND end_date >= %s",
        (plate, end.isoformat(), start.isoformat()))


def search_available(start, end, vehicle_type=None, max_daily_rate=None):
    clauses, params = [], []
    if start <= today():
        clauses.append("v.ready_to_rent = 1")
    if vehicle_type:
        clauses.append("v.vehicle_type = %s")
        params.append(vehicle_type)
    if max_daily_rate is not None:
        clauses.append("v.daily_rate <= %s")
        params.append(max_daily_rate)
    where = (" AND ".join(clauses) + " AND ") if clauses else ""
    sql = (
        "SELECT v.* FROM vehicle v WHERE " + where +
        "NOT EXISTS (SELECT 1 FROM rental r WHERE r.license_plate = v.license_plate "
        "  AND r.rental_status IN ('Reserved', 'Active') "
        "  AND r.pickup_date <= %s AND r.return_date >= %s) "
        "AND NOT EXISTS (SELECT 1 FROM vehicle_availability a "
        "  WHERE a.license_plate = v.license_plate AND a.status <> 'Available' "
        "  AND a.start_date <= %s AND a.end_date >= %s) "
        "ORDER BY v.vehicle_type, v.make, v.model, v.license_plate")
    params += [end.isoformat(), start.isoformat(), end.isoformat(), start.isoformat()]
    return db.query_all(sql, params)


def create_reservation(customer, plate, pickup, return_):
    validate_rental_window(pickup, return_)

    vehicle = db.query_one("SELECT * FROM vehicle WHERE license_plate = %s FOR UPDATE", (plate,))
    if not vehicle:
        raise ApiError(404, "Vehicle not found.")
    if pickup <= today() and not vehicle["ready_to_rent"]:
        raise ApiError(409, "This vehicle is not ready to rent right now.")
    if not can_drive(customer["license_class"], vehicle["license_requirement"]):
        raise ApiError(403, f"Your licence class ({customer['license_class']}) does not permit "
                            f"renting this vehicle (requires {vehicle['license_requirement']}).")
    if rental_conflicts(plate, pickup, return_) or block_conflicts(plate, pickup, return_):
        raise ApiError(409, "This vehicle is not available for the selected dates.")

    cost = compute_cost(vehicle["daily_rate"], pickup, return_)
    rental_id, _ = db.execute(
        "INSERT INTO rental (customer_id, license_plate, pickup_date, return_date, "
        "total_cost, rental_status) VALUES (%s, %s, %s, %s, %s, 'Reserved')",
        (customer["customer_id"], plate, pickup.isoformat(), return_.isoformat(), cost))
    return rental_id


def vehicle_status_today():
    day = today().isoformat()
    vehicles = db.query_all("SELECT * FROM vehicle ORDER BY vehicle_type, make, model, license_plate")
    rentals = db.query_all(
        RENTAL_SELECT + " WHERE r.rental_status IN ('Reserved', 'Active') "
        "AND r.pickup_date <= %s AND r.return_date >= %s ORDER BY r.rental_id", (day, day))
    blocks = db.query_all(
        "SELECT * FROM vehicle_availability WHERE status <> 'Available' "
        "AND start_date <= %s AND end_date >= %s ORDER BY availability_id", (day, day))

    rental_by_plate = {r["license_plate"]: r for r in rentals}
    blocks_by_plate = {}
    for b in blocks:
        blocks_by_plate.setdefault(b["license_plate"], []).append(b)

    result = []
    for v in vehicles:
        plate = v["license_plate"]
        rental = rental_by_plate.get(plate)
        mine = blocks_by_plate.get(plate, [])
        maintenance = next((b for b in mine if b["status"] == "Maintenance"), None)
        if rental and rental["rental_status"] == "Active":
            status = "Rented"
        elif maintenance:
            status = "Maintenance"
        elif any(b["status"] == "Rented" for b in mine):
            status = "Rented"
        elif rental or any(b["status"] == "On Hold" for b in mine):
            status = "On Hold"
        else:
            status = "Available"
        entry = vehicle_out(v)
        entry["ready_to_rent"] = bool(v["ready_to_rent"])
        entry["status"] = status
        entry["current_rental"] = rental_out(rental) if rental else None
        entry["maintenance_note"] = maintenance["note"] if maintenance else None
        result.append(entry)
    return result


def modify_reservation(raw, plate, pickup, return_, staff_id):
    """Staff change the dates and/or car of a Reserved booking. Same rules as a new booking."""
    if raw["rental_status"] != "Reserved":
        raise ApiError(409, f"Only reserved rentals can be changed (this one is {raw['rental_status']}).")
    if (plate == raw["license_plate"] and pickup == to_date(raw["pickup_date"])
            and return_ == to_date(raw["return_date"])):
        raise ApiError(400, "Nothing to change: the booking already has these details.")
    validate_rental_window(pickup, return_)

    vehicle = db.query_one("SELECT * FROM vehicle WHERE license_plate = %s FOR UPDATE", (plate,))
    if not vehicle:
        raise ApiError(404, "Vehicle not found.", "license_plate")
    if pickup <= today() and not vehicle["ready_to_rent"]:
        raise ApiError(409, "This vehicle is not ready to rent right now.", "license_plate")
    customer = db.query_one("SELECT license_class FROM customer WHERE customer_id = %s",
                            (raw["customer_id"],))
    if not can_drive(customer["license_class"], vehicle["license_requirement"]):
        raise ApiError(409, f"The customer's licence class ({customer['license_class']}) does not permit "
                            f"this vehicle (requires {vehicle['license_requirement']}).", "license_plate")
    if (rental_conflicts(plate, pickup, return_, exclude_rental_id=raw["rental_id"])
            or block_conflicts(plate, pickup, return_)):
        raise ApiError(409, "This vehicle is not available for the selected dates.")

    cost = compute_cost(vehicle["daily_rate"], pickup, return_)
    db.execute(
        "UPDATE rental SET license_plate = %s, pickup_date = %s, return_date = %s, "
        "total_cost = %s, employee_id = %s WHERE rental_id = %s",
        (plate, pickup.isoformat(), return_.isoformat(), cost, staff_id, raw["rental_id"]))
