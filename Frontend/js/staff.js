// Staff page: REP-2 Vehicle Status Management

(function () {
  var S = Rules.STATUS;
  var STATUS_TABS = [S.AVAILABLE, S.ON_HOLD, S.RENTED, S.MAINTENANCE];

  var statsEl = document.getElementById('stats');
  var bodyEl = document.getElementById('fleet-body');
  var logEl = document.getElementById('log');
  var searchInput = document.getElementById('table-search');
  var modal = document.getElementById('modal');
  var modalText = document.getElementById('modal-text');
  var flagForm = document.getElementById('flag-form');
  var flagNote = document.getElementById('flag-note');
  var toastEl = document.getElementById('toast');

  var vehicles = [];
  var filter = 'All';
  var busyPlate = null;
  var pending = null; // vehicle waiting for a maintenance note
  var toastTimer = null;

  function label(v) {
    return v.make + ' ' + v.model + ' (' + v.license_plate + ')';
  }

  function findVehicle(plate) {
    return vehicles.find(function (v) { return v.license_plate === plate; });
  }

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.hidden = true; }, 3000);
  }

  /* ---------- Loading ---------- */

  function refresh() {
    return Promise.all([Api.listVehicles(), Api.statusLog()]).then(function (res) {
      vehicles = res[0];
      renderStats();
      renderTable();
      renderLog(res[1]);
    }).catch(function (err) { toast('Error: ' + err.message); });
  }

  /* ---------- Rendering ---------- */

  function renderStats() {
    var counts = { All: vehicles.length, notReady: 0 };
    STATUS_TABS.forEach(function (s) { counts[s] = 0; });
    vehicles.forEach(function (v) {
      if (counts[v.current_status] != null) counts[v.current_status]++;
      if (!v.ready_to_rent) counts.notReady++;
    });

    var tabs = [['All', 'All vehicles']]
      .concat(STATUS_TABS.map(function (s) { return [s, s]; }))
      .concat([['notReady', 'Not ready']]);

    statsEl.innerHTML = tabs.map(function (t) {
      var on = filter === t[0];
      return '<button class="stat' + (on ? ' stat--on' : '') + '" aria-pressed="' + on +
        '" data-filter="' + esc(t[0]) + '">' +
        '<span class="stat__num">' + counts[t[0]] + '</span>' +
        '<span class="stat__label">' + esc(t[1]) + '</span></button>';
    }).join('');
  }

  function renderTable() {
    var q = searchInput.value.trim().toLowerCase();
    var shown = vehicles.filter(function (v) {
      if (filter === 'notReady' && v.ready_to_rent) return false;
      if (filter !== 'All' && filter !== 'notReady' && v.current_status !== filter) return false;
      var text = (v.make + ' ' + v.model + ' ' + v.license_plate + ' ' + v.vehicle_type).toLowerCase();
      return !q || text.indexOf(q) !== -1;
    });

    if (shown.length === 0) {
      bodyEl.innerHTML = '<tr><td colspan="6" class="muted center">No vehicles match.</td></tr>';
      return;
    }

    bodyEl.innerHTML = shown.map(function (v) {
      var busy = busyPlate === v.license_plate ? ' disabled' : '';
      var note = v.current_status === S.MAINTENANCE && v.status_note
        ? '<div class="note">⚠ ' + esc(v.status_note) + '</div>' : '';

      var actions = Rules.allowedTransitions(v.current_status).map(function (t) {
        var warn = t.to === S.MAINTENANCE ? ' btn--warn' : '';
        return '<button class="btn btn--sm' + warn + '"' + busy +
          ' data-action="status" data-plate="' + esc(v.license_plate) +
          '" data-to="' + esc(t.to) + '">' + esc(t.label) + '</button>';
      }).join('');

      return '<tr>' +
        '<td><strong>' + esc(v.make) + ' ' + esc(v.model) + '</strong> <span class="muted">' + esc(v.year) + '</span>' + note + '</td>' +
        '<td class="mono">' + esc(v.license_plate) + '</td>' +
        '<td>' + esc(v.vehicle_type) + '</td>' +
        '<td>' + statusBadge(v.current_status) + '</td>' +
        '<td><button class="toggle' + (v.ready_to_rent ? ' toggle--on' : '') + '" role="switch" aria-checked="' +
          !!v.ready_to_rent + '"' + busy + ' data-action="ready" data-plate="' + esc(v.license_plate) +
          '" title="Cleaned, inspected and fuelled">' + (v.ready_to_rent ? 'Ready' : 'Not ready') + '</button></td>' +
        '<td class="actions"><div class="actions__inner">' + actions + '</div></td>' +
      '</tr>';
    }).join('');
  }

  function renderLog(entries) {
    logEl.innerHTML = entries.map(function (e) {
      var v = findVehicle(e.license_plate);
      return '<li>' + esc(v ? label(v) : e.license_plate) + ': ' + statusBadge(e.status) + ' ' +
        '<span class="muted">' + esc(e.start_date) + ' → ' + esc(e.end_date) + '</span>' +
        (e.note ? ' (“' + esc(e.note) + '”)' : '') + '</li>';
    }).join('');
  }

  /* ---------- Actions ---------- */

  function run(v, promiseFn, msg) {
    busyPlate = v.license_plate;
    renderTable();
    promiseFn()
      .then(function () { toast(msg); })
      .catch(function (err) { toast('Error: ' + err.message); })
      .then(function () { busyPlate = null; return refresh(); });
  }

  function changeStatus(v, to, note) {
    run(v, function () { return Api.updateStatus(v.license_plate, to, note || ''); },
      label(v) + ' → ' + to);
  }

  statsEl.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-filter]');
    if (!btn) return;
    filter = btn.getAttribute('data-filter');
    renderStats();
    renderTable();
  });

  searchInput.addEventListener('input', renderTable);

  bodyEl.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-action]');
    if (!btn || btn.disabled) return;
    var v = findVehicle(btn.getAttribute('data-plate'));
    if (!v) return;

    if (btn.getAttribute('data-action') === 'ready') {
      run(v, function () { return Api.setReady(v.license_plate, !v.ready_to_rent); },
        label(v) + ' marked ' + (v.ready_to_rent ? 'not ready' : 'ready to rent'));
      return;
    }

    var to = btn.getAttribute('data-to');
    if (to === S.MAINTENANCE) {
      openModal(v);
    } else {
      changeStatus(v, to);
    }
  });

  /* ---------- Maintenance pop-up ---------- */

  function openModal(v) {
    pending = v;
    modalText.textContent = label(v) + ' will be hidden from customer search until it is marked repaired.';
    flagNote.value = '';
    modal.hidden = false;
    flagNote.focus();
  }

  function closeModal() {
    modal.hidden = true;
    pending = null;
  }

  document.getElementById('modal-cancel').addEventListener('click', closeModal);
  modal.addEventListener('click', function (e) { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

  flagForm.addEventListener('submit', function (e) {
    e.preventDefault();
    var v = pending;
    var note = flagNote.value.trim();
    closeModal();
    changeStatus(v, S.MAINTENANCE, note);
  });

  refresh();
})();
