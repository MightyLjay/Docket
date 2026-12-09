// @ts-check
/**
 * Moving cards by pointer, touch and keyboard.
 *
 * Pointer: drag after moving 5px. Touch: press and hold for 350ms, then drag,
 * so an ordinary swipe still scrolls. Keyboard: Space picks a card up, the
 * arrow keys move it, Space drops it and Escape puts it back. Every step is
 * announced to screen readers.
 *
 * While a card is moving, only the DOM changes. The move is committed once,
 * on drop, as a single card/move action.
 */

/** @typedef {import('./store.js').Board} Board */

const HOLD_MS = 350;
const DRAG_THRESHOLD = 5;
const TOUCH_SLOP = 10;
const EDGE = 56;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const GLIDE = { duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' };

/**
 * @param {{
 *   root: HTMLElement,
 *   view: ReturnType<typeof import('./view.js').createView>,
 *   getBoard: () => Board,
 *   canDrag?: () => boolean,
 *   announce: (message: string) => void,
 *   onMove: (cardId: string, columnId: string, index: number) => void,
 *   onDragEnd: () => void,
 * }} options
 */
export function createDrag({ root, view, getBoard, canDrag = () => true, announce, onMove, onDragEnd }) {
  /** @type {null | { cardId: string, li: HTMLLIElement, originColumn: string, originIndex: number }} */
  let lifted = null;
  /** @type {any} */
  let pointer = null;
  let suppressClick = false;

  /* ---------- Keyboard ---------- */

  /** @param {string} cardId */
  function lift(cardId) {
    const li = view.card(cardId);
    if (!li || lifted || pointer || !canDrag()) return;
    const columnId = view.columnOf(cardId);
    lifted = { cardId, li, originColumn: columnId, originIndex: indexIn(li) };
    li.classList.add('is-lifted');
    const where = position(li);
    announce(`Picked up ${title(cardId)}. ${where.column}, position ${where.index} of ${where.count}. Use the arrow keys to move it, Space to drop it, or Escape to cancel.`);
  }

  /**
   * Keys pressed on a lifted card. Returns true when handled.
   * @param {KeyboardEvent} event
   */
  function keydown(event) {
    if (!lifted) return false;
    const { li, cardId } = lifted;
    const key = event.key;
    if (key === 'ArrowUp' || key === 'ArrowDown') {
      const siblings = visibleSiblings(li);
      const at = siblings.indexOf(li);
      const next = key === 'ArrowUp' ? at - 1 : at + 1;
      if (next < 0 || next >= siblings.length) {
        announce(key === 'ArrowUp' ? 'Already at the top.' : 'Already at the bottom.');
      } else {
        const list = /** @type {HTMLElement} */ (li.parentElement);
        const reference = key === 'ArrowUp' ? siblings[next] : siblings[next].nextElementSibling;
        relocate(list, li, reference);
        speakPosition(li);
      }
    } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
      const columns = getBoard().columns;
      const from = columns.findIndex((c) => c.id === view.columnOf(cardId));
      const to = from + (key === 'ArrowLeft' ? -1 : 1);
      if (to < 0 || to >= columns.length) {
        announce(key === 'ArrowLeft' ? 'No column to the left.' : 'No column to the right.');
      } else {
        const at = Math.max(0, visibleSiblings(li).indexOf(li));
        const target = view.visibleCards(columns[to].id);
        const list = /** @type {HTMLElement} */ (view.column(columns[to].id)?.querySelector('.cards'));
        relocate(list, li, target[Math.min(at, target.length)] || null);
        li.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        speakPosition(li);
      }
    } else if (key === ' ' || key === 'Enter') {
      drop();
    } else if (key === 'Escape') {
      cancel();
    } else if (key === 'Tab') {
      cancel(false);
      return false;
    } else {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  function drop() {
    if (!lifted) return;
    const { li, cardId, originColumn, originIndex } = lifted;
    lifted = null;
    li.classList.remove('is-lifted');
    const columnId = view.columnOf(cardId);
    const index = indexIn(li);
    const where = position(li);
    if (columnId === originColumn && index === originIndex) {
      announce(`${title(cardId)} stays in ${where.column}, position ${where.index} of ${where.count}.`);
    } else {
      announce(`Dropped ${title(cardId)} in ${where.column}, position ${where.index} of ${where.count}.`);
      onMove(cardId, columnId, index);
    }
    view.focusCard(cardId);
    onDragEnd();
  }

  /** @param {boolean} [speak] */
  function cancel(speak = true) {
    if (!lifted) return;
    const { li, cardId } = lifted;
    lifted = null;
    li.classList.remove('is-lifted');
    view.render(getBoard());
    view.focusCard(cardId);
    if (speak) {
      const where = position(li);
      announce(`Move cancelled. ${title(cardId)} is back in ${where.column}, position ${where.index}.`);
    }
    onDragEnd();
  }

  /** @param {HTMLLIElement} li */
  function speakPosition(li) {
    const where = position(li);
    announce(`${where.column}, position ${where.index} of ${where.count}.`);
  }

  /* ---------- Pointer and touch ---------- */

  root.addEventListener('pointerdown', (event) => {
    const body = /** @type {HTMLElement} */ (event.target).closest('.card__body');
    if (!(body instanceof HTMLElement) || lifted || pointer || !canDrag()) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const li = /** @type {HTMLLIElement} */ (body.closest('.card'));
    const cardId = li.dataset.id || '';
    pointer = {
      id: event.pointerId,
      type: event.pointerType,
      cardId,
      li,
      body,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      dragging: false,
      timer: 0,
      ghost: null,
      offsetX: 0,
      offsetY: 0,
      frame: 0,
      originColumn: view.columnOf(cardId),
      originIndex: indexIn(li),
    };
    if (event.pointerType === 'touch') {
      pointer.timer = window.setTimeout(() => startDrag(), HOLD_MS);
    }
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  });

  /** @param {PointerEvent} event */
  function onPointerMove(event) {
    if (!pointer || event.pointerId !== pointer.id) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    const moved = Math.hypot(pointer.x - pointer.startX, pointer.y - pointer.startY);
    if (!pointer.dragging) {
      if (pointer.type === 'touch') {
        if (moved > TOUCH_SLOP) endPointer();
        return;
      }
      if (moved < DRAG_THRESHOLD) return;
      startDrag();
    }
    if (pointer && pointer.dragging) {
      event.preventDefault();
      track();
    }
  }

  /** @param {PointerEvent} event */
  function onPointerUp(event) {
    if (!pointer || event.pointerId !== pointer.id) return;
    if (pointer.dragging) finishDrag(true);
    else endPointer();
  }

  /** @param {PointerEvent} event */
  function onPointerCancel(event) {
    if (!pointer || event.pointerId !== pointer.id) return;
    if (pointer.dragging) finishDrag(false);
    else endPointer();
  }

  /**
   * Stops scrolling while a touch drag is under way. Browsers decide at touch
   * start whether a gesture can be cancelled, so this listener has to exist
   * before the press; it is kept to the board, where cards are.
   */
  root.addEventListener('touchmove', (event) => {
    if (pointer && pointer.dragging) event.preventDefault();
  }, { passive: false });

  /** A press-and-hold must not open the browser's context menu over a card. */
  root.addEventListener('contextmenu', (event) => {
    if (pointer && pointer.type === 'touch') event.preventDefault();
  });

  function startDrag() {
    if (!pointer || pointer.dragging) return;
    view.closeMenus();
    const { li } = pointer;
    const rect = li.getBoundingClientRect();
    const ghost = /** @type {HTMLElement} */ (li.cloneNode(true));
    for (const el of ghost.querySelectorAll('[id]')) el.removeAttribute('id');
    ghost.classList.add('card--ghost');
    ghost.setAttribute('aria-hidden', 'true');
    ghost.style.width = `${rect.width}px`;
    ghost.style.height = `${rect.height}px`;
    document.body.append(ghost);
    pointer.ghost = ghost;
    pointer.offsetX = pointer.startX - rect.left;
    pointer.offsetY = pointer.startY - rect.top;
    pointer.dragging = true;
    li.classList.add('is-placeholder');
    document.documentElement.classList.add('is-dragging');
    root.classList.add('is-dragging');
    if (pointer.type === 'touch') navigator.vibrate?.(8);
    try {
      pointer.body.setPointerCapture(pointer.id);
    } catch {
      // Capture is a nicety: window listeners still see the pointer.
    }
    positionGhost();
    loop();
  }

  function positionGhost() {
    if (!pointer?.ghost) return;
    pointer.ghost.style.transform = `translate3d(${pointer.x - pointer.offsetX}px, ${pointer.y - pointer.offsetY}px, 0)`;
  }

  /** Moves the placeholder to where the pointer is. */
  function track() {
    if (!pointer || !pointer.dragging) return;
    positionGhost();
    const columns = /** @type {HTMLElement[]} */ ([...root.querySelectorAll('.column')]);
    if (!columns.length) return;
    let target = columns[0];
    let best = Infinity;
    for (const column of columns) {
      const box = column.getBoundingClientRect();
      const distance = pointer.x < box.left ? box.left - pointer.x : pointer.x > box.right ? pointer.x - box.right : 0;
      if (distance < best) {
        best = distance;
        target = column;
      }
    }
    const list = /** @type {HTMLElement} */ (target.querySelector('.cards'));
    const others = /** @type {HTMLLIElement[]} */ ([...list.children]).filter((li) => li !== pointer.li && !li.hidden);
    const before = others.find((li) => {
      const box = li.getBoundingClientRect();
      return pointer.y < box.top + box.height / 2;
    }) || null;
    let reference = before || (others.length ? others[others.length - 1].nextElementSibling : list.firstElementChild);
    if (reference === pointer.li) reference = pointer.li.nextElementSibling;
    if (pointer.li.parentElement !== list || pointer.li.nextElementSibling !== reference) {
      const source = /** @type {HTMLElement} */ (pointer.li.parentElement);
      const affected = [...source.children, ...(source === list ? [] : list.children)];
      const first = new Map(affected.map((el) => [el, el.getBoundingClientRect()]));
      relocate(list, pointer.li, reference);
      if (!reducedMotion.matches) {
        for (const [el, was] of first) {
          if (el === pointer.li || /** @type {HTMLElement} */ (el).hidden) continue;
          const now = el.getBoundingClientRect();
          const dy = was.top - now.top;
          const dx = was.left - now.left;
          if (Math.abs(dy) > 1 || Math.abs(dx) > 1) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], GLIDE);
        }
      }
    }
  }

  /** Scrolls the board and the column under the pointer near their edges. */
  function loop() {
    if (!pointer || !pointer.dragging) return;
    const box = root.getBoundingClientRect();
    let scrolled = false;
    const speed = (/** @type {number} */ gap) => Math.ceil((EDGE - gap) / 4);
    if (pointer.x < box.left + EDGE && root.scrollLeft > 0) {
      root.scrollLeft -= speed(pointer.x - box.left);
      scrolled = true;
    } else if (pointer.x > box.right - EDGE && root.scrollLeft + root.clientWidth < root.scrollWidth) {
      root.scrollLeft += speed(box.right - pointer.x);
      scrolled = true;
    }
    const list = /** @type {HTMLElement | null} */ (pointer.li.parentElement);
    if (list) {
      const area = list.getBoundingClientRect();
      if (pointer.y < area.top + EDGE && pointer.y > area.top - EDGE && list.scrollTop > 0) {
        list.scrollTop -= speed(Math.max(0, pointer.y - area.top));
        scrolled = true;
      } else if (pointer.y > area.bottom - EDGE && pointer.y < area.bottom + EDGE && list.scrollTop + list.clientHeight < list.scrollHeight) {
        list.scrollTop += speed(Math.max(0, area.bottom - pointer.y));
        scrolled = true;
      }
    }
    if (scrolled) track();
    pointer.frame = requestAnimationFrame(loop);
  }

  /** @param {boolean} commit */
  function finishDrag(commit) {
    if (!pointer) return;
    const { li, ghost, cardId, originColumn, originIndex } = pointer;
    cancelAnimationFrame(pointer.frame);
    const columnId = view.columnOf(cardId);
    const index = indexIn(li);
    const settle = () => {
      ghost?.remove();
      li.classList.remove('is-placeholder');
    };
    if (ghost && !reducedMotion.matches) {
      const target = commit ? li.getBoundingClientRect() : null;
      if (target) {
        ghost.animate([{ transform: ghost.style.transform }, { transform: `translate3d(${target.left}px, ${target.top}px, 0)` }], GLIDE).finished.then(settle, settle);
      } else {
        settle();
      }
    } else {
      settle();
    }
    suppressClick = true;
    setTimeout(() => { suppressClick = false; }, 0);
    endPointer();
    if (commit && (columnId !== originColumn || index !== originIndex)) {
      onMove(cardId, columnId, index);
      const where = position(li);
      announce(`Moved ${title(cardId)} to ${where.column}, position ${where.index} of ${where.count}.`);
    } else if (!commit) {
      view.render(getBoard());
    }
    onDragEnd();
  }

  function endPointer() {
    if (!pointer) return;
    clearTimeout(pointer.timer);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
    document.documentElement.classList.remove('is-dragging');
    root.classList.remove('is-dragging');
    pointer = null;
  }

  // The click that ends a drag must not open the card.
  root.addEventListener('click', (event) => {
    if (suppressClick) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressClick = false;
    }
  }, true);

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && pointer && pointer.dragging) {
      event.preventDefault();
      finishDrag(false);
    }
  });

  /* ---------- Helpers ---------- */

  /** @param {string} cardId */
  function title(cardId) {
    return getBoard().cards[cardId]?.title || 'Card';
  }

  /** @param {HTMLLIElement} li */
  function position(li) {
    const columnId = /** @type {HTMLElement} */ (li.closest('.column'))?.dataset.id || '';
    const column = getBoard().columns.find((c) => c.id === columnId);
    const siblings = visibleSiblings(li);
    return { column: column ? column.title : '', index: siblings.indexOf(li) + 1, count: siblings.length };
  }

  return {
    lift,
    keydown,
    cancel: () => {
      cancel(false);
      if (pointer?.dragging) finishDrag(false);
    },
    /** Whether a card is being moved right now. */
    active: () => Boolean(lifted || (pointer && pointer.dragging)),
    liftedId: () => lifted?.cardId || null,
  };
}

/** @param {HTMLLIElement} li */
function visibleSiblings(li) {
  const list = li.parentElement;
  return list ? /** @type {HTMLLIElement[]} */ ([...list.children]).filter((el) => !el.hidden || el === li) : [li];
}

/** Position among all cards in the list, hidden ones included. @param {HTMLLIElement} li */
function indexIn(li) {
  const list = li.parentElement;
  return list ? [...list.children].indexOf(li) : 0;
}

/**
 * Moves a node and keeps its focus.
 * @param {HTMLElement} list
 * @param {HTMLElement} node
 * @param {Element | null} reference
 */
function relocate(list, node, reference) {
  const focused = node.contains(document.activeElement) ? /** @type {HTMLElement} */ (document.activeElement) : null;
  const moveBefore = /** @type {any} */ (list).moveBefore;
  if (typeof moveBefore === 'function') {
    try {
      moveBefore.call(list, node, reference);
    } catch {
      list.insertBefore(node, reference);
    }
  } else {
    list.insertBefore(node, reference);
  }
  if (focused && document.activeElement !== focused) focused.focus({ preventScroll: true });
}
