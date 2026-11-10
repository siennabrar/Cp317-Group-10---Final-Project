// Customer search page: UI-1 availability, UI-2 type/price filter, UI-3 reserve

(function () {
  var ICON = { Sedan: '🚗', SUV: '🚙', Truck: '🛻', Coupe: '🏎️' };

  var form = document.getElementById('search-form');
  var startInput = document.getElementById('start');
  var endInput = document.getElementById('end');
  var priceInput = document.getElementById('max-price');
  var searchBtn = document.getElementById('search-btn');
  var typeFilter = document.getElementById('type-filter');
  var errorBox = document.getElementById('error');
  var countText = document.getElementById('result-count');
  var emptyBox = document.getElementById('empty');
  var grid = document.getElementById('results');

  var modal = document.getElementById('modal');
  var modalSummary = document.getElementById('modal-summary');
  var modalError = document.getElementById('modal-error');
  var modalSuccess = document.getElementById('modal-success');
  var modalActions = document.getElementById('modal-actions');

  var cars = [];
  var lastSearch = null;
  var selected = null;

  // Start from the URL if we came back from sign-in, otherwise tomorrow + 3 days
  var params = new URLSearchParams(location.search);
  var todayIso = Helpers.today();
  var selectedType = params.get('type') || 'All';
  startInput.min = todayIso;
  startInput.value = params.get('start') || Helpers.addDays(todayIso, 1);
  endInput.value = params.get('end') || Helpers.addDays(startInput.value, 3);
  endInput.min = startInput.value;
  startInput.addEventListener('change', function () { endInput.min = startInput.value; });

  /* ---------- Type filter (UI-2) ---------- */

  function renderTypePills() {
    typeFilter.innerHTML = ['All'].concat(Helpers.VEHICLE_TYPES).map(function (t) {
      var on = t === selectedType;
      return '<button type="button" class="pill' + (on ? ' pill--on' : '') + '" aria-pressed="' + on +
        '" data-type="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('');
  }

  typeFilter.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-type]');
    if (!btn) return;
    selectedType = btn.getAttribute('data-type');
    renderTypePills();
    runSearch();
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    runSearch();
  });

  /* ---------- Search (UI-1) ---------- */

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.hidden = false;
    countText.hidden = true;
    emptyBox.hidden = true;
    grid.innerHTML = '';
  }

  function runSearch() {
    var p = { start: startInput.value, end: endInput.value, type: selectedType, maxPrice: priceInput.value };
    var problem = Helpers.validateDates(p.start, p.end);
    if (problem) { showError(problem); return; }

    errorBox.hidden = true;
    countText.hidden = false;
    countText.textContent = 'Checking availability…';
    searchBtn.disabled = true;
    searchBtn.textContent = 'Searching…';

    Api.searchAvailable(p)
      .then(function (data) {
        lastSearch = p;
        cars = data.vehicles.slice().sort(function (a, b) { return a.daily_rate - b.daily_rate; });
        render();
      })
      .catch(function (err) { showError(err.message); })
      .then(function () {
        searchBtn.disabled = false;
        searchBtn.textContent = 'Search';
      });
  }

  function render() {
    var days = Helpers.rentalDays(lastSearch.start, lastSearch.end);
    countText.innerHTML = '<strong>' + cars.length + '</strong> vehicle' + (cars.length === 1 ? '' : 's') +
      ' available for ' + days + ' day' + (days === 1 ? '' : 's') +
      ' · max rental ' + Helpers.MAX_RENTAL_DAYS + ' days';
    emptyBox.hidden = cars.length > 0;
    grid.innerHTML = cars.map(card).join('');
  }

  // The Reserve button depends on who is signed in
  function reserveButton(v) {
    var user = Session.user();
    if (!user) {
      var back = 'index.html?start=' + lastSearch.start + '&end=' + lastSearch.end + '&type=' + encodeURIComponent(selectedType);
      return '<a class="btn btn--block btn--primary" href="login.html?as=customer&next=' +
        encodeURIComponent(back) + '">Sign in to reserve</a>';
    }
    if (user.kind !== 'customer') {
      return '<button class="btn btn--block" disabled>Customers only</button>';
    }
    if (!Helpers.canDrive(user.license_class, v.license_requirement)) {
      return '<button class="btn btn--block" disabled title="Your licence class is ' + esc(user.license_class) + '">' +
        'Needs a ' + esc(v.license_requirement) + ' licence (you have ' + esc(user.license_class) + ')</button>';
    }
    return '<button class="btn btn--block btn--primary" data-reserve="' + esc(v.license_plate) + '">Reserve</button>';
  }

  function card(v) {
    return '' +
      '<article class="vcard" data-testid="vehicle-card">' +
        '<div class="vcard__art" aria-hidden="true">' + (ICON[v.vehicle_type] || '🚗') + '</div>' +
        '<div class="vcard__body">' +
          '<div class="vcard__top">' +
            '<h3>' + esc(v.make) + ' ' + esc(v.model) + '</h3>' +
            '<span class="chip">' + esc(v.vehicle_type) + '</span>' +
          '</div>' +
          '<p class="muted">' + esc(v.year) + ' · Plate ' + esc(v.license_plate) +
            ' · Requires ' + esc(v.license_requirement) + ' licence</p>' +
          '<div class="vcard__price">' +
            '<div><strong>' + Helpers.money(v.daily_rate) + '</strong><span class="muted"> / day</span></div>' +
            '<div class="vcard__total">' + Helpers.money(v.total_cost) + ' <span class="muted">for ' +
              v.rental_days + ' day' + (v.rental_days > 1 ? 's' : '') + '</span></div>' +
          '</div>' +
          reserveButton(v) +
        '</div>' +
      '</article>';
  }

  /* ---------- Reserve (UI-3) ---------- */

  grid.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-reserve]');
    if (!btn) return;
    selected = cars.find(function (c) { return c.license_plate === btn.getAttribute('data-reserve'); });
    if (selected) openModal();
  });

  function openModal() {
    var v = selected;
    modalSummary.innerHTML =
      '<dt>Car</dt><dd>' + esc(v.year + ' ' + v.make + ' ' + v.model) + ' (' + esc(v.license_plate) + ')</dd>' +
      '<dt>Pickup</dt><dd>' + esc(Helpers.prettyDate(lastSearch.start)) + '</dd>' +
      '<dt>Return</dt><dd>' + esc(Helpers.prettyDate(lastSearch.end)) + '</dd>' +
      '<dt>Length</dt><dd>' + v.rental_days + ' day' + (v.rental_days > 1 ? 's' : '') + ' × ' + Helpers.money(v.daily_rate) + '</dd>' +
      '<dt>Total</dt><dd>' + Helpers.money(v.total_cost) + '</dd>';
    modalError.hidden = true;
    modalSuccess.hidden = true;
    modalActions.innerHTML =
      '<button type="button" class="btn" data-close>Cancel</button>' +
      '<button type="button" class="btn btn--primary" id="modal-confirm">Reserve</button>';
    modal.hidden = false;
    document.getElementById('modal-confirm').focus();
  }

  function closeModal() { modal.hidden = true; selected = null; }

  modal.addEventListener('click', function (e) {
    if (e.target === modal || e.target.hasAttribute('data-close')) closeModal();
    if (e.target.id === 'modal-confirm') confirmReservation(e.target);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

  function confirmReservation(btn) {
    btn.disabled = true;
    btn.textContent = 'Reserving…';
    modalError.hidden = true;
    Api.reserve(selected.license_plate, lastSearch.start, lastSearch.end)
      .then(function (data) {
        var r = data.rental;
        modalSuccess.innerHTML = 'Booked! Reservation #' + r.rental_id + ' · ' + Helpers.money(r.total_cost) +
          '. You can cancel it any time before pickup.';
        modalSuccess.hidden = false;
        modalActions.innerHTML =
          '<button type="button" class="btn" data-close>Keep browsing</button>' +
          '<a class="btn btn--primary" href="my-rentals.html">View my rentals</a>';
        runSearch(); // the booked car disappears from the results
      })
      .catch(function (err) {
        if (handleAuthError(err)) return;
        modalError.textContent = err.message;
        modalError.hidden = false;
        btn.disabled = false;
        btn.textContent = 'Reserve';
      });
  }

  renderTypePills();
  runSearch();
})();
