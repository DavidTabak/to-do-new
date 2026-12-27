const $ = selector => document.querySelector(selector);
const form = $('form');
const password = $('#password');
const alertBox = $('[role=alert]');
let signup = false;

function render(email) {
  const signedIn = Boolean(email);
  form.hidden = signedIn;
  $('#logout').hidden = !signedIn;
  $('h1').textContent = signedIn ? 'You’re logged in' : signup ? 'Create your account' : 'Welcome back';
  $('#subtitle').textContent = email || (signup ? 'Sign up for TaskFlow with your email.' : 'Log in to your TaskFlow account.');
  const action = signup ? 'Create account' : 'Log in';
  document.title = (signedIn ? 'Account' : action) + ' · TaskFlow';
  $('form .primary').textContent = action;
  $('.switch span').textContent = signup ? 'Already have an account?' : 'New to TaskFlow?';
  $('#switch').textContent = signup ? 'Log in' : 'Sign up';
  password.autocomplete = signup ? 'new-password' : 'current-password';
  password.placeholder = signup ? 'At least 8 characters' : 'Enter your password';
  password.value = '';
  showPassword(false);
  if (signedIn) form.reset();
}

function showPassword(show) {
  password.type = show ? 'text' : 'password';
  $('#eye').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
}

async function request(action, data = {}) {
  alertBox.textContent = '';
  const buttons = document.querySelectorAll('button');
  buttons.forEach(button => button.disabled = true);
  try {
    const response = await fetch('/api/' + action, action === 'me' ? {} : {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(data)
    });
    const result = await response.json();
    if (!response.ok) {
      alertBox.textContent = result.error;
      return;
    }
    signup = false;
    render(result.email);
  } catch {
    alertBox.textContent = 'Could not reach TaskFlow. Please try again.';
  } finally {
    buttons.forEach(button => button.disabled = false);
  }
}

$('#eye').onclick = () => showPassword(password.type === 'password');
$('#switch').onclick = () => {
  signup = !signup;
  alertBox.textContent = '';
  render();
  $('#email').focus();
};
$('#logout').onclick = () => request('logout');
form.onsubmit = event => {
  event.preventDefault();
  request(signup ? 'signup' : 'login', {email: $('#email').value, password: password.value});
};
request('me');
