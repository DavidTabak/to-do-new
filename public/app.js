const $ = selector => document.querySelector(selector);
const form = $('#auth form');
const password = $('#password');
const dialog = $('dialog');
const itemName = $('#item-name');
const columns = $('#columns');
const grid = $('#boards');
let signup = false;
let selected = null;
let editing;
let busy = false;

function renderAccount(email) {
  const signedIn = Boolean(email);
  dialog.close();
  itemName.value = '';
  editing = null;
  columns.replaceChildren();
  $('#lists').hidden = true;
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
    const focusTarget = await task();
    if (focusTarget instanceof HTMLElement) {
      focusTarget.disabled = false;
      focusTarget.focus();
    }
  } catch (err) {
    const container = dialog.open ? 'dialog' : $('#auth').hidden ? '#workspace' : '#auth';
    $(container + ' [role=alert]').textContent = err instanceof TypeError
      ? 'Could not reach TaskFlow. Please try again.' : err.message;
  } finally {
    buttons.forEach(button => button.disabled = false);
    busy = false;
  }
}

function renderLists(lists) {
  columns.replaceChildren();
  for (const [index, list] of lists.entries()) {
    const column = $('#column').content.firstElementChild.cloneNode(true);
    column.dataset.id = list.id;
    column.classList.add('color-' + ((index + 1) % 5));
    column.querySelector('h2').textContent = list.name;
    for (const button of column.querySelectorAll('button')) {
      const action = button.classList.contains('edit-list') ? 'Rename' : 'Delete';
      button.setAttribute('aria-label', action + ' list ' + list.name);
      button.onclick = () => edit(action, 'list', list);
    }
    columns.append(column);
  }
}

function renderBoards(boards, board = null) {
  selected = board;
  $('#lists').hidden = !board;
  if (!board) columns.replaceChildren();
  $('#back').hidden = $('#actions').hidden = !board;
  $('#new').hidden = Boolean(board);
  $('#title').textContent = board?.name ?? 'My boards';
  document.title = $('#title').textContent + ' · TaskFlow';
  grid.replaceChildren();
  $('#empty').hidden = Boolean(board) || boards.length > 0;
  $('#empty h2').textContent = 'Create your first board';
  $('#empty p').textContent = 'Choose New board to give your project a home.';
  for (const item of boards) {
    const tile = document.createElement('button');
    tile.className = 'tile color-' + (item.id % 5);
    tile.textContent = item.name;
    tile.onclick = () => run(async () => {
      const path = 'boards/' + item.id;
      const [board, lists] = await Promise.all([api(path), api(path + '/lists')]);
      renderBoards([], board);
      renderLists(lists);
      $('#lists').scrollLeft = 0;
      return $('#back');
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

function edit(action, type = 'board', item = selected) {
  clearErrors();
  editing = {action, type, item};
  const deleting = action === 'Delete';
  const title = action + ' ' + type;
  $('#dialog-title').textContent = title + (deleting ? '?' : '');
  const suffix = type === 'board' ? ' and all its lists' : '';
  $('#warning').textContent = deleting ? '“' + item.name + '”' + suffix + ' will be permanently deleted.' : '';
  $('#name-field').hidden = itemName.disabled = deleting;
  $('#name-field label').textContent = type === 'board' ? 'Board name' : 'List name';
  itemName.placeholder = type === 'board' ? 'e.g. Weekend plans' : 'e.g. In progress';
  itemName.value = item?.name ?? '';
  $('#save').textContent = action === 'Rename' ? 'Save changes' : title;
  $('#save').classList.toggle('danger', deleting);
  dialog.showModal();
  if (deleting) $('#cancel').focus();
  else itemName.select();
}

$('#editor').onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const {action, type, item} = editing;
    const name = itemName.value.trim();
    const base = type === 'list' ? 'boards/' + selected.id + '/lists' : 'boards';
    const path = item ? base + '/' + item.id : base;
    const method = {Create:'POST', Add:'POST', Rename:'PATCH', Delete:'DELETE'}[action];
    const result = await api(path, method, {name});
    dialog.close();
    if (type === 'list') {
      renderLists(await api(base));
      if (action === 'Rename') return columns.querySelector('[data-id="' + result.id + '"] .edit-list');
      return $('#add-list');
    } else if (action === 'Rename') renderBoards([], result);
    else await listBoards();
  });
};
dialog.oncancel = event => { if (busy) event.preventDefault(); };
$('#cancel').onclick = () => dialog.close();
$('#new').onclick = () => edit('Create');
$('#add-list').onclick = () => edit('Add', 'list', null);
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
