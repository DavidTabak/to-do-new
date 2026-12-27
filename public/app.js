import { enableDragging } from './drag.js';
import { setupSharing } from './sharing.js';
import { renderComments, showCommentCount } from './comments.js';
import { watchLive } from './live.js';
import { setupNotifications } from './notifications.js';
import { loadDetails, readDetails, showSummary, loadAssignees, readAssignees } from './details.js';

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
let revision = 0;
let stopLive;
const sharing = setupSharing(api, run, listBoards);
const notifications = setupNotifications(api, run, openNotification);

function renderAccount(email) {
  revision++;
  stopLive?.();
  stopLive = null;
  $('#move-status').textContent = '';
  const signedIn = Boolean(email);
  dialog.close();
  sharing.reset();
  notifications.reset();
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
    stopLive = watchLive({
      refresh:refreshLive,
      relevant:event => event.type !== 'notifications' && (!selected || event.boardId === selected.id),
      checkSession:async () => (await api('me')).email === email,
      signedOut:() => renderAccount(null)
    });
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
    if (response.status === 401 && path !== 'login') renderAccount(null);
    throw Object.assign(new Error(result.error), {status:response.status});
  }
  return result;
}

function clearErrors() {
  document.querySelectorAll('[role=alert]').forEach(box => box.textContent = '');
}

async function run(task) {
  if (busy) return;
  busy = true;
  revision++;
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
    const container = $('dialog[open]') ? 'dialog[open]' : $('#auth').hidden ? '#workspace' : '#auth';
    $(container + ' [role=alert]').textContent = err instanceof TypeError
      ? 'Could not reach TaskFlow. Please try again.' : err.message;
  } finally {
    buttons.forEach(button => button.disabled = false);
    busy = false;
  }
}

const dragging = enableDragging($('#lists'), (card, destination, before) => {
  if (selected?.role === 'viewer') return;
  const source = card.closest('.column').dataset.id;
  const path = 'boards/' + selected.id + '/lists/' + source + '/cards/' + card.dataset.card;
  run(async () => {
    const changed = await api(path, 'PUT', {
      listId: Number(destination.dataset.id),
      beforeId: before ? Number(before.dataset.card) : null
    });
    for (const list of changed) {
      const column = columns.querySelector('[data-id="' + list.id + '"]');
      renderCards(column, list.id, list.cards);
    }
    const moved = destination.querySelector('[data-card="' + card.dataset.card + '"]');
    const index = Array.from(moved.parentElement.children).indexOf(moved);
    $('#move-status').textContent = 'Moved to ' + destination.querySelector('h2').textContent + ', position ' + (index + 1);
    return moved;
  });
});

async function openCard(action, card, listId) {
  const path = 'boards/' + selected.id;
  const thread = card && path + '/lists/' + listId + '/cards/' + card.id + '/comments';
  const [{members}, comments] = await Promise.all([api(path + '/members'), thread ? api(thread) : []]);
  loadAssignees(members, card?.assignees);
  edit(action, 'card', card, listId);
  if (!thread) return;
  renderComments(comments);
  $('#post-comment').onclick = () => run(async () => {
    const box = $('#comment');
    const text = box.value;
    await api(thread, 'POST', {text});
    if (text === box.value) box.value = '';
    const updated = await api(thread);
    renderComments(updated);
    showCommentCount(columns.querySelector('[data-card="' + card.id + '"]'), updated.length);
    return box;
  });
}

function renderCards(column, listId, cards) {
  const container = column.querySelector('.cards');
  container.replaceChildren();
  for (const card of cards) {
    const button = document.createElement('button');
    button.className = 'card';
    button.dataset.card = card.id;
    button.textContent = card.name;
    showSummary(button, card);
    showCommentCount(button, card.commentCount);
    const view = selected.role === 'viewer';
    if (view) button.classList.add('read-only');
    else {
      button.setAttribute('aria-describedby', 'move-help');
      const grip = document.createElement('span');
      grip.className = 'grip';
      grip.setAttribute('aria-hidden', 'true');
      button.append(grip);
    }
    button.onclick = () => run(() => openCard(view ? 'View' : 'Edit', card, listId));
    container.append(button);
  }
}

function renderLists(lists) {
  columns.replaceChildren();
  for (const [index, list] of lists.entries()) {
    const column = $('#column').content.firstElementChild.cloneNode(true);
    column.dataset.id = list.id;
    column.classList.add('color-' + ((index + 1) % 5));
    column.querySelector('h2').textContent = list.name;
    for (const button of column.querySelectorAll('.edit-list, .remove-list')) {
      button.hidden = selected.role === 'viewer';
      const action = button.classList.contains('edit-list') ? 'Rename' : 'Delete';
      button.setAttribute('aria-label', action + ' list ' + list.name);
      button.onclick = () => edit(action, 'list', list);
    }
    const add = column.querySelector('.add-card');
    add.hidden = selected.role === 'viewer';
    add.setAttribute('aria-label', 'Add card to ' + list.name);
    add.onclick = () => run(() => openCard('Add', null, list.id));
    renderCards(column, list.id, list.cards);
    columns.append(column);
  }
}

function renderBoards(boards, board = null) {
  $('#move-status').textContent = '';
  selected = board;
  $('#invitations').hidden = Boolean(board) || !$('#inbox').childElementCount;
  $('#rename').hidden = $('#delete').hidden = board?.role !== 'owner';
  $('#members').onclick = () => run(() => sharing.open(board));
  $('#add-list').hidden = board?.role === 'viewer';
  $('.privacy').textContent = board ? 'Your role · ' + board.role : 'Boards you own or have joined';
  $('#lists').hidden = !board;
  if (!board) columns.replaceChildren();
  $('#back').hidden = $('#actions').hidden = !board;
  $('#new').hidden = Boolean(board);
  $('#title').textContent = board?.name ?? 'My boards';
  document.title = $('#title').textContent + ' · TaskFlow';
  grid.replaceChildren();
  $('#empty').hidden = Boolean(board) || boards.length > 0 || !$('#invitations').hidden;
  $('#empty h2').textContent = 'Create your first board';
  $('#empty p').textContent = 'Choose New board to give your project a home.';
  for (const item of boards) {
    const tile = document.createElement('button');
    tile.className = 'tile color-' + (item.id % 5);
    tile.textContent = item.name;
    const role = document.createElement('span');
    role.className = 'tile-role';
    role.textContent = item.role;
    tile.append(role);
    tile.onclick = () => run(() => openBoard(item.id));
    grid.append(tile);
  }
}

async function openBoard(id, cardId) {
  const path = 'boards/' + id;
  const [board, lists] = await Promise.all([api(path), api(path + '/lists')]);
  renderBoards([], board);
  renderLists(lists);
  $('#lists').scrollLeft = 0;
  if (cardId) {
    for (const list of lists) {
      const card = list.cards.find(item => item.id === cardId);
      if (card) return openCard(board.role === 'viewer' ? 'View' : 'Edit', card, list.id);
    }
    throw new Error('This card is no longer available.');
  }
  return $('#back');
}

async function openNotification(item) {
  if (item.kind !== 'invitation') return openBoard(item.boardId, item.cardId);
  await listBoards();
  return $('#inbox [data-invitation="' + item.invitationId + '"] .primary');
}

async function listBoards() {
  const [boards, invitations] = await Promise.all([api('boards'), api('invitations')]);
  sharing.renderInbox(invitations);
  renderBoards(boards);
}

function refreshEditor(lists) {
  if (!dialog.open || !editing?.item) return;
  const {item, type, listId, action} = editing;
  const list = lists.find(row => row.id === (listId ?? item.id));
  const latest = type === 'board' ? selected : type === 'list' ? list : list?.cards.find(card => card.id === item.id);
  // Posting a comment changes the count without changing the editable fields.
  const fields = value => JSON.stringify([value?.name, value?.details, value?.assignees]);
  if (fields(item) === fields(latest)) return;
  if (action === 'View' && latest) {
    itemName.value = latest.name;
    loadDetails(latest.details);
    editing.item = latest;
    return;
  }
  $('#remote-change').textContent = 'This ' + type + ' changed or moved. Reopen it before saving.';
  $('#save').hidden = true;
  editing.stale = true;
}

async function refreshLive(includeBoard) {
  if (busy || dragging()) return false;
  const stamp = revision;
  const stale = () => stamp !== revision || busy || dragging();
  const feed = await api('notifications');
  if (stale()) return false;
  notifications.render(feed);
  if (!includeBoard) return true;
  const board = selected;
  if (!board) {
    const [boards, invitations] = await Promise.all([api('boards'), api('invitations')]);
    if (stale()) return false;
    sharing.renderInbox(invitations);
    renderBoards(boards);
    return true;
  }

  const path = 'boards/' + board.id;
  const card = dialog.open && editing?.type === 'card' && editing.item;
  const rosterOpen = $('#sharing').open;
  let current, lists, roster;
  try {
    [current, lists, roster] = await Promise.all([
      api(path), api(path + '/lists'),
      rosterOpen || (dialog.open && editing?.type === 'card') ? api(path + '/members') : null
    ]);
  } catch (err) {
    if (err.status !== 404) throw err;
    if (stale()) return false;
    dialog.close();
    sharing.reset();
    renderBoards([]);
    $('#workspace [role=alert]').textContent = 'This board is no longer available.';
    return false;
  }
  if (stale()) return false;
  const list = card && lists.find(row => row.cards.some(item => item.id === card.id));
  let comments;
  if (list && !$('#comments').hidden) {
    comments = await api(path + '/lists/' + list.id + '/cards/' + card.id + '/comments');
    if (stale()) return false;
  }
  if (board.role !== current.role) {
    dialog.close();
    $('#sharing').close();
  }
  const focused = document.activeElement.dataset.card;
  renderBoards([], current);
  renderLists(lists);
  if (focused) columns.querySelector('[data-card="' + focused + '"]')?.focus({preventScroll:true});
  if (rosterOpen && $('#sharing').open) sharing.update(roster);
  refreshEditor(lists);
  if (dialog.open && roster && editing?.type === 'card') {
    const assigned = editing.action === 'View' ? editing.item.assignees : readAssignees().map(id => ({id}));
    loadAssignees(roster.members, assigned);
    if (comments) renderComments(comments);
  }
  return true;
}

async function account(action, data) {
  const result = await api(action, action === 'me' ? 'GET' : 'POST', data);
  signup = false;
  renderAccount(result.email);
  if (result.email) {
    await listBoards();
    notifications.render(await api('notifications'));
  }
}

function edit(action, type = 'board', item = selected, listId) {
  clearErrors();
  revision++;
  $('#remote-change').textContent = '';
  editing = {action, type, item, listId};
  const deleting = action === 'Delete';
  const viewing = action === 'View';
  itemName.readOnly = viewing;
  $('#save').hidden = viewing;
  $('#cancel').textContent = viewing ? 'Close' : 'Cancel';
  const title = action + ' ' + type;
  $('#dialog-title').textContent = title + (deleting ? '?' : '');
  const suffix = {board:' and all its lists and cards', list:' and all its cards', card:''}[type];
  $('#warning').textContent = deleting ? '“' + item.name + '”' + suffix + ' will be permanently deleted.' : '';
  $('#name-field').hidden = itemName.disabled = deleting;
  $('#name-field label').textContent = {board:'Board name', list:'List name', card:'Card title'}[type];
  itemName.placeholder = {board:'e.g. Weekend plans', list:'e.g. In progress', card:'What needs doing?'}[type];
  itemName.maxLength = type === 'card' ? 200 : 80;
  itemName.value = item?.name ?? '';
  const showDetails = type === 'card' && !deleting;
  $('#details').hidden = !showDetails;
  $('#details').disabled = !showDetails || viewing;
  $('#comments').hidden = !showDetails || !item;
  $('#composer').hidden = viewing;
  if (showDetails) loadDetails(item?.details);
  $('#delete-card').hidden = action !== 'Edit';
  $('#save').textContent = ['Rename', 'Edit'].includes(action) ? 'Save changes' : title;
  $('#save').classList.toggle('danger', deleting);
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  if (deleting || viewing) $('#cancel').focus();
  else itemName.select();
}

$('#editor').onsubmit = event => {
  event.preventDefault();
  if (editing.action === 'View' || editing.stale) return;
  run(async () => {
    const {action, type, item, listId} = editing;
    if (action === 'Edit' && $('#comment').value.trim()) {
      throw new Error('Post or clear your comment before saving the card.');
    }
    const name = itemName.value.trim();
    let base = 'boards';
    if (type !== 'board') base += '/' + selected.id + '/lists';
    if (type === 'card') base += '/' + listId + '/cards';
    const path = item ? base + '/' + item.id : base;
    const method = {Create:'POST', Add:'POST', Rename:'PATCH', Edit:'PATCH', Delete:'DELETE'}[action];
    const payload = {name};
    if (type === 'card' && action !== 'Delete') {
      payload.details = readDetails();
      payload.assigneeIds = readAssignees();
    }
    const result = await api(path, method, payload);
    dialog.close();
    if (type === 'card') {
      const column = columns.querySelector('[data-id="' + listId + '"]');
      renderCards(column, listId, await api(base));
      if (action === 'Edit') return column.querySelector('[data-card="' + result.id + '"]');
      return column.querySelector('.add-card');
    }
    if (type === 'list') {
      renderLists(await api(base));
      if (action === 'Rename') return columns.querySelector('[data-id="' + result.id + '"] .edit-list');
      return $('#add-list');
    } else if (action === 'Rename') renderBoards([], result);
    else await listBoards();
  });
};
dialog.onclose = () => {
  if (dialog.open) return;
  editing = null;
  loadDetails();
  loadAssignees([]);
  $('#thread').replaceChildren();
  $('#comment').value = '';
  $('#post-comment').onclick = null;
};
dialog.oncancel = event => { if (busy) event.preventDefault(); };
$('#cancel').onclick = () => dialog.close();
$('#delete-card').onclick = () => edit('Delete', 'card', editing.item, editing.listId);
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
