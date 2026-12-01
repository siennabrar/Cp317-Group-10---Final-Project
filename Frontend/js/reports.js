// Manager reports page (manager accounts only):
//  - Daily rentals         GET /api/reports/daily-rentals?date=        (totals only)
//  - Vehicle utilization   GET /api/reports/vehicle-utilization?start_date=&end_date=
//  - Customer preferences  GET /api/reports/customer-preferences       (trends only)

(function () {
  if (!requireManager()) return;

  var loaded = {};

  /* ---------- Tabs ---------- */

  var tabs = document.getElementById('report-tabs');

  function showTab(name) {
    tabs.querySelectorAll('[data-tab]').forEach(function (b) {
      var on = b.getAttribute('data-tab') === name;
      b.classList.toggle('tab--on', on);
      b.setAttribute('aria-selected', on);
    });
    ['daily', 'utilization', 'preferences'].forEach(function (t) {
      document.getElementById('tab-' + t).hidden = t !== name;
    });
    history.replaceState(null, '', '#' + name);
    if (!loaded[name]) { loaded[name] = true; LOADERS[name](); }
  }

  tabs.addEventListener('click', function (e) {
    var b = e.target.closest('[data-tab]');
    if (b) showTab(b.getAttribute('data-tab'));
  });

  /* ---------- Shared bits ---------- */

  function tiles(el, list) {
    el.innerHTML = list.map(function (t) {
      return '<div class="stat"><span class="stat__num">' + t[0] + '</span><span class="stat__label">' + esc(t[1]) + '</span></div>';
    }).join('');
  }

  // Horizontal bars. rows: [{label, value, text}], max: value that fills the bar
  function bars(el, rows, max, emptyText) {
    if (!rows.length) { el.innerHTML = '<p class="muted small">' + esc(emptyText || 'No data yet.') + '</p>'; return; }
    max = max || Math.max.apply(null, rows.map(function (r) { return r.value; })) || 1;
    el.innerHTML = rows.map(function (r) {
      var w = Math.max(0, Math.min(100, (r.value / max) * 100));
      return '<div class="bar' + (r.highlight ? ' bar--top' : '') + '">' +
        '<span class="bar__label">' + esc(r.label) + '</span>' +
        '<span class="bar__track"><span class="bar__fill" style="width:' + w.toFixed(1) + '%"></span></span>' +
        '<span class="bar__value">' + esc(r.text) + '</span>' +
      '</div>';
    }).join('');
  }

  function fail(boxId, err) {
    if (handleAuthError(err)) return;
    var box = document.getElementById(boxId);
    box.textContent = err.message;
    box.hidden = false;
  }

  /* ---------- Daily rentals (ADM-1) ---------- */

  var dailyDate = document.getElementById('daily-date');
  dailyDate.value = Helpers.today();
  dailyDate.addEventListener('change', function () { if (dailyDate.value) loadDaily(); });

  function loadDaily() {
    document.getElementById('daily-error').hidden = true;
    Api.dailyReport(dailyDate.value).then(function (r) {
      var s = r.summary;
      tiles(document.getElementById('daily-stats'), [
        [s.pickups, 'Pickups'],
        [s.returns_due, 'Returns due'],
        [s.vehicles_on_rent, 'Booked or on rent'],
        [(r.cancellations || []).length, 'Cancelled'],
        [Helpers.money(s.booked_revenue_of_pickups), 'Revenue from pickups']
      ]);
      var statuses = Object.keys(r.on_rent_by_status || {}).map(function (k) {
        var n = r.on_rent_by_status[k];
        return { label: k === 'Active' ? 'On rent' : k, value: n, text: String(n) };
      });
      bars(document.getElementById('daily-status'), statuses, null, 'No bookings on this day.');
    }).catch(function (err) { fail('daily-error', err); });
  }

  /* ---------- Vehicle utilization ---------- */

  var utilStart = document.getElementById('util-start');
  var utilEnd = document.getElementById('util-end');
  utilEnd.value = Helpers.today();
  utilStart.value = Helpers.addDays(utilEnd.value, -29);

  document.getElementById('util-form').addEventListener('submit', function (e) {
    e.preventDefault();
    loadUtilization();
  });

  function loadUtilization() {
    var box = document.getElementById('util-error');
    box.hidden = true;
    if (utilEnd.value < utilStart.value) { fail('util-error', { message: '"To" cannot be before "From".' }); return; }

    Api.vehicleUtilization(utilStart.value, utilEnd.value).then(function (r) {
      var rows = r.by_vehicle_type;
      var totalRentals = rows.reduce(function (a, x) { return a + x.rentals; }, 0);
      var totalRevenue = rows.reduce(function (a, x) { return a + x.revenue; }, 0);
      tiles(document.getElementById('util-stats'), [
        [r.overall_utilization_pct + '%', 'Overall utilization'],
        [totalRentals, 'Rentals in period'],
        [Helpers.money(totalRevenue), 'Revenue in period']
      ]);

      var top = Helpers.mostUsedTypes(rows);
      document.getElementById('util-note').textContent =
        Helpers.prettyDate(r.start_date) + ' to ' + Helpers.prettyDate(r.end_date) + ' (' + r.window_days + ' days).' +
        (top.length ? ' Most rented: ' + top.join(' and ') + (top.length > 1 ? ' (tied).' : '.') : ' No rentals in this period.');

      bars(document.getElementById('util-bars'), rows.map(function (x) {
        return { label: x.vehicle_type, value: x.utilization_pct, text: x.utilization_pct + '%' };
      }), 100);

      document.getElementById('util-body').innerHTML = rows.map(function (x) {
        return '<tr' + (top.indexOf(x.vehicle_type) !== -1 ? ' class="row--top"' : '') + '>' +
          '<td><strong>' + esc(x.vehicle_type) + '</strong></td>' +
          '<td class="num">' + x.fleet_size + '</td>' +
          '<td class="num">' + x.rentals + '</td>' +
          '<td class="num">' + x.rented_days + '</td>' +
          '<td class="num">' + x.available_vehicle_days + '</td>' +
          '<td class="num">' + x.utilization_pct + '%</td>' +
          '<td class="num">' + Helpers.money(x.revenue) + '</td>' +
        '</tr>';
      }).join('');
    }).catch(function (err) { fail('util-error', err); });
  }

  /* ---------- Customer preferences ---------- */

  function loadPreferences() {
    document.getElementById('pref-error').hidden = true;
    Api.customerPreferences().then(function (r) {
      // Only aggregates are shown. The per-customer list is summarised, never displayed.
      var repeat = Helpers.repeatCustomerSummary(r.customer_favourites || []);
      var topType = r.by_vehicle_type.length ? r.by_vehicle_type[0].vehicle_type : '—';

      tiles(document.getElementById('pref-stats'), [
        [r.total_rentals_counted, 'Rentals counted'],
        [esc(topType), 'Most popular type'],
        [repeat.count, 'Repeat customers']
      ]);

      bars(document.getElementById('pref-types'), r.by_vehicle_type.map(function (x) {
        return { label: x.vehicle_type, value: x.share_pct, text: x.rentals + ' (' + x.share_pct + '%)' };
      }), 100, 'No rentals yet.');

      bars(document.getElementById('pref-repeat'), repeat.byType.map(function (x) {
        return { label: x.vehicle_type, value: x.customers, text: x.customers + ' customer' + (x.customers === 1 ? '' : 's') };
      }), null, 'No repeat customers yet.');

      document.getElementById('pref-models').innerHTML = r.top_models.length
        ? r.top_models.map(function (m, i) {
            return '<tr><td>' + (i + 1) + '</td><td>' + esc(m.make + ' ' + m.model) + '</td><td class="num">' + m.rentals + '</td></tr>';
          }).join('')
        : '<tr><td colspan="3" class="muted center">No rentals yet.</td></tr>';
    }).catch(function (err) { fail('pref-error', err); });
  }

  /* ---------- Busiest rental periods (part of customer preferences) ---------- */

  var yearSelect = document.getElementById('busy-year');
  var thisYear = new Date().getFullYear();
  yearSelect.innerHTML = [thisYear, thisYear - 1, thisYear - 2].map(function (y) {
    return '<option value="' + y + '">' + y + '</option>';
  }).join('');
  yearSelect.addEventListener('change', loadBusiest);

  function loadBusiest() {
    document.getElementById('busy-error').hidden = true;
    Api.busiestPeriods(yearSelect.value).then(function (r) {
      var busiest = r.busiest_months || [];
      document.getElementById('busy-note').textContent = r.total_rentals
        ? r.total_rentals + ' bookings in ' + r.year + ' (by pickup date). Busiest: ' + busiest.join(' and ') +
          (busiest.length > 1 ? ' (tied)' : '') + ', with ' + r.busiest_month_rentals + ' booking' + (r.busiest_month_rentals === 1 ? '' : 's') + '.'
        : 'No bookings in ' + r.year + ' yet.';
      bars(document.getElementById('busy-bars'), r.by_month.map(function (m) {
        return {
          label: m.name.slice(0, 3), value: m.rentals, highlight: busiest.indexOf(m.name) !== -1,
          text: m.rentals + ' · ' + Helpers.money(m.revenue)
        };
      }), Math.max(1, r.busiest_month_rentals), 'No bookings yet.');
    }).catch(function (err) { fail('busy-error', err); });
  }

  var LOADERS = { daily: loadDaily, utilization: loadUtilization, preferences: function () { loadPreferences(); loadBusiest(); } };

  var start = (location.hash || '').slice(1);
  showTab(LOADERS[start] ? start : 'daily');
})();
