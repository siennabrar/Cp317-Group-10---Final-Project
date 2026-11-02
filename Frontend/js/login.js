// Sign-in page: UI-3 (customers sign in or register, staff sign in)

(function () {
  var params = new URLSearchParams(location.search);
  // Only allow going back to one of our own pages
  var next = /^[a-z]+\.html$/.test(params.get('next') || '') ? params.get('next') : null;

  var accountType = params.get('type') === 'staff' ? 'employee' : 'customer';

  var errorBox = document.getElementById('error');
  var typeButtons = document.getElementById('account-type');
  var loginForm = document.getElementById('login-form');
  var registerForm = document.getElementById('register-form');
  var loginBtn = document.getElementById('login-btn');
  var registerBtn = document.getElementById('register-btn');

  function showError(msg) {
    errorBox.textContent = msg;
    errorBox.hidden = false;
  }

  function renderType() {
    Array.prototype.forEach.call(typeButtons.querySelectorAll('button'), function (b) {
      var on = b.getAttribute('data-type') === accountType;
      b.classList.toggle('pill--on', on);
      b.setAttribute('aria-pressed', on);
    });
    registerForm.hidden = accountType !== 'customer'; // only customers can register
  }

  function finish(user) {
    location.href = next || (user.kind === 'employee' ? 'staff.html' : 'index.html');
  }

  typeButtons.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-type]');
    if (!b) return;
    accountType = b.getAttribute('data-type');
    errorBox.hidden = true;
    renderType();
  });

  loginForm.addEventListener('submit', function (e) {
    e.preventDefault();
    errorBox.hidden = true;
    loginBtn.disabled = true;
    Api.login(document.getElementById('login-email').value.trim(),
              document.getElementById('login-password').value, accountType)
      .then(finish)
      .catch(function (err) { showError(err.message); loginBtn.disabled = false; });
  });

  registerForm.addEventListener('submit', function (e) {
    e.preventDefault();
    errorBox.hidden = true;
    registerBtn.disabled = true;
    Api.register({
      first_name: document.getElementById('reg-first').value.trim(),
      last_name: document.getElementById('reg-last').value.trim(),
      email: document.getElementById('reg-email').value.trim(),
      password: document.getElementById('reg-password').value,
      age: Number(document.getElementById('reg-age').value),
      license_number: document.getElementById('reg-licence').value.trim(),
      license_class: document.getElementById('reg-class').value
    })
      .then(finish)
      .catch(function (err) { showError(err.message); registerBtn.disabled = false; });
  });

  renderType();
})();
