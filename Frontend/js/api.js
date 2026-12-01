// Everything that talks to the Flask backend lives here.
// The login token is kept in localStorage and sent as "Authorization: Bearer <token>".

var Session = (function () {
  var KEY = 'car-rental-session';

  function read() {
    try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch (e) { return null; }
  }

  return {
    get: read,
    user: function () { var s = read(); return s ? s.user : null; },
    token: function () { var s = read(); return s ? s.token : null; },
    isCustomer: function () { var u = this.user(); return !!u && u.kind === 'customer'; },
    isStaff: function () { var u = this.user(); return !!u && u.kind === 'employee'; },
    isManager: function () { var u = this.user(); return !!u && u.kind === 'employee' && u.employee_type === 'Manager'; },
    save: function (token, user) {
      try { localStorage.setItem(KEY, JSON.stringify({ token: token, user: user })); } catch (e) { /* ignore */ }
    },
    clear: function () {
      try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    }
  };
})();

// One request to the API. Resolves with the JSON body, or rejects with an
// Error that has .status and (for form errors) .field.
function apiRequest(method, path, body) {
  var headers = { 'Content-Type': 'application/json' };
  var token = Session.token();
  if (token) headers['Authorization'] = 'Bearer ' + token;

  var options = { method: method, headers: headers };
  if (body !== undefined) options.body = JSON.stringify(body);

  return fetch(API_BASE + path, options)
    .catch(function () {
      var err = new Error('Cannot reach the server at ' + API_BASE + '. Is the backend running?');
      err.status = 0;
      throw err;
    })
    .then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (res.ok) return data;
        var err = new Error(data.error || 'Request failed (' + res.status + ').');
        err.status = res.status;
        err.field = data.field;
        if (res.status === 401 && token) Session.clear(); // token expired or invalid
        throw err;
      });
    });
}

var Api = {
  // Auth (UI-3)
  login: function (email, password, accountType) {
    return apiRequest('POST', '/auth/login', { email: email, password: password, account_type: accountType });
  },
  register: function (form) {
    return apiRequest('POST', '/auth/register', form);
  },

  // Search (UI-1, UI-2)
  searchAvailable: function (p) {
    var q = new URLSearchParams({ start_date: p.start, end_date: p.end });
    if (p.type && p.type !== 'All') q.set('vehicle_type', p.type);
    if (p.maxPrice) q.set('max_daily_rate', p.maxPrice);
    return apiRequest('GET', '/vehicles/available?' + q.toString());
  },

  // Customer rentals (UI-3 book, UI-4 history, UI-5 cancel)
  reserve: function (plate, pickup, ret) {
    return apiRequest('POST', '/rentals', { license_plate: plate, pickup_date: pickup, return_date: ret });
  },
  myRentals: function () { return apiRequest('GET', '/rentals/mine'); },
  cancelRental: function (id) { return apiRequest('POST', '/rentals/' + id + '/cancel'); },

  // Staff (REP-1 dashboard, REP-2 fleet)
  vehicleStatus: function () { return apiRequest('GET', '/vehicles/status'); },
  checkOut: function (id) { return apiRequest('POST', '/rentals/' + id + '/check-out'); },
  checkIn: function (id) { return apiRequest('POST', '/rentals/' + id + '/check-in'); },
  flagMaintenance: function (plate, note, endDate) {
    var body = { note: note };
    if (endDate) body.end_date = endDate;
    return apiRequest('POST', '/vehicles/' + encodeURIComponent(plate) + '/maintenance', body);
  },
  markRepaired: function (plate) {
    return apiRequest('POST', '/vehicles/' + encodeURIComponent(plate) + '/repaired');
  },
  // Manager reports
  vehicleUtilization: function (start, end) {
    var q = new URLSearchParams({ start_date: start, end_date: end });
    return apiRequest('GET', '/reports/vehicle-utilization?' + q.toString());
  },
  customerPreferences: function () { return apiRequest('GET', '/reports/customer-preferences'); },
  busiestPeriods: function (year) { return apiRequest('GET', '/reports/busiest-periods?year=' + year); },

  // Staff booking lookup and changes
  findRentals: function (status, q) { return apiRequest('GET', '/rentals?' + new URLSearchParams({ status: status || '', q: q || '' })); },
  modifyRental: function (id, changes) { return apiRequest('PATCH', '/rentals/' + id, changes); },
  dailyReport: function (day) {
    return apiRequest('GET', '/reports/daily-rentals?date=' + encodeURIComponent(day));
  },
  setReady: function (plate, ready) {
    return apiRequest('PATCH', '/vehicles/' + encodeURIComponent(plate) + '/ready', { ready_to_rent: ready });
  }
};
