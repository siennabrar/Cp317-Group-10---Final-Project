"""Manager reports: daily rentals, vehicle-type utilisation, customer preferences."""
from datetime import timedelta

from flask import Blueprint, jsonify, request

from .. import db, security, services
from ..errors import ApiError
from ..validation import VEHICLE_TYPES, parse_date

bp = Blueprint("reports", __name__, url_prefix="/api/reports")

NOT_CANCELLED = "r.rental_status <> 'Cancelled'"


def _pct(part, whole):
    return round(100.0 * part / whole, 1) if whole else 0.0


@bp.get("/daily-rentals")
@security.require("manager")
def daily_rentals():
    """?date=YYYY-MM-DD (default today)"""
    day = parse_date(request.args["date"], "date") if request.args.get("date") else services.today()
    iso = day.isoformat()

    pickups = db.query_all(services.RENTAL_SELECT +
                           f" WHERE r.pickup_date = %s AND {NOT_CANCELLED} ORDER BY r.rental_id", (iso,))
    returns = db.query_all(services.RENTAL_SELECT +
                           f" WHERE r.return_date = %s AND {NOT_CANCELLED} ORDER BY r.rental_id", (iso,))
    on_rent = db.query_all(
        "SELECT r.rental_status, COUNT(*) AS n FROM rental r "
        f"WHERE r.pickup_date <= %s AND r.return_date >= %s AND {NOT_CANCELLED} "
        "GROUP BY r.rental_status", (iso, iso))
    by_status = {r["rental_status"]: int(r["n"]) for r in on_rent}
    revenue = sum(services.money(r["total_cost"]) or 0 for r in pickups)

    return jsonify({
        "date": iso,
        "summary": {"pickups": len(pickups), "returns_due": len(returns),
                    "vehicles_on_rent": sum(by_status.values()),
                    "booked_revenue_of_pickups": round(revenue, 2)},
        "on_rent_by_status": by_status,
        "pickups": [services.rental_out(r) for r in pickups],
        "returns": [services.rental_out(r) for r in returns],
    })


@bp.get("/vehicle-utilization")
@security.require("manager")
def vehicle_utilization():
    """?start_date=&end_date= (default: last 30 days). Utilisation = rented vehicle-days /
    (fleet size x days in window). Return day counts as a rented day."""
    end = parse_date(request.args["end_date"], "end_date") if request.args.get("end_date") \
        else services.today()
    start = parse_date(request.args["start_date"], "start_date") if request.args.get("start_date") \
        else end - timedelta(days=29)
    if end < start:
        raise ApiError(400, "end_date cannot be before start_date.", "end_date")
    window_days = (end - start).days + 1
    if window_days > 366:
        raise ApiError(400, "Report window cannot exceed 366 days.")

    fleet = {r["vehicle_type"]: int(r["n"]) for r in
             db.query_all("SELECT vehicle_type, COUNT(*) AS n FROM vehicle GROUP BY vehicle_type")}
    rentals = db.query_all(
        "SELECT v.vehicle_type, r.pickup_date, r.return_date, r.total_cost, r.rental_status "
        f"FROM rental r JOIN vehicle v ON v.license_plate = r.license_plate "
        f"WHERE {NOT_CANCELLED} AND r.pickup_date <= %s AND r.return_date >= %s",
        (end.isoformat(), start.isoformat()))

    stats = {t: {"rentals": 0, "rented_days": 0, "revenue": 0.0} for t in VEHICLE_TYPES}
    for r in rentals:
        p, q = services.to_date(r["pickup_date"]), services.to_date(r["return_date"])
        overlap = (min(q, end) - max(p, start)).days + 1
        s = stats[r["vehicle_type"]]
        s["rentals"] += 1
        s["rented_days"] += max(0, overlap)
        if start <= p <= end:  # count revenue once, in the window the rental starts
            s["revenue"] += services.money(r["total_cost"]) or 0

    out = []
    for t in VEHICLE_TYPES:
        capacity = fleet.get(t, 0) * window_days
        out.append({"vehicle_type": t, "fleet_size": fleet.get(t, 0),
                    "rentals": stats[t]["rentals"], "rented_days": stats[t]["rented_days"],
                    "available_vehicle_days": capacity,
                    "utilization_pct": _pct(stats[t]["rented_days"], capacity),
                    "revenue": round(stats[t]["revenue"], 2)})
    total_cap = sum(o["available_vehicle_days"] for o in out)
    total_days = sum(o["rented_days"] for o in out)
    return jsonify({"start_date": start.isoformat(), "end_date": end.isoformat(),
                    "window_days": window_days,
                    "overall_utilization_pct": _pct(total_days, total_cap),
                    "by_vehicle_type": out})


@bp.get("/customer-preferences")
@security.require("manager")
def customer_preferences():
    """Most-rented vehicle types / models overall, plus each customer's favourite type."""
    by_type = db.query_all(
        "SELECT v.vehicle_type, COUNT(*) AS n FROM rental r JOIN vehicle v "
        f"ON v.license_plate = r.license_plate WHERE {NOT_CANCELLED} "
        "GROUP BY v.vehicle_type ORDER BY n DESC, v.vehicle_type")
    total = sum(int(r["n"]) for r in by_type)
    by_model = db.query_all(
        "SELECT v.make, v.model, COUNT(*) AS n FROM rental r JOIN vehicle v "
        f"ON v.license_plate = r.license_plate WHERE {NOT_CANCELLED} "
        "GROUP BY v.make, v.model ORDER BY n DESC, v.make, v.model LIMIT 10")
    per_customer = db.query_all(
        "SELECT c.customer_id, c.first_name, c.last_name, v.vehicle_type, COUNT(*) AS n "
        "FROM rental r JOIN customer c ON c.customer_id = r.customer_id "
        "JOIN vehicle v ON v.license_plate = r.license_plate "
        f"WHERE {NOT_CANCELLED} "
        "GROUP BY c.customer_id, c.first_name, c.last_name, v.vehicle_type")

    customers = {}
    for r in per_customer:
        c = customers.setdefault(r["customer_id"], {
            "customer_id": r["customer_id"], "customer_name": f"{r['first_name']} {r['last_name']}",
            "total_rentals": 0, "types": {}})
        c["total_rentals"] += int(r["n"])
        c["types"][r["vehicle_type"]] = int(r["n"])
    favourites = []
    for c in customers.values():
        fav = sorted(c["types"].items(), key=lambda kv: (-kv[1], kv[0]))[0]
        favourites.append({"customer_id": c["customer_id"], "customer_name": c["customer_name"],
                           "total_rentals": c["total_rentals"], "favourite_vehicle_type": fav[0],
                           "favourite_type_rentals": fav[1]})
    favourites.sort(key=lambda c: (-c["total_rentals"], c["customer_id"]))

    return jsonify({
        "total_rentals_counted": total,
        "by_vehicle_type": [{"vehicle_type": r["vehicle_type"], "rentals": int(r["n"]),
                             "share_pct": _pct(int(r["n"]), total)} for r in by_type],
        "top_models": [{"make": r["make"], "model": r["model"], "rentals": int(r["n"])} for r in by_model],
        "customer_favourites": favourites[:50],
    })
