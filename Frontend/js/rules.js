// Business rules for Sprint 1, matching the car_rental MySQL schema.
// Plain JavaScript, no libraries. Everything is placed on one global object
// called `Rules` so the other script files can use it.
//
// Schema facts these rules follow:
//  - vehicle.license_plate is the primary key
//  - vehicle.ready_to_rent = FALSE  -> never offered to customers
//  - vehicle_availability rows give a status per date range (dates INCLUSIVE):
//      'Available' | 'On Hold' | 'Rented' | 'Maintenance'
//  - rental rows with rental_status 'Reserved' or 'Active' block those dates

var Rules = (function () {
  var MAX_RENTAL_DAYS = 30; // UI-1: "Max rental period needed"

  var STATUS = {
    AVAILABLE: 'Available',
    ON_HOLD: 'On Hold',
    RENTED: 'Rented',
    MAINTENANCE: 'Maintenance',
    UNSCHEDULED: 'Unscheduled' // no vehicle_availability row covers today
  };

  var VEHICLE_TYPES = ['Sedan', 'SUV', 'Coupe', 'Truck']; // vehicle.vehicle_type ENUM
  var BLOCKING_RENTAL = ['Reserved', 'Active'];

  // "YYYY-MM-DD" -> Date at local midnight (avoids timezone off-by-one)
  function parseDate(str) {
    if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
    var p = str.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    return isNaN(d) ? null : d;
  }

  // Date -> "YYYY-MM-DD"
  function toISODate(date) {
    var m = String(date.getMonth() + 1).padStart(2, '0');
    var d = String(date.getDate()).padStart(2, '0');
    return date.getFullYear() + '-' + m + '-' + d;
  }

  function addDays(iso, n) {
    var d = parseDate(iso);
    d.setDate(d.getDate() + n);
    return toISODate(d);
  }

  function today() {
    return toISODate(new Date());
  }

  // Rental length in days, pickup to return (matches the sample total_cost values)
  function rentalDays(start, end) {
    var s = parseDate(start);
    var e = parseDate(end);
    if (!s || !e) return 0;
    return Math.round((e - s) / 86400000);
  }

  // Returns an error message, or null when the dates are valid
  function validateDateRange(start, end, now) {
    now = now || new Date();
    var s = parseDate(start);
    var e = parseDate(end);
    if (!s || !e) return 'Please choose both a pickup and a return date.';

    var midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (s < midnight) return 'Pickup date cannot be in the past.';
    if (e <= s) return 'Return date must be after the pickup date.';

    var days = rentalDays(start, end);
    if (days > MAX_RENTAL_DAYS) {
      return 'Rentals can be at most ' + MAX_RENTAL_DAYS + ' days (you selected ' + days + ').';
    }
    return null;
  }

  // Inclusive overlap, same as SQL: a.start <= b.end AND b.start <= a.end
  function rangesOverlap(aStart, aEnd, bStart, bEnd) {
    return aStart <= bEnd && bStart <= aEnd;
  }

  // Can this vehicle be rented for [start, end]?  (UI-1 + REP-2)
  //  1. ready_to_rent must be TRUE
  //  2. one 'Available' availability row must cover the whole trip
  //  3. no 'On Hold' / 'Rented' / 'Maintenance' row may overlap the trip
  //  4. no 'Reserved' / 'Active' rental may overlap the trip
  function isVehicleAvailable(vehicle, availability, rentals, start, end) {
    if (!vehicle.ready_to_rent) return false;
    var plate = vehicle.license_plate;
    var rows = availability.filter(function (a) { return a.license_plate === plate; });

    var covered = rows.some(function (a) {
      return a.status === STATUS.AVAILABLE && a.start_date <= start && a.end_date >= end;
    });
    if (!covered) return false;

    var blocked = rows.some(function (a) {
      return a.status !== STATUS.AVAILABLE && rangesOverlap(start, end, a.start_date, a.end_date);
    });
    if (blocked) return false;

    return !rentals.some(function (r) {
      return r.license_plate === plate &&
        BLOCKING_RENTAL.indexOf(r.rental_status) !== -1 &&
        rangesOverlap(start, end, r.pickup_date, r.return_date);
    });
  }

  // UI-1 + UI-2: available vehicles for the trip, filtered by type and price
  function searchVehicles(vehicles, availability, rentals, opts) {
    return vehicles
      .filter(function (v) { return isVehicleAvailable(v, availability, rentals, opts.start, opts.end); })
      .filter(function (v) { return !opts.type || opts.type === 'All' || v.vehicle_type === opts.type; })
      .filter(function (v) {
        return !opts.maxPrice || v.daily_rate == null || Number(v.daily_rate) <= Number(opts.maxPrice);
      })
      .sort(function (a, b) { return (Number(a.daily_rate) || 0) - (Number(b.daily_rate) || 0); });
  }

  // Staff "status today" = the availability row covering today
  function currentStatus(plate, availability, day) {
    var row = availability.find(function (a) {
      return a.license_plate === plate && a.start_date <= day && a.end_date >= day;
    });
    return row
      ? { status: row.status, note: row.note || '', row: row }
      : { status: STATUS.UNSCHEDULED, note: '', row: null };
  }

  // REP-2: the status changes staff are allowed to make
  function allowedTransitions(status) {
    switch (status) {
      case STATUS.AVAILABLE:
        return [{ label: 'Check out', to: STATUS.RENTED },
                { label: 'Flag maintenance', to: STATUS.MAINTENANCE }];
      case STATUS.ON_HOLD:
        return [{ label: 'Check out', to: STATUS.RENTED },
                { label: 'Release hold', to: STATUS.AVAILABLE }];
      case STATUS.RENTED:
        return [{ label: 'Check in', to: STATUS.AVAILABLE },
                { label: 'Check in + flag', to: STATUS.MAINTENANCE }];
      case STATUS.MAINTENANCE:
        return [{ label: 'Mark repaired', to: STATUS.AVAILABLE }];
      case STATUS.UNSCHEDULED:
        return [{ label: 'Make available', to: STATUS.AVAILABLE }];
      default:
        return [];
    }
  }

  function canTransition(from, to) {
    return allowedTransitions(from).some(function (t) { return t.to === to; });
  }

  // Store a status change the way the backend should: the row covering today
  // is cut off at yesterday (or removed if it starts today), and a new row
  // starts today with the new status. Returns a new array.
  function applyStatusChange(availability, plate, newStatus, note, day, defaultEnd, nextId) {
    var cur = currentStatus(plate, availability, day).row;
    var rows = availability.slice();
    var end = defaultEnd;
    if (cur) {
      end = cur.end_date < day ? defaultEnd : cur.end_date;
      rows = rows.filter(function (a) { return a !== cur; });
      if (cur.start_date < day) rows.push(Object.assign({}, cur, { end_date: addDays(day, -1) }));
    }
    rows.push({
      availability_id: nextId,
      license_plate: plate,
      start_date: day,
      end_date: end,
      status: newStatus,
      note: note || null
    });
    return rows;
  }

  return {
    MAX_RENTAL_DAYS: MAX_RENTAL_DAYS,
    STATUS: STATUS,
    VEHICLE_TYPES: VEHICLE_TYPES,
    parseDate: parseDate,
    toISODate: toISODate,
    addDays: addDays,
    today: today,
    rentalDays: rentalDays,
    validateDateRange: validateDateRange,
    rangesOverlap: rangesOverlap,
    isVehicleAvailable: isVehicleAvailable,
    searchVehicles: searchVehicles,
    currentStatus: currentStatus,
    allowedTransitions: allowedTransitions,
    canTransition: canTransition,
    applyStatusChange: applyStatusChange
  };
})();
