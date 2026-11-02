import logging
from datetime import date, datetime
from decimal import Decimal

from flask import Flask, jsonify, request
from flask.json.provider import DefaultJSONProvider
from werkzeug.exceptions import HTTPException

from . import db
from .config import build_config
from .errors import ApiError


def _json_default(o):
    if isinstance(o, (datetime, date)):
        return o.isoformat()
    if isinstance(o, Decimal):
        return float(o)
    raise TypeError(f"Object of type {type(o).__name__} is not JSON serializable")


class AppJSONProvider(DefaultJSONProvider):
    default = staticmethod(_json_default)
    sort_keys = False


def create_app(overrides=None):
    app = Flask(__name__)
    app.config.update(build_config(overrides))
    app.json = AppJSONProvider(app)

    if app.config["DB_MODE"] == "sqlite" and not app.config["DB_FACTORY"]:
        from . import sqlite_db
        sqlite_db.init_database(app.config["SQLITE_PATH"])
        app.config["DB_FACTORY"] = sqlite_db.connect

    from .routes import auth, rentals, reports, vehicles
    for module in (auth, vehicles, rentals, reports):
        app.register_blueprint(module.bp)

    app.teardown_appcontext(db.close_db)
    app.after_request(db.finish_request)

    @app.after_request
    def add_headers(response):
        allowed = app.config["CORS_ORIGINS"]
        origin = request.headers.get("Origin")
        if allowed == "*":
            response.headers["Access-Control-Allow-Origin"] = "*"
        elif origin and origin in [o.strip() for o in allowed.split(",")]:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Vary"] = "Origin"
        response.headers["Access-Control-Allow-Headers"] = "Authorization, Content-Type"
        response.headers["Access-Control-Allow-Methods"] = "GET, POST, PUT, PATCH, DELETE, OPTIONS"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/api/health")
    def health():
        db.query_one("SELECT 1 AS ok")
        return jsonify({"status": "ok"})

    @app.errorhandler(ApiError)
    def handle_api_error(err):
        body = {"error": err.message}
        if err.field:
            body["field"] = err.field
        return jsonify(body), err.status

    @app.errorhandler(HTTPException)
    def handle_http_error(err):
        return jsonify({"error": err.description or err.name}), err.code

    @app.errorhandler(Exception)
    def handle_unexpected(err):
        if db.is_integrity_error(err):
            app.logger.warning("Integrity error: %s", err)
            return jsonify({"error": "This request conflicts with existing data."}), 409
        app.logger.exception("Unhandled error")
        return jsonify({"error": "Internal server error."}), 500

    logging.basicConfig(level=logging.INFO)
    return app
