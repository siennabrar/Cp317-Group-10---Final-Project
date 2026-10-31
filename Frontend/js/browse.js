// Customer page: UI-1 Vehicle Availability + UI-2 Filter by Vehicle Type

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
  var resultsGrid = document.getElementById('results');

  var selectedType = 'All';

  // Default dates: tomorrow to 3 days later
  var todayIso = Rules.today();
  startInput.min = todayIso;
  startInput.value = Rules.addDays(todayIso, 1);
  endInput.value = Rules.addDays(todayIso, 4);
  endInput.min = startInput.value;
  startInput.addEventListener('change', function () { endInput.min = startInput.value; });

  // Type pills (UI-2)
  function renderTypePills() {
    typeFilter.innerHTML = ['All'].concat(Rules.VEHICLE_TYPES).map(function (t) {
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
    runSearch(); // filter changes apply straight away
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    runSearch();
  });

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.hidden = false;
    countText.hidden = true;
    emptyBox.hidden = true;
    resultsGrid.innerHTML = '';
  }

  function runSearch() {
    var params = {
      start: startInput.value,
      end: endInput.value,
      type: selectedType,
      maxPrice: priceInput.value
    };

    var problem = Rules.validateDateRange(params.start, params.end);
    if (problem) { showError(problem); return; }

    errorBox.hidden = true;
    countText.hidden = false;
    countText.textContent = 'Checking availability…';
    searchBtn.disabled = true;
    searchBtn.textContent = 'Searching…';

    Api.searchAvailable(params)
      .then(function (cars) { renderResults(cars, Rules.rentalDays(params.start, params.end)); })
      .catch(function (err) { showError(err.message); })
      .then(function () {
        searchBtn.disabled = false;
        searchBtn.textContent = 'Search';
      });
  }

  function renderResults(cars, days) {
    countText.innerHTML = '<strong>' + cars.length + '</strong> vehicle' + (cars.length === 1 ? '' : 's') +
      ' available for ' + days + ' day' + (days === 1 ? '' : 's') +
      ' · max rental ' + Rules.MAX_RENTAL_DAYS + ' days';
    emptyBox.hidden = cars.length > 0;
    resultsGrid.innerHTML = cars.map(function (v) { return vehicleCard(v, days); }).join('');
  }

  function vehicleCard(v, days) {
    var rate = v.daily_rate != null ? Number(v.daily_rate) : null;
    var price;
    if (rate != null) {
      price = '<div><strong>$' + rate + '</strong><span class="muted"> / day</span></div>' +
        (days > 0
          ? '<div class="vcard__total">$' + (rate * days) + ' <span class="muted">for ' + days +
            ' day' + (days > 1 ? 's' : '') + '</span></div>'
          : '');
    } else {
      price = '<span class="muted">Rate shown at booking</span>';
    }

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
          '<div class="vcard__price">' + price + '</div>' +
          '<button class="btn btn--block" disabled title="Sign in and booking arrive in Sprint 2 (UI-3)">' +
            'Reserve — available after sign-in (Sprint 2)</button>' +
        '</div>' +
      '</article>';
  }

  renderTypePills();
  runSearch();
})();
