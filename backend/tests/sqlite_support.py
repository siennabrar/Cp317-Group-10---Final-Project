"""Lets the test-suite run the real application code without a MySQL server.

The SQL in the app is deliberately portable; this adapter only translates the
placeholder style (%s -> ?) and drops MySQL's row-lock suffix (FOR UPDATE).
Run the app against real MySQL for production.
"""
import re
import sqlite3
from decimal import Decimal

SQLITE_SCHEMA = """
PRAGMA foreign_keys = ON;
CREATE TABLE employee (
  employee_id INTEGER PRIMARY KEY AUTOINCREMENT, first_name TEXT NOT NULL, last_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  employee_type TEXT NOT NULL DEFAULT 'Floor Level' CHECK (employee_type IN ('Manager','Floor Level')));
CREATE TABLE customer (
  customer_id INTEGER PRIMARY KEY AUTOINCREMENT, first_name TEXT NOT NULL, last_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, age INTEGER NOT NULL CHECK (age >= 18),
  license_number TEXT NOT NULL UNIQUE,
  license_class TEXT NOT NULL CHECK (license_class IN ('G2','G','D','AZ')));
CREATE TABLE vehicle (
  license_plate TEXT PRIMARY KEY,
  vehicle_type TEXT NOT NULL CHECK (vehicle_type IN ('SUV','Sedan','Coupe','Truck')),
  license_requirement TEXT NOT NULL DEFAULT 'G' CHECK (license_requirement IN ('G2','G','D','AZ')),
  make TEXT NOT NULL, model TEXT NOT NULL, year INTEGER NOT NULL CHECK (year BETWEEN 1990 AND 2100),
  daily_rate NUMERIC NOT NULL DEFAULT 50 CHECK (daily_rate > 0),
  ready_to_rent INTEGER NOT NULL DEFAULT 1);
CREATE TABLE vehicle_availability (
  availability_id INTEGER PRIMARY KEY AUTOINCREMENT,
  license_plate TEXT NOT NULL REFERENCES vehicle(license_plate) ON UPDATE CASCADE ON DELETE CASCADE,
  start_date TEXT NOT NULL, end_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Available','On Hold','Rented','Maintenance')),
  note TEXT,
  CHECK (end_date >= start_date));
CREATE TABLE rental (
  rental_id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL REFERENCES customer(customer_id) ON DELETE CASCADE,
  license_plate TEXT NOT NULL REFERENCES vehicle(license_plate) ON UPDATE CASCADE,
  employee_id INTEGER REFERENCES employee(employee_id) ON DELETE SET NULL,
  pickup_date TEXT NOT NULL, return_date TEXT NOT NULL, total_cost NUMERIC,
  rental_status TEXT NOT NULL DEFAULT 'Reserved'
     CHECK (rental_status IN ('Reserved','Active','Completed','Cancelled')),
  CHECK (return_date >= pickup_date));
"""


class _Cursor:
    def __init__(self, cur):
        self._cur = cur

    def execute(self, sql, params=()):
        sql = re.sub(r"\s+FOR UPDATE\s*$", "", sql.strip(), flags=re.I).replace("%s", "?")
        params = tuple(float(p) if isinstance(p, Decimal) else p for p in params)
        self._cur.execute(sql, params)

    def fetchall(self):
        return [dict(r) for r in self._cur.fetchall()]

    def fetchone(self):
        r = self._cur.fetchone()
        return dict(r) if r else None

    @property
    def lastrowid(self):
        return self._cur.lastrowid

    @property
    def rowcount(self):
        return self._cur.rowcount

    def close(self):
        self._cur.close()


class SharedConnection:
    """One in-memory DB shared by all requests of a test; close() is a no-op."""

    def __init__(self):
        self._conn = sqlite3.connect(":memory:", check_same_thread=False, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        self._conn.executescript(SQLITE_SCHEMA)
        self._conn.execute("BEGIN")

    def cursor(self):
        return _Cursor(self._conn.cursor())

    def commit(self):
        self._conn.execute("COMMIT")
        self._conn.execute("BEGIN")

    def rollback(self):
        self._conn.execute("ROLLBACK")
        self._conn.execute("BEGIN")

    def close(self):
        pass

    def raw(self, sql, params=()):
        cur = self._conn.execute(sql, params)
        return cur
