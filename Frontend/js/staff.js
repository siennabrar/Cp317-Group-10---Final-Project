// Staff fleet page: REP-2 Vehicle Status Management, using the real API

(function () {
  if (!requireLogin('employee')) return;

  var TABS = ['All', 'Available', 'On Hold', 'Rented', 'Maintenance', 'notReady'];
  var TAB_LABEL = { All: 'All vehicles', notReady: 'Not ready' };

  var statsEl = document.getElementById('stats');
  var bodyEl = document.getElementById('fleet-body');
  var searchInput = document.getElementById('table-search');
  var errorBox = document.getElementById('error');
  var modal = document.getElementById('modal');
  var modalText = document.getElementById('modal-text');
  var modalError = document.getElementById('modal-error');
  var flagForm = document.getElementById('flag-form');
  var flagNote = document.getElementById('flag-note');
  var flagUntil = document.getElementById('flag-until');
  var flagSubmit = document.getElementById('flag-submit');

  var vehicles = [];
  var filter = 'All';
  var busyPlate = null;
  var pending = null;

  function label(v) { return v.make + ' ' + v.model + ' (' + v.license_plate + ')'; }
  function find(plate) { return vehicles.find(function (v) { return v.license_plate === plate; }); }

  function load() {
    return Api.vehicleStatus()
      .then(function (data) {
        vehicles = data.vehicles;
        errorBox.hidden = true;
        document.getElementById('today-line').textContent =
          'Status for ' + Helpers.prettyDate(data.date) + '. Only cars that are free and ready to rent appear in customer search.';
        renderStats();
        renderTable();
      })
      .catch(function (err) {
        if (handleAuthError(err)) return;
        errorBox.textContent = err.message;
        errorBox.hidden = false;
        bodyEl.innerHTML = '<tr><td colspan="6" class="muted center">Could not load the fleet.</td></tr>';
      });
  }

  /* ---------- Rendering ---------- */

  function count(key) {
    if (key === 'All') return vehicles.length;
    if (key === 'notReady') return vehicles.filter(function (v) { return !v.ready_to_rent; }).length;
    return vehicles.filter(function (v) { return v.status === key; }).length;
  }

  function renderStats() {
    statsEl.innerHTML = TABS.map(function (key) {
      var on = filter === key;
      return '<button class="stat' + (on ? ' stat--on' : '') + '" aria-pressed="' + on + '" data-filter="' + esc(key) + '">' +
        '<span class="stat__num">' + count(key) + '</span>' +
        '<span class="stat__label">' + esc(TAB_LABEL[key] || key) + '</span></button>';
    }).join('');
  }

  // Which buttons a row gets, based on what the backend allows
  function actionsFor(v) {
    var r = v.current_rental;
    var list = [];
    if (r && r.rental_status === 'Reserved') list.push({ text: 'Check out', act: 'checkout' });
    if (r && r.rental_status === 'Active') list.push({ text: 'Check in', act: 'checkin' });
    if (v.status === 'Maintenance') list.push({ text: 'Mark repaired', act: 'repaired' });
    else if (!r) list.push({ text: 'Flag maintenance', act: 'flag', warn: true });
    return list;
  }

  function renderTable() {
    var q = searchInput.value.trim().toLowerCase();
    var shown = vehicles.filter(function (v) {
      if (filter === 'notReady' && v.ready_to_rent) return false;
      if (filter !== 'All' && filter !== 'notReady' && v.status !== filter) return false;
      var who = v.current_rental ? v.current_rental.customer_name : '';
      var text = (v.make + ' ' + v.model + ' ' + v.license_plate + ' ' + v.vehicle_type + ' ' + who).toLowerCase();
      return !q || text.indexOf(q) !== -1;
    });

    if (!shown.length) {
      bodyEl.innerHTML = '<tr><td colspan="6" class="muted center">No vehicles match.</td></tr>';
      return;
    }

    bodyEl.innerHTML = shown.map(function (v) {
      var busy = busyPlate === v.license_plate ? ' disabled' : '';
      var r = v.current_rental;
      var note = v.status === 'Maintenance' && v.maintenance_note
        ? '<div class="note">⚠ ' + esc(v.maintenance_note) + '</div>' : '';
      var booking = r
        ? '#' + r.rental_id + ' · ' + esc(r.customer_name) +
          '<div class="who">' + esc(r.pickup_date) + ' → ' + esc(r.return_date) + ' · ' + esc(r.rental_status) + '</div>'
        : '<span class="muted">—</span>';
      var buttons = actionsFor(v).map(function (a) {
        return '<button class="btn btn--sm' + (a.warn ? ' btn--warn' : '') + '"' + busy +
          ' data-act="' + a.act + '" data-plate="' + esc(v.license_plate) + '">' + a.text + '</button>';
      }).join('');

      return '<tr>' +
        '<td><strong>' + esc(v.make) + ' ' + esc(v.model) + '</strong> <span class="muted">' + esc(v.year) + ' · ' +
          esc(v.vehicle_type) + '</span>' + note + '</td>' +
        '<td class="mono">' + esc(v.license_plate) + '</td>' +
        '<td>' + badge(v.status) + '</td>' +
        '<td>' + booking + '</td>' +
        '<td><button class="toggle' + (v.ready_to_rent ? ' toggle--on' : '') + '" role="switch" aria-checked="' +
          !!v.ready_to_rent + '"' + busy + ' data-act="ready" data-plate="' + esc(v.license_plate) +
          '" title="Cleaned, inspected and fuelled">' + (v.ready_to_rent ? 'Ready' : 'Not ready') + '</button></td>' +
        '<td class="actions"><div class="actions__inner">' + buttons + '</div></td>' +
      '</tr>';
    }).join('');
  }

  /* ---------- Actions ---------- */

  function run(v, call, msg) {
    busyPlate = v.license_plate;
    renderTable();
    return call()
      .then(function () { toast(msg); })
      .catch(function (err) {
        if (handleAuthError(err)) return;
        toast('Error: ' + err.message);
      })
      .then(function () { busyPlate = null; return load(); });
  }

  bodyEl.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn || btn.disabled) return;
    var v = find(btn.getAttribute('data-plate'));
    if (!v) return;
    var r = v.current_rental;

    switch (btn.getAttribute('data-act')) {
      case 'checkout':
        run(v, function () { return Api.checkOut(r.rental_id); },
          label(v) + ' checked out to ' + r.customer_name + '.');
        break;
      case 'checkin':
        run(v, function () { return Api.checkIn(r.rental_id); },
          label(v) + ' checked in. Marked Not ready until it is cleaned.');
        break;
      case 'repaired':
        run(v, function () { return Api.markRepaired(v.license_plate); }, label(v) + ' marked repaired.');
        break;
      case 'ready':
        run(v, function () { return Api.setReady(v.license_plate, !v.ready_to_rent); },
          label(v) + ' marked ' + (v.ready_to_rent ? 'not ready.' : 'ready to rent.'));
        break;
      case 'flag':
        openModal(v);
        break;
    }
  });

  statsEl.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-filter]');
    if (!btn) return;
    filter = btn.getAttribute('data-filter');
    renderStats();
    renderTable();
  });

  searchInput.addEventListener('input', renderTable);

  /* ---------- Maintenance pop-up ---------- */

  function openModal(v) {
    pending = v;
    modalText.textContent = label(v) + ' will be hidden from customer search until it is marked repaired.';
    flagNote.value = '';
    flagUntil.min = Helpers.today();
    flagUntil.value = Helpers.addDays(Helpers.today(), 7);
    modalError.hidden = true;
    flagSubmit.disabled = false;
    modal.hidden = false;
    flagNote.focus();
  }

  function closeModal() { modal.hidden = true; pending = null; }
  modal.addEventListener('click', function (e) {
    if (e.target === modal || e.target.hasAttribute('data-close')) closeModal();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

  flagForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = pending;
    flagSubmit.disabled = true;
    Api.flagMaintenance(v.license_plate, flagNote.value.trim(), flagUntil.value)
      .then(function () {
        closeModal();
        toast(label(v) + ' flagged for maintenance.');
        return load();
      })
      .catch(function (err) {
        if (handleAuthError(err)) return;
        modalError.textContent = err.message; // e.g. the car has bookings in that period
        modalError.hidden = false;
        flagSubmit.disabled = false;
      });
  });

  load();
})();
