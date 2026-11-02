import hashlib
import hmac
import re
from functools import wraps

from flask import current_app, g, request
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

from . import db
from .errors import ApiError

_LEGACY_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_dummy_hash = None


# ---------------------------------------------------------------- passwords
def hash_password(password):
    return generate_password_hash(password, method=current_app.config["PASSWORD_HASH_METHOD"])


def verify_password(stored_hash, password):
    """Returns (is_valid, needs_rehash).

    Supports the plain SHA2-256 hashes created by the sample SQL data so the
    demo accounts can log in; those are transparently upgraded to a salted
    PBKDF2 hash on first successful login.
    """
    global _dummy_hash
    if not stored_hash:
        # Unknown account: do equivalent work so response time doesn't reveal it.
        if _dummy_hash is None:
            _dummy_hash = generate_password_hash("dummy-password", method="pbkdf2:sha256:1000")
        check_password_hash(_dummy_hash, password)
        return False, False
    if _LEGACY_SHA256.match(stored_hash):
        digest = hashlib.sha256(password.encode("utf-8")).hexdigest()
        ok = hmac.compare_digest(digest, stored_hash)
        return ok, ok
    try:
        return check_password_hash(stored_hash, password), False
    except Exception:
        return False, False


# ------------------------------------------------------------------- tokens
def _serializer():
    return URLSafeTimedSerializer(current_app.config["SECRET_KEY"], salt="car-rental-auth")


def issue_token(kind, user_id):
    return _serializer().dumps({"k": kind, "id": int(user_id)})


def _read_token(token):
    try:
        return _serializer().loads(token, max_age=current_app.config["TOKEN_MAX_AGE"])
    except SignatureExpired:
        raise ApiError(401, "Your session has expired. Please log in again.")
    except BadSignature:
        raise ApiError(401, "Invalid authentication token.")


def current_user(required=True):
    """Resolve the logged-in user from the Authorization: Bearer header."""
    header = request.headers.get("Authorization", "")
    parts = header.split()
    if len(parts) != 2 or parts[0].lower() != "bearer":
        if required:
            raise ApiError(401, "Authentication required.")
        return None
    data = _read_token(parts[1])
    if not isinstance(data, dict) or data.get("k") not in ("customer", "employee"):
        raise ApiError(401, "Invalid authentication token.")

    if data["k"] == "customer":
        row = db.query_one(
            "SELECT customer_id, first_name, last_name, email, age, license_number, "
            "license_class FROM customer WHERE customer_id = %s", (data["id"],))
        if row:
            return {"kind": "customer", "id": row["customer_id"], "is_staff": False,
                    "is_manager": False, "row": row}
    else:
        row = db.query_one(
            "SELECT employee_id, first_name, last_name, email, employee_type "
            "FROM employee WHERE employee_id = %s", (data["id"],))
        if row:
            return {"kind": "employee", "id": row["employee_id"], "is_staff": True,
                    "is_manager": row["employee_type"] == "Manager", "row": row}
    raise ApiError(401, "Account no longer exists.")


def require(access):
    """access: 'any' | 'customer' | 'staff' (any employee) | 'manager'"""
    def decorator(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = current_user()
            if access == "customer" and user["kind"] != "customer":
                raise ApiError(403, "This action is only available to customers.")
            if access == "staff" and not user["is_staff"]:
                raise ApiError(403, "This action is only available to employees.")
            if access == "manager" and not user["is_manager"]:
                raise ApiError(403, "This action requires a manager account.")
            g.user = user
            return fn(*args, **kwargs)
        return wrapper
    return decorator


def user_out(user):
    row = user["row"]
    if user["kind"] == "customer":
        return {"kind": "customer", "customer_id": row["customer_id"],
                "first_name": row["first_name"], "last_name": row["last_name"],
                "email": row["email"], "age": row["age"],
                "license_number": row["license_number"],
                "license_class": row["license_class"]}
    return {"kind": "employee", "employee_id": row["employee_id"],
            "first_name": row["first_name"], "last_name": row["last_name"],
            "email": row["email"], "employee_type": row["employee_type"]}
