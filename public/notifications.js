const $ = selector => document.querySelector(selector);
const messages = {
  invitation:'invited you to',
  accepted:'accepted your invitation to',
  declined:'declined your invitation to',
  editor:'made you an editor on',
  viewer:'made you a viewer on',
  assigned:'assigned you to',
  comment:'commented on'
};

export function setupNotifications(api, run, openItem) {
  const dialog = $('#notifications');
  const bell = $('#bell');
  const badge = $('#unread');
  const feed = $('#feed');
  const markAll = $('#mark-all');
  let latest;
  let previous;

  function render({items, unread}) {
    const summary = unread + ' unread';
    bell.setAttribute('aria-label', 'Notifications, ' + summary);
    badge.hidden = !unread;
    badge.textContent = unread > 99 ? '99+' : String(unread);
    if (previous !== unread) $('#notification-status').textContent = summary + (unread === 1 ? ' notification' : ' notifications');
    previous = unread;
    $('#unread-summary').textContent = summary;
    markAll.hidden = !unread;
    latest = items[0]?.id;
    const focused = document.activeElement.dataset.notification;
    feed.replaceChildren();
    if (!items.length) {
      const empty = document.createElement('p');
      empty.textContent = 'No notifications yet.';
      feed.append(empty);
    }
    for (const item of items) {
      const button = document.createElement('button');
      button.className = item.isRead ? 'notice' : 'notice unread';
      button.dataset.notification = item.id;
      const message = document.createElement('span');
      const subject = item.card ? '“' + item.card + '” in ' + item.board : item.board;
      message.textContent = item.actor + ' ' + messages[item.kind] + ' ' + subject;
      const time = document.createElement('time');
      const date = new Date(item.createdAt);
      time.dateTime = date.toISOString();
      time.textContent = (item.isRead ? '' : 'Unread · ') +
        date.toLocaleString(undefined, {dateStyle:'medium', timeStyle:'short'});
      button.append(message, time);
      button.onclick = () => run(async () => {
        if (!item.isRead) render(await api('notifications/' + item.id, 'PATCH', {}));
        dialog.close();
        return openItem(item);
      });
      feed.append(button);
    }
    if (focused) feed.querySelector('[data-notification="' + focused + '"]')?.focus({preventScroll:true});
  }

  bell.onclick = () => run(async () => {
    render(await api('notifications'));
    dialog.showModal();
    feed.scrollTop = 0;
    return $('#close-notifications');
  });
  $('#close-notifications').onclick = () => dialog.close();
  markAll.onclick = () => run(async () => {
    render(await api('notifications', 'PATCH', {throughId:latest}));
    return $('#close-notifications');
  });

  function reset() {
    dialog.close();
    feed.replaceChildren();
    badge.hidden = true;
    badge.textContent = $('#notification-status').textContent = $('#unread-summary').textContent = '';
    bell.setAttribute('aria-label', 'Notifications');
    previous = latest = undefined;
  }
  return {render, reset};
}
