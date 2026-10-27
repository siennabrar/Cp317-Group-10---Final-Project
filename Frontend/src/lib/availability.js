// Pure business rules for Sprint 1, matching the car_rental MySQL schema.
// No React here, so they're easy to unit test and the Node backend can mirror
// them (the equivalent SQL is in README.md).
//
// Schema facts these rules follow:
//  - vehicle.license_plate is the primary key
//  - vehicle.ready_to_rent = FALSE  -> never offered to customers
//  - vehicle_availability rows give a status per date range (dates INCLUSIVE):
//      'Available' | 'On Hold' | 'Rented' | 'Maintenance'
//  - rental rows with rental_status 'Reserved' or 'Active' block those dates

export const MAX_RENTAL_DAYS = 30; // UI-1 conversation: "Max rental period needed"

export const STATUS = {
  AVAILABLE: 'Available',
  ON_HOLD: 'On Hold',
  RENTED: 'Rented',
  MAINTENANCE: 'Maintenance',
  UNSCHEDULED: 'Unscheduled', // no vehicle_availability row covers today
};

export const VEHICLE_TYPES = ['Sedan', 'SUV', 'Coupe', 'Truck']; // vehicle.vehicle_type ENUM

const BLOCKING_RENTAL = ['Reserved', 'Active'];

/** Parse "YYYY-MM-DD" as a local date (avoids timezone off-by-one). */
export function parseDate(str) {
  if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [y, m, d] = str.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return isNaN(date) ? null : date;
}

export function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso, n) {
  const d = parseDate(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

/** Rental length in days: pickup to return (matches the sample total_cost values). */
export function rentalDays(start, end) {
  const s = parseDate(start);
  const e = parseDate(end);
  if (!s || !e) return 0;
  return Math.round((e - s) / 86400000);
}

/** Validate a requested rental window. Returns an error message, or null if valid. */
export function validateDateRange(start, end, today = new Date()) {
  const s = parseDate(start);
  const e = parseDate(end);
  if (!s || !e) return 'Please choose both a pickup and a return date.';

  const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (s < todayMidnight) return 'Pickup date cannot be in the past.';
  if (e <= s) return 'Return date must be after the pickup date.';

  const days = rentalDays(start, end);
  if (days > MAX_RENTAL_DAYS) {
    return `Rentals can be at most ${MAX_RENTAL_DAYS} days (you selected ${days}).`;
  }
  return null;
}

/** Inclusive overlap, same as SQL: a.start <= b.end AND b.start <= a.end. */
export function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart <= bEnd && bStart <= aEnd;
}

/**
 * Can this vehicle be rented for [start, end]? (UI-1 + REP-2)
 *  1. ready_to_rent must be TRUE
 *  2. one 'Available' availability row must cover the whole window
 *  3. no 'On Hold' / 'Rented' / 'Maintenance' row may overlap the window
 *  4. no 'Reserved' / 'Active' rental may overlap the window
 */
export function isVehicleAvailable(vehicle, availability, rentals, start, end) {
  if (!vehicle.ready_to_rent) return false;
  const plate = vehicle.license_plate;
  const rows = availability.filter((a) => a.license_plate === plate);

  const covered = rows.some(
    (a) => a.status === STATUS.AVAILABLE && a.start_date <= start && a.end_date >= end
  );
  if (!covered) return false;

  const blocked = rows.some(
    (a) => a.status !== STATUS.AVAILABLE && rangesOverlap(start, end, a.start_date, a.end_date)
  );
  if (blocked) return false;

  return !rentals.some(
    (r) =>
      r.license_plate === plate &&
      BLOCKING_RENTAL.includes(r.rental_status) &&
      rangesOverlap(start, end, r.pickup_date, r.return_date)
  );
}

/** UI-1 + UI-2: available vehicles for the window, optionally filtered. */
export function searchVehicles(vehicles, availability, rentals, { start, end, type, maxPrice }) {
  return vehicles
    .filter((v) => isVehicleAvailable(v, availability, rentals, start, end))
    .filter((v) => !type || type === 'All' || v.vehicle_type === type)
    .filter((v) => !maxPrice || v.daily_rate == null || Number(v.daily_rate) <= Number(maxPrice))
    .sort((a, b) => (Number(a.daily_rate) || 0) - (Number(b.daily_rate) || 0));
}

/** Status shown to staff = the availability row covering today. */
export function currentStatus(plate, availability, today) {
  const row = availability.find(
    (a) => a.license_plate === plate && a.start_date <= today && a.end_date >= today
  );
  return row ? { status: row.status, note: row.note || '', row } : { status: STATUS.UNSCHEDULED, note: '', row: null };
}

/**
 * REP-2: status changes staff are allowed to make.
 *  - Check out:        Available / On Hold -> Rented
 *  - Release hold:     On Hold             -> Available
 *  - Check in:         Rented              -> Available
 *  - Flag maintenance: Available / Rented  -> Maintenance
 *  - Mark repaired:    Maintenance         -> Available
 */
export function allowedTransitions(status) {
  switch (status) {
    case STATUS.AVAILABLE:
      return [
        { label: 'Check out', to: STATUS.RENTED },
        { label: 'Flag maintenance', to: STATUS.MAINTENANCE },
      ];
    case STATUS.ON_HOLD:
      return [
        { label: 'Check out', to: STATUS.RENTED },
        { label: 'Release hold', to: STATUS.AVAILABLE },
      ];
    case STATUS.RENTED:
      return [
        { label: 'Check in', to: STATUS.AVAILABLE },
        { label: 'Check in + flag', to: STATUS.MAINTENANCE },
      ];
    case STATUS.MAINTENANCE:
      return [{ label: 'Mark repaired', to: STATUS.AVAILABLE }];
    case STATUS.UNSCHEDULED:
      return [{ label: 'Make available', to: STATUS.AVAILABLE }];
    default:
      return [];
  }
}

export function canTransition(from, to) {
  return allowedTransitions(from).some((t) => t.to === to);
}

/**
 * Apply a status change the way the backend should store it:
 * the row covering today is cut off at yesterday (or removed if it starts today),
 * and a new row starts today with the new status, running to the old row's end
 * date (or `defaultEnd` if there was no row). Returns a new availability array.
 */
export function applyStatusChange(availability, plate, newStatus, note, today, defaultEnd, nextId) {
  const { row } = currentStatus(plate, availability, today);
  let rows = availability.slice();
  let end = defaultEnd;
  if (row) {
    end = row.end_date < today ? defaultEnd : row.end_date;
    rows = rows.filter((a) => a !== row);
    if (row.start_date < today) rows.push({ ...row, end_date: addDays(today, -1) });
  }
  rows.push({
    availability_id: nextId,
    license_plate: plate,
    start_date: today,
    end_date: end,
    status: newStatus,
    note: note || null,
  });
  return rows;
}
