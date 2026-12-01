// Staff bookings page: find bookings (GET /api/rentals) and change a reserved
// booking's dates or car (PATCH /api/rentals/{id}). The backend recalculates the price.

(function () {
  if (!requireLogin('employee')) return;

  var form = document.getElementById('find-form');
  var qInput = document.getElementById('find-q');
  var statusInput = document.getElementById('find-status');
  var results = document.getElementById('results');
  var countText = document.getElementById('count');
  var errorBox = document.getElementById('error');

  var modal = document.getElementById('modal');
  var changeForm = document.getElementById('change-form');
  var pickupInput = document.getElementById('change-pickup');
  var returnInput = document.getElementById('change-return');
  var carSelect = document.getElementById('change-car');
  var priceBox = document.getElementById('change-price');
  var changeError = document.getElementById('change-error');
  var saveBtn = document.getElementById('change-save');

  var cancelModal = document.getElementById('cancel-modal');
  var cancelBtn = document.getElementById('cancel-confirm');

  var rentals = [];
  var cars = [];       // every vehicle, for the "Car" list
  var editing = null;  // rental being changed or cancelled

  // Remember a search passed in the address, e.g. bookings.html?q=emily
  var params = new URLSearchParams(location.search);
  if (params.get('q')) qInput.value = params.get('q');
  if (params.has('status')) statusInput.value = params.get('status');

  /* ---------- Search ---------- */

  function search() {
    errorBox.hidden = true;
    countText.textContent = 'Searching…';
    return Api.findRentals(statusInput.value, qInput.value.trim())
      .then(function (data) {
        rentals = data.rentals;
        render();
      })
      .catch(function (err) {
        if (handleAuthError(err)) return;
        errorBox.textContent = err.message;
        errorBox.hidden = false;
        countText.textContent = '';
      });
  }

  form.addEventListener('submit', function (e) { e.preventDefault(); search(); });
  statusInput.addEventListener('change', search);

  function render() {
    countText.innerHTML = '<strong>' + rentals.length + '</strong> booking' + (rentals.length === 1 ? '' : 's') +
      (rentals.length === 200 ? ' (showing the first 200, narrow your search)' : '');
    if (!rentals.length) {
      results.innerHTML = '<tr><td colspan="7" class="muted center">No bookings match.</td></tr>';
      return;
    }
    var today = Helpers.today();
    results.innerHTML = rentals.map(function (r) {
      var days = Helpers.rentalDays(r.pickup_date, r.return_date);
      var actions = r.rental_status === 'Reserved'
        ? '<button class="btn btn--sm" data-act="change" data-id="' + r.rental_id + '">Change</button>' +
          '<button class="btn btn--sm btn--danger" data-act="cancel" data-id="' + r.rental_id + '">Cancel</button>'
        : '';
      return '<tr>' +
        '<td class="mono">' + r.rental_id + '</td>' +
        '<td>' + esc(r.customer_name) + '</td>' +
        '<td>' + esc(r.vehicle) + '<div class="who mono">' + esc(r.license_plate) + '</div></td>' +
        '<td>' + esc(r.pickup_date) + ' → ' + esc(r.return_date) + '<div class="who">' + days + ' day' + (days > 1 ? 's' : '') + '</div></td>' +
        '<td class="num">' + Helpers.money(r.total_cost) + '</td>' +
        '<td>' + badge(Helpers.rentalLabel(r, today)) + '</td>' +
        '<td class="actions"><div class="actions__inner">' + actions + '</div></td>' +
      '</tr>';
    }).join('');
  }

  results.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var id = Number(btn.getAttribute('data-id'));
    editing = rentals.find(function (r) { return r.rental_id === id; });
    if (!editing) return;
    if (btn.getAttribute('data-act') === 'change') openChange();
    else openCancel();
  });

  /* ---------- Change booking ---------- */

  function loadCars() {
    if (cars.length) return Promise.resolve();
    return Api.vehicleStatus().then(function (data) { cars = data.vehicles; });
  }

  function carFor(plate) { return cars.find(function (c) { return c.license_plate === plate; }); }

  function openChange() {
    var r = editing;
    document.getElementById('change-title').textContent = 'Change booking #' + r.rental_id;
    document.getElementById('change-who').textContent = r.customer_name + ' · currently ' + r.vehicle + ' (' + r.license_plate + ')';
    pickupInput.value = r.pickup_date;
    returnInput.value = r.return_date;
    pickupInput.min = Helpers.today();
    changeError.hidden = true;
    saveBtn.disabled = false;
    saveBtn.textContent = 'Save changes';
    modal.hidden = false;

    loadCars().then(function () {
      carSelect.innerHTML = cars.map(function (c) {
        return '<option value="' + esc(c.license_plate) + '"' + (c.license_plate === r.license_plate ? ' selected' : '') + '>' +
          esc(c.year + ' ' + c.make + ' ' + c.model) + ' (' + esc(c.license_plate) + ') · ' +
          Helpers.money(c.daily_rate) + '/day · needs ' + esc(c.license_requirement) + '</option>';
      }).join('');
      updatePrice();
    }).catch(function (err) {
      changeError.textContent = 'Could not load the car list: ' + err.message;
      changeError.hidden = false;
    });
  }

  // Live price preview while staff change things
  function updatePrice() {
    if (!editing) return;
    var car = carFor(carSelect.value);
    var newCost = car ? Helpers.estimateCost(car.daily_rate, pickupInput.value, returnInput.value) : null;
    var days = Helpers.rentalDays(pickupInput.value, returnInput.value);
    var diff = newCost != null ? newCost - Number(editing.total_cost || 0) : null;
    priceBox.innerHTML =
      '<dt>Current price</dt><dd>' + Helpers.money(editing.total_cost) + '</dd>' +
      '<dt>New price</dt><dd>' + (newCost != null
        ? Helpers.money(newCost) + ' <span class="muted">(' + days + ' day' + (days > 1 ? 's' : '') + ' × ' + Helpers.money(car.daily_rate) + ')</span>'
        : '—') + '</dd>' +
      (diff ? '<dt>Difference</dt><dd>' + (diff > 0 ? '+' : '−') + Helpers.money(Math.abs(diff)) + '</dd>' : '');
  }

  [pickupInput, returnInput, carSelect].forEach(function (el) {
    el.addEventListener('change', function () { changeError.hidden = true; updatePrice(); });
  });

  changeForm.addEventListener('submit', function (e) {
    e.preventDefault();
    changeError.hidden = true;
    var changes = Helpers.changedFields(editing, {
      pickup_date: pickupInput.value, return_date: returnInput.value, license_plate: carSelect.value
    });
    if (!Object.keys(changes).length) {
      changeError.textContent = 'Nothing has changed yet. Pick new dates or another car.';
      changeError.hidden = false;
      return;
    }
    var problem = Helpers.validateDates(pickupInput.value, returnInput.value);
    if (problem) { changeError.textContent = problem; changeError.hidden = false; return; }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    Api.modifyRental(editing.rental_id, changes)
      .then(function (data) {
        var before = data.previous, after = data.rental;
        closeModals();
        toast('Booking #' + after.rental_id + ' updated. Price ' + Helpers.money(before.total_cost) + ' → ' + Helpers.money(after.total_cost) + '.');
        return search();
      })
      .catch(function (err) {
        if (handleAuthError(err)) return;
        changeError.textContent = err.message; // e.g. car not free, licence class, max 30 days
        changeError.hidden = false;
        saveBtn.disabled = false;
        saveBtn.textContent = 'Save changes';
      });
  });

  /* ---------- Cancel booking ---------- */

  function openCancel() {
    var r = editing;
    document.getElementById('cancel-text').textContent = 'Booking #' + r.rental_id + ': ' + r.customer_name + ', ' + r.vehicle +
      ', ' + r.pickup_date + ' to ' + r.return_date + '. The car becomes available again.';
    document.getElementById('cancel-error').hidden = true;
    cancelBtn.disabled = false;
    cancelModal.hidden = false;
  }

  cancelBtn.addEventListener('click', function () {
    var r = editing;
    cancelBtn.disabled = true;
    Api.cancelRental(r.rental_id)
      .then(function () {
        closeModals();
        toast('Booking #' + r.rental_id + ' cancelled.');
        return search();
      })
      .catch(function (err) {
        if (handleAuthError(err)) return;
        var box = document.getElementById('cancel-error');
        box.textContent = err.message;
        box.hidden = false;
        cancelBtn.disabled = false;
      });
  });

  /* ---------- Pop-ups ---------- */

  function closeModals() { modal.hidden = true; cancelModal.hidden = true; editing = null; }
  [modal, cancelModal].forEach(function (m) {
    m.addEventListener('click', function (e) {
      if (e.target === m || e.target.hasAttribute('data-close')) closeModals();
    });
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeModals(); });

  search();
})();
