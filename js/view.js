// @ts-check
/**
 * Draws the board. Columns and cards are keyed by id, so an update moves,
 * adds or removes only what changed. Elements keep their focus, and cards
 * glide to their new place (FLIP) when a change arrives from another tab or
 * from undo.
 */
import { matches, plural, LIMITS } from './store.js';
import { setFlap, flapCount } from './flap.js';

/** @typedef {import('./store.js').Board} Board */
/** @typedef {import('./store.js').Card} Card */
/** @typedef {import('./store.js').Column} Column */

/**
 * @typedef {{
 *   onSaveCard: (cardId: string, values: { title: string, notes: string }) => void,
 *   onMoveCardTo: (cardId: string, columnId: string) => void,
 *   onDeleteCard: (cardId: string) => void,
 *   onAddCard: (columnId: string, title: string) => boolean,
 *   onColumnCommand: (columnId: string, command: string) => void,
 *   onRenameColumn: (columnId: string, title: string) => void,
 *   onAddColumn: () => void,
 *   canSuggest?: () => boolean,
 *   suggestEngine?: () => 'device' | 'claude' | null,
 *   onSuggestSteps?: (cardId: string, values: { title: string, notes: string }) => Promise<string[]>,
 * }} Handlers
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const GLIDE = { duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' };
const dateFormat = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });

/**
 * @param {{ root: HTMLElement, switcher: HTMLElement, handlers: Handlers }} options
 */
export function createView({ root, switcher, handlers }) {
  /** @type {Map<string, HTMLElement>} */
  const columnEls = new Map();
  /** @type {Map<string, HTMLLIElement>} */
  const cardEls = new Map();
  /** @type {Map<string, string>} */
  const drafts = new Map();
  /** Cards each column shows: all of them, or the matches during a search. @type {Map<string, number>} */
  const visibleCounts = new Map();
  /** Each card's column and text at the last render, to see what another tab changed. @type {Map<string, string>} */
  const cardSigns = new Map();
  /** @type {Board | null} */
  let current = null;
  let query = '';
  /** @type {string | null} */
  let editingId = null;
  let firstRender = true;

  const addBlock = h('div', { class: 'board__add' },
    h('button', { type: 'button', class: 'add-column' }, icon('plus'), 'Add a column'),
  );
  root.append(addBlock);
  addBlock.firstElementChild?.addEventListener('click', () => handlers.onAddColumn());

  /* ---------- Render ---------- */

  /**
   * @param {Board} board
   * @param {{ query?: string, animate?: boolean, remote?: boolean }} [options]
   */
  function render(board, options = {}) {
    current = board;
    query = options.query ?? query;
    const before = options.animate && !reducedMotion.matches ? measure() : null;
    const active = /** @type {HTMLElement | null} */ (document.activeElement);

    /** @type {Element | null} */
    let previous = null;
    board.columns.forEach((column, index) => {
      let el = columnEls.get(column.id);
      if (!el) {
        el = buildColumn(column.id);
        columnEls.set(column.id, el);
      }
      place(root, el, previous ? previous.nextElementSibling : root.firstElementChild);
      updateColumn(el, column, index, board);
      previous = el;
    });
    for (const [id, el] of columnEls) {
      if (!board.columns.some((c) => c.id === id)) {
        el.remove();
        columnEls.delete(id);
        drafts.delete(id);
        visibleCounts.delete(id);
      }
    }
    for (const [id, el] of cardEls) {
      if (!board.cards[id]) {
        el.remove();
        cardEls.delete(id);
        if (editingId === id) editingId = null;
      }
    }
    addBlock.hidden = board.columns.length >= LIMITS.columns;
    if (active && active.isConnected && document.activeElement !== active) active.focus({ preventScroll: true });
    if (before) glide(before);
    markArrivals(board, Boolean(options.remote));
    updateSwitcher(board);
    firstRender = false;
  }

  /**
   * Cards that another tab added, moved or edited land with the journal's
   * remote tint for a moment, so the board shows where the change happened.
   * @param {Board} board @param {boolean} remote
   */
  function markArrivals(board, remote) {
    for (const column of board.columns) {
      for (const cardId of column.cardIds) {
        const card = board.cards[cardId];
        if (!card) continue;
        const sign = `${column.id}\u0000${card.title}\u0000${card.notes}`;
        const was = cardSigns.get(cardId);
        cardSigns.set(cardId, sign);
        if (!remote || was === sign) continue;
        const li = cardEls.get(cardId);
        if (!li || li.hidden) continue;
        li.classList.remove('card--arrived');
        void li.offsetWidth; // restart the wash if it is already running
        li.classList.add('card--arrived');
        li.addEventListener('animationend', () => li.classList.remove('card--arrived'), { once: true });
      }
    }
    for (const id of cardSigns.keys()) if (!board.cards[id]) cardSigns.delete(id);
  }

  /** @param {string} id */
  function buildColumn(id) {
    const titleId = `h-${id}`;
    const menuId = `m-${id}`;
    const name = h('span', { class: 'column__name' });
    const countText = h('span', { class: 'sr-only column__count-text' });
    const flap = h('span', { class: 'flap flap--count', 'aria-hidden': 'true' });
    const menuButton = h('button', { type: 'button', class: 'tool tool--small column__menu-button', 'aria-expanded': 'false', 'aria-controls': menuId },
      icon('more'), h('span', { class: 'sr-only column__menu-label' }));
    const menu = h('div', { class: 'menu', id: menuId, hidden: true },
      menuItem('rename', 'pencil', 'Rename'),
      menuItem('left', 'arrow-left', 'Move left'),
      menuItem('right', 'arrow-right', 'Move right'),
      menuItem('add-after', 'plus', 'Add a column after'),
      menuItem('delete', 'trash', 'Delete column', 'menu__item--danger'),
    );
    const list = h('ol', { class: 'cards', 'aria-labelledby': titleId });
    const empty = h('p', { class: 'column__empty' });
    const addCard = h('button', { type: 'button', class: 'add-card' }, icon('plus'), 'Add a card');
    const section = h('section', { class: 'column', 'aria-labelledby': titleId, dataset: { id } },
      h('header', { class: 'column__head' },
        h('h2', { class: 'column__title', id: titleId }, name, countText),
        flap,
        menuButton,
        menu,
      ),
      list,
      empty,
      h('div', { class: 'column__foot' }, addCard),
    );

    menuButton.addEventListener('click', () => toggleMenu(id, Boolean(menu.hidden)));
    section.querySelector('.column__title')?.addEventListener('dblclick', () => startColumnRename(id));
    menu.addEventListener('click', (event) => {
      const item = /** @type {HTMLElement} */ (event.target).closest('[data-command]');
      if (!(item instanceof HTMLButtonElement) || item.disabled) return;
      const command = item.dataset.command || '';
      toggleMenu(id, false, command !== 'rename');
      if (command === 'rename') startColumnRename(id);
      else handlers.onColumnCommand(id, command);
    });
    menu.addEventListener('keydown', (event) => menuKeys(event, id));
    addCard.addEventListener('click', () => openComposer(id));
    return section;
  }

  /**
   * @param {HTMLElement} el
   * @param {Column} column
   * @param {number} index
   * @param {Board} board
   */
  function updateColumn(el, column, index, board) {
    const id = column.id;
    setText(el.querySelector('.column__name'), column.title);
    setText(el.querySelector('.column__menu-label'), `Actions for ${column.title}`);
    const list = /** @type {HTMLElement} */ (el.querySelector('.cards'));

    let visible = 0;
    /** @type {Element | null} */
    let previous = null;
    for (const cardId of column.cardIds) {
      const card = board.cards[cardId];
      if (!card) continue;
      let li = cardEls.get(cardId);
      if (!li) {
        li = buildCard(cardId);
        cardEls.set(cardId, li);
      }
      place(list, li, previous ? previous.nextElementSibling : list.firstElementChild);
      previous = li;
      if (editingId === cardId) {
        updateEditorColumns(li, board, id);
      } else {
        updateCard(li, card);
      }
      const shown = matches(card, query) || editingId === cardId;
      li.hidden = !shown;
      if (shown) visible++;
    }

    const count = column.cardIds.length;
    // During a search the board counts what it shows, like a departures board
    // that only lists the trains you asked about.
    const shownCount = query.trim() ? visible : count;
    visibleCounts.set(id, shownCount);
    const flap = /** @type {HTMLElement} */ (el.querySelector('.flap--count'));
    const text = flapCount(shownCount);
    if (firstRender && flap.dataset.value === undefined) {
      // On first load the counts roll in from blank tiles, one column after
      // another, like a departures board taking its values. Under reduced
      // motion setFlap shows the value at once.
      flap.dataset.value = text;
      setFlap(flap, text.replace(/./g, ' '));
      window.setTimeout(() => {
        setFlap(flap, flap.dataset.value || text, { animate: true, fromBlank: true, stagger: 70, minSteps: 4 });
      }, 260 + index * 140);
    } else if (flap.dataset.value !== text) {
      setFlap(flap, text, { animate: !firstRender && flap.dataset.value !== undefined });
      flap.dataset.value = text;
    }
    setText(el.querySelector('.column__count-text'), query
      ? `, ${visible} of ${plural(count, 'card')} match`
      : `, ${plural(count, 'card')}`);

    // CSS shows this only while the list has no visible card, so it stays right mid-drag too.
    const empty = /** @type {HTMLElement} */ (el.querySelector('.column__empty'));
    empty.hidden = false;
    setText(empty, query && count ? 'No matching cards' : 'No cards yet');

    for (const item of el.querySelectorAll('[data-command]')) {
      const button = /** @type {HTMLButtonElement} */ (item);
      const command = button.dataset.command;
      button.disabled = (command === 'left' && index === 0)
        || (command === 'right' && index === board.columns.length - 1)
        || (command === 'delete' && board.columns.length <= 1)
        || (command === 'add-after' && board.columns.length >= LIMITS.columns);
    }
  }

  /** @param {string} id */
  function buildCard(id) {
    // The button is named by its own text, which is the title: the notes preview is hidden from it.
    const body = h('button', { type: 'button', class: 'card__body' },
      h('span', { class: 'card__title' }),
      // A visual preview only: screen readers hear "Has notes" from the description.
      h('span', { class: 'card__notes', 'aria-hidden': 'true' }),
      h('span', { class: 'card__progress' }),
    );
    return /** @type {HTMLLIElement} */ (h('li', { class: 'card', dataset: { id } }, body));
  }

  /** @param {HTMLLIElement} li @param {Card} card */
  function updateCard(li, card) {
    setText(li.querySelector('.card__title'), card.title);
    const notes = /** @type {HTMLElement} */ (li.querySelector('.card__notes'));
    const excerpt = card.notes.replace(/\s+/g, ' ').slice(0, 160);
    setText(notes, excerpt);
    notes.hidden = !excerpt;
    // A checklist in the notes ("- [ ]" and "- [x]" lines) shows as done of total.
    const boxes = card.notes.match(/^\s*[-*] \[[ xX]\]/gm) || [];
    const ticked = boxes.filter((b) => /\[[xX]\]/.test(b)).length;
    const progress = /** @type {HTMLElement} */ (li.querySelector('.card__progress'));
    setText(progress, boxes.length ? `${ticked} of ${boxes.length} steps done` : '');
    progress.hidden = !boxes.length;
    const body = /** @type {HTMLElement} */ (li.querySelector('.card__body'));
    const describedBy = card.notes ? 'card-help-notes' : 'card-help';
    if (body.getAttribute('aria-describedby') !== describedBy) body.setAttribute('aria-describedby', describedBy);
  }

  /* ---------- Editing a card in place ---------- */

  /** @param {string} cardId */
  function openEditor(cardId) {
    const li = cardEls.get(cardId);
    const card = current?.cards[cardId];
    if (!li || !card || !current) return;
    if (editingId === cardId) {
      /** @type {HTMLElement | null} */ (li.querySelector('.editor__title'))?.focus();
      return;
    }
    if (editingId) closeEditor({ focus: false });
    editingId = cardId;
    li.hidden = false;
    li.classList.add('card--editing');
    const body = /** @type {HTMLElement} */ (li.querySelector('.card__body'));
    body.hidden = true;

    const title = /** @type {HTMLTextAreaElement} */ (h('textarea', { class: 'editor__title', id: 'e-title', name: 'title', rows: '1', maxlength: String(LIMITS.cardTitle), 'aria-describedby': 'e-title-error' }));
    const notes = /** @type {HTMLTextAreaElement} */ (h('textarea', { class: 'editor__notes', id: 'e-notes', name: 'notes', rows: '3', maxlength: String(LIMITS.notes), placeholder: 'Add details' }));
    const select = /** @type {HTMLSelectElement} */ (h('select', { class: 'select', id: 'e-column', name: 'column' }));
    const error = h('p', { class: 'editor__error', id: 'e-title-error', hidden: true }, 'A card needs a title.');
    const titleCount = lengthHint(title);
    const viaClaude = handlers.suggestEngine?.() === 'claude';
    const meta = h('p', { class: 'editor__meta' });
    const form = /** @type {HTMLFormElement} */ (h('form', { class: 'editor', novalidate: true },
      h('label', { class: 'sr-only', for: 'e-title' }, 'Card title'),
      title,
      titleCount,
      error,
      h('label', { class: 'editor__label', for: 'e-notes' }, 'Notes'),
      notes,
      handlers.canSuggest?.() ? h('div', { class: 'editor__assist' },
        // Claude runs on Anthropic's servers, so the button says so before the card leaves.
        h('button', { type: 'button', class: 'button button--quiet', dataset: { editor: 'suggest' } }, icon('sparkle'), viaClaude ? 'Suggest steps with Claude' : 'Suggest steps'),
        viaClaude ? h('span', { class: 'editor__assist-note' }, 'Sends this card to Anthropic.') : null,
        h('span', { class: 'editor__assist-status', role: 'status' }),
      ) : null,
      h('div', { class: 'editor__field' },
        h('label', { class: 'editor__label', for: 'e-column' }, 'Column'),
        select,
      ),
      meta,
      h('div', { class: 'editor__actions' },
        h('button', { type: 'button', class: 'button button--danger', dataset: { editor: 'delete' } }, icon('trash'), 'Delete'),
        h('button', { type: 'submit', class: 'button button--primary' }, 'Done'),
      ),
    ));
    title.value = card.title;
    notes.value = card.notes;
    setText(meta, describeDates(card));
    updateEditorColumns(li, current, columnOf(cardId), select);
    li.append(form);
    autosize(title);
    autosize(notes);

    form.addEventListener('input', (event) => {
      autosize(/** @type {HTMLTextAreaElement} */ (event.target));
      if (event.target === title && title.value.trim()) showError(false);
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!title.value.trim()) {
        showError(true);
        title.focus();
        return;
      }
      closeEditor();
    });
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeEditor();
      } else if (event.key === 'Enter' && event.target === title && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    select.addEventListener('change', () => {
      handlers.onMoveCardTo(cardId, select.value);
      select.focus({ preventScroll: true });
    });
    const suggest = /** @type {HTMLButtonElement | null} */ (form.querySelector('[data-editor="suggest"]'));
    suggest?.addEventListener('click', async () => {
      const statusEl = /** @type {HTMLElement} */ (form.querySelector('.editor__assist-status'));
      suggest.disabled = true;
      statusEl.textContent = 'Thinking…';
      try {
        const steps = await (handlers.onSuggestSteps?.(cardId, { title: title.value, notes: notes.value }) ?? Promise.resolve([]));
        if (!form.isConnected) return;
        if (steps.length) {
          const list = steps.map((step) => `- [ ] ${step}`).join('\n');
          notes.value = notes.value.trim() ? `${notes.value.trimEnd()}\n\n${list}` : list;
          autosize(notes);
          statusEl.textContent = `Added ${plural(steps.length, 'step')} to the notes. Edit them, then press Done.`;
          notes.focus();
        } else {
          statusEl.textContent = 'No steps to suggest.';
        }
      } catch (error) {
        statusEl.textContent = error instanceof Error ? error.message : String(error);
      } finally {
        suggest.disabled = false;
      }
    });
    form.querySelector('[data-editor="delete"]')?.addEventListener('click', () => {
      editingId = null;
      handlers.onDeleteCard(cardId);
    });
    form.addEventListener('focusout', () => {
      setTimeout(() => {
        if (editingId === cardId && !form.contains(document.activeElement)) closeEditor({ focus: false });
      }, 0);
    });

    title.focus();
    title.setSelectionRange(title.value.length, title.value.length);
    li.scrollIntoView({ block: 'nearest' });

    /** @param {boolean} on */
    function showError(on) {
      error.hidden = !on;
      title.setAttribute('aria-invalid', String(on));
    }
  }

  /**
   * Saves what the editor holds and turns the card back into a card. A blank
   * title is not saved; the old one stays.
   * @param {{ focus?: boolean }} [options]
   */
  function closeEditor({ focus = true } = {}) {
    const cardId = editingId;
    if (!cardId) return;
    const li = cardEls.get(cardId);
    const form = li?.querySelector('form.editor');
    editingId = null;
    if (!li || !(form instanceof HTMLFormElement)) return;
    const title = /** @type {HTMLTextAreaElement} */ (form.elements.namedItem('title')).value;
    const notes = /** @type {HTMLTextAreaElement} */ (form.elements.namedItem('notes')).value;
    form.remove();
    li.classList.remove('card--editing');
    const body = /** @type {HTMLElement} */ (li.querySelector('.card__body'));
    body.hidden = false;
    handlers.onSaveCard(cardId, { title, notes });
    const card = current?.cards[cardId];
    if (card) {
      updateCard(li, card);
      li.hidden = !matches(card, query);
    }
    if (focus && !li.hidden) body.focus();
  }

  /**
   * @param {HTMLLIElement} li
   * @param {Board} board
   * @param {string} columnId
   * @param {HTMLSelectElement} [select]
   */
  function updateEditorColumns(li, board, columnId, select) {
    const el = select || /** @type {HTMLSelectElement | null} */ (li.querySelector('select[name="column"]'));
    if (!el) return;
    const signature = board.columns.map((c) => `${c.id}:${c.title}`).join('|');
    if (el.dataset.signature !== signature) {
      el.replaceChildren(...board.columns.map((c) => h('option', { value: c.id }, c.title)));
      el.dataset.signature = signature;
    }
    el.value = columnId;
  }

  /* ---------- Adding cards ---------- */

  /** @param {string} columnId */
  function openComposer(columnId) {
    const column = columnEls.get(columnId);
    if (!column) return;
    const foot = /** @type {HTMLElement} */ (column.querySelector('.column__foot'));
    const button = /** @type {HTMLButtonElement} */ (foot.querySelector('.add-card'));
    let form = /** @type {HTMLFormElement | null} */ (foot.querySelector('form.composer'));
    if (!form) form = buildComposer(columnId, foot, button);
    const input = /** @type {HTMLTextAreaElement} */ (form.elements.namedItem('title'));
    form.hidden = false;
    button.hidden = true;
    input.value = drafts.get(columnId) || '';
    autosize(input);
    input.focus();
    form.scrollIntoView({ block: 'nearest' });
  }

  /**
   * @param {string} columnId
   * @param {HTMLElement} foot
   * @param {HTMLButtonElement} button
   */
  function buildComposer(columnId, foot, button) {
    const inputId = `c-${columnId}`;
    const input = /** @type {HTMLTextAreaElement} */ (h('textarea', { class: 'composer__input', id: inputId, name: 'title', rows: '2', maxlength: String(LIMITS.cardTitle), placeholder: 'What needs doing?' }));
    const form = /** @type {HTMLFormElement} */ (h('form', { class: 'composer', hidden: true },
      h('label', { class: 'sr-only', for: inputId }, 'New card title'),
      input,
      lengthHint(input),
      h('div', { class: 'composer__actions' },
        h('button', { type: 'submit', class: 'button button--primary' }, 'Add card'),
        h('button', { type: 'button', class: 'button button--quiet', dataset: { composer: 'cancel' } }, 'Cancel'),
      ),
    ));
    foot.prepend(form);

    const close = (/** @type {boolean} */ focusButton) => {
      form.hidden = true;
      button.hidden = false;
      if (focusButton) button.focus();
    };
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!input.value.trim()) {
        input.focus();
        return;
      }
      if (handlers.onAddCard(columnId, input.value)) {
        input.value = '';
        drafts.delete(columnId);
        autosize(input);
        input.dispatchEvent(new Event('change'));
        const list = columnEls.get(columnId)?.querySelector('.cards');
        if (list) list.scrollTop = list.scrollHeight;
        input.focus();
      }
    });
    form.addEventListener('input', () => {
      drafts.set(columnId, input.value);
      autosize(input);
    });
    form.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close(true);
      } else if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit();
      }
    });
    form.querySelector('[data-composer="cancel"]')?.addEventListener('click', () => close(true));
    form.addEventListener('focusout', () => {
      setTimeout(() => {
        if (!form.hidden && !form.contains(document.activeElement)) close(false);
      }, 0);
    });
    return form;
  }

  /* ---------- Column menus and renaming ---------- */

  /**
   * @param {string} columnId
   * @param {boolean} open
   * @param {boolean} [focusButton]
   */
  function toggleMenu(columnId, open, focusButton = true) {
    const column = columnEls.get(columnId);
    if (!column) return;
    const menu = /** @type {HTMLElement} */ (column.querySelector('.menu'));
    const button = /** @type {HTMLElement} */ (column.querySelector('.column__menu-button'));
    if (open) closeMenus();
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      /** @type {HTMLButtonElement | null} */ (menu.querySelector('button:not(:disabled)'))?.focus();
    } else if (focusButton) {
      button.focus();
    }
  }

  function closeMenus() {
    for (const [id, column] of columnEls) {
      const menu = column.querySelector('.menu');
      if (menu && !(/** @type {HTMLElement} */ (menu).hidden)) toggleMenu(id, false, false);
    }
  }

  /** @param {KeyboardEvent} event @param {string} columnId */
  function menuKeys(event, columnId) {
    const menu = /** @type {HTMLElement} */ (event.currentTarget);
    const items = /** @type {HTMLButtonElement[]} */ ([...menu.querySelectorAll('button:not(:disabled)')]);
    const index = items.indexOf(/** @type {HTMLButtonElement} */ (document.activeElement));
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      toggleMenu(columnId, false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      items[(index + step + items.length) % items.length]?.focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      items[event.key === 'Home' ? 0 : items.length - 1]?.focus();
    } else if (event.key === 'Tab') {
      toggleMenu(columnId, false, false);
    }
  }

  /** @param {string} columnId */
  function startColumnRename(columnId) {
    const column = columnEls.get(columnId);
    const name = /** @type {HTMLElement | null} */ (column?.querySelector('.column__name'));
    const button = /** @type {HTMLElement | null} */ (column?.querySelector('.column__menu-button'));
    if (!column || !name || !button) return;
    renameInPlace(name, {
      value: name.textContent || '',
      maxLength: LIMITS.columnTitle,
      label: 'Column name',
      returnFocus: button,
      onCommit: (value) => handlers.onRenameColumn(columnId, value),
    });
  }

  /* ---------- Phone column switcher ---------- */

  /** @param {Board} board */
  function updateSwitcher(board) {
    const shown = (/** @type {Column} */ column) => visibleCounts.get(column.id) ?? column.cardIds.length;
    const signature = board.columns.map((c) => `${c.id}:${c.title}:${shown(c)}`).join('|');
    if (switcher.dataset.signature === signature) return;
    switcher.dataset.signature = signature;
    const activeId = switcher.querySelector('[aria-current="true"]')?.getAttribute('data-column') || board.columns[0]?.id;
    switcher.replaceChildren(...board.columns.map((column) => {
      const button = h('button', { type: 'button', class: 'switcher__item', dataset: { column: column.id }, 'aria-current': String(column.id === activeId) },
        h('span', { class: 'switcher__name' }, column.title),
        h('span', { class: 'switcher__count' }, flapCount(shown(column))),
      );
      button.addEventListener('click', () => {
        columnEls.get(column.id)?.scrollIntoView({ inline: 'start', block: 'nearest', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
      });
      return button;
    }));
    // A new column may have scrolled the board; the tabs follow what is on screen.
    if (switcher.offsetParent) requestAnimationFrame(() => markCurrent({ reveal: true }));
  }

  /** Marks the switcher tab of the column nearest the board's left edge. */
  function markCurrent({ reveal = false } = {}) {
    const box = root.getBoundingClientRect();
      let best = '';
      let bestDistance = Infinity;
      for (const [id, el] of columnEls) {
        const rect = el.getBoundingClientRect();
        const distance = Math.abs(rect.left - box.left - 16);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = id;
        }
      }
    for (const item of switcher.children) item.setAttribute('aria-current', String(item.getAttribute('data-column') === best));
    if (reveal) switcher.querySelector('[aria-current="true"]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  let ticking = false;
  root.addEventListener('scroll', () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      markCurrent({ reveal: true });
    });
  }, { passive: true });

  /* ---------- Motion ---------- */

  function measure() {
    if (cardEls.size > 300) return null;
    /** @type {Map<Element, DOMRect>} */
    const rects = new Map();
    for (const el of columnEls.values()) rects.set(el, el.getBoundingClientRect());
    for (const el of cardEls.values()) if (el.isConnected && !el.hidden) rects.set(el, el.getBoundingClientRect());
    return rects;
  }

  /** @param {Map<Element, DOMRect>} before */
  function glide(before) {
    /** @type {Map<Element, { x: number, y: number }>} */
    const columnShift = new Map();
    for (const el of columnEls.values()) {
      const was = before.get(el);
      if (!was) continue;
      const now = el.getBoundingClientRect();
      const shift = { x: was.left - now.left, y: was.top - now.top };
      columnShift.set(el, shift);
      if (Math.abs(shift.x) > 1 || Math.abs(shift.y) > 1) {
        el.animate([{ transform: `translate(${shift.x}px, ${shift.y}px)` }, { transform: 'none' }], GLIDE);
      }
    }
    for (const el of cardEls.values()) {
      const was = before.get(el);
      if (!was || !el.isConnected || el.hidden || el.classList.contains('is-placeholder') || el.classList.contains('card--editing')) continue;
      const now = el.getBoundingClientRect();
      const parent = columnShift.get(/** @type {Element} */ (el.closest('.column'))) || { x: 0, y: 0 };
      const x = was.left - now.left - parent.x;
      const y = was.top - now.top - parent.y;
      if (Math.abs(x) > 1 || Math.abs(y) > 1) {
        el.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], GLIDE);
      }
    }
  }

  /* ---------- Lookups ---------- */

  /** @param {string} cardId */
  function columnOf(cardId) {
    return /** @type {HTMLElement | null} */ (cardEls.get(cardId)?.closest('.column'))?.dataset.id || '';
  }

  return {
    render,
    openEditor,
    closeEditor,
    openComposer,
    closeMenus,
    startColumnRename,
    editing: () => editingId,
    /** @param {string} id */
    card: (id) => cardEls.get(id) || null,
    /** @param {string} id */
    column: (id) => columnEls.get(id) || null,
    columnOf,
    /**
     * Cards a person can see in a column, in order.
     * @param {string} columnId
     */
    visibleCards(columnId) {
      const list = columnEls.get(columnId)?.querySelector('.cards');
      return list ? /** @type {HTMLLIElement[]} */ ([...list.children]).filter((li) => !li.hidden) : [];
    },
    /** @param {string} cardId */
    focusCard(cardId) {
      const body = /** @type {HTMLElement | null} */ (cardEls.get(cardId)?.querySelector('.card__body'));
      if (body && !body.hidden) {
        body.focus();
        return true;
      }
      return false;
    },
    /**
     * Focuses the first card in a column, or its Add a card button.
     * @param {string} columnId
     */
    focusColumn(columnId) {
      const first = this.visibleCards(columnId)[0];
      if (first) {
        /** @type {HTMLElement | null} */ (first.querySelector('.card__body'))?.focus();
        return;
      }
      /** @type {HTMLElement | null} */ (columnEls.get(columnId)?.querySelector('.add-card'))?.focus();
    },
  };
}

/* ---------- Shared helpers ---------- */

/**
 * Turns a piece of text into an input until Enter, Escape or a click away.
 * @param {HTMLElement} target
 * @param {{ value: string, maxLength: number, label: string, returnFocus: HTMLElement, onCommit: (value: string) => void, onDone?: () => void, className?: string }} options
 */
export function renameInPlace(target, { value, maxLength, label, returnFocus, onCommit, onDone, className = '' }) {
  const input = /** @type {HTMLInputElement} */ (h('input', { type: 'text', class: `rename ${className}`.trim(), maxlength: String(maxLength), 'aria-label': label, autocomplete: 'off', spellcheck: 'false' }));
  input.value = value;
  target.hidden = true;
  target.after(input);
  input.focus();
  input.select();
  let finished = false;
  const finish = (/** @type {boolean} */ commit, /** @type {boolean} */ refocus) => {
    if (finished) return;
    finished = true;
    const next = input.value;
    input.remove();
    target.hidden = false;
    if (commit && next.trim() && next.trim() !== value) onCommit(next);
    onDone?.();
    if (refocus) returnFocus.focus();
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true, true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      finish(false, true);
    }
  });
  input.addEventListener('blur', () => finish(true, false));
}

/**
 * Moves a node only when it is not already in place. moveBefore() keeps focus
 * and state where the browser supports it.
 * @param {Element} parent
 * @param {Element} node
 * @param {Element | null} reference
 */
function place(parent, node, reference) {
  if (node === reference) return;
  if (node.parentNode === parent && node.nextElementSibling === reference) return;
  const moveBefore = /** @type {any} */ (parent).moveBefore;
  if (typeof moveBefore === 'function' && node.isConnected && parent.isConnected) {
    try {
      moveBefore.call(parent, node, reference);
      return;
    } catch {
      // Fall through to insertBefore.
    }
  }
  parent.insertBefore(node, reference);
}

/** @param {Card} card */
function describeDates(card) {
  const created = card.createdAt ? `Created ${dateFormat.format(card.createdAt)}` : '';
  if (!card.updatedAt || card.updatedAt === card.createdAt) return created;
  return `${created} · edited ${ago(card.updatedAt)}`;
}

/** @param {number} time */
export function ago(time) {
  const seconds = Math.round((time - Date.now()) / 1000);
  const abs = Math.abs(seconds);
  if (abs < 45) return 'just now';
  if (abs < 3600) return relative.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return relative.format(Math.round(seconds / 3600), 'hour');
  return relative.format(Math.round(seconds / 86400), 'day');
}

/**
 * A count that appears under a field in its last 20 characters, so a title
 * never stops short without saying why. The field's maxlength still holds.
 * @param {HTMLTextAreaElement} field
 */
function lengthHint(field) {
  const max = Number(field.getAttribute('maxlength')) || 0;
  const hint = h('p', { class: 'field-count', 'aria-live': 'polite', hidden: true });
  const update = () => {
    const left = max - field.value.length;
    hint.hidden = !max || left > 20;
    setText(hint, left <= 0 ? `That is the limit: ${max} characters.` : `${left} ${left === 1 ? 'character' : 'characters'} left`);
  };
  field.addEventListener('input', update);
  field.addEventListener('change', update);
  queueMicrotask(update);
  return hint;
}

/** @param {HTMLTextAreaElement} textarea */
function autosize(textarea) {
  if (!(textarea instanceof HTMLTextAreaElement)) return;
  textarea.style.height = 'auto';
  textarea.style.height = `${textarea.scrollHeight + 2}px`;
}

/** @param {Element | null} el @param {string} text */
function setText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

/**
 * @param {string} command
 * @param {string} iconName
 * @param {string} label
 * @param {string} [extra]
 */
function menuItem(command, iconName, label, extra = '') {
  return h('button', { type: 'button', class: `menu__item ${extra}`.trim(), dataset: { command } }, icon(iconName), label);
}

/**
 * @param {string} name
 * @returns {SVGSVGElement}
 */
export function icon(name) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}

/**
 * A tiny element builder. Text is always set as text, never parsed as HTML.
 * @param {string} tag
 * @param {Record<string, any>} [attributes]
 * @param {...(Node | string | null | false | undefined)} children
 * @returns {HTMLElement}
 */
export function h(tag, attributes = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'hidden') el.hidden = Boolean(value);
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of children) if (child !== null && child !== undefined && child !== false) el.append(child);
  return el;
}
