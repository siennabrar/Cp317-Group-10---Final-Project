-- Two small additions the frontend uses. Run after car_rental.sql.
USE car_rental;

-- 1) Daily rate, so customers can see prices and rental.total_cost can be
--    computed (total_cost = daily_rate * DATEDIFF(return_date, pickup_date)).
--    Values below match the sample rental.total_cost figures.
ALTER TABLE vehicle ADD COLUMN daily_rate DECIMAL(6,2) NOT NULL DEFAULT 60.00;
UPDATE vehicle SET daily_rate = 55.00  WHERE license_plate = 'ABCD123';
UPDATE vehicle SET daily_rate = 80.00  WHERE license_plate = 'EFGH456';
UPDATE vehicle SET daily_rate = 120.00 WHERE license_plate = 'IJKL789';
UPDATE vehicle SET daily_rate = 300.00 WHERE license_plate = 'MNOP012';

-- 2) Optional note on a status entry (e.g. why a car was flagged for maintenance).
ALTER TABLE vehicle_availability ADD COLUMN note VARCHAR(255) NULL;
