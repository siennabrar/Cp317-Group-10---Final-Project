import hashlib
import unittest
from datetime import timedelta

from carrental import create_app, services
from tests.sqlite_support import SharedConnection

TODAY = services.today()


def d(offset):
    return (TODAY + timedelta(days=offset)).isoformat()


class ApiTestCase(unittest.TestCase):
    def setUp(self):
        self.conn = SharedConnection()
        self.app = create_app({
            "TESTING": True, "SECRET_KEY": "test-secret", "DB_FACTORY": lambda cfg: self.conn,
            "PASSWORD_HASH_METHOD": "pbkdf2:sha256:1000", "CORS_ORIGINS": "*",
        })
        self.c = self.app.test_client()
        self._seed()

    def _seed(self):
        sha = lambda p: hashlib.sha256(p.encode()).hexdigest()
        r = self.conn.raw
        r("INSERT INTO employee VALUES (1,'Sienna','Brar','mgr@rental.com',?, 'Manager')", (sha("Manager123!"),))
        r("INSERT INTO employee VALUES (2,'Prashant','upad','floor@rental.com',?, 'Floor Level')", (sha("Floor123!"),))
        r("INSERT INTO customer VALUES (1,'Emily','Tremblay','emily@x.com',?,24,'T1234-56789-01234','G')", (sha("pass1234"),))
        r("INSERT INTO customer VALUES (2,'Noah','Singh','noah@x.com',?,19,'S9876-54321-09876','G2')", (sha("pass2345"),))
        r("INSERT INTO customer VALUES (3,'Olivia','Martin','olivia@x.com',?,35,'M5555-44444-33333','D')", (sha("pass3456"),))
        r("INSERT INTO vehicle VALUES ('ABCD123','Sedan','G2','Toyota','Corolla',2023,55,1)")
        r("INSERT INTO vehicle VALUES ('EFGH456','SUV','G','Honda','CR-V',2022,75,1)")
        r("INSERT INTO vehicle VALUES ('IJKL789','Coupe','G','Ford','Mustang',2024,120,0)")
        r("INSERT INTO vehicle VALUES ('MNOP012','Truck','D','Ford','F-750',2021,300,1)")
        self.conn.commit()

    def login(self, email, password, kind="customer"):
        res = self.c.post("/api/auth/login", json={"email": email, "password": password, "account_type": kind})
        self.assertEqual(res.status_code, 200, res.get_json())
        return {"Authorization": "Bearer " + res.get_json()["token"]}

    def manager(self):
        return self.login("mgr@rental.com", "Manager123!", "employee")

    def floor(self):
        return self.login("floor@rental.com", "Floor123!", "employee")

    def emily(self):
        return self.login("emily@x.com", "pass1234")

    def noah(self):
        return self.login("noah@x.com", "pass2345")

    def book(self, headers, plate, start, end, **extra):
        return self.c.post("/api/rentals", headers=headers,
                           json={"license_plate": plate, "pickup_date": start, "return_date": end, **extra})


class AuthTests(ApiTestCase):
    def test_health(self):
        self.assertEqual(self.c.get("/api/health").get_json(), {"status": "ok"})

    def test_register_and_login(self):
        body = {"first_name": "Ana", "last_name": "Lee", "email": "Ana@Example.com", "password": "Passw0rdX",
                "age": 30, "license_number": "a1111-22222-33333", "license_class": "G"}
        res = self.c.post("/api/auth/register", json=body)
        self.assertEqual(res.status_code, 201, res.get_json())
        self.assertEqual(res.get_json()["user"]["email"], "ana@example.com")
        self.assertNotIn("password_hash", str(res.get_json()))
        h = self.login("ana@example.com", "Passw0rdX")
        self.assertEqual(self.c.get("/api/auth/me", headers=h).get_json()["user"]["license_number"],
                         "A1111-22222-33333")

    def test_register_validation(self):
        good = {"first_name": "Ana", "last_name": "Lee", "email": "ana@example.com", "password": "Passw0rdX",
                "age": 30, "license_number": "A1111-22222-33333", "license_class": "G"}
        cases = [
            ({"age": 17}, 400), ({"age": "abc"}, 400), ({"age": True}, 400),
            ({"password": "short1"}, 400), ({"password": "allletters"}, 400),
            ({"email": "not-an-email"}, 400), ({"license_class": "Z"}, 400),
            ({"license_number": "12345"}, 400), ({"first_name": ""}, 400),
            ({"email": "emily@x.com"}, 409), ({"license_number": "T1234-56789-01234"}, 409),
        ]
        for change, status in cases:
            res = self.c.post("/api/auth/register", json={**good, **change})
            self.assertEqual(res.status_code, status, (change, res.get_json()))
        missing = {k: v for k, v in good.items() if k != "age"}
        self.assertEqual(self.c.post("/api/auth/register", json=missing).status_code, 400)
        self.assertEqual(self.c.post("/api/auth/register", data="nope").status_code, 400)

    def test_login_failures(self):
        a = self.c.post("/api/auth/login", json={"email": "ghost@x.com", "password": "whatever1"})
        b = self.c.post("/api/auth/login", json={"email": "emily@x.com", "password": "whatever1"})
        self.assertEqual((a.status_code, a.get_json()), (b.status_code, b.get_json()))
        self.assertEqual(a.status_code, 401)
        res = self.c.post("/api/auth/login", json={"email": "emily@x.com", "password": "pass1234",
                                                   "account_type": "employee"})
        self.assertEqual(res.status_code, 401)

    def test_login_email_ignores_case(self):
        self.conn.raw("UPDATE employee SET email='Floor.Staff@rental.com' WHERE employee_id=2"); self.conn.commit()
        self.login("floor.staff@rental.com", "Floor123!", "employee")
        self.login("FLOOR.STAFF@rental.com", "Floor123!", "employee")

    def test_legacy_hash_upgraded(self):
        self.emily()
        stored = self.conn.raw("SELECT password_hash FROM customer WHERE customer_id=1").fetchone()[0]
        self.assertTrue(stored.startswith("pbkdf2:sha256"))
        self.emily()

    def test_auth_required_and_bad_token(self):
        self.assertEqual(self.c.get("/api/auth/me").status_code, 401)
        self.assertEqual(self.c.get("/api/auth/me", headers={"Authorization": "Bearer junk"}).status_code, 401)


class VehicleSearchTests(ApiTestCase):
    def search(self, start, end, **q):
        qs = "&".join(f"{k}={v}" for k, v in {"start_date": start, "end_date": end, **q}.items())
        return self.c.get("/api/vehicles/available?" + qs)

    def plates(self, res):
        return {v["license_plate"] for v in res.get_json()["vehicles"]}

    def test_ready_filter_applies_when_starting_today(self):
        self.assertEqual(self.plates(self.search(d(0), d(2))), {"ABCD123", "EFGH456", "MNOP012"})

    def test_future_dates_include_not_ready_car(self):
        self.assertIn("IJKL789", self.plates(self.search(d(10), d(12))))

    def test_rental_blocks_dates(self):
        self.assertEqual(self.book(self.emily(), "EFGH456", d(5), d(8)).status_code, 201)
        self.assertNotIn("EFGH456", self.plates(self.search(d(7), d(9))))
        self.assertNotIn("EFGH456", self.plates(self.search(d(8), d(9))))
        self.assertIn("EFGH456", self.plates(self.search(d(9), d(10))))
        self.assertIn("EFGH456", self.plates(self.search(d(2), d(4))))

    def test_maintenance_block(self):
        self.conn.raw("INSERT INTO vehicle_availability (license_plate,start_date,end_date,status) "
                      "VALUES ('ABCD123',?,?,'Maintenance')", (d(3), d(6))); self.conn.commit()
        self.assertNotIn("ABCD123", self.plates(self.search(d(5), d(7))))
        self.assertIn("ABCD123", self.plates(self.search(d(7), d(9))))

    def test_filter_by_type(self):
        res = self.search(d(5), d(8), vehicle_type="SUV")
        self.assertEqual(self.plates(res), {"EFGH456"})
        self.assertEqual(res.get_json()["vehicles"][0]["daily_rate"], 75.0)

    def test_bad_input(self):
        self.assertEqual(self.search(d(5), d(3)).status_code, 400)
        self.assertEqual(self.search("2026-13-45", d(3)).status_code, 400)
        self.assertEqual(self.search(d(-3), d(3)).status_code, 400)
        self.assertEqual(self.search(d(5), d(8), vehicle_type="Boat").status_code, 400)
        self.assertEqual(self.c.get("/api/vehicles/available").status_code, 400)
        self.assertEqual(self.search(d(5), d(400)).status_code, 400)


class RentalTests(ApiTestCase):
    def test_reserve_and_price(self):
        res = self.book(self.emily(), "ABCD123", d(5), d(10))
        self.assertEqual(res.status_code, 201, res.get_json())
        r = res.get_json()["rental"]
        self.assertEqual((r["total_cost"], r["rental_status"]), (275.0, "Reserved"))

    def test_same_day_rental_billed_one_day(self):
        self.assertEqual(self.book(self.emily(), "ABCD123", d(5), d(5)).get_json()["rental"]["total_cost"], 55.0)

    def test_requires_customer_login(self):
        self.assertEqual(self.c.post("/api/rentals", json={}).status_code, 401)
        self.assertEqual(self.book(self.manager(), "ABCD123", d(5), d(6)).status_code, 403)

    def test_licence_restriction(self):
        res = self.book(self.noah(), "EFGH456", d(5), d(6))
        self.assertEqual(res.status_code, 403)
        self.assertIn("G2", res.get_json()["error"])
        self.assertEqual(self.book(self.emily(), "MNOP012", d(5), d(6)).status_code, 403)
        self.assertEqual(self.book(self.noah(), "ABCD123", d(5), d(6)).status_code, 201)
        self.assertEqual(self.book(self.login("olivia@x.com", "pass3456"), "EFGH456", d(5), d(6)).status_code, 201)

    def test_double_booking_blocked(self):
        self.assertEqual(self.book(self.emily(), "ABCD123", d(5), d(8)).status_code, 201)
        for s, e in [(d(5), d(8)), (d(7), d(12)), (d(3), d(5)), (d(6), d(7)), (d(8), d(9))]:
            res = self.book(self.noah(), "ABCD123", s, e)
            self.assertEqual(res.status_code, 409, (s, e, res.get_json()))
        self.assertEqual(self.book(self.noah(), "ABCD123", d(9), d(10)).status_code, 201)

    def test_blocked_dates_cannot_be_booked(self):
        self.conn.raw("INSERT INTO vehicle_availability (license_plate,start_date,end_date,status) "
                      "VALUES ('ABCD123',?,?,'Maintenance')", (d(3), d(6))); self.conn.commit()
        self.assertEqual(self.book(self.emily(), "ABCD123", d(5), d(7)).status_code, 409)

    def test_validation_errors(self):
        h = self.emily()
        self.assertEqual(self.book(h, "ABCD123", d(-1), d(2)).status_code, 400)
        self.assertEqual(self.book(h, "ABCD123", d(5), d(4)).status_code, 400)
        self.assertEqual(self.book(h, "ABCD123", d(5), d(200)).status_code, 400)
        self.assertEqual(self.book(h, "NOPE999", d(5), d(6)).status_code, 404)
        self.assertEqual(self.book(h, "ABCD123", "tomorrow", d(6)).status_code, 400)
        self.assertEqual(self.c.post("/api/rentals", headers=h, json={"pickup_date": d(5)}).status_code, 400)

    def test_not_ready_vehicle_cannot_be_booked_for_today(self):
        h = self.login("olivia@x.com", "pass3456")
        self.assertEqual(self.book(h, "IJKL789", d(0), d(1)).status_code, 409)
        self.assertEqual(self.book(h, "IJKL789", d(3), d(4)).status_code, 201)

    def test_history_only_shows_own_rentals(self):
        e, n = self.emily(), self.noah()
        rid = self.book(e, "ABCD123", d(5), d(6)).get_json()["rental"]["rental_id"]
        self.book(n, "ABCD123", d(7), d(8))
        mine = self.c.get("/api/rentals/mine", headers=e).get_json()
        self.assertEqual([r["rental_id"] for r in mine["rentals"]], [rid])
        self.assertEqual(self.c.get("/api/rentals/mine").status_code, 401)
        self.assertEqual(self.c.get("/api/rentals/mine", headers=self.manager()).status_code, 403)


class SearchExtrasTests(ApiTestCase):
    def test_total_cost_and_max_price(self):
        res = self.c.get(f"/api/vehicles/available?start_date={d(5)}&end_date={d(8)}").get_json()
        suv = next(v for v in res["vehicles"] if v["license_plate"] == "EFGH456")
        self.assertEqual((suv["rental_days"], suv["total_cost"], suv["license_requirement"]), (3, 225.0, "G"))
        res = self.c.get(f"/api/vehicles/available?start_date={d(5)}&end_date={d(8)}&max_daily_rate=80")
        self.assertEqual({v["license_plate"] for v in res.get_json()["vehicles"]}, {"ABCD123", "EFGH456"})
        res = self.c.get(f"/api/vehicles/available?start_date={d(5)}&end_date={d(8)}"
                         f"&vehicle_type=Sedan&max_daily_rate=50")
        self.assertEqual(res.get_json()["count"], 0)
        self.assertEqual(self.c.get(f"/api/vehicles/available?start_date={d(5)}&end_date={d(8)}"
                                    f"&max_daily_rate=abc").status_code, 400)

    def test_thirty_day_limit(self):
        self.assertEqual(self.c.get(f"/api/vehicles/available?start_date={d(1)}&end_date={d(31)}").status_code, 200)
        self.assertEqual(self.c.get(f"/api/vehicles/available?start_date={d(1)}&end_date={d(32)}").status_code, 400)
        self.assertEqual(self.book(self.emily(), "ABCD123", d(1), d(32)).status_code, 400)


class StaffTests(ApiTestCase):
    def status(self, headers):
        res = self.c.get("/api/vehicles/status", headers=headers)
        self.assertEqual(res.status_code, 200, res.get_json())
        return {v["license_plate"]: v for v in res.get_json()["vehicles"]}

    def test_staff_only(self):
        self.assertEqual(self.c.get("/api/vehicles/status").status_code, 401)
        self.assertEqual(self.c.get("/api/vehicles/status", headers=self.emily()).status_code, 403)
        self.assertEqual(self.c.post("/api/vehicles/ABCD123/maintenance", headers=self.emily(), json={}).status_code, 403)

    def test_status_today(self):
        f = self.floor()
        st = self.status(f)
        self.assertEqual({p: v["status"] for p, v in st.items()},
                         {"ABCD123": "Available", "EFGH456": "Available", "IJKL789": "Available", "MNOP012": "Available"})
        self.assertFalse(st["IJKL789"]["ready_to_rent"])
        rid = self.book(self.emily(), "ABCD123", d(0), d(2)).get_json()["rental"]["rental_id"]
        self.assertEqual(self.status(f)["ABCD123"]["status"], "On Hold")
        self.c.post(f"/api/rentals/{rid}/check-out", headers=f)
        st = self.status(f)["ABCD123"]
        self.assertEqual((st["status"], st["current_rental"]["customer_name"]), ("Rented", "Emily Tremblay"))

    def test_check_out_and_in(self):
        f = self.floor()
        rid = self.book(self.emily(), "EFGH456", d(0), d(2)).get_json()["rental"]["rental_id"]
        self.assertEqual(self.c.post(f"/api/rentals/{rid}/check-in", headers=f).status_code, 409)
        self.assertEqual(self.c.post(f"/api/rentals/{rid}/check-out", headers=self.emily()).status_code, 403)
        res = self.c.post(f"/api/rentals/{rid}/check-out", headers=f).get_json()["rental"]
        self.assertEqual((res["rental_status"], res["employee_id"]), ("Active", 2))
        self.assertEqual(self.c.post(f"/api/rentals/{rid}/check-out", headers=f).status_code, 409)
        found = self.c.get(f"/api/vehicles/available?start_date={d(0)}&end_date={d(1)}").get_json()["vehicles"]
        self.assertNotIn("EFGH456", {v["license_plate"] for v in found})
        res = self.c.post(f"/api/rentals/{rid}/check-in", headers=f).get_json()["rental"]
        self.assertEqual(res["rental_status"], "Completed")
        self.assertFalse(self.status(f)["EFGH456"]["ready_to_rent"])
        found = self.c.get(f"/api/vehicles/available?start_date={d(0)}&end_date={d(1)}").get_json()["vehicles"]
        self.assertNotIn("EFGH456", {v["license_plate"] for v in found})
        self.c.patch("/api/vehicles/EFGH456/ready", headers=f, json={"ready_to_rent": True})
        found = self.c.get(f"/api/vehicles/available?start_date={d(0)}&end_date={d(1)}").get_json()["vehicles"]
        self.assertIn("EFGH456", {v["license_plate"] for v in found})
        self.assertEqual(self.c.patch("/api/vehicles/EFGH456/ready", headers=f,
                                      json={"ready_to_rent": "yes"}).status_code, 400)

    def test_check_out_rules(self):
        f = self.floor()
        later = self.book(self.emily(), "EFGH456", d(5), d(6)).get_json()["rental"]["rental_id"]
        self.assertEqual(self.c.post(f"/api/rentals/{later}/check-out", headers=f).status_code, 409)
        now = self.book(self.emily(), "ABCD123", d(0), d(1)).get_json()["rental"]["rental_id"]
        self.c.patch("/api/vehicles/ABCD123/ready", headers=f, json={"ready_to_rent": False})
        self.assertEqual(self.c.post(f"/api/rentals/{now}/check-out", headers=f).status_code, 409)
        self.assertEqual(self.c.post("/api/rentals/999/check-out", headers=f).status_code, 404)

    def test_maintenance_cycle(self):
        f = self.floor()
        res = self.c.post("/api/vehicles/ABCD123/maintenance", headers=f, json={"note": "Brake check"})
        self.assertEqual(res.status_code, 201, res.get_json())
        v = res.get_json()["vehicle"]
        self.assertEqual((v["status"], v["maintenance_note"]), ("Maintenance", "Brake check"))
        found = self.c.get(f"/api/vehicles/available?start_date={d(0)}&end_date={d(1)}").get_json()["vehicles"]
        self.assertNotIn("ABCD123", {x["license_plate"] for x in found})
        self.assertEqual(self.book(self.emily(), "ABCD123", d(2), d(3)).status_code, 409)
        res = self.c.post("/api/vehicles/ABCD123/repaired", headers=f)
        self.assertEqual(res.get_json()["vehicle"]["status"], "Available")
        self.assertEqual(self.book(self.emily(), "ABCD123", d(2), d(3)).status_code, 201)
        self.assertEqual(self.conn.raw("SELECT COUNT(*) FROM vehicle_availability").fetchone()[0], 1)
        self.assertEqual(self.c.post("/api/vehicles/ABCD123/repaired", headers=f).status_code, 409)

    def test_repair_keeps_earlier_maintenance_as_history(self):
        self.conn.raw("INSERT INTO vehicle_availability (license_plate,start_date,end_date,status,note) "
                      "VALUES ('ABCD123',?,?,'Maintenance','old')", (d(-3), d(10))); self.conn.commit()
        res = self.c.post("/api/vehicles/ABCD123/repaired", headers=self.floor())
        self.assertEqual(res.status_code, 200)
        row = self.conn.raw("SELECT status, end_date FROM vehicle_availability").fetchone()
        self.assertEqual((row[0], row[1]), ("Maintenance", d(-1)))
        self.assertEqual(self.status(self.floor())["ABCD123"]["status"], "Available")

    def test_maintenance_blocked_by_rentals_and_bad_input(self):
        f = self.floor()
        self.book(self.emily(), "ABCD123", d(0), d(3))
        self.assertEqual(self.c.post("/api/vehicles/ABCD123/maintenance", headers=f, json={}).status_code, 409)
        self.assertEqual(self.c.post("/api/vehicles/EFGH456/maintenance", headers=f,
                                     json={"start_date": d(-2)}).status_code, 400)
        self.assertEqual(self.c.post("/api/vehicles/EFGH456/maintenance", headers=f,
                                     json={"start_date": d(3), "end_date": d(1)}).status_code, 400)
        self.assertEqual(self.c.post("/api/vehicles/ZZZ999/maintenance", headers=f, json={}).status_code, 404)
        self.assertEqual(self.c.post("/api/vehicles/EFGH456/maintenance", headers=f,
                                     json={"note": "x" * 300}).status_code, 400)
        ok = self.c.post("/api/vehicles/EFGH456/maintenance", headers=f,
                         json={"start_date": d(4), "end_date": d(6), "note": ""})
        self.assertEqual(ok.status_code, 201)
        self.assertEqual(ok.get_json()["vehicle"]["status"], "Available")


class CancelTests(ApiTestCase):
    def cancel(self, rid, headers):
        return self.c.post(f"/api/rentals/{rid}/cancel", headers=headers)

    def test_customer_cancels_own_booking(self):
        e = self.emily()
        rid = self.book(e, "ABCD123", d(5), d(6)).get_json()["rental"]["rental_id"]
        res = self.cancel(rid, e)
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.get_json()["rental"]["rental_status"], "Cancelled")
        self.assertEqual(self.book(self.noah(), "ABCD123", d(5), d(6)).status_code, 201)

    def test_cannot_cancel_someone_elses_or_twice(self):
        e = self.emily()
        rid = self.book(e, "ABCD123", d(5), d(6)).get_json()["rental"]["rental_id"]
        self.assertEqual(self.cancel(rid, self.noah()).status_code, 404)
        self.assertEqual(self.cancel(rid, e).status_code, 200)
        self.assertEqual(self.cancel(rid, e).status_code, 409)
        self.assertEqual(self.cancel(999, e).status_code, 404)
        self.assertEqual(self.c.post(f"/api/rentals/{rid}/cancel").status_code, 401)

    def test_cannot_cancel_active_rental(self):
        e, f = self.emily(), self.floor()
        rid = self.book(e, "ABCD123", d(0), d(1)).get_json()["rental"]["rental_id"]
        self.c.post(f"/api/rentals/{rid}/check-out", headers=f)
        self.assertEqual(self.cancel(rid, e).status_code, 409)

    def test_customer_cannot_cancel_after_pickup_date_but_staff_can(self):
        self.conn.raw("INSERT INTO rental (customer_id,license_plate,pickup_date,return_date,total_cost,rental_status)"
                      " VALUES (1,'ABCD123',?,?,110,'Reserved')", (d(-2), d(1))); self.conn.commit()
        rid = self.conn.raw("SELECT MAX(rental_id) FROM rental").fetchone()[0]
        self.assertEqual(self.cancel(rid, self.emily()).status_code, 409)
        self.assertEqual(self.cancel(rid, self.floor()).status_code, 200)


class ReportTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        r = self.conn.raw
        r("INSERT INTO rental (customer_id,license_plate,employee_id,pickup_date,return_date,total_cost,rental_status)"
          " VALUES (1,'ABCD123',2,?,?,275,'Completed')", (d(-9), d(-5)))
        r("INSERT INTO rental (customer_id,license_plate,employee_id,pickup_date,return_date,total_cost,rental_status)"
          " VALUES (1,'ABCD123',2,?,?,110,'Active')", (d(-1), d(1)))
        r("INSERT INTO rental (customer_id,license_plate,employee_id,pickup_date,return_date,total_cost,rental_status)"
          " VALUES (2,'EFGH456',2,?,?,150,'Reserved')", (d(0), d(2)))
        r("INSERT INTO rental (customer_id,license_plate,employee_id,pickup_date,return_date,total_cost,rental_status)"
          " VALUES (3,'MNOP012',1,?,?,600,'Cancelled')", (d(-3), d(-1)))
        self.conn.commit()

    def test_permissions(self):
        self.assertEqual(self.c.get("/api/reports/daily-rentals", headers=self.floor()).status_code, 200)
        self.assertEqual(self.c.get("/api/reports/daily-rentals", headers=self.emily()).status_code, 403)
        self.assertEqual(self.c.get("/api/reports/daily-rentals").status_code, 401)
        for path in ("vehicle-utilization", "customer-preferences", "busiest-periods"):
            self.assertEqual(self.c.get(f"/api/reports/{path}", headers=self.floor()).status_code, 403)
            self.assertEqual(self.c.get(f"/api/reports/{path}", headers=self.emily()).status_code, 403)
            self.assertEqual(self.c.get(f"/api/reports/{path}").status_code, 401)

    def test_daily(self):
        res = self.c.get("/api/reports/daily-rentals", headers=self.manager()).get_json()
        self.assertEqual(res["date"], d(0))
        self.assertEqual(res["summary"]["pickups"], 1)
        self.assertEqual(res["summary"]["vehicles_on_rent"], 2)
        self.assertEqual(res["summary"]["booked_revenue_of_pickups"], 150.0)
        res = self.c.get(f"/api/reports/daily-rentals?date={d(1)}", headers=self.manager()).get_json()
        self.assertEqual(res["summary"]["returns_due"], 1)
        self.assertEqual(self.c.get("/api/reports/daily-rentals?date=bad", headers=self.manager()).status_code, 400)

    def test_daily_lists_cancellations(self):
        res = self.c.get(f"/api/reports/daily-rentals?date={d(-3)}", headers=self.floor()).get_json()
        self.assertEqual(res["summary"]["pickups"], 0)
        self.assertEqual([r["rental_status"] for r in res["cancellations"]], ["Cancelled"])
        res = self.c.get("/api/reports/daily-rentals", headers=self.floor()).get_json()
        self.assertEqual(res["cancellations"], [])

    def test_utilization(self):
        res = self.c.get(f"/api/reports/vehicle-utilization?start_date={d(-9)}&end_date={d(0)}",
                         headers=self.manager()).get_json()
        sedan = next(t for t in res["by_vehicle_type"] if t["vehicle_type"] == "Sedan")
        self.assertEqual(res["window_days"], 10)
        self.assertEqual((sedan["fleet_size"], sedan["rentals"], sedan["rented_days"]), (1, 2, 5 + 2))
        self.assertEqual(sedan["utilization_pct"], 70.0)
        self.assertEqual(sedan["revenue"], 385.0)
        truck = next(t for t in res["by_vehicle_type"] if t["vehicle_type"] == "Truck")
        self.assertEqual((truck["rentals"], truck["rented_days"]), (0, 0))
        self.assertEqual(self.c.get("/api/reports/vehicle-utilization", headers=self.manager()).status_code, 200)
        self.assertEqual(self.c.get(f"/api/reports/vehicle-utilization?start_date={d(0)}&end_date={d(-1)}",
                                    headers=self.manager()).status_code, 400)

    def test_preferences(self):
        res = self.c.get("/api/reports/customer-preferences", headers=self.manager())
        body = res.get_json()
        self.assertEqual(body["total_rentals_counted"], 3)
        self.assertEqual(body["by_vehicle_type"][0], {"vehicle_type": "Sedan", "rentals": 2, "share_pct": 66.7})
        rep = body["repeat_customers"]
        self.assertEqual((rep["count"], rep["rentals"], rep["favourite_vehicle_type"]), (1, 2, "Sedan"))
        favs = body["customer_favourites"]
        self.assertEqual([(c["total_rentals"], c["favourite_vehicle_type"]) for c in favs], [(2, "Sedan"), (1, "SUV")])
        # ADM-3: no individual customers in the report
        text = res.get_data(as_text=True)
        for name in ("Emily", "Noah", "Olivia", "customer_id", "customer_name"):
            self.assertNotIn(name, text)


class BusiestPeriodTests(ApiTestCase):
    def add(self, pickup, ret, cost, status="Completed"):
        self.conn.raw("INSERT INTO rental (customer_id,license_plate,employee_id,pickup_date,return_date,"
                      "total_cost,rental_status) VALUES (1,'ABCD123',2,?,?,?,?)", (pickup, ret, cost, status))
        self.conn.commit()

    def get(self, query="", headers=None):
        return self.c.get("/api/reports/busiest-periods" + query, headers=headers or self.manager())

    def test_busiest_month(self):
        self.add("2025-03-02", "2025-03-04", 110)
        self.add("2025-07-01", "2025-07-03", 110)
        self.add("2025-07-10", "2025-07-15", 275)
        self.add("2025-07-20", "2025-07-21", 55)
        self.add("2025-07-25", "2025-07-26", 55, "Cancelled")   # cancelled bookings don't count
        self.add("2025-12-30", "2026-01-02", 165)                # counted in the month it starts
        self.add("2024-07-01", "2024-07-02", 55)                 # other year ignored
        res = self.get("?year=2025")
        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        self.assertEqual(body["busiest_month"], "July")
        self.assertEqual(body["busiest_month_rentals"], 3)
        self.assertEqual(body["total_rentals"], 5)
        july = body["by_month"][6]
        self.assertEqual((july["rentals"], july["rental_days"], july["revenue"]), (3, 8, 440.0))
        self.assertEqual(body["by_month"][11]["rentals"], 1)
        self.assertEqual(len(body["by_month"]), 12)

    def test_tie_and_empty_year(self):
        self.add("2025-03-02", "2025-03-04", 110)
        self.add("2025-05-02", "2025-05-04", 110)
        body = self.get("?year=2025").get_json()
        self.assertIsNone(body["busiest_month"])
        self.assertEqual(body["busiest_months"], ["March", "May"])
        body = self.get("?year=2030").get_json()
        self.assertEqual((body["total_rentals"], body["busiest_months"]), (0, []))

    def test_default_year_and_bad_input(self):
        self.assertEqual(self.get().get_json()["year"], TODAY.year)
        self.assertEqual(self.get("?year=abc").status_code, 400)
        self.assertEqual(self.get("?year=1800").status_code, 400)


class ModifyReservationTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        res = self.book(self.emily(), "ABCD123", d(5), d(7))
        self.rid = res.get_json()["rental"]["rental_id"]

    def patch(self, body, rid=None, headers=None):
        return self.c.patch(f"/api/rentals/{rid or self.rid}", json=body,
                            headers=headers if headers is not None else self.floor())

    def test_staff_change_dates_reprices(self):
        res = self.patch({"pickup_date": d(6), "return_date": d(10)})
        self.assertEqual(res.status_code, 200, res.get_json())
        body = res.get_json()
        self.assertEqual((body["rental"]["pickup_date"], body["rental"]["return_date"]), (d(6), d(10)))
        self.assertEqual(body["rental"]["total_cost"], 220.0)
        self.assertEqual(body["rental"]["employee_id"], 2)
        self.assertEqual(body["previous"]["total_cost"], 110.0)
        self.assertEqual(body["rental"]["rental_status"], "Reserved")

    def test_extend_over_own_dates_is_allowed(self):
        self.assertEqual(self.patch({"return_date": d(9)}).status_code, 200)

    def test_change_car(self):
        res = self.patch({"license_plate": "efgh-456"})
        self.assertEqual(res.status_code, 200, res.get_json())
        self.assertEqual(res.get_json()["rental"]["license_plate"], "EFGH456")
        self.assertEqual(res.get_json()["rental"]["total_cost"], 150.0)
        # the old car is free again
        self.assertEqual(self.book(self.noah(), "ABCD123", d(5), d(7)).status_code, 201)

    def test_conflicts_and_blocks(self):
        self.book(self.noah(), "ABCD123", d(9), d(11))
        self.assertEqual(self.patch({"return_date": d(10)}).status_code, 409)
        self.conn.raw("INSERT INTO vehicle_availability (license_plate,start_date,end_date,status) "
                      "VALUES ('EFGH456',?,?,'Maintenance')", (d(4), d(8))); self.conn.commit()
        self.assertEqual(self.patch({"license_plate": "EFGH456"}).status_code, 409)

    def test_licence_rule_uses_customer_licence(self):
        rid = self.book(self.noah(), "ABCD123", d(20), d(21)).get_json()["rental"]["rental_id"]
        self.assertEqual(self.patch({"license_plate": "EFGH456"}, rid=rid).status_code, 409)

    def test_rules_and_validation(self):
        self.assertEqual(self.patch({}).status_code, 400)
        self.assertEqual(self.patch({"pickup_date": d(5)}).status_code, 400)          # nothing changed
        self.assertEqual(self.patch({"pickup_date": d(-1)}).status_code, 400)         # in the past
        self.assertEqual(self.patch({"return_date": d(40)}).status_code, 400)         # over 30 days
        self.assertEqual(self.patch({"return_date": "tomorrow"}).status_code, 400)
        self.assertEqual(self.patch({"license_plate": "ZZZ999"}).status_code, 404)
        self.assertEqual(self.patch({"return_date": d(8)}, rid=999).status_code, 404)

    def test_only_reserved_and_only_staff(self):
        self.assertEqual(self.patch({"return_date": d(8)}, headers=self.emily()).status_code, 403)
        self.assertEqual(self.patch({"return_date": d(8)}, headers={}).status_code, 401)
        self.c.post(f"/api/rentals/{self.rid}/cancel", headers=self.emily())
        self.assertEqual(self.patch({"return_date": d(8)}).status_code, 409)

    def test_staff_lookup(self):
        self.book(self.emily(), "EFGH456", d(3), d(4))
        f = self.floor()
        res = self.c.get("/api/rentals?status=reserved&q=abcd", headers=f).get_json()
        self.assertEqual([r["rental_id"] for r in res["rentals"]], [self.rid])
        self.assertEqual(self.c.get("/api/rentals?q=EMILY", headers=f).get_json()["count"], 2)
        self.assertEqual(self.c.get("/api/rentals?q=efgh", headers=f).get_json()["count"], 1)
        self.assertEqual(self.c.get("/api/rentals", headers=f).get_json()["count"], 2)
        self.assertEqual(self.c.get("/api/rentals?status=lost", headers=f).status_code, 400)
        self.assertEqual(self.c.get("/api/rentals", headers=self.emily()).status_code, 403)


if __name__ == "__main__":
    unittest.main()
