// My rentals page: UI-4 Rental History, with cancel (UI-5) for upcoming bookings

(function () {
  if (!requireLogin('customer')) return;

  var errorBox = document.getElementById('error');
  var loading = document.getElementById('loading');
  var groupsEl = document.getElementById('groups');
  var modal = document.getElementById('modal');
  var cancelText = document.getElementById('cancel-text');
  var cancelError = document.getElementById('cancel-error');
  var cancelBtn = document.getElementById('cancel-confirm');

  var rentals = [];
  var pending = null;

  var EMPTY = {
    upcoming: 'No upcoming bookings. <a href="index.html">Find a car</a>.',
    current: 'Nothing on rent right now.',
    past: 'No past rentals yet.'
  };

  function load() {
    return Api.myRentals()
      .then(function (data) {
        rentals = data.rentals;
        render();
      })
      .catch(function (err) {
        if (handleAuthError(err)) return;
        errorBox.textContent = err.message;
        errorBox.hidden = false;
      })
      .then(function () { loading.hidden = true; });
  }

  function render() {
    var today = Helpers.today();
    var groups = Helpers.groupRentals(rentals, today);
    ['upcoming', 'current', 'past'].forEach(function (key) {
      var list = groups[key];
      document.getElementById('count-' + key).textContent = list.length;
      document.getElementById('list-' + key).innerHTML = list.length
        ? list.map(function (r) { return card(r, today); }).join('')
        : '<div class="empty panel">' + EMPTY[key] + '</div>';
    });
    groupsEl.hidden = false;
  }

  function card(r, today) {
    var days = Helpers.rentalDays(r.pickup_date, r.return_date);
    var action = Helpers.canCancel(r, today)
      ? '<button class="btn btn--sm btn--danger" data-cancel="' + r.rental_id + '">Cancel booking</button>'
      : '';
    return '' +
      '<article class="rcard" data-testid="rental-card">' +
        '<div>' +
          '<h3>' + esc(r.vehicle) + '</h3>' +
          '<p class="muted">' + esc(r.vehicle_type) + ' · Plate ' + esc(r.license_plate) + ' · Booking #' + r.rental_id + '</p>' +
          '<p>' + esc(Helpers.prettyDate(r.pickup_date)) + ' → ' + esc(Helpers.prettyDate(r.return_date)) +
            ' <span class="muted">(' + days + ' day' + (days > 1 ? 's' : '') + ')</span></p>' +
        '</div>' +
        '<div class="rcard__side">' +
          badge(Helpers.rentalLabel(r, today)) +
          '<span class="rcard__cost">' + Helpers.money(r.total_cost) + '</span>' +
          action +
        '</div>' +
      '</article>';
  }

  /* ---------- Cancel ---------- */

  groupsEl.addEventListener('click', function (e) {
    var btn = e.target.closest('button[data-cancel]');
    if (!btn) return;
    var id = Number(btn.getAttribute('data-cancel'));
    pending = rentals.find(function (r) { return r.rental_id === id; });
    if (!pending) return;
    cancelText.textContent = 'Booking #' + pending.rental_id + ': ' + pending.vehicle + ', ' +
      Helpers.prettyDate(pending.pickup_date) + ' to ' + Helpers.prettyDate(pending.return_date) +
      '. The car will become available to other customers again.';
    cancelError.hidden = true;
    cancelBtn.disabled = false;
    cancelBtn.textContent = 'Cancel booking';
    modal.hidden = false;
  });

  function close() { modal.hidden = true; pending = null; }
  modal.addEventListener('click', function (e) {
    if (e.target === modal || e.target.hasAttribute('data-close')) close();
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !modal.hidden) close(); });

  cancelBtn.addEventListener('click', function () {
    var r = pending;
    cancelBtn.disabled = true;
    cancelBtn.textContent = 'Cancelling…';
    Api.cancelRental(r.rental_id)
      .then(function () {
        close();
        toast('Booking #' + r.rental_id + ' cancelled.');
        return load();
      })
      .catch(function (err) {
        if (handleAuthError(err)) return;
        cancelError.textContent = err.message;
        cancelError.hidden = false;
        cancelBtn.disabled = false;
        cancelBtn.textContent = 'Cancel booking';
      });
  });

  load();
})();
