
DROP DATABASE IF EXISTS car_rental;
CREATE DATABASE car_rental;
USE car_rental;

-- ---------------------------------------------------------------------
-- 1. EMPLOYEE
-- ---------------------------------------------------------------------
CREATE TABLE employee (
    employee_id    INT AUTO_INCREMENT PRIMARY KEY,
    first_name     VARCHAR(50)  NOT NULL,
    last_name      VARCHAR(50)  NOT NULL,
    email          VARCHAR(100) NOT NULL UNIQUE,          -- used as login
    password_hash  VARCHAR(255) NOT NULL,                 -- never store plain text
    employee_type  ENUM('Manager', 'Floor Level') NOT NULL DEFAULT 'Floor Level'
);

-- ---------------------------------------------------------------------
-- 2. CUSTOMER
-- ---------------------------------------------------------------------
CREATE TABLE customer (
    customer_id     INT AUTO_INCREMENT PRIMARY KEY,
    first_name      VARCHAR(50)  NOT NULL,
    last_name       VARCHAR(50)  NOT NULL,
    email           VARCHAR(100) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    age             TINYINT UNSIGNED NOT NULL,
    license_number  VARCHAR(20)  NOT NULL UNIQUE,
    license_class   ENUM('G2', 'G', 'D', 'AZ') NOT NULL,  -- Ontario licence classes
    CONSTRAINT chk_customer_age CHECK (age >= 18)
);
-- Rental history is stored in the RENTAL table below (one row per rental),
-- and can be viewed with the customer_rental_history view.

-- ---------------------------------------------------------------------
-- 3. VEHICLE
-- ---------------------------------------------------------------------
CREATE TABLE vehicle (
    license_plate        VARCHAR(10) PRIMARY KEY,
    vehicle_type         ENUM('SUV', 'Sedan', 'Coupe', 'Truck') NOT NULL,
    license_requirement  ENUM('G2', 'G', 'D', 'AZ') NOT NULL DEFAULT 'G',
    make                 VARCHAR(50) NOT NULL,
    model                VARCHAR(50) NOT NULL,
    year                 SMALLINT    NOT NULL,
    ready_to_rent        BOOLEAN     NOT NULL DEFAULT TRUE,  -- cleaned, inspected, fuelled
    CONSTRAINT chk_vehicle_year CHECK (year BETWEEN 1990 AND 2100)
);

-- ---------------------------------------------------------------------
-- 4. VEHICLE_AVAILABILITY  (dates + status category)
--    A vehicle has many date ranges, each with one status.
-- ---------------------------------------------------------------------
CREATE TABLE vehicle_availability (
    availability_id  INT AUTO_INCREMENT PRIMARY KEY,
    license_plate    VARCHAR(10) NOT NULL,
    start_date       DATE NOT NULL,
    end_date         DATE NOT NULL,
    status           ENUM('Available', 'On Hold', 'Rented', 'Maintenance') NOT NULL,
    CONSTRAINT chk_avail_dates CHECK (end_date >= start_date),
    CONSTRAINT fk_avail_vehicle FOREIGN KEY (license_plate)
        REFERENCES vehicle(license_plate)
        ON UPDATE CASCADE ON DELETE CASCADE
);

-- ---------------------------------------------------------------------
-- 5. RENTAL  (customer rental history)
-- ---------------------------------------------------------------------
CREATE TABLE rental (
    rental_id      INT AUTO_INCREMENT PRIMARY KEY,
    customer_id    INT         NOT NULL,
    license_plate  VARCHAR(10) NOT NULL,
    employee_id    INT,                                   -- employee who processed it
    pickup_date    DATE        NOT NULL,
    return_date    DATE        NOT NULL,
    total_cost     DECIMAL(8,2),
    rental_status  ENUM('Reserved', 'Active', 'Completed', 'Cancelled') NOT NULL DEFAULT 'Reserved',
    CONSTRAINT chk_rental_dates CHECK (return_date >= pickup_date),
    CONSTRAINT fk_rental_customer FOREIGN KEY (customer_id)
        REFERENCES customer(customer_id) ON DELETE CASCADE,
    CONSTRAINT fk_rental_vehicle FOREIGN KEY (license_plate)
        REFERENCES vehicle(license_plate) ON UPDATE CASCADE,
    CONSTRAINT fk_rental_employee FOREIGN KEY (employee_id)
        REFERENCES employee(employee_id) ON DELETE SET NULL
);

-- =====================================================================
-- SAMPLE DATA
-- (SHA2 is used only for demo data. In your app, hash passwords with
--  bcrypt, e.g. password_hash() in PHP or the bcrypt package in Node.)
-- =====================================================================
INSERT INTO employee (first_name, last_name, email, password_hash, employee_type) VALUES
('Maria', 'Lopez',  'maria.lopez@rental.com', SHA2('Manager123!', 256), 'Manager'),
('James', 'Chen',   'james.chen@rental.com',  SHA2('Floor123!', 256),   'Floor Level'),
('Aisha', 'Khan',   'aisha.khan@rental.com',  SHA2('Floor456!', 256),   'Floor Level');

INSERT INTO customer (first_name, last_name, email, password_hash, age, license_number, license_class) VALUES
('Emily', 'Tremblay', 'emily.t@gmail.com',  SHA2('pass1', 256), 24, 'T1234-56789-01234', 'G'),
('Noah',  'Singh',    'noah.s@gmail.com',   SHA2('pass2', 256), 19, 'S9876-54321-09876', 'G2'),
('Olivia','Martin',   'olivia.m@gmail.com', SHA2('pass3', 256), 35, 'M5555-44444-33333', 'D');

INSERT INTO vehicle (license_plate, vehicle_type, license_requirement, make, model, year, ready_to_rent) VALUES
('ABCD123', 'Sedan', 'G2', 'Toyota', 'Corolla', 2023, TRUE),
('EFGH456', 'SUV',   'G',  'Honda',  'CR-V',    2022, TRUE),
('IJKL789', 'Coupe', 'G',  'Ford',   'Mustang', 2024, FALSE),
('MNOP012', 'Truck', 'D',  'Ford',   'F-750',   2021, TRUE);

INSERT INTO vehicle_availability (license_plate, start_date, end_date, status) VALUES
('ABCD123', '2026-10-20', '2026-10-25', 'Rented'),
('ABCD123', '2026-10-26', '2026-12-31', 'Available'),
('EFGH456', '2026-10-22', '2026-10-24', 'On Hold'),
('EFGH456', '2026-10-25', '2026-12-31', 'Available'),
('IJKL789', '2026-10-18', '2026-10-30', 'Maintenance'),
('MNOP012', '2026-10-01', '2026-12-31', 'Available');

INSERT INTO rental (customer_id, license_plate, employee_id, pickup_date, return_date, total_cost, rental_status) VALUES
(1, 'EFGH456', 2, '2026-08-01', '2026-08-05', 320.00, 'Completed'),
(1, 'ABCD123', 3, '2026-10-20', '2026-10-25', 275.00, 'Active'),
(2, 'EFGH456', 2, '2026-10-22', '2026-10-24', 150.00, 'Reserved'),
(3, 'MNOP012', 1, '2026-06-10', '2026-06-12', 600.00, 'Completed');

-- =====================================================================
-- VIEWS
-- =====================================================================

-- Full rental history per customer
CREATE VIEW customer_rental_history AS
SELECT c.customer_id,
       CONCAT(c.first_name, ' ', c.last_name) AS customer_name,
       r.rental_id, v.license_plate, v.make, v.model, v.vehicle_type,
       r.pickup_date, r.return_date, r.total_cost, r.rental_status
FROM customer c
JOIN rental  r ON r.customer_id = c.customer_id
JOIN vehicle v ON v.license_plate = r.license_plate;

-- Vehicles that can be rented today
CREATE VIEW vehicles_available_today AS
SELECT v.*
FROM vehicle v
JOIN vehicle_availability a ON a.license_plate = v.license_plate
WHERE a.status = 'Available'
  AND CURDATE() BETWEEN a.start_date AND a.end_date
  AND v.ready_to_rent = TRUE;

