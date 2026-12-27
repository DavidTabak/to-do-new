const $ = selector => document.querySelector(selector);

function element(tag, text, style = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = style;
  return node;
}

export function setupSharing(api, run, listBoards) {
  const dialog = $('#sharing');
  const form = $('#invite');
  const email = $('#invite-email');
  const inbox = $('#inbox');
  const roster = $('#roster');
  const status = $('#invite-status');
  let drawRoster;

  function renderInbox(invitations) {
    inbox.replaceChildren();
    for (const invite of invitations) {
      const row = element('div', '', 'invitation');
      row.dataset.invitation = invite.id;
      const info = element('div', '');
      info.append(element('strong', invite.name), element('p', 'Invited by ' + invite.email + ' as ' + invite.role));
      row.append(info);
      for (const action of ['accept', 'decline']) {
        const button = element('button', action === 'accept' ? 'Accept' : 'Decline');
        if (action === 'accept') button.className = 'primary';
        button.onclick = () => run(async () => {
          await api('invitations/' + invite.id, 'POST', {action});
          await listBoards();
        });
        row.append(button);
      }
      inbox.append(row);
    }
  }

  async function open(board) {
    const path = 'boards/' + board.id;
    async function refresh() {
      drawRoster(await api(path + '/members'));
    }
    drawRoster = ({members, pending}) => {
      roster.replaceChildren();
      for (const person of [...members, ...pending]) {
        const row = element('div', '', 'member');
        row.append(element('span', person.email));
        if (!person.id || person.role === 'owner' || board.role !== 'owner') {
          const label = person.id ? person.role : 'Pending · ' + person.role;
          row.append(element('span', label, 'member-role'));
        } else {
          const role = $('#invite-role').cloneNode(true);
          role.removeAttribute('id');
          role.setAttribute('aria-label', 'Role for ' + person.email);
          role.value = person.role;
          const remove = element('button', 'Remove', 'remove-member');
          remove.setAttribute('aria-label', 'Remove ' + person.email);
          const url = path + '/members/' + person.id;
          role.onchange = () => {
            const next = role.value;
            role.value = person.role;
            run(async () => {
              await api(url, 'PATCH', {role:next});
              status.textContent = person.email + ' is now a' + (next === 'editor' ? 'n editor.' : ' viewer.');
              await refresh();
            });
          };
          remove.onclick = () => {
            if (!confirm('Remove ' + person.email + ' from this board?')) return;
            run(async () => {
              await api(url, 'DELETE', {});
              status.textContent = person.email + ' was removed.';
              await refresh();
            });
          };
          row.append(role, remove);
        }
        roster.append(row);
      }
    };
    await refresh();
    form.hidden = board.role !== 'owner';
    status.textContent = '';
    form.reset();
    form.onsubmit = event => {
      event.preventDefault();
      run(async () => {
        status.textContent = '';
        await api(path + '/invitations', 'POST', {email:email.value, role:$('#invite-role').value});
        status.textContent = 'Invitation sent to ' + email.value + '.';
        form.reset();
        await refresh();
        return email;
      });
    };
    dialog.showModal();
    return form.hidden ? $('#close-sharing') : email;
  }

  $('#close-sharing').onclick = () => dialog.close();
  function reset() {
    dialog.close();
    roster.replaceChildren();
    inbox.replaceChildren();
    form.reset();
    status.textContent = '';
  }
  return {renderInbox, open, reset, update: data => drawRoster(data)};
}
