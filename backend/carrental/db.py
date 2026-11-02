"""Thin database layer.

One connection per request, one transaction per request:
  * everything a request writes is committed together if the response is
    successful (status < 400) and rolled back otherwise.
"""
from flask import current_app, g


def _mysql_connect(cfg):
    import pymysql
    from pymysql.cursors import DictCursor

    return pymysql.connect(
        host=cfg["DB_HOST"],
        port=cfg["DB_PORT"],
        user=cfg["DB_USER"],
        password=cfg["DB_PASSWORD"],
        database=cfg["DB_NAME"],
        charset="utf8mb4",
        cursorclass=DictCursor,
        autocommit=False,
        connect_timeout=10,
        # READ COMMITTED + a row lock on the vehicle makes double-booking impossible
        init_command="SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED",
    )


def get_db():
    if "db" not in g:
        factory = current_app.config.get("DB_FACTORY") or _mysql_connect
        g.db = factory(current_app.config)
    return g.db


def close_db(_exc=None):
    conn = g.pop("db", None)
    if conn is not None:
        try:
            conn.close()
        except Exception:  # pragma: no cover
            pass


def finish_request(response):
    """after_request hook: commit on success, roll back on any error."""
    conn = g.get("db")
    if conn is not None:
        if response.status_code < 400:
            conn.commit()
        else:
            conn.rollback()
    return response


def query_all(sql, params=()):
    cur = get_db().cursor()
    try:
        cur.execute(sql, params)
        return list(cur.fetchall())
    finally:
        cur.close()


def query_one(sql, params=()):
    cur = get_db().cursor()
    try:
        cur.execute(sql, params)
        return cur.fetchone()
    finally:
        cur.close()


def execute(sql, params=()):
    """Run INSERT/UPDATE/DELETE. Returns (lastrowid, rowcount)."""
    cur = get_db().cursor()
    try:
        cur.execute(sql, params)
        return cur.lastrowid, cur.rowcount
    finally:
        cur.close()


def is_integrity_error(exc):
    return any(c.__name__ == "IntegrityError" for c in type(exc).__mro__)
