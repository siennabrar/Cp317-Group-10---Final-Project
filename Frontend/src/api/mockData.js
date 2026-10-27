// Copy of the sample data in the team's car_rental.sql, so the mock behaves the
// same as the real database. Field names are the MySQL column names, so the
// Node backend can return query rows as-is.
//
// Only addition: vehicle.daily_rate (proposed column, see Database/frontend-additions.sql).
// The values are worked out from the sample rental.total_cost figures.

export const seedVehicles = [
  { license_plate: 'ABCD123', vehicle_type: 'Sedan', license_requirement: 'G2', make: 'Toyota', model: 'Corolla', year: 2023, ready_to_rent: true,  daily_rate: 55 },
  { license_plate: 'EFGH456', vehicle_type: 'SUV',   license_requirement: 'G',  make: 'Honda',  model: 'CR-V',    year: 2022, ready_to_rent: true,  daily_rate: 80 },
  { license_plate: 'IJKL789', vehicle_type: 'Coupe', license_requirement: 'G',  make: 'Ford',   model: 'Mustang', year: 2024, ready_to_rent: false, daily_rate: 120 },
  { license_plate: 'MNOP012', vehicle_type: 'Truck', license_requirement: 'D',  make: 'Ford',   model: 'F-750',   year: 2021, ready_to_rent: true,  daily_rate: 300 },
];

export const seedAvailability = [
  { availability_id: 1, license_plate: 'ABCD123', start_date: '2026-10-20', end_date: '2026-10-25', status: 'Rented',      note: null },
  { availability_id: 2, license_plate: 'ABCD123', start_date: '2026-10-26', end_date: '2026-12-31', status: 'Available',   note: null },
  { availability_id: 3, license_plate: 'EFGH456', start_date: '2026-10-22', end_date: '2026-10-24', status: 'On Hold',     note: null },
  { availability_id: 4, license_plate: 'EFGH456', start_date: '2026-10-25', end_date: '2026-12-31', status: 'Available',   note: null },
  { availability_id: 5, license_plate: 'IJKL789', start_date: '2026-10-18', end_date: '2026-10-30', status: 'Maintenance', note: null },
  { availability_id: 6, license_plate: 'MNOP012', start_date: '2026-10-01', end_date: '2026-12-31', status: 'Available',   note: null },
];

export const seedRentals = [
  { rental_id: 1, customer_id: 1, license_plate: 'EFGH456', employee_id: 2, pickup_date: '2026-08-01', return_date: '2026-08-05', total_cost: 320.0, rental_status: 'Completed' },
  { rental_id: 2, customer_id: 1, license_plate: 'ABCD123', employee_id: 3, pickup_date: '2026-10-20', return_date: '2026-10-25', total_cost: 275.0, rental_status: 'Active' },
  { rental_id: 3, customer_id: 2, license_plate: 'EFGH456', employee_id: 2, pickup_date: '2026-10-22', return_date: '2026-10-24', total_cost: 150.0, rental_status: 'Reserved' },
  { rental_id: 4, customer_id: 3, license_plate: 'MNOP012', employee_id: 1, pickup_date: '2026-06-10', return_date: '2026-06-12', total_cost: 600.0, rental_status: 'Completed' },
];
