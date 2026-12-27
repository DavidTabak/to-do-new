// The destination is identified by the next card, or null for the end of a list.
export function enableDragging(board, move) {
  let drag;
  let frame;
  const marker = document.createElement('div');
  marker.className = 'drop-line';

  function commit(card, column, before) {
    if (!column || (column.contains(card) && before === card.nextElementSibling)) return;
    move(card, column, before);
  }

  board.addEventListener('keydown', event => {
    const card = event.target.closest('.card');
    if (!card || card.matches('.read-only') || !event.altKey || drag || !event.key.startsWith('Arrow')) return;
    event.preventDefault();
    const column = card.closest('.column');
    const neighbor = card.nextElementSibling;
    switch (event.key) {
      case 'ArrowUp':
        if (card.previousElementSibling) commit(card, column, card.previousElementSibling);
        break;
      case 'ArrowDown':
        if (neighbor) commit(card, column, neighbor.nextElementSibling);
        break;
      case 'ArrowLeft': commit(card, column.previousElementSibling, null); break;
      case 'ArrowRight': commit(card, column.nextElementSibling, null); break;
    }
  });

  board.addEventListener('pointerdown', event => {
    const card = event.target.closest('.card');
    if (!card || card.matches('.read-only') || card.disabled || drag || !event.isPrimary || event.button !== 0) return;
    if (event.pointerType === 'touch' && !event.target.closest('.grip')) return;
    drag = {card, id:event.pointerId, startX:event.clientX, startY:event.clientY};
    card.setPointerCapture(event.pointerId);
  });

  function targetAt(x, y) {
    const bounds = board.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom + 60) return;
    const column = Array.from(board.querySelectorAll('.column')).find(element => {
      const rect = element.getBoundingClientRect();
      return x >= rect.left && x <= rect.right;
    });
    if (!column) return;
    const cards = column.querySelector('.cards');
    const before = Array.from(cards.children).find(element => {
      const rect = element.getBoundingClientRect();
      return element !== drag.card && y < rect.top + rect.height / 2;
    }) ?? null;
    const rect = (before || cards).getBoundingClientRect();
    marker.style.left = rect.left + 'px';
    marker.style.width = rect.width + 'px';
    marker.style.top = (before ? rect.top - 6 : rect.bottom + 3) + 'px';
    return {column, before};
  }

  function paint() {
    const {x, y, ghost, offsetX, offsetY} = drag;
    const rect = board.getBoundingClientRect();
    if (x < rect.left + 30) board.scrollLeft -= 10;
    if (x > rect.right - 30) board.scrollLeft += 10;
    if (y < 40) window.scrollBy(0, -9);
    if (y > innerHeight - 40) window.scrollBy(0, 9);
    ghost.style.transform = 'translate(' + (x - offsetX) + 'px,' + (y - offsetY) + 'px) rotate(2deg)';
    marker.hidden = !targetAt(x, y);
    frame = requestAnimationFrame(paint);
  }

  board.addEventListener('pointermove', event => {
    if (event.pointerId !== drag?.id) return;
    const {card, startX, startY} = drag;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (drag.ghost || Math.hypot(drag.x - startX, drag.y - startY) < 6) return;
    const rect = card.getBoundingClientRect();
    drag.offsetX = startX - rect.left;
    drag.offsetY = startY - rect.top;
    const ghost = drag.ghost = card.cloneNode(true);
    ghost.classList.add('drag-preview');
    ghost.inert = true;
    ghost.style.width = rect.width + 'px';
    document.body.append(ghost, marker);
    card.classList.add('dragging');
    paint();
  });

  function finish(event) {
    if (!drag || (event.pointerId != null && event.pointerId !== drag.id)) return;
    const {card, ghost} = drag;
    const target = ghost && event.type === 'pointerup' && targetAt(event.clientX, event.clientY);
    drag = null;
    if (!ghost) return;
    cancelAnimationFrame(frame);
    marker.remove();
    ghost.remove();
    card.classList.remove('dragging');
    if (target) commit(card, target.column, target.before);
  }

  // A pointer release after dragging can also fire a click on the original button.
  board.addEventListener('click', event => {
    if (event.detail && event.target.closest('.card') && suppressClick) event.stopImmediatePropagation();
  }, true);
  let suppressClick = false;
  board.addEventListener('pointerdown', () => { suppressClick = false; });
  board.addEventListener('pointerup', event => {
    if (drag?.ghost) suppressClick = true;
    finish(event);
  });
  board.addEventListener('lostpointercapture', finish);
  board.addEventListener('pointercancel', finish);
  window.addEventListener('blur', finish);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && drag?.ghost) {
      suppressClick = true;
      finish(event);
    }
  });
  return () => Boolean(drag);
}
