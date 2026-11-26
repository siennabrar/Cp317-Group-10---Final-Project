// Staff dashboard: REP-1. One day's pickups and returns, cars on rent now,
// and upcoming reservations, with check-out / check-in buttons.

(function () {
  if (!requireLogin('employee')) return;

  var UPCOMING_DAYS = 7;

  var dayInput = document.getElementById('day');
  var errorBox = document.getElementById('error');
  var summaryEl = document.getElementById('summary');
  var dateLine = document.getElementById('date-line');
  var onRentPanel = document.getElementById('onrent-panel');

  var params = new URLSearchParams(location.search);
  if (params.get('manager_only')) toast('Reports are for manager accounts only.');
  dayInput.value = params.get('date') || Helpers.today();

  function setList(key, items, render, emptyText) {
    document.getElementById('count-' + key).textContent = items.length;
    document.getElementById('list-' + key).innerHTML = items.length
      ? items.map(render).join('')
      : '<p class="muted small">' + emptyText + '</p>';
  }

  // One rental as a row. `button` is optional HTML for an action.
  function row(r, extra, button) {
    return '<div class="dash-row">' +
      '<div>' +
        '<strong>' + esc(r.vehicle) + '</strong> <span class="mono muted">' + esc(r.license_plate) + '</span>' +
        '<div class="who">#' + r.rental_id + ' · ' + esc(r.customer_name) + ' · ' +
          esc(r.pickup_date) + ' → ' + esc(r.return_date) + (extra ? ' · ' + extra : '') + '</div>' +
      '</div>' +
      '<div class="dash-row__side">' + badge(label(r)) + (button || '') + '</div>' +
    '</div>';
  }

  function label(r) {
    return r.rental_status === 'Completed' ? 'Returned' : Helpers.rentalLabel(r, dayInput.value);
  }

  function actionButton(act, r, text) {
    return '<button class="btn btn--sm" data-act="' + act + '" data-id="' + r.rental_id + '">' + text + '</button>';
  }

  function load() {
    var day = dayInput.value;
    var isToday = day === Helpers.today();
    errorBox.hidden = true;
    dateLine.textContent = 'Pickups, returns and cars on rent for ' + Helpers.prettyDate(day) + '.';
    history.replaceState(null, '', isToday ? 'dashboard.html' : 'dashboard.html?date=' + day);

    // The selected day + the next 7 days of pickups for "Upcoming"
    var upcomingDays = [];
    for (var i = 1; i <= UPCOMING_DAYS; i++) upcomingDays.push(Helpers.addDays(day, i));

    var calls = [Api.dailyReport(day)].concat(upcomingDays.map(Api.dailyReport));
    if (isToday) calls.push(Api.vehicleStatus());

    return Promise.all(calls).then(function (res) {
      var report = res[0];
      var s = report.summary;

      summaryEl.innerHTML = [
        [s.pickups, 'Pickups'],
        [s.returns_due, 'Returns due'],
        [s.vehicles_on_rent, 'Booked or on rent'],
        [Helpers.money(s.booked_revenue_of_pickups), 'Revenue from pickups']
      ].map(function (t) {
        return '<div class="stat"><span class="stat__num">' + t[0] + '</span><span class="stat__label">' + t[1] + '</span></div>';
      }).join('');

      // Pickups: reserved ones can be checked out (only on the day itself)
      setList('pickups', report.pickups, function (r) {
        var btn = isToday && r.rental_status === 'Reserved' ? actionButton('checkout', r, 'Check out') : '';
        return row(r, Helpers.money(r.total_cost), btn);
      }, 'No pickups on this day.');

      // Returns: active ones can be checked in
      setList('returns', report.returns, function (r) {
        var btn = isToday && r.rental_status === 'Active' ? actionButton('checkin', r, 'Check in') : '';
        return row(r, '', btn);
      }, 'No returns due on this day.');

      // Cancelled bookings for the day. Shown when the backend's daily report
      // includes a "cancellations" list (see README, "Backend note").
      var cancelPanel = document.getElementById('cancel-panel');
      cancelPanel.hidden = !Array.isArray(report.cancellations);
      if (!cancelPanel.hidden) {
        setList('cancelled', report.cancellations, function (r) { return row(r, Helpers.money(r.total_cost)); },
          'No cancelled bookings for this day.');
      }

      // On rent right now (today only), from the fleet status
      onRentPanel.hidden = !isToday;
      if (isToday) {
        var fleet = res[res.length - 1].vehicles;
        var onRent = fleet.filter(function (v) { return v.current_rental && v.current_rental.rental_status === 'Active'; })
          .map(function (v) { return v.current_rental; });
        setList('onrent', onRent, function (r) {
          return row(r, 'due back ' + esc(r.return_date), actionButton('checkin', r, 'Check in'));
        }, 'No cars are on rent right now.');
      }

      // Upcoming: reservations picking up in the next 7 days
      var upcoming = [];
      res.slice(1, 1 + UPCOMING_DAYS).forEach(function (d) {
        d.pickups.forEach(function (r) { if (r.rental_status === 'Reserved') upcoming.push(r); });
      });
      document.getElementById('upcoming-range').textContent =
        'Pickups from ' + Helpers.prettyDate(upcomingDays[0]) + ' to ' + Helpers.prettyDate(upcomingDays[UPCOMING_DAYS - 1]) + '.';
      setList('upcoming', upcoming, function (r) { return row(r, Helpers.money(r.total_cost)); },
        'No reservations in the next ' + UPCOMING_DAYS + ' days.');
    }).catch(function (err) {
      if (handleAuthError(err)) return;
      errorBox.textContent = err.message;
      errorBox.hidden = false;
    });
  }

  document.querySelector('main').addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-act]');
    if (!btn) return;
    var id = Number(btn.getAttribute('data-id'));
    var act = btn.getAttribute('data-act');
    btn.disabled = true;
    var call = act === 'checkout' ? Api.checkOut(id) : Api.checkIn(id);
    call.then(function () {
      toast(act === 'checkout' ? 'Booking #' + id + ' checked out.' : 'Booking #' + id + ' checked in. Car marked Not ready until cleaned.');
    }).catch(function (err) {
      if (handleAuthError(err)) return;
      toast('Error: ' + err.message);
    }).then(load);
  });

  dayInput.addEventListener('change', function () { if (dayInput.value) load(); });

  load();
})();
