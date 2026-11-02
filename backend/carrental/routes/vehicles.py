from datetime import timedelta

from flask import Blueprint, jsonify, request

from .. import db, security, services
from ..errors import ApiError
from ..validation import (VEHICLE_TYPES, json_body, normalize_plate, parse_date, parse_price)

bp = Blueprint("vehicles", __name__, url_prefix="/api/vehicles")

DEFAULT_MAINTENANCE_DAYS = 30


@bp.get("/available")
def available_vehicles():
    """Customers search for available cars.
    Query: start_date, end_date (required, YYYY-MM-DD); vehicle_type, max_daily_rate (optional)."""
    start = parse_date(request.args.get("start_date"), "start_date")
    end = parse_date(request.args.get("end_date"), "end_date")
    services.validate_rental_window(start, end)

    vtype = request.args.get("vehicle_type")
    if vtype and vtype not in VEHICLE_TYPES:
        raise ApiError(400, f"'vehicle_type' must be one of: {', '.join(VEHICLE_TYPES)}.", "vehicle_type")
    max_rate = None
    if request.args.get("max_daily_rate"):
        max_rate = parse_price(request.args["max_daily_rate"], "max_daily_rate")

    rows = services.search_available(start, end, vtype, max_rate)
    return jsonify({"start_date": start.isoformat(), "end_date": end.isoformat(),
                    "count": len(rows),
                    "vehicles": [services.vehicle_out(r, start, end) for r in rows]})


# ------------------------------------------------------------ staff screens
@bp.get("/status")
@security.require("staff")
def status_today():
    """Staff page: every vehicle with today's status."""
    return jsonify({"date": services.today().isoformat(), "vehicles": services.vehicle_status_today()})


def _locked_vehicle(plate):
    row = db.query_one("SELECT license_plate FROM vehicle WHERE license_plate = %s FOR UPDATE", (plate,))
    if not row:
        raise ApiError(404, "Vehicle not found.")


@bp.post("/<plate>/maintenance")
@security.require("staff")
def flag_maintenance(plate):
    """Flag a car for maintenance. Body (all optional): note, start_date (default today),
    end_date (default 30 days after start - the expected repair date)."""
    plate = normalize_plate(plate)
    _locked_vehicle(plate)
    data = json_body()
    note = data.get("note")
    if note is not None:
        if not isinstance(note, str) or len(note.strip()) > 255:
            raise ApiError(400, "'note' must be text of at most 255 characters.", "note")
        note = note.strip() or None
    start = parse_date(data["start_date"], "start_date") if data.get("start_date") else services.today()
    end = parse_date(data["end_date"], "end_date") if data.get("end_date") \
        else start + timedelta(days=DEFAULT_MAINTENANCE_DAYS)
    if start < services.today():
        raise ApiError(400, "Maintenance cannot start in the past.", "start_date")
    if end < start:
        raise ApiError(400, "end_date cannot be before start_date.", "end_date")
    clashes = services.rental_conflicts(plate, start, end)
    if clashes:
        raise ApiError(409, "This car has rentals in that period (rental ids: "
                            + ", ".join(str(c["rental_id"]) for c in clashes)
                            + "). Check them in or cancel them first.")
    db.execute("INSERT INTO vehicle_availability (license_plate, start_date, end_date, status, note) "
               "VALUES (%s, %s, %s, 'Maintenance', %s)",
               (plate, start.isoformat(), end.isoformat(), note))
    return jsonify({"vehicle": _status_for(plate)}), 201


@bp.post("/<plate>/repaired")
@security.require("staff")
def mark_repaired(plate):
    """End the maintenance that covers today. The record is kept for history."""
    plate = normalize_plate(plate)
    _locked_vehicle(plate)
    today = services.today()
    open_blocks = db.query_all(
        "SELECT availability_id, start_date FROM vehicle_availability WHERE license_plate = %s "
        "AND status = 'Maintenance' AND start_date <= %s AND end_date >= %s",
        (plate, today.isoformat(), today.isoformat()))
    if not open_blocks:
        raise ApiError(409, "This vehicle is not currently under maintenance.")
    for block in open_blocks:
        if services.to_date(block["start_date"]) < today:
            # started earlier: keep it as history, ending yesterday
            db.execute("UPDATE vehicle_availability SET end_date = %s WHERE availability_id = %s",
                       ((today - timedelta(days=1)).isoformat(), block["availability_id"]))
        else:
            # started today: cannot end before it began, so mark the record as no longer blocking
            db.execute("UPDATE vehicle_availability SET status = 'Available', "
                       "note = 'Maintenance cancelled/completed same day' WHERE availability_id = %s",
                       (block["availability_id"],))
    return jsonify({"vehicle": _status_for(plate)})


@bp.patch("/<plate>/ready")
@security.require("staff")
def set_ready(plate):
    """Mark a car ready (cleaned, inspected, fuelled) or not ready to rent."""
    plate = normalize_plate(plate)
    _locked_vehicle(plate)
    ready = json_body().get("ready_to_rent")
    if not isinstance(ready, bool):
        raise ApiError(400, "'ready_to_rent' must be true or false.", "ready_to_rent")
    db.execute("UPDATE vehicle SET ready_to_rent = %s WHERE license_plate = %s",
               (1 if ready else 0, plate))
    return jsonify({"vehicle": _status_for(plate)})


def _status_for(plate):
    return next(v for v in services.vehicle_status_today() if v["license_plate"] == plate)
