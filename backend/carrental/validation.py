import re
from datetime import date
from decimal import Decimal, InvalidOperation

from flask import request

from .errors import ApiError

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
PLATE_RE = re.compile(r"^[A-Z0-9]{2,10}$")
# Ontario driver's licence number, e.g. T1234-56789-01234
LICENSE_NUMBER_RE = re.compile(r"^[A-Z]\d{4}-\d{5}-\d{5}$")

LICENSE_CLASSES = ("G2", "G", "D", "AZ")
VEHICLE_TYPES = ("SUV", "Sedan", "Coupe", "Truck")


def json_body():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        raise ApiError(400, "Request body must be a JSON object.")
    return data


def get_str(data, key, max_len):
    value = data.get(key)
    if value is None:
        raise ApiError(400, f"'{key}' is required.", key)
    if not isinstance(value, str):
        raise ApiError(400, f"'{key}' must be text.", key)
    value = value.strip()
    if not value:
        raise ApiError(400, f"'{key}' is required.", key)
    if len(value) > max_len:
        raise ApiError(400, f"'{key}' must be at most {max_len} characters.", key)
    return value


def get_email(data, key="email"):
    value = get_str(data, key, 100).lower()
    if not EMAIL_RE.match(value):
        raise ApiError(400, "Please provide a valid email address.", key)
    return value


def get_password(data, key="password", check_strength=True):
    value = data.get(key)
    if not isinstance(value, str) or value == "":
        raise ApiError(400, f"'{key}' is required.", key)
    if len(value) > 128:
        raise ApiError(400, f"'{key}' must be at most 128 characters.", key)
    if check_strength and (len(value) < 8 or not re.search(r"[A-Za-z]", value)
                           or not re.search(r"\d", value)):
        raise ApiError(400, "Password must be at least 8 characters and contain "
                            "at least one letter and one number.", key)
    return value


def get_age(data):
    value = data.get("age")
    if value is None:
        raise ApiError(400, "'age' is required.", "age")
    if isinstance(value, str) and re.fullmatch(r"\d+", value.strip()):
        value = int(value.strip())
    if isinstance(value, bool) or not isinstance(value, int):
        raise ApiError(400, "'age' must be a whole number.", "age")
    if value < 18 or value > 120:
        raise ApiError(400, "You must be at least 18 years old to register.", "age")
    return value


def get_choice(data, key, choices, default=None):
    value = data.get(key)
    if value is None:
        if default is None:
            raise ApiError(400, f"'{key}' is required.", key)
        return default
    if value not in choices:
        raise ApiError(400, f"'{key}' must be one of: {', '.join(choices)}.", key)
    return value


def parse_date(value, field):
    if not isinstance(value, str) or not DATE_RE.match(value.strip()):
        raise ApiError(400, f"'{field}' must be a date in YYYY-MM-DD format.", field)
    try:
        return date.fromisoformat(value.strip())
    except ValueError:
        raise ApiError(400, f"'{field}' is not a valid date.", field)


def normalize_plate(value, field="license_plate"):
    if not isinstance(value, str):
        raise ApiError(400, f"'{field}' is required.", field)
    plate = re.sub(r"[\s-]", "", value).upper()
    if not PLATE_RE.match(plate):
        raise ApiError(400, "License plate must be 2-10 letters/numbers.", field)
    return plate


def parse_price(value, field):
    try:
        amount = Decimal(str(value).strip())
    except InvalidOperation:
        raise ApiError(400, f"'{field}' must be a number.", field)
    if not amount.is_finite() or amount <= 0 or amount > Decimal("9999.99"):
        raise ApiError(400, f"'{field}' must be greater than 0 and at most 9999.99.", field)
    return amount
