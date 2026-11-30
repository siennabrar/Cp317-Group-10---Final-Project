import hashlib
import os
import re
import sqlite3
from decimal import Decimal

SCHEMA_SQL = """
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
  daily_rate NUMERIC NOT NULL DEFAULT 60 CHECK (daily_rate > 0),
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


def _sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


def _seed(conn):
    conn.executemany(
        "INSERT INTO employee (first_name, last_name, email, password_hash, employee_type) VALUES (?,?,?,?,?)",
        [("Sienna", "Brar", "sienna.brar@rental.com", _sha("Manager123!"), "Manager"),
         ("Prashant", "upad", "prashant.upad@rental.com", _sha("Floor123!"), "Floor Level"),
         ("Saiel", "Green", "saiel.green@rental.com", _sha("Floor456!"), "Floor Level")])
    conn.executemany(
        "INSERT INTO customer (first_name, last_name, email, password_hash, age, license_number, license_class) "
        "VALUES (?,?,?,?,?,?,?)",
        [("Emily", "Tremblay", "emily.t@gmail.com", _sha("pass1"), 24, "T1234-56789-01234", "G"),
         ("Noah", "Singh", "noah.s@gmail.com", _sha("pass2"), 19, "S9876-54321-09876", "G2"),
         ("Olivia", "Martin", "olivia.m@gmail.com", _sha("pass3"), 35, "M5555-44444-33333", "D")])
    conn.executemany(
        "INSERT INTO vehicle (license_plate, vehicle_type, license_requirement, make, model, year, "
        "daily_rate, ready_to_rent) VALUES (?,?,?,?,?,?,?,?)",
        [("ABCD123", "Sedan", "G2", "Toyota", "Corolla", 2023, 55, 1),
         ("EFGH456", "SUV", "G", "Honda", "CR-V", 2022, 80, 1),
         ("IJKL789", "Coupe", "G", "Ford", "Mustang", 2024, 120, 0),
         ("MNOP012", "Truck", "D", "Ford", "F-750", 2021, 300, 1)])
    conn.executemany(
        "INSERT INTO vehicle_availability (license_plate, start_date, end_date, status) VALUES (?,?,?,?)",
        [("ABCD123", "2026-10-20", "2026-10-25", "Rented"),
         ("ABCD123", "2026-10-26", "2026-12-31", "Available"),
         ("EFGH456", "2026-10-22", "2026-10-24", "On Hold"),
         ("EFGH456", "2026-10-25", "2026-12-31", "Available"),
         ("IJKL789", "2026-10-18", "2026-10-30", "Maintenance"),
         ("MNOP012", "2026-10-01", "2026-12-31", "Available")])
    conn.executemany(
        "INSERT INTO rental (customer_id, license_plate, employee_id, pickup_date, return_date, "
        "total_cost, rental_status) VALUES (?,?,?,?,?,?,?)",
        [(1, "EFGH456", 2, "2026-08-01", "2026-08-05", 320, "Completed"),
         (1, "ABCD123", 3, "2026-10-20", "2026-10-25", 275, "Active"),
         (2, "EFGH456", 2, "2026-10-22", "2026-10-24", 150, "Reserved"),
         (3, "MNOP012", 1, "2026-06-10", "2026-06-12", 600, "Completed"),
         # past bookings across the year, so the busiest-month report has data (July is busiest)
         (1, "ABCD123", 2, "2026-01-10", "2026-01-12", 110, "Completed"),
         (3, "EFGH456", 2, "2026-03-05", "2026-03-08", 240, "Completed"),
         (2, "ABCD123", 3, "2026-05-02", "2026-05-04", 110, "Completed"),
         (1, "IJKL789", 3, "2026-05-20", "2026-05-22", 240, "Completed"),
         (1, "ABCD123", 2, "2026-07-01", "2026-07-04", 165, "Completed"),
         (2, "ABCD123", 3, "2026-07-10", "2026-07-12", 110, "Completed"),
         (3, "MNOP012", 2, "2026-07-15", "2026-07-17", 600, "Completed"),
         (3, "EFGH456", 3, "2026-07-24", "2026-07-28", 320, "Completed"),
         (2, "ABCD123", 2, "2026-08-14", "2026-08-16", 110, "Completed"),
         (1, "EFGH456", 3, "2026-09-05", "2026-09-07", 160, "Completed")])


def init_database(path):
    if os.path.exists(path):
        return
    conn = sqlite3.connect(path)
    try:
        conn.executescript(SCHEMA_SQL)
        _seed(conn)
        conn.commit()
    finally:
        conn.close()


class Cursor:

    def __init__(self, cur):
        self._cur = cur

    def execute(self, sql, params=()):
        sql = re.sub(r"\s+FOR UPDATE\s*$", "", sql.strip(), flags=re.I).replace("%s", "?")
        params = tuple(float(p) if isinstance(p, Decimal) else p for p in params)
        self._cur.execute(sql, params)

    def fetchall(self):
        return [dict(r) for r in self._cur.fetchall()]

    def fetchone(self):
        row = self._cur.fetchone()
        return dict(row) if row else None

    @property
    def lastrowid(self):
        return self._cur.lastrowid

    @property
    def rowcount(self):
        return self._cur.rowcount

    def close(self):
        self._cur.close()


class FileConnection:

    def __init__(self, path):
        self._conn = sqlite3.connect(path, timeout=10, isolation_level=None)
        self._conn.row_factory = sqlite3.Row
        self._conn.execute("PRAGMA foreign_keys = ON")
        self._conn.execute("BEGIN IMMEDIATE")

    def cursor(self):
        return Cursor(self._conn.cursor())

    def commit(self):
        self._conn.execute("COMMIT")
        self._conn.execute("BEGIN IMMEDIATE")

    def rollback(self):
        self._conn.execute("ROLLBACK")
        self._conn.execute("BEGIN IMMEDIATE")

    def close(self):
        self._conn.close()


def connect(cfg):
    return FileConnection(cfg["SQLITE_PATH"])
