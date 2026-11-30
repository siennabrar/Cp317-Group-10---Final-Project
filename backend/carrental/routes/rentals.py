from flask import Blueprint, g, jsonify, request

from .. import db, security, services
from ..errors import ApiError
from ..validation import json_body, normalize_plate, parse_date

bp = Blueprint("rentals", __name__, url_prefix="/api/rentals")


@bp.post("")
@security.require("customer")
def create_rental():
    data = json_body()
    plate = normalize_plate(data.get("license_plate"))
    pickup = parse_date(data.get("pickup_date"), "pickup_date")
    return_ = parse_date(data.get("return_date"), "return_date")
    customer = {"customer_id": g.user["id"], "license_class": g.user["row"]["license_class"]}
    rental_id = services.create_reservation(customer, plate, pickup, return_)
    return jsonify({"rental": services.get_rental(rental_id)}), 201


@bp.get("/mine")
@security.require("customer")
def my_rentals():
    rows = db.query_all(services.RENTAL_SELECT + " WHERE r.customer_id = %s "
                        "ORDER BY r.pickup_date DESC, r.rental_id DESC", (g.user["id"],))
    return jsonify({"count": len(rows), "rentals": [services.rental_out(r) for r in rows]})


RENTAL_STATUSES = ("Reserved", "Active", "Completed", "Cancelled")


@bp.get("")
@security.require("staff")
def list_rentals():
    """Staff lookup: ?status=Reserved&q=<customer name, email or plate>"""
    clauses, params = [], []
    status = (request.args.get("status") or "").strip().capitalize()
    if status:
        if status not in RENTAL_STATUSES:
            raise ApiError(400, "status must be one of: " + ", ".join(RENTAL_STATUSES) + ".", "status")
        clauses.append("r.rental_status = %s")
        params.append(status)
    q = (request.args.get("q") or "").strip().lower()
    if q:
        like = f"%{q[:50]}%"
        clauses.append("(LOWER(c.first_name) LIKE %s OR LOWER(c.last_name) LIKE %s "
                       "OR LOWER(c.email) LIKE %s OR LOWER(r.license_plate) LIKE %s)")
        params += [like, like, like, like]
    where = (" WHERE " + " AND ".join(clauses)) if clauses else ""
    rows = db.query_all(services.RENTAL_SELECT + where +
                        " ORDER BY r.pickup_date DESC, r.rental_id DESC LIMIT 200", params)
    return jsonify({"count": len(rows), "rentals": [services.rental_out(r) for r in rows]})


def _locked_rental(rental_id):
    row = db.query_one("SELECT * FROM rental WHERE rental_id = %s FOR UPDATE", (rental_id,))
    if not row:
        raise ApiError(404, "Rental not found.")
    return row


@bp.patch("/<int:rental_id>")
@security.require("staff")
def modify_rental(rental_id):
    """Staff change a reserved booking: any of pickup_date, return_date, license_plate."""
    data = json_body()
    if not any(k in data for k in ("pickup_date", "return_date", "license_plate")):
        raise ApiError(400, "Send at least one of pickup_date, return_date or license_plate.")
    raw = _locked_rental(rental_id)
    before = services.get_rental(rental_id)
    plate = normalize_plate(data["license_plate"]) if "license_plate" in data else raw["license_plate"]
    pickup = parse_date(data["pickup_date"], "pickup_date") if "pickup_date" in data \
        else services.to_date(raw["pickup_date"])
    return_ = parse_date(data["return_date"], "return_date") if "return_date" in data \
        else services.to_date(raw["return_date"])
    services.modify_reservation(raw, plate, pickup, return_, g.user["id"])
    return jsonify({"rental": services.get_rental(rental_id), "previous": before})


@bp.post("/<int:rental_id>/cancel")
@security.require("any")
def cancel_rental(rental_id):
    raw = _locked_rental(rental_id)
    user = g.user
    if not user["is_staff"] and raw["customer_id"] != user["id"]:
        raise ApiError(404, "Rental not found.")
    if raw["rental_status"] != "Reserved":
        raise ApiError(409, f"Only reserved rentals can be cancelled (this one is {raw['rental_status']}).")
    if not user["is_staff"] and services.to_date(raw["pickup_date"]) < services.today():
        raise ApiError(409, "The pickup date has passed. Please contact the rental counter.")
    db.execute("UPDATE rental SET rental_status = 'Cancelled' WHERE rental_id = %s", (rental_id,))
    return jsonify({"rental": services.get_rental(rental_id)})


@bp.post("/<int:rental_id>/check-out")
@security.require("staff")
def check_out(rental_id):
    raw = _locked_rental(rental_id)
    if raw["rental_status"] != "Reserved":
        raise ApiError(409, f"Only reserved rentals can be checked out (this one is {raw['rental_status']}).")
    pickup, return_ = services.to_date(raw["pickup_date"]), services.to_date(raw["return_date"])
    now = services.today()
    if now < pickup:
        raise ApiError(409, f"Too early: the pickup date is {pickup.isoformat()}.")
    if now > return_:
        raise ApiError(409, "This reservation has expired (the return date has passed).")
    vehicle = db.query_one("SELECT ready_to_rent FROM vehicle WHERE license_plate = %s FOR UPDATE",
                           (raw["license_plate"],))
    if not vehicle["ready_to_rent"]:
        raise ApiError(409, "The vehicle is not ready to rent (needs cleaning, inspection or fuel).")
    db.execute("UPDATE rental SET rental_status = 'Active', employee_id = %s WHERE rental_id = %s",
               (g.user["id"], rental_id))
    return jsonify({"rental": services.get_rental(rental_id)})


@bp.post("/<int:rental_id>/check-in")
@security.require("staff")
def check_in(rental_id):
    raw = _locked_rental(rental_id)
    if raw["rental_status"] != "Active":
        raise ApiError(409, f"Only active rentals can be checked in (this one is {raw['rental_status']}).")
    db.execute("UPDATE rental SET rental_status = 'Completed' WHERE rental_id = %s", (rental_id,))
    db.execute("UPDATE vehicle SET ready_to_rent = 0 WHERE license_plate = %s", (raw["license_plate"],))
    return jsonify({"rental": services.get_rental(rental_id)})
