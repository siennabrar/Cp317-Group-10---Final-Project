// Sign in and create account (UI-3)

(function () {
  var params = new URLSearchParams(location.search);
  var next = params.get('next');
  var wanted = params.get('as'); // 'customer' or 'employee'

  var loginForm = document.getElementById('login-form');
  var registerForm = document.getElementById('register-form');
  var tabLogin = document.getElementById('tab-login');
  var tabRegister = document.getElementById('tab-register');
  var notice = document.getElementById('notice');

  // Only allow redirects to our own pages
  function safeNext(kind) {
    if (next && /^[a-z-]+\.html(\?.*)?$/.test(next)) {
      if (kind === 'customer' && (next.indexOf('staff.html') === 0 || next.indexOf('dashboard.html') === 0 || next.indexOf('reports.html') === 0 || next.indexOf('bookings.html') === 0)) return 'index.html';
      if (kind === 'employee' && next.indexOf('my-rentals.html') === 0) return 'staff.html';
      return next;
    }
    return kind === 'employee' ? 'dashboard.html' : 'index.html';
  }

  if (params.get('expired')) {
    notice.textContent = 'Your session ended. Please sign in again.';
    notice.hidden = false;
  } else if (wanted === 'employee') {
    notice.textContent = 'The fleet page is for staff. Sign in with a staff account.';
    notice.hidden = false;
  }
  if (wanted === 'employee') {
    loginForm.querySelector('input[value="employee"]').checked = true;
  }

  function showTab(which) {
    var login = which === 'login';
    loginForm.hidden = !login;
    registerForm.hidden = login;
    tabLogin.classList.toggle('tab--on', login);
    tabRegister.classList.toggle('tab--on', !login);
    tabLogin.setAttribute('aria-selected', login);
    tabRegister.setAttribute('aria-selected', !login);
    document.getElementById('title').textContent = login ? 'Sign in' : 'Create an account';
    document.getElementById('subtitle').textContent = login
      ? 'Sign in to reserve a car and see your rentals.'
      : 'Customers must be 18 or older with a valid Ontario licence.';
  }
  tabLogin.addEventListener('click', function () { showTab('login'); });
  tabRegister.addEventListener('click', function () { showTab('register'); });
  if (params.get('tab') === 'register') showTab('register');

  function clearErrors(form) {
    form.querySelectorAll('.field-error').forEach(function (el) { el.classList.remove('field-error'); });
    form.querySelector('.alert').hidden = true;
  }

  function showError(form, err) {
    var box = form.querySelector('.alert');
    box.textContent = err.message;
    box.hidden = false;
    if (err.field) {
      var field = form.querySelector('[data-field="' + err.field + '"]');
      if (field) {
        field.classList.add('field-error');
        var input = field.querySelector('input, select');
        if (input) input.focus();
      }
    }
  }

  function busy(form, on, label) {
    var btn = form.querySelector('button[type="submit"]');
    btn.disabled = on;
    btn.textContent = label;
  }

  function done(data) {
    Session.save(data.token, data.user);
    location.href = safeNext(data.user.kind);
  }

  loginForm.addEventListener('submit', function (e) {
    e.preventDefault();
    clearErrors(loginForm);
    var f = loginForm.elements;
    if (!f.email.value.trim() || !f.password.value) {
      showError(loginForm, { message: 'Please enter your email and password.', field: !f.email.value.trim() ? 'email' : 'password' });
      return;
    }
    busy(loginForm, true, 'Signing in…');
    Api.login(f.email.value.trim(), f.password.value, f.account_type.value)
      .then(done)
      .catch(function (err) {
        showError(loginForm, err);
        busy(loginForm, false, 'Sign in');
      });
  });

  registerForm.addEventListener('submit', function (e) {
    e.preventDefault();
    clearErrors(registerForm);
    var f = registerForm.elements;
    var body = {
      first_name: f.first_name.value.trim(),
      last_name: f.last_name.value.trim(),
      email: f.email.value.trim(),
      password: f.password.value,
      age: f.age.value ? Number(f.age.value) : null,
      license_number: f.license_number.value.trim().toUpperCase(),
      license_class: f.license_class.value
    };

    // Quick checks before calling the server (the server checks again)
    var missing = ['first_name', 'last_name', 'email', 'password', 'age', 'license_number']
      .find(function (k) { return body[k] === '' || body[k] == null; });
    if (missing) { showError(registerForm, { message: 'Please fill in every field.', field: missing }); return; }
    if (body.password.length < 8 || !/[A-Za-z]/.test(body.password) || !/\d/.test(body.password)) {
      showError(registerForm, { message: 'Password must be at least 8 characters and contain a letter and a number.', field: 'password' });
      return;
    }
    if (body.age < 18) { showError(registerForm, { message: 'You must be at least 18 years old to register.', field: 'age' }); return; }
    if (!/^[A-Z]\d{4}-\d{5}-\d{5}$/.test(body.license_number)) {
      showError(registerForm, { message: 'Licence number must look like A1234-56789-01234.', field: 'license_number' });
      return;
    }

    busy(registerForm, true, 'Creating account…');
    Api.register(body)
      .then(done)
      .catch(function (err) {
        showError(registerForm, err);
        busy(registerForm, false, 'Create account');
      });
  });
})();
