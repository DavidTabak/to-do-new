const $ = selector => document.querySelector(selector);
const rows = $('#items');
const pending = $('#new-item');

function labels() {
  return [...new Set($('#labels').value.split(',').map(label => label.trim()).filter(Boolean))];
}

function badge(container, text, style) {
  const span = document.createElement('span');
  span.className = 'badge ' + style;
  span.textContent = text;
  container.append(span);
  return span;
}

function showLabels(container, names) {
  container.replaceChildren();
  for (const name of names) {
    let color = 0;
    for (const char of name.toLowerCase()) color = (color * 31 + char.codePointAt(0)) % 5;
    badge(container, name, 'tag-' + color);
  }
}

export function loadAssignees(members, assigned = []) {
  const group = $('#assignees');
  group.replaceChildren();
  for (const member of members) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.value = member.id;
    input.checked = assigned.some(person => person.id === member.id);
    label.append(input, member.email);
    group.append(label);
  }
}

export function readAssignees() {
  return Array.from($('#assignees').querySelectorAll(':checked'), box => Number(box.value));
}

export function showSummary(button, {details, assignees}) {
  if (assignees?.length) {
    const row = document.createElement('span');
    row.className = 'summary';
    for (const person of assignees) badge(row, person.email, 'assignee');
    button.append(row);
  }
  if (!details) return;
  const {description, dueDate, labels, checklist} = details;
  if (labels.length) {
    const tags = document.createElement('span');
    tags.className = 'tags';
    showLabels(tags, labels);
    button.prepend(tags);
  }
  if (!description && !dueDate && !checklist.length) return;
  const summary = document.createElement('span');
  summary.className = 'summary';
  if (dueDate) {
    // Interpret calendar dates locally so the displayed day never shifts with UTC.
    const date = new Date(dueDate + 'T00:00:00');
    const today = new Date();
    const overdue = date < today.setHours(0, 0, 0, 0);
    const year = date.getFullYear() === today.getFullYear() ? undefined : 'numeric';
    const text = date.toLocaleDateString(undefined, {month:'short', day:'numeric', year});
    badge(summary, (overdue ? 'Overdue · ' : 'Due ') + text, overdue ? 'late' : 'date');
  }
  if (checklist.length) {
    const done = checklist.filter(item => item.done).length;
    badge(summary, '✓ ' + done + '/' + checklist.length, done === checklist.length ? 'complete' : '');
  }
  if (description) badge(summary, '☰', 'notes').title = 'Has description';
  button.append(summary);
}

function updateProgress() {
  const total = rows.childElementCount;
  const done = rows.querySelectorAll(':checked').length;
  $('#count').textContent = total ? done + '/' + total : '';
  $('#progress').hidden = !total;
  $('#progress').max = total || 1;
  $('#progress').value = done;
  pending.disabled = total >= 100;
  for (const [index, row] of Array.from(rows.children).entries()) {
    row.firstElementChild.setAttribute('aria-label', 'Complete item ' + (index + 1));
    row.children[1].setAttribute('aria-label', 'Checklist item ' + (index + 1));
    row.lastElementChild.setAttribute('aria-label', 'Remove item ' + (index + 1));
  }
}

function appendItem({text, done}) {
  const row = $('#check-row').content.firstElementChild.cloneNode(true);
  const [box, input, remove] = row.children;
  box.checked = done;
  box.onchange = updateProgress;
  input.value = text;
  remove.onclick = () => {
    row.remove();
    updateProgress();
  };
  rows.append(row);
}

function addItem() {
  const text = pending.value.trim();
  if (text && rows.childElementCount < 100) {
    appendItem({text, done:false});
    pending.value = '';
    updateProgress();
  }
  pending.focus();
}

$('#add-item').onclick = addItem;
pending.onkeydown = event => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    addItem();
  }
};
$('#labels').oninput = () => showLabels($('#label-preview'), labels().slice(0, 12));

export function loadDetails(details) {
  $('#description').value = details?.description ?? '';
  $('#due-date').value = details?.dueDate ?? '';
  $('#labels').value = details?.labels.join(', ') ?? '';
  showLabels($('#label-preview'), details?.labels ?? []);
  rows.replaceChildren();
  pending.value = '';
  for (const item of details?.checklist ?? []) appendItem(item);
  updateProgress();
}

export function readDetails() {
  if (pending.value.trim()) addItem();
  const checklist = Array.from(rows.children, row => ({
    text: row.children[1].value.trim(),
    done: row.firstElementChild.checked
  }));
  return {description: $('#description').value.trim(), dueDate: $('#due-date').value, labels: labels(), checklist};
}
