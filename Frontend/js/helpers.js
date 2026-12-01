// Small pure functions shared by the pages. No network calls here, so they
// can be tested in tests.html. Rules mirror backend/carrental/services.py.

var Helpers = (function () {
  var MAX_RENTAL_DAYS = 30;
  var LICENSE_RANK = { G2: 1, G: 2, D: 3, AZ: 4 };
  var VEHICLE_TYPES = ['Sedan', 'SUV', 'Coupe', 'Truck'];

  function pad(n) { return String(n).padStart(2, '0'); }

  function toISODate(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function parseDate(str) {
    if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
    var p = str.split('-').map(Number);
    var d = new Date(p[0], p[1] - 1, p[2]);
    return isNaN(d) ? null : d;
  }

  function today() { return toISODate(new Date()); }

  function addDays(iso, n) {
    var d = parseDate(iso);
    d.setDate(d.getDate() + n);
    return toISODate(d);
  }

  // Same as the backend: at least 1 day is charged
  function rentalDays(start, end) {
    var s = parseDate(start), e = parseDate(end);
    if (!s || !e) return 0;
    return Math.max(1, Math.round((e - s) / 86400000));
  }

  // Same checks as services.validate_rental_window. Returns a message or null.
  function validateDates(start, end, todayIso) {
    todayIso = todayIso || today();
    if (!parseDate(start) || !parseDate(end)) return 'Please choose both a pickup and a return date.';
    if (end < start) return 'Return date cannot be before the pickup date.';
    if (start < todayIso) return 'Pickup date cannot be in the past.';
    if (Math.round((parseDate(end) - parseDate(start)) / 86400000) > MAX_RENTAL_DAYS) {
      return 'Rentals cannot be longer than ' + MAX_RENTAL_DAYS + ' days.';
    }
    return null;
  }

  // Can a customer with this licence class drive a car that needs `required`?
  function canDrive(customerClass, required) {
    return (LICENSE_RANK[customerClass] || 0) >= (LICENSE_RANK[required] || 99);
  }

  // UI-4: group a customer's rentals into Upcoming, Current and Past
  function groupRentals(rentals, todayIso) {
    todayIso = todayIso || today();
    var groups = { upcoming: [], current: [], past: [] };
    rentals.forEach(function (r) {
      var s = r.rental_status;
      if (s === 'Completed' || s === 'Cancelled') groups.past.push(r);
      else if (s === 'Active') groups.current.push(r);
      else if (r.return_date < todayIso) groups.past.push(r);          // reserved but never picked up
      else if (r.pickup_date > todayIso) groups.upcoming.push(r);
      else groups.current.push(r);                                      // reserved, pickup is today
    });
    groups.upcoming.sort(function (a, b) { return a.pickup_date < b.pickup_date ? -1 : 1; });
    return groups;
  }

  // Customers can cancel a Reserved booking until the pickup date
  function canCancel(rental, todayIso) {
    return rental.rental_status === 'Reserved' && rental.pickup_date >= (todayIso || today());
  }

  // Label shown on a rental card
  function rentalLabel(rental, todayIso) {
    todayIso = todayIso || today();
    if (rental.rental_status === 'Reserved' && rental.return_date < todayIso) return 'Not picked up';
    if (rental.rental_status === 'Reserved' && rental.pickup_date <= todayIso) return 'Ready for pickup';
    if (rental.rental_status === 'Active' && rental.return_date < todayIso) return 'Overdue';
    if (rental.rental_status === 'Active') return 'On rent';
    return rental.rental_status;
  }

  // Manager reports: the vehicle type(s) with the most rentals, e.g. ['SUV'] or
  // ['SUV', 'Truck'] for a tie. Empty when nothing was rented.
  function mostUsedTypes(rows) {
    var max = Math.max.apply(null, [0].concat(rows.map(function (r) { return r.rentals; })));
    if (!max) return [];
    return rows.filter(function (r) { return r.rentals === max; }).map(function (r) { return r.vehicle_type; });
  }

  // Manager reports: turn the per-customer list into totals only (no names).
  // Repeat customer = 2 or more rentals. Returns { count, byType: [{vehicle_type, customers}] }
  function repeatCustomerSummary(favourites) {
    var counts = {};
    var repeat = favourites.filter(function (c) { return c.total_rentals >= 2; });
    repeat.forEach(function (c) { counts[c.favourite_vehicle_type] = (counts[c.favourite_vehicle_type] || 0) + 1; });
    var byType = Object.keys(counts).map(function (t) { return { vehicle_type: t, customers: counts[t] }; })
      .sort(function (a, b) { return b.customers - a.customers || (a.vehicle_type < b.vehicle_type ? -1 : 1); });
    return { count: repeat.length, byType: byType };
  }

  // Booking changes: only send the fields staff actually changed
  function changedFields(rental, form) {
    var out = {};
    if (form.pickup_date && form.pickup_date !== rental.pickup_date) out.pickup_date = form.pickup_date;
    if (form.return_date && form.return_date !== rental.return_date) out.return_date = form.return_date;
    if (form.license_plate && form.license_plate !== rental.license_plate) out.license_plate = form.license_plate;
    return out;
  }

  // Price preview, same rule as the backend: daily rate x days (at least 1)
  function estimateCost(dailyRate, start, end) {
    if (dailyRate == null || !parseDate(start) || !parseDate(end) || end < start) return null;
    return Math.round(Number(dailyRate) * rentalDays(start, end) * 100) / 100;
  }

  function money(n) {
    if (n == null) return '—';
    return '$' + Number(n).toFixed(2).replace(/\.00$/, '');
  }

  function prettyDate(iso) {
    var d = parseDate(iso);
    if (!d) return iso;
    return d.toLocaleDateString('en-CA', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  }

  return {
    MAX_RENTAL_DAYS: MAX_RENTAL_DAYS,
    VEHICLE_TYPES: VEHICLE_TYPES,
    toISODate: toISODate,
    parseDate: parseDate,
    today: today,
    addDays: addDays,
    rentalDays: rentalDays,
    validateDates: validateDates,
    canDrive: canDrive,
    groupRentals: groupRentals,
    canCancel: canCancel,
    rentalLabel: rentalLabel,
    mostUsedTypes: mostUsedTypes,
    repeatCustomerSummary: repeatCustomerSummary,
    changedFields: changedFields,
    estimateCost: estimateCost,
    money: money,
    prettyDate: prettyDate
  };
})();

// Escape text before putting it into HTML
function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

var BADGE_CLASS = {
  'Available': 'badge badge--ok',
  'On Hold': 'badge badge--hold',
  'Rented': 'badge badge--info',
  'Maintenance': 'badge badge--warn',
  'Reserved': 'badge badge--hold',
  'Ready for pickup': 'badge badge--ok',
  'On rent': 'badge badge--info',
  'Active': 'badge badge--info',
  'Completed': 'badge badge--muted',
  'Cancelled': 'badge badge--danger',
  'Not picked up': 'badge badge--muted',
  'Overdue': 'badge badge--danger',
  'Returned': 'badge badge--muted'
};

function badge(text) {
  return '<span class="' + (BADGE_CLASS[text] || 'badge') + '">' + esc(text) + '</span>';
}
