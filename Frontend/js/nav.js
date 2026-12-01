// Builds the top menu on every page, depending on who is signed in,
// and provides requireLogin() for pages that need an account.

function renderNav() {
  var nav = document.getElementById('nav');
  if (!nav) return;
  var page = document.body.getAttribute('data-page');
  var user = Session.user();

  function link(href, text, key, extraClass) {
    var cls = (page === key ? 'active ' : '') + (extraClass || '');
    return '<a href="' + href + '"' + (cls.trim() ? ' class="' + cls.trim() + '"' : '') + '>' + text + '</a>';
  }

  var links = link('index.html', 'Browse cars', 'browse');
  if (user && user.kind === 'customer') links += link('my-rentals.html', 'My rentals', 'rentals');
  if (user && user.kind === 'employee') {
    links += link('dashboard.html', 'Dashboard', 'dashboard');
    links += link('bookings.html', 'Bookings', 'bookings');
    links += link('staff.html', 'Fleet', 'staff');
    if (user.employee_type === 'Manager') links += link('reports.html', 'Reports', 'reports');
  }

  if (user) {
    links += '<span class="nav__user">Hi, ' + esc(user.first_name) +
      (user.kind === 'employee' ? (user.employee_type === 'Manager' ? ' (manager)' : ' (staff)') : '') + '</span>' +
      '<button type="button" class="linkbtn" id="sign-out">Sign out</button>';
  } else {
    links += link('login.html', 'Sign in', 'login', 'nav__cta');
  }

  nav.innerHTML =
    '<div class="nav__inner">' +
      '<a href="index.html" class="brand">DriveEasy<span>.</span></a>' +
      '<div class="nav__links">' + links + '</div>' +
    '</div>';

  var out = document.getElementById('sign-out');
  if (out) out.addEventListener('click', function () {
    Session.clear();
    location.href = 'index.html';
  });
}

// Send people to the sign-in page if they are not the right kind of user.
// kind: 'customer' or 'employee'. Returns true when the page may continue.
function requireLogin(kind) {
  var user = Session.user();
  if (user && user.kind === kind) return true;
  var here = location.pathname.split('/').pop() || 'index.html';
  location.replace('login.html?as=' + kind + '&next=' + encodeURIComponent(here));
  return false;
}

// Manager-only pages. Floor staff are sent to the dashboard, everyone else to sign in.
function requireManager() {
  var user = Session.user();
  if (user && user.kind === 'employee' && user.employee_type === 'Manager') return true;
  if (user && user.kind === 'employee') { location.replace('dashboard.html?manager_only=1'); return false; }
  var here = location.pathname.split('/').pop() || 'index.html';
  location.replace('login.html?as=employee&next=' + encodeURIComponent(here));
  return false;
}

// If a request fails because the login expired, go back to sign in
function handleAuthError(err) {
  if (err && err.status === 401) {
    var here = location.pathname.split('/').pop() || 'index.html';
    location.replace('login.html?next=' + encodeURIComponent(here) + '&expired=1');
    return true;
  }
  return false;
}

var _toastTimer = null;
function toast(msg) {
  var el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(function () { el.hidden = true; }, 3500);
}

document.addEventListener('DOMContentLoaded', renderNav);
