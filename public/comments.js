export function showCommentCount(button, count) {
  button.querySelector('.comment-count')?.remove();
  if (!count) return;
  const label = document.createElement('span');
  label.className = 'comment-count';
  label.textContent = count + (count === 1 ? ' comment' : ' comments');
  button.append(label);
}

export function renderComments(comments) {
  const thread = document.querySelector('#thread');
  thread.replaceChildren();
  if (!comments.length) thread.textContent = 'No comments yet.';
  for (const comment of comments) {
    const row = document.createElement('div');
    const author = document.createElement('strong');
    author.textContent = comment.author;
    const time = document.createElement('time');
    const date = new Date(comment.createdAt);
    time.dateTime = date.toISOString();
    time.textContent = date.toLocaleString(undefined, {dateStyle:'medium', timeStyle:'short'});
    const text = document.createElement('p');
    text.textContent = comment.text;
    row.append(author, time, text);
    thread.append(row);
  }
  thread.scrollTop = thread.scrollHeight;
}
