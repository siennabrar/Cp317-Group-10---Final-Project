// The ONLY file that talks to the backend.
//
// API_URL = 'http://127.0.0.1:5000/api'  -> uses the Flask backend (backend/app.py)
// API_URL = ''                           -> uses the sample data in mockData.js
//                  (saved in the browser's localStorage, so staff changes show
//                  up in customer search). Handy when the backend is not running.
//
// Every function returns a Promise, so the pages work the same either way.
// The pages keep using the same function names and data shapes as before;
// this file translates them to the Flask endpoints.

var API_URL = 'http://127.0.0.1:5000/api';

var Api = (function () {
  var usingMock = !API_URL;

  /* ---------- Sign-in state (kept in the browser) ---------- */

  var AUTH_KEY = 'driveeasy-auth';
  var memAuth = null; // used if the browser blocks localStorage

  function getAuth() {
    try {
      var raw = localStorage.getItem(AUTH_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* storage blocked */ }
    return memAuth;
  }

  function setAuth(auth) {
    memAuth = auth;
    try { localStorage.setItem(AUTH_KEY, JSON.stringify(auth)); } catch (e) { /* ignore */ }
  }

  function clearAuth() {
    memAuth = null;
    try { localStorage.removeItem(AUTH_KEY); } catch (e) { /* ignore */ }
  }

  function currentUser() {
    var a = getAuth();
    return a && a.user ? a.user : null;
  }

  function goToLogin(type, next) {
    location.href = 'login.html?type=' + type + '&next=' + encodeURIComponent(next);
  }

  var onStaffPage = /staff\.html$/.test(location.pathname);

  // The staff page needs a staff sign-in when the real backend is used
  if (!usingMock && onStaffPage) {
    var u0 = currentUser();
    if (!u0 || u0.kind !== 'employee') goToLogin('staff', 'staff.html');
  }

  /* ---------- Real backend (Flask) ---------- */

  function http(path, options) {
    options = options || {};
    var headers = { 'Content-Type': 'application/json' };
    var auth = getAuth();
    if (auth && auth.token) headers.Authorization = 'Bearer ' + auth.token;
    options.headers = headers;

    return fetch(API_URL + path, options).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) {
          if (res.status === 401 && auth) {
            // Token expired or invalid: sign out and ask for a new sign-in
            clearAuth();
            if (onStaffPage) goToLogin('staff', 'staff.html');
          }
          throw new Error(body.error || 'Request failed (' + res.status + ')');
        }
        return body;
      });
    }, function () {
      throw new Error('Cannot reach the server. Is the backend running at ' + API_URL + ' ?');
    });
  }

  function post(path, body) {
    return http(path, { method: 'POST', body: JSON.stringify(body || {}) });
  }

  // Flask staff list -> the shape staff.js expects
  function toStaffVehicle(v) {
    return Object.assign({}, v, { current_status: v.status, status_note: v.maintenance_note });
  }

  function findPlate(list, plate) {
    return list.find(function (v) { return v.license_plate === plate; });
  }

  var real = {
    // GET /api/vehicles/available?start_date=&end_date=&vehicle_type=&max_daily_rate=
    searchAvailable: function (p) {
      var q = new URLSearchParams({ start_date: p.start, end_date: p.end });
      if (p.type && p.type !== 'All') q.set('vehicle_type', p.type);
      if (p.maxPrice) q.set('max_daily_rate', p.maxPrice);
      return http('/vehicles/available?' + q.toString()).then(function (r) { return r.vehicles; });
    },

    // GET /api/vehicles/status  (staff only)
    listVehicles: function () {
      return http('/vehicles/status').then(function (r) { return r.vehicles.map(toStaffVehicle); });
    },

    // The pages ask for "change status to X"; the backend has one endpoint per action.
    updateStatus: function (plate, to, note) {
      return real.listVehicles().then(function (list) {
        var v = findPlate(list, plate);
        if (!v) throw new Error('Vehicle not found');
        var from = v.current_status;
        var rental = v.current_rental;

        function checkIn() {
          if (!rental) throw new Error('No active rental found for this vehicle.');
          return post('/rentals/' + rental.rental_id + '/check-in');
        }

        if (to === 'Rented') { // Check out
          if (from !== 'On Hold' || !rental) {
            throw new Error('Check-out needs a customer reservation. Reserve the car on the Browse page first.');
          }
          return post('/rentals/' + rental.rental_id + '/check-out');
        }
        if (to === 'Maintenance') { // Flag maintenance (or check in + flag)
          var first = from === 'Rented' ? checkIn() : Promise.resolve();
          return first.then(function () {
            return post('/vehicles/' + encodeURIComponent(plate) + '/maintenance', { note: note || null });
          });
        }
        if (to === 'Available') {
          if (from === 'Rented') return checkIn(); // Check in
          if (from === 'Maintenance') return post('/vehicles/' + encodeURIComponent(plate) + '/repaired'); // Mark repaired
          throw new Error('Releasing a hold is not supported by the backend yet.');
        }
        throw new Error('Cannot change a ' + from + ' vehicle to ' + to);
      }).then(function () {
        return real.listVehicles();
      }).then(function (list) {
        return findPlate(list, plate);
      });
    },

    // PATCH /api/vehicles/:plate/ready  { ready_to_rent }
    setReady: function (plate, ready) {
      return http('/vehicles/' + encodeURIComponent(plate) + '/ready', {
        method: 'PATCH', body: JSON.stringify({ ready_to_rent: ready })
      }).then(function (r) { return toStaffVehicle(r.vehicle); });
    },

    // The backend has no "recent availability" list, so the staff page hides that panel.
    statusLog: function () { return Promise.resolve([]); },

    // POST /api/auth/login   accountType: 'customer' or 'employee'
    login: function (email, password, accountType) {
      return post('/auth/login', { email: email, password: password, account_type: accountType })
        .then(function (r) { setAuth({ token: r.token, user: r.user }); return r.user; });
    },

    // POST /api/auth/register  (customers only)
    register: function (data) {
      return post('/auth/register', data)
        .then(function (r) { setAuth({ token: r.token, user: r.user }); return r.user; });
    },

    // POST /api/rentals  (customer signed in)
    reserve: function (plate, start, end) {
      return post('/rentals', { license_plate: plate, pickup_date: start, return_date: end })
        .then(function (r) { return r.rental; });
    },

    resetDemoData: function () {}
  };

  /* ---------- Mock backend (sample data) ---------- */

  var STORE_KEY = 'car-rental-plain-db-v1';
  var DEFAULT_END = '2026-12-31'; // last date in the sample availability rows

  function copy(x) { return JSON.parse(JSON.stringify(x)); }

  function loadDb() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (e) { /* storage blocked: use the sample data */ }
    return copy(MOCK_DATA);
  }

  function saveDb(db) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); } catch (e) { /* ignore */ }
  }

  // Wait a moment so it feels like a real server call
  function later(fn) {
    return new Promise(function (resolve, reject) {
      setTimeout(function () {
        try { resolve(fn()); } catch (e) { reject(e); }
      }, 150);
    });
  }

  function withStatus(db, v) {
    var s = Rules.currentStatus(v.license_plate, db.vehicle_availability, Rules.today());
    return Object.assign({}, v, { current_status: s.status, status_note: s.note });
  }

  function needsBackend() {
    return Promise.reject(new Error('Sign-in and booking need the backend. Set API_URL in js/api.js.'));
  }

  var mock = {
    searchAvailable: function (p) {
      return later(function () {
        var db = loadDb();
        return Rules.searchVehicles(db.vehicle, db.vehicle_availability, db.rental, p);
      });
    },
    listVehicles: function () {
      return later(function () {
        var db = loadDb();
        return db.vehicle.map(function (v) { return withStatus(db, v); });
      });
    },
    updateStatus: function (plate, status, note) {
      return later(function () {
        var db = loadDb();
        var v = db.vehicle.find(function (x) { return x.license_plate === plate; });
        if (!v) throw new Error('Vehicle not found');
        var from = Rules.currentStatus(plate, db.vehicle_availability, Rules.today()).status;
        if (!Rules.canTransition(from, status)) {
          throw new Error('Cannot change a ' + from + ' vehicle to ' + status);
        }
        var nextId = Math.max.apply(null, [0].concat(db.vehicle_availability.map(function (a) {
          return a.availability_id;
        }))) + 1;
        db.vehicle_availability = Rules.applyStatusChange(
          db.vehicle_availability, plate, status, note, Rules.today(), DEFAULT_END, nextId
        );
        saveDb(db);
        return withStatus(db, v);
      });
    },
    setReady: function (plate, ready) {
      return later(function () {
        var db = loadDb();
        var v = db.vehicle.find(function (x) { return x.license_plate === plate; });
        if (!v) throw new Error('Vehicle not found');
        v.ready_to_rent = ready;
        saveDb(db);
        return withStatus(db, v);
      });
    },
    statusLog: function () {
      return later(function () {
        return loadDb().vehicle_availability
          .slice()
          .sort(function (a, b) { return b.availability_id - a.availability_id; })
          .slice(0, 10);
      });
    },
    login: needsBackend,
    register: needsBackend,
    reserve: needsBackend,
    resetDemoData: function () {
      try { localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
    }
  };

  var api = usingMock ? mock : real;
  api.usingMock = usingMock;
  api.currentUser = currentUser;
  api.logout = clearAuth;
  return api;
})();

// Shared helpers used by all pages

// Escape text before putting it into HTML (database values could contain < or &)
function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

var BADGE_CLASS = {
  'Available': 'badge badge--ok',
  'On Hold': 'badge badge--hold',
  'Rented': 'badge badge--info',
  'Maintenance': 'badge badge--warn',
  'Unscheduled': 'badge'
};

function statusBadge(status) {
  return '<span class="' + (BADGE_CLASS[status] || 'badge') + '">' + esc(status) + '</span>';
}

document.addEventListener('DOMContentLoaded', function () {
  // Top menu: "Sign in" link, or the user's name + "Sign out"
  var links = document.querySelector('.nav__links');
  if (links && !Api.usingMock) {
    var user = Api.currentUser();
    if (user) {
      links.insertAdjacentHTML('beforeend',
        '<span class="nav__user">' + esc(user.first_name) + (user.kind === 'employee' ? ' (staff)' : '') + '</span>' +
        '<a href="#" id="sign-out">Sign out</a>');
      document.getElementById('sign-out').addEventListener('click', function (e) {
        e.preventDefault();
        Api.logout();
        location.href = 'index.html';
      });
    } else {
      links.insertAdjacentHTML('beforeend', '<a href="login.html">Sign in</a>');
    }
  }

  // The backend has no "recent availability entries" list: hide that panel
  var log = document.getElementById('log');
  if (log && !Api.usingMock) log.closest('.panel').hidden = true;

  // Footer "reset" link for the demo data
  var demo = document.getElementById('demo-note');
  if (!demo) return;
  if (!Api.usingMock) { demo.hidden = true; return; }
  document.getElementById('reset-demo').addEventListener('click', function () {
    Api.resetDemoData();
    location.reload();
  });
});
