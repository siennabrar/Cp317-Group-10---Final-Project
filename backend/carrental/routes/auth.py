from flask import Blueprint, g, jsonify

from .. import db, security
from ..errors import ApiError
from ..validation import (LICENSE_CLASSES, LICENSE_NUMBER_RE, get_age, get_choice, get_email,
                          get_password, get_str, json_body)

bp = Blueprint("auth", __name__, url_prefix="/api/auth")


@bp.post("/register")
def register():
    """Customer sign-up. Returns a login token so the customer is signed in straight away."""
    data = json_body()
    first = get_str(data, "first_name", 50)
    last = get_str(data, "last_name", 50)
    email = get_email(data)
    password = get_password(data)
    age = get_age(data)
    licence_number = get_str(data, "license_number", 20).upper()
    if not LICENSE_NUMBER_RE.match(licence_number):
        raise ApiError(400, "Licence number must look like A1234-56789-01234.", "license_number")
    licence_class = get_choice(data, "license_class", LICENSE_CLASSES)

    if db.query_one("SELECT 1 AS x FROM customer WHERE email = %s", (email,)):
        raise ApiError(409, "An account with this email already exists.", "email")
    if db.query_one("SELECT 1 AS x FROM customer WHERE license_number = %s", (licence_number,)):
        raise ApiError(409, "An account with this licence number already exists.", "license_number")

    customer_id, _ = db.execute(
        "INSERT INTO customer (first_name, last_name, email, password_hash, age, "
        "license_number, license_class) VALUES (%s, %s, %s, %s, %s, %s, %s)",
        (first, last, email, security.hash_password(password), age, licence_number, licence_class))
    row = db.query_one(
        "SELECT customer_id, first_name, last_name, email, age, license_number, license_class "
        "FROM customer WHERE customer_id = %s", (customer_id,))
    wrapped = {"kind": "customer", "id": customer_id, "row": row}
    return jsonify({"token": security.issue_token("customer", customer_id),
                    "user": security.user_out(wrapped)}), 201


@bp.post("/login")
def login():
    data = json_body()
    email = get_email(data)
    password = get_password(data, check_strength=False)
    account_type = get_choice(data, "account_type", ("customer", "employee"), default="customer")

    if account_type == "customer":
        row = db.query_one(
            "SELECT customer_id, first_name, last_name, email, password_hash, age, "
            "license_number, license_class FROM customer WHERE email = %s", (email,))
        id_col, table = "customer_id", "customer"
    else:
        row = db.query_one(
            "SELECT employee_id, first_name, last_name, email, password_hash, employee_type "
            "FROM employee WHERE email = %s", (email,))
        id_col, table = "employee_id", "employee"

    ok, needs_rehash = security.verify_password(row["password_hash"] if row else None, password)
    if not row or not ok:
        raise ApiError(401, "Invalid email or password.")

    if needs_rehash:  # upgrade legacy SHA2 hash to a salted hash (table/col are fixed strings)
        db.execute(f"UPDATE {table} SET password_hash = %s WHERE {id_col} = %s",
                   (security.hash_password(password), row[id_col]))

    user = {"kind": account_type, "id": row[id_col], "row": row}
    return jsonify({"token": security.issue_token(account_type, row[id_col]),
                    "user": security.user_out(user)})


@bp.get("/me")
@security.require("any")
def me():
    return jsonify({"user": security.user_out(g.user)})
