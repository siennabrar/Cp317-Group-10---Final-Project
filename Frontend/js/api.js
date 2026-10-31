// The ONLY file that talks to the backend.
//
// API_URL = ''  -> uses the sample data in mockData.js (saved in the browser's
//                  localStorage, so staff changes show up in customer search).
// API_URL = 'http://localhost:3000/api'  -> uses the Node backend.
//
// Every function returns a Promise, so the pages work the same either way.

var API_URL = '';

var Api = (function () {
  var usingMock = !API_URL;

  /* ---------- Real backend ---------- */

  function http(path, options) {
    options = options || {};
    options.headers = { 'Content-Type': 'application/json' };
    return fetch(API_URL + path, options).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (body) {
        if (!res.ok) throw new Error(body.error || 'Request failed (' + res.status + ')');
        return body;
      });
    });
  }

  var real = {
    // GET /vehicles/available?start=&end=&type=&maxPrice=
    searchAvailable: function (p) {
      var q = new URLSearchParams({ start: p.start, end: p.end });
      if (p.type && p.type !== 'All') q.set('type', p.type);
      if (p.maxPrice) q.set('maxPrice', p.maxPrice);
      return http('/vehicles/available?' + q.toString());
    },
    // GET /vehicles  (each row includes current_status + status_note)
    listVehicles: function () { return http('/vehicles'); },
    // PATCH /vehicles/:plate/status  { status, note }
    updateStatus: function (plate, status, note) {
      return http('/vehicles/' + encodeURIComponent(plate) + '/status', {
        method: 'PATCH', body: JSON.stringify({ status: status, note: note })
      });
    },
    // PATCH /vehicles/:plate/ready  { ready_to_rent }
    setReady: function (plate, ready) {
      return http('/vehicles/' + encodeURIComponent(plate) + '/ready', {
        method: 'PATCH', body: JSON.stringify({ ready_to_rent: ready })
      });
    },
    // GET /availability/recent
    statusLog: function () { return http('/availability/recent'); },
    resetDemoData: function () {}
  };

  /* ---------- Mock backend ---------- */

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
    resetDemoData: function () {
      try { localStorage.removeItem(STORE_KEY); } catch (e) { /* ignore */ }
    }
  };

  var api = usingMock ? mock : real;
  api.usingMock = usingMock;
  return api;
})();

// Shared helpers used by both pages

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

// Footer "reset" link for the demo data
document.addEventListener('DOMContentLoaded', function () {
  var demo = document.getElementById('demo-note');
  if (!demo) return;
  if (!Api.usingMock) { demo.hidden = true; return; }
  document.getElementById('reset-demo').addEventListener('click', function () {
    Api.resetDemoData();
    location.reload();
  });
});
