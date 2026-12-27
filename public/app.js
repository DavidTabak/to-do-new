const $ = selector => document.querySelector(selector);
const form = $('#auth form');
const password = $('#password');
const dialog = $('dialog');
const boardName = $('#board-name');
const grid = $('#boards');
let signup = false;
let selected = null;
let mode;
let busy = false;

function renderAccount(email) {
  const signedIn = Boolean(email);
  dialog.close();
  boardName.value = '';
  $('#warning').textContent = '';
  selected = null;
  grid.replaceChildren();
  $('#title').textContent = 'My boards';
  $('#empty').hidden = true;
  $('#back').hidden = $('#actions').hidden = true;
  $('#new').hidden = false;
  $('#auth').hidden = signedIn;
  $('#workspace').hidden = $('#account').hidden = !signedIn;
  $('#account span').textContent = email || '';
  document.body.classList.toggle('signed-in', signedIn);
  if (signedIn) {
    form.reset();
    document.title = 'My boards · TaskFlow';
    return;
  }
  $('#auth h1').textContent = signup ? 'Create your account' : 'Welcome back';
  $('#subtitle').textContent = signup ? 'Sign up for TaskFlow with your email.' : 'Log in to your TaskFlow account.';
  const action = signup ? 'Create account' : 'Log in';
  document.title = action + ' · TaskFlow';
  $('#auth .primary').textContent = action;
  $('.switch span').textContent = signup ? 'Already have an account?' : 'New to TaskFlow?';
  $('#switch').textContent = signup ? 'Log in' : 'Sign up';
  password.autocomplete = signup ? 'new-password' : 'current-password';
  password.placeholder = signup ? 'At least 8 characters' : 'Enter your password';
  password.value = '';
  showPassword(false);
}

function showPassword(show) {
  password.type = show ? 'text' : 'password';
  $('#eye').setAttribute('aria-label', show ? 'Hide password' : 'Show password');
}

async function api(path, method = 'GET', data) {
  const response = await fetch('/api/' + path, {
    method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)
  });
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && path.startsWith('boards')) renderAccount(null);
    throw new Error(result.error);
  }
  return result;
}

function clearErrors() {
  document.querySelectorAll('[role=alert]').forEach(box => box.textContent = '');
}

async function run(task) {
  if (busy) return;
  busy = true;
  clearErrors();
  const buttons = document.querySelectorAll('button');
  buttons.forEach(button => button.disabled = true);
  try {
    await task();
  } catch (err) {
    const container = dialog.open ? 'dialog' : $('#auth').hidden ? '#workspace' : '#auth';
    $(container + ' [role=alert]').textContent = err instanceof TypeError
      ? 'Could not reach TaskFlow. Please try again.' : err.message;
  } finally {
    buttons.forEach(button => button.disabled = false);
    busy = false;
  }
}

function renderBoards(boards, board = null) {
  selected = board;
  $('#back').hidden = $('#actions').hidden = !board;
  $('#new').hidden = Boolean(board);
  $('#title').textContent = board?.name ?? 'My boards';
  document.title = $('#title').textContent + ' · TaskFlow';
  grid.replaceChildren();
  $('#empty').hidden = boards.length > 0;
  $('#empty h2').textContent = board ? 'This board is empty' : 'Create your first board';
  $('#empty p').textContent = board ? '' : 'Choose New board to give your project a home.';
  for (const item of boards) {
    const tile = document.createElement('button');
    tile.className = 'tile color-' + (item.id % 5);
    tile.textContent = item.name;
    tile.onclick = () => run(async () => {
      renderBoards([], await api('boards/' + item.id));
      $('#back').focus();
    });
    grid.append(tile);
  }
}

async function listBoards() {
  renderBoards(await api('boards'));
}

async function account(action, data) {
  const result = await api(action, action === 'me' ? 'GET' : 'POST', data);
  signup = false;
  renderAccount(result.email);
  if (result.email) await listBoards();
}

function edit(action) {
  clearErrors();
  mode = action;
  const deleting = mode === 'Delete';
  $('#dialog-title').textContent = action + ' board' + (deleting ? '?' : '');
  $('#warning').textContent = deleting ? '“' + selected.name + '” will be permanently deleted.' : '';
  $('#name-field').hidden = boardName.disabled = deleting;
  boardName.value = selected?.name ?? '';
  $('#save').textContent = mode === 'Rename' ? 'Save changes' : action + ' board';
  $('#save').classList.toggle('danger', deleting);
  dialog.showModal();
  if (deleting) $('#cancel').focus();
  else boardName.select();
}

$('#editor').onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const name = boardName.value.trim();
    const path = selected ? 'boards/' + selected.id : 'boards';
    const method = {Create:'POST', Rename:'PATCH', Delete:'DELETE'}[mode];
    const result = await api(path, method, {name});
    dialog.close();
    if (mode === 'Rename') renderBoards([], result);
    else await listBoards();
  });
};
dialog.oncancel = event => { if (busy) event.preventDefault(); };
$('#cancel').onclick = () => dialog.close();
$('#new').onclick = () => edit('Create');
$('#rename').onclick = () => edit('Rename');
$('#delete').onclick = () => edit('Delete');
$('#back').onclick = () => run(listBoards);
$('#eye').onclick = () => showPassword(password.type === 'password');
$('#switch').onclick = () => {
  signup = !signup;
  clearErrors();
  renderAccount();
  $('#email').focus();
};
$('#logout').onclick = () => run(() => account('logout'));
form.onsubmit = event => {
  event.preventDefault();
  run(() => account(signup ? 'signup' : 'login', {email: $('#email').value, password: password.value}));
};
run(() => account('me'));
