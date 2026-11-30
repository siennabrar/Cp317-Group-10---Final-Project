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
@security.require("staff")
def daily_rentals():
    day = parse_date(request.args["date"], "date") if request.args.get("date") else services.today()
    iso = day.isoformat()

    pickups = db.query_all(services.RENTAL_SELECT +
                           f" WHERE r.pickup_date = %s AND {NOT_CANCELLED} ORDER BY r.rental_id", (iso,))
    returns = db.query_all(services.RENTAL_SELECT +
                           f" WHERE r.return_date = %s AND {NOT_CANCELLED} ORDER BY r.rental_id", (iso,))
    cancellations = db.query_all(services.RENTAL_SELECT +
                                 " WHERE r.pickup_date = %s AND r.rental_status = 'Cancelled' "
                                 "ORDER BY r.rental_id", (iso,))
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
        "cancellations": [services.rental_out(r) for r in cancellations],
    })


@bp.get("/vehicle-utilization")
@security.require("manager")
def vehicle_utilization():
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
        if start <= p <= end:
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
        "SELECT r.customer_id, v.vehicle_type, COUNT(*) AS n "
        "FROM rental r JOIN vehicle v ON v.license_plate = r.license_plate "
        f"WHERE {NOT_CANCELLED} "
        "GROUP BY r.customer_id, v.vehicle_type")

    # Totals only: no names or IDs leave this report (ADM-3: no individual customers shown).
    totals = {}
    for r in per_customer:
        totals[r["customer_id"]] = totals.get(r["customer_id"], 0) + int(r["n"])
    repeat_ids = {cid for cid, n in totals.items() if n >= 2}
    repeat_types = {}
    for r in per_customer:
        if r["customer_id"] in repeat_ids:
            repeat_types[r["vehicle_type"]] = repeat_types.get(r["vehicle_type"], 0) + int(r["n"])
    # Kept for the reports page: one row per customer with NO name or ID, just counts.
    favourites = []
    for cid, n in totals.items():
        types = {r["vehicle_type"]: int(r["n"]) for r in per_customer if r["customer_id"] == cid}
        fav = sorted(types.items(), key=lambda kv: (-kv[1], kv[0]))[0]
        favourites.append({"total_rentals": n, "favourite_vehicle_type": fav[0],
                           "favourite_type_rentals": fav[1]})
    favourites.sort(key=lambda c: (-c["total_rentals"], c["favourite_vehicle_type"]))
    repeat_total = sum(repeat_types.values())
    repeat_list = sorted(repeat_types.items(), key=lambda kv: (-kv[1], kv[0]))

    return jsonify({
        "total_rentals_counted": total,
        "by_vehicle_type": [{"vehicle_type": r["vehicle_type"], "rentals": int(r["n"]),
                             "share_pct": _pct(int(r["n"]), total)} for r in by_type],
        "top_models": [{"make": r["make"], "model": r["model"], "rentals": int(r["n"])} for r in by_model],
        "customer_favourites": favourites[:50],
        "repeat_customers": {
            "count": len(repeat_ids),
            "rentals": repeat_total,
            "by_vehicle_type": [{"vehicle_type": t, "rentals": n, "share_pct": _pct(n, repeat_total)}
                                for t, n in repeat_list],
            "favourite_vehicle_type": repeat_list[0][0] if repeat_list else None,
        },
    })


MONTH_NAMES = ("January", "February", "March", "April", "May", "June", "July",
               "August", "September", "October", "November", "December")


@bp.get("/busiest-periods")
@security.require("manager")
def busiest_periods():
    """Bookings per month for one year (by pickup date), and the busiest month. ?year=2026"""
    year_arg = request.args.get("year")
    if year_arg:
        if not year_arg.isdigit() or not 2000 <= int(year_arg) <= 2100:
            raise ApiError(400, "year must be a 4-digit year, e.g. 2026.", "year")
        year = int(year_arg)
    else:
        year = services.today().year
    rows = db.query_all(
        "SELECT r.pickup_date, r.return_date, r.total_cost FROM rental r "
        f"WHERE {NOT_CANCELLED} AND r.pickup_date >= %s AND r.pickup_date <= %s",
        (f"{year}-01-01", f"{year}-12-31"))

    months = [{"month": m + 1, "name": MONTH_NAMES[m], "rentals": 0, "rental_days": 0, "revenue": 0.0}
              for m in range(12)]
    for r in rows:
        p, q = services.to_date(r["pickup_date"]), services.to_date(r["return_date"])
        m = months[p.month - 1]
        m["rentals"] += 1
        m["rental_days"] += services.rental_days(p, q)
        m["revenue"] += services.money(r["total_cost"]) or 0
    for m in months:
        m["revenue"] = round(m["revenue"], 2)

    top = max(m["rentals"] for m in months)
    busiest = [m["name"] for m in months if top and m["rentals"] == top]
    return jsonify({
        "year": year,
        "total_rentals": len(rows),
        "busiest_month": busiest[0] if len(busiest) == 1 else None,
        "busiest_months": busiest,
        "busiest_month_rentals": top,
        "by_month": months,
    })
