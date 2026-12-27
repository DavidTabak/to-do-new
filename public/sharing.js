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

  function renderInbox(invitations) {
    inbox.replaceChildren();
    for (const invite of invitations) {
      const row = element('div', '', 'invitation');
      const info = element('div', '');
      info.append(element('strong', invite.name), element('p', 'Invited by ' + invite.email));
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
      const {members, pending} = await api(path + '/members');
      roster.replaceChildren();
      for (const person of [...members, ...pending]) {
        const row = element('div', '', 'member');
        row.append(element('span', person.email), element('span', person.role || 'Pending', 'member-role'));
        roster.append(row);
      }
    }
    await refresh();
    form.hidden = board.role !== 'owner';
    status.textContent = '';
    form.reset();
    form.onsubmit = event => {
      event.preventDefault();
      run(async () => {
        status.textContent = '';
        await api(path + '/invitations', 'POST', {email:email.value});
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
  return {renderInbox, open, reset};
}
