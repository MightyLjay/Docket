// @ts-check
/**
 * Docket's controller: it owns the board in memory, sends every change through
 * storage, keeps this tab's undo history, and wires the interface together.
 *
 * A change is applied to the screen at once, then saved in one IndexedDB
 * transaction. When the save returns, the saved board becomes the board on
 * screen, so a change another tab made in the meantime is never lost.
 */
import { apply, sampleBoard, validateBoard, exportBoard, cardCount, plural, cleanLine, LIMITS } from './store.js';
import { openStorage } from './db.js';
import { createSync } from './sync.js';
import { createView, renameInPlace, h, icon } from './view.js';
import { createDrag } from './drag.js';
import { createHood } from './hood.js';
import { setFlap, flapCount } from './flap.js';
import { registerWorker } from './offline.js';

/** @typedef {import('./store.js').Board} Board */
/** @typedef {import('./store.js').Action} Action */
/** @typedef {{ action: Action, label: string }} HistoryItem */

const HISTORY_LIMIT = 100;
const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** @param {string} selector */
const $ = (selector) => /** @type {HTMLElement} */ (document.querySelector(selector));

const els = {
  board: $('#board'),
  switcher: $('#switcher'),
  title: /** @type {HTMLButtonElement} */ ($('#board-title')),
  search: /** @type {HTMLInputElement} */ ($('#search')),
  undo: /** @type {HTMLButtonElement} */ ($('#undo')),
  redo: /** @type {HTMLButtonElement} */ ($('#redo')),
  newCard: $('#new-card'),
  hood: $('#hood'),
  hoodToggle: /** @type {HTMLButtonElement} */ ($('#hood-toggle')),
  wordmark: $('#wordmark-flap'),
  saved: $('#status-saved'),
  savedText: $('#status-saved-text'),
  savedClock: $('#status-saved-clock'),
  savedTime: $('#status-saved-time'),
  offline: $('#status-offline'),
  offlineText: $('#status-offline-text'),
  tabs: $('#status-tabs'),
  tabsFlap: $('#status-tabs-flap'),
  tabsText: $('#status-tabs-text'),
  toasts: $('#toasts'),
  announcer: $('#announcer'),
  polite: $('#polite'),
};

const tab = makeId().replace(/-/g, '').slice(0, 4).toUpperCase();

const state = {
  /** @type {Board} */
  board: { title: '', columns: [], cards: {} },
  rev: 0,
  savedAt: 0,
  savedBy: '',
  query: '',
  pending: 0,
  reloadQueued: false,
  /** @type {HistoryItem[]} */
  undo: [],
  /** @type {HistoryItem[]} */
  redo: [],
  lastRemote: 0,
  /** @type {any} */
  installPrompt: null,
  installed: matchMedia('(display-mode: standalone)').matches,
  renamingTitle: false,
};

/** The open toast's hide timer. Declared up here because start-up can show a toast. @type {number} */
let toastTimer = 0;

setFlap(els.wordmark, 'DOCKET', { animate: true, fromBlank: true, stagger: 45, minSteps: 6 });

const storage = await openStorage({
  onVersionChange: () => toast('Docket was updated in another tab. Reload this tab to keep working.', { action: 'Reload', onAction: () => location.reload(), sticky: true }),
});
const first = await storage.init(() => sampleBoard(makeId));
state.board = first.board;
state.rev = first.rev;
state.savedAt = first.savedAt;

const view = createView({
  root: els.board,
  switcher: els.switcher,
  handlers: {
    onSaveCard: (cardId, values) => { dispatch({ type: 'card/edit', cardId, changes: values }); },
    onMoveCardTo: (cardId, columnId) => {
      dispatch({ type: 'card/move', cardId, toColumnId: columnId, toIndex: Infinity });
      const column = state.board.columns.find((c) => c.id === columnId);
      if (column) speak(`Moved to ${column.title}.`);
    },
    onDeleteCard: (cardId) => { deleteCard(cardId); },
    onAddCard: (columnId, title) => {
      if (!cleanLine(title, LIMITS.cardTitle)) return false;
      if (cardCount(state.board) >= LIMITS.cards) {
        toast(`A board holds up to ${LIMITS.cards} cards.`);
        return false;
      }
      dispatch({ type: 'card/add', card: { id: makeId(), title, notes: '' }, columnId });
      const column = state.board.columns.find((c) => c.id === columnId);
      speak(`Added to ${column ? column.title : 'the column'}.`);
      return true;
    },
    onColumnCommand: (columnId, command) => columnCommand(columnId, command),
    onRenameColumn: (columnId, title) => { dispatch({ type: 'column/rename', columnId, title }); },
    onAddColumn: () => addColumn(state.board.columns.length),
  },
});

const drag = createDrag({
  root: els.board,
  view,
  getBoard: () => state.board,
  announce: (message) => announce(message),
  onMove: (cardId, columnId, index) => { dispatch({ type: 'card/move', cardId, toColumnId: columnId, toIndex: index }); },
  onDragEnd: () => {
    if (state.reloadQueued && !state.pending) reload();
  },
});

const sync = createSync({
  tab,
  onCommit: (message) => {
    if (message.rev <= state.rev) return;
    state.lastRemote = Date.now();
    state.savedBy = message.tab;
    reload({ remote: true });
  },
  onTabsChange: () => updateChrome(),
});

const worker = registerWorker({
  onChange: () => {
    updateChrome();
    hood.refresh();
  },
  onUpdateReady: (applyUpdate) => toast('A new version of Docket is ready.', { action: 'Reload', onAction: applyUpdate, sticky: true }),
});

const hood = createHood({
  panel: els.hood,
  toggle: els.hoodToggle,
  getInfo: () => ({
    board: state.board,
    rev: state.rev,
    savedAt: state.savedAt,
    savedBy: state.savedBy,
    tab,
    persistent: storage.persistent,
    storageReason: storage.reason,
    tabs: sync.tabs(),
    tabsCountable: sync.countable,
    syncSupported: sync.supported,
    lastRemote: state.lastRemote,
    undo: state.undo.length,
    redo: state.redo.length,
    worker: worker.state,
    installable: Boolean(state.installPrompt),
    installed: state.installed,
    journal: (limit) => storage.journal(limit),
    journalSize: () => storage.journalSize(),
  }),
  onAction: (action, payload) => hoodAction(action, payload),
});

render();
updateChrome();
wire();
document.documentElement.classList.add('is-ready');
if (!storage.persistent) {
  toast('This browser blocked storage, so changes will be lost when you close this tab.', { sticky: true });
}
if (location.hash === '#under-the-hood') hood.setOpen(true, { focus: false });

/* ---------- Changes ---------- */

/**
 * Applies a change on screen, saves it, and records how to undo it.
 * @param {Action} action
 * @param {{ via?: 'edit' | 'undo' | 'redo', label?: string }} [options]
 */
async function dispatch(action, { via = 'edit', label = '' } = {}) {
  const stamped = { ...action, at: Date.now() };
  const optimistic = apply(state.board, stamped);
  if (!optimistic.changed) return null;
  state.board = optimistic.board;
  render({ animate: true });
  state.pending++;

  let result;
  try {
    result = await storage.commit(stamped, { tab, via });
  } catch (error) {
    state.pending--;
    toast(`That change could not be saved (${error instanceof Error ? error.message : error}). The last saved board is back.`);
    await reload({ force: true });
    return null;
  }
  state.pending--;
  state.rev = result.rev;
  state.savedAt = result.savedAt;
  state.savedBy = tab;

  if (result.changed && result.inverse) {
    const entry = result.entry;
    const text = label || (entry ? [entry.verb, entry.subject ? `“${entry.subject}”` : '', entry.detail].filter(Boolean).join(' ') : 'change');
    if (via === 'undo') {
      state.redo.push({ action: result.inverse, label: text });
    } else {
      state.undo.push({ action: result.inverse, label: text });
      if (state.undo.length > HISTORY_LIMIT) state.undo.shift();
      if (via === 'edit') state.redo.length = 0;
    }
  }

  if (!state.pending) {
    state.board = result.board;
    render({ animate: true });
    if (state.reloadQueued) reload();
  }
  sync.announce(result.rev);
  updateChrome();
  hood.refresh();
  return result;
}

async function undo() {
  if (drag.active()) return;
  const item = state.undo.pop();
  if (!item) {
    speak('Nothing to undo.');
    return;
  }
  const result = await dispatch(item.action, { via: 'undo', label: item.label });
  speak(result?.changed ? `Undone: ${item.label}.` : `Could not undo ${item.label}: it was already changed in another tab.`);
  updateChrome();
}

async function redo() {
  if (drag.active()) return;
  const item = state.redo.pop();
  if (!item) {
    speak('Nothing to redo.');
    return;
  }
  const result = await dispatch(item.action, { via: 'redo', label: item.label });
  speak(result?.changed ? `Redone: ${item.label}.` : `Could not redo ${item.label}: it was already changed in another tab.`);
  updateChrome();
}

/**
 * Reads the board back from storage, after another tab saved a change.
 * @param {{ remote?: boolean, force?: boolean }} [options]
 */
async function reload({ remote = false, force = false } = {}) {
  if (state.pending || drag.active()) {
    state.reloadQueued = true;
    return;
  }
  state.reloadQueued = false;
  const saved = await storage.load();
  if (!saved || (!force && saved.rev === state.rev)) return;
  const editing = view.editing();
  state.board = saved.board;
  state.rev = saved.rev;
  state.savedAt = saved.savedAt;
  render({ animate: true });
  if (editing && !state.board.cards[editing]) {
    toast('The card you were editing was deleted in another tab.');
  }
  if (remote) speak('Updated from another tab.');
  updateChrome();
  hood.refresh();
}

/** @param {string} cardId */
async function deleteCard(cardId) {
  const card = state.board.cards[cardId];
  if (!card) return;
  const columnId = view.columnOf(cardId);
  const cards = view.visibleCards(columnId);
  const at = cards.findIndex((li) => li.dataset.id === cardId);
  const neighbour = cards[at + 1] || cards[at - 1];
  const saving = dispatch({ type: 'card/delete', cardId });
  if (neighbour && neighbour.dataset.id) view.focusCard(neighbour.dataset.id);
  else view.focusColumn(columnId);
  if ((await saving)?.changed) toastUndo(`Deleted “${card.title}”.`);
}

/** @param {number} index */
function addColumn(index) {
  if (state.board.columns.length >= LIMITS.columns) {
    toast(`A board holds up to ${LIMITS.columns} columns.`);
    return;
  }
  const id = makeId();
  dispatch({ type: 'column/add', column: { id, title: 'New column' }, index });
  view.column(id)?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  view.startColumnRename(id);
}

/**
 * @param {string} columnId
 * @param {string} command
 */
function columnCommand(columnId, command) {
  const index = state.board.columns.findIndex((c) => c.id === columnId);
  const column = state.board.columns[index];
  if (!column) return;
  if (command === 'left' || command === 'right') {
    const to = command === 'left' ? index - 1 : index + 1;
    dispatch({ type: 'column/move', columnId, toIndex: to });
    speak(`${column.title} moved to position ${to + 1} of ${state.board.columns.length}.`);
    /** @type {HTMLElement | null} */ (view.column(columnId)?.querySelector('.column__menu-button'))?.focus();
  } else if (command === 'add-after') {
    addColumn(index + 1);
  } else if (command === 'delete') {
    const neighbour = state.board.columns[index + 1] || state.board.columns[index - 1];
    const count = column.cardIds.length;
    const saving = dispatch({ type: 'column/delete', columnId });
    if (neighbour) view.focusColumn(neighbour.id);
    saving.then((result) => {
      if (result?.changed) toastUndo(`Deleted column “${column.title}”${count ? ` and its ${plural(count, 'card')}` : ''}.`);
    });
  }
}

/* ---------- Under the hood actions ---------- */

/**
 * @param {string} action
 * @param {any} [payload]
 */
async function hoodAction(action, payload) {
  if (action === 'export') {
    const data = JSON.stringify(exportBoard(state.board), null, 2);
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const day = new Date().toISOString().slice(0, 10);
    const name = `docket-${state.board.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'board'}-${day}.json`;
    const link = h('a', { href: url, download: name, hidden: true });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast(`Exported the board as ${name}.`);
  } else if (action === 'import' && payload instanceof File) {
    let board;
    try {
      const text = await payload.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error('it is not a JSON file');
      }
      board = validateBoard(data);
    } catch (error) {
      toast(`Could not import ${payload.name}: ${error instanceof Error ? lowerFirst(error.message) : error}`);
      return;
    }
    const result = await dispatch({ type: 'board/replace', board, reason: 'import' });
    if (result?.changed) toastUndo(`Imported “${board.title}” with ${plural(cardCount(board), 'card')}.`);
  } else if (action === 'reset') {
    const result = await dispatch({ type: 'board/replace', board: sampleBoard(makeId), reason: 'reset' });
    if (result?.changed) toastUndo('The board is back to the sample cards.');
  } else if (action === 'persist') {
    const granted = await navigator.storage?.persist?.().catch(() => false);
    toast(granted
      ? 'Done. The browser will keep your board even when space runs low.'
      : 'The browser said no. Browsers usually agree once a site is installed or used often.');
    hood.refresh();
  } else if (action === 'install' && state.installPrompt) {
    const prompt = state.installPrompt;
    state.installPrompt = null;
    prompt.prompt();
    const choice = await prompt.userChoice.catch(() => null);
    if (choice && choice.outcome === 'accepted') state.installed = true;
    hood.refresh();
  }
}

/* ---------- Screen ---------- */

/** @param {{ animate?: boolean }} [options] */
function render(options = {}) {
  view.render(state.board, { query: state.query, animate: options.animate });
  if (!state.renamingTitle && els.title.textContent !== state.board.title) els.title.textContent = state.board.title;
  document.title = `${state.board.title} · Docket`;
}

function updateChrome() {
  const lastUndo = state.undo.at(-1);
  const lastRedo = state.redo.at(-1);
  els.undo.disabled = !lastUndo;
  els.redo.disabled = !lastRedo;
  els.undo.title = lastUndo ? `Undo: ${lastUndo.label}` : 'Nothing to undo';
  els.redo.title = lastRedo ? `Redo: ${lastRedo.label}` : 'Nothing to redo';

  if (!storage.persistent) {
    els.saved.dataset.state = 'warning';
    els.savedText.textContent = 'Not saved';
    els.savedClock.hidden = true;
    els.savedTime.textContent = '';
    els.saved.title = 'This browser blocked storage. Changes last until this tab closes.';
  } else {
    els.saved.dataset.state = 'ok';
    els.savedText.textContent = 'Saved';
    const time = state.savedAt ? clock.format(state.savedAt) : '';
    // The last save time reads like a departure time, and flips when it changes.
    if (els.savedClock.dataset.value !== time) {
      setFlap(els.savedClock, time, { animate: els.savedClock.dataset.value !== undefined, stagger: 30, minSteps: 2 });
      els.savedClock.dataset.value = time;
    }
    els.savedClock.hidden = !time;
    els.savedTime.textContent = time ? ` at ${time}` : '';
    els.saved.title = 'Every change is saved in this browser as you make it.';
  }

  const online = navigator.onLine;
  const ready = worker.state.status === 'active' && worker.state.controlled;
  els.offline.hidden = online && !ready;
  els.offline.dataset.state = online ? 'ok' : 'offline';
  els.offlineText.textContent = online ? 'Offline ready' : 'Offline';
  els.offline.title = online
    ? 'Docket is cached in this browser and opens with no connection.'
    : 'You are offline. Docket keeps working and saves on this device.';

  const tabs = sync.tabs();
  const text = flapCount(tabs).replace(/^0/, '');
  if (els.tabsFlap.dataset.value !== text) {
    setFlap(els.tabsFlap, text, { animate: els.tabsFlap.dataset.value !== undefined });
    els.tabsFlap.dataset.value = text;
  }
  els.tabsText.replaceChildren(h('span', { class: 'sr-only' }, `${tabs} `), tabs === 1 ? 'tab open' : 'tabs open');
  els.tabs.hidden = !sync.countable;
}

/* ---------- Events ---------- */

function wire() {
  els.undo.addEventListener('click', undo);
  els.redo.addEventListener('click', redo);
  els.newCard.addEventListener('click', () => newCard());

  els.title.addEventListener('click', () => {
    state.renamingTitle = true;
    renameInPlace(els.title, {
      value: state.board.title,
      maxLength: LIMITS.boardTitle,
      label: 'Board name',
      returnFocus: els.title,
      className: 'rename--title',
      onCommit: (title) => { dispatch({ type: 'board/rename', title }); },
      onDone: () => {
        state.renamingTitle = false;
        render();
      },
    });
  });

  let searchTimer = 0;
  els.search.addEventListener('input', () => {
    state.query = els.search.value;
    render();
    clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      if (!state.query.trim()) return;
      const found = els.board.querySelectorAll('.card:not([hidden])').length;
      speak(found ? `${plural(found, 'card')} match.` : 'No cards match.');
    }, 500);
  });
  els.search.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (els.search.value) {
        els.search.value = '';
        state.query = '';
        render();
      } else {
        els.board.focus();
      }
    }
  });

  els.board.addEventListener('click', (event) => {
    const body = /** @type {HTMLElement} */ (event.target).closest('.card__body');
    if (body && !drag.active()) view.openEditor(/** @type {HTMLElement} */ (body.closest('.card')).dataset.id || '');
  });
  els.board.addEventListener('keydown', cardKeys);
  // Space activates buttons on key up; a card uses Space to pick itself up instead.
  els.board.addEventListener('keyup', (event) => {
    if (event.key === ' ' && /** @type {HTMLElement} */ (event.target).closest?.('.card__body')) event.preventDefault();
  });

  document.addEventListener('keydown', globalKeys);
  document.addEventListener('pointerdown', (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    if (!target.closest('.menu') && !target.closest('.column__menu-button')) view.closeMenus();
  });

  addEventListener('online', () => {
    updateChrome();
    hood.refresh();
  });
  addEventListener('offline', () => {
    updateChrome();
    hood.refresh();
    toast('You are offline. Docket keeps working and saves every change on this device.');
  });
  addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    state.installPrompt = event;
    hood.refresh();
  });
  addEventListener('appinstalled', () => {
    state.installed = true;
    state.installPrompt = null;
    hood.refresh();
  });
  addEventListener('pageshow', (event) => {
    if (event.persisted) reload({ force: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') reload();
  });
  addEventListener('pagehide', () => {
    if (view.editing()) view.closeEditor({ focus: false });
  });
}

/** @param {KeyboardEvent} event */
function cardKeys(event) {
  const target = /** @type {HTMLElement} */ (event.target);
  const body = target.closest?.('.card__body');
  if (!body) return;
  if (drag.keydown(event)) return;
  const li = /** @type {HTMLLIElement} */ (body.closest('.card'));
  const cardId = li.dataset.id || '';
  const columnId = view.columnOf(cardId);
  const cards = view.visibleCards(columnId);
  const at = cards.indexOf(li);
  /** @param {HTMLLIElement | undefined} next */
  const go = (next) => {
    if (next && next.dataset.id) view.focusCard(next.dataset.id);
  };

  switch (event.key) {
    case ' ':
      event.preventDefault();
      if (!event.repeat) drag.lift(cardId);
      break;
    case 'ArrowDown':
      event.preventDefault();
      go(cards[at + 1]);
      break;
    case 'ArrowUp':
      event.preventDefault();
      go(cards[at - 1]);
      break;
    case 'Home':
      event.preventDefault();
      go(cards[0]);
      break;
    case 'End':
      event.preventDefault();
      go(cards[cards.length - 1]);
      break;
    case 'ArrowLeft':
    case 'ArrowRight': {
      event.preventDefault();
      const columns = state.board.columns;
      const from = columns.findIndex((c) => c.id === columnId);
      const to = columns[from + (event.key === 'ArrowLeft' ? -1 : 1)];
      if (!to) break;
      const target = view.visibleCards(to.id);
      if (target.length) go(target[Math.min(at, target.length - 1)]);
      else view.focusColumn(to.id);
      break;
    }
    case 'Delete':
    case 'Backspace':
      event.preventDefault();
      deleteCard(cardId);
      break;
    default:
  }
}

/** @param {KeyboardEvent} event */
function globalKeys(event) {
  const target = /** @type {HTMLElement} */ (event.target);
  const typing = target.closest?.('input, textarea, select, [contenteditable="true"]');
  const mod = event.ctrlKey || event.metaKey;
  if (drag.active()) return;

  if (mod && !event.altKey && event.key.toLowerCase() === 'z' && !typing) {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
    return;
  }
  if (mod && !event.altKey && event.key.toLowerCase() === 'y' && !typing) {
    event.preventDefault();
    redo();
    return;
  }
  if (event.key === 'Escape') {
    view.closeMenus();
    return;
  }
  if (typing || mod || event.altKey) return;
  if (event.key === '/') {
    event.preventDefault();
    els.search.focus();
    els.search.select();
  } else if (event.key === 'n' || event.key === 'N') {
    event.preventDefault();
    newCard();
  } else if (event.key === '?') {
    event.preventDefault();
    hood.setOpen(true, { section: 'hood-keys' });
  }
}

/** Opens the add-card form in the column you are in, or the first. */
function newCard() {
  const focused = /** @type {HTMLElement | null} */ (document.activeElement?.closest?.('.column') || null);
  const columnId = focused?.dataset.id || state.board.columns[0]?.id;
  if (!columnId) return;
  if (state.query) {
    els.search.value = '';
    state.query = '';
    render();
  }
  view.openComposer(columnId);
}

/* ---------- Messages ---------- */

/** For screen readers: urgent, used while moving a card. @param {string} message */
function announce(message) {
  els.announcer.textContent = '';
  requestAnimationFrame(() => { els.announcer.textContent = message; });
}

/** For screen readers: polite. @param {string} message */
function speak(message) {
  els.polite.textContent = '';
  requestAnimationFrame(() => { els.polite.textContent = message; });
}

/**
 * A toast whose Undo reverses the change just made, and only that change: if
 * more changes came after it, the toolbar's Undo is the way back.
 * @param {string} message
 */
function toastUndo(message) {
  const item = state.undo.at(-1);
  toast(message, {
    action: 'Undo',
    onAction: () => {
      if (item && state.undo.at(-1) === item) undo();
      else toast('Other changes came after that one. Use Undo in the toolbar to step back through them.');
    },
  });
}

/**
 * Shows one short message at the bottom of the screen, with an optional action.
 * @param {string} message
 * @param {{ action?: string, onAction?: () => void, sticky?: boolean }} [options]
 */
function toast(message, { action, onAction, sticky = false } = {}) {
  clearTimeout(toastTimer);
  const close = h('button', { type: 'button', class: 'toast__close', 'aria-label': 'Dismiss' }, icon('close'));
  const card = h('div', { class: 'toast' },
    h('p', { class: 'toast__text' }, message),
    action ? h('button', { type: 'button', class: 'toast__action' }, action) : null,
    close,
  );
  const dismiss = () => {
    clearTimeout(toastTimer);
    card.remove();
  };
  card.querySelector('.toast__action')?.addEventListener('click', () => {
    dismiss();
    onAction?.();
  });
  close.addEventListener('click', dismiss);
  const arm = () => {
    if (!sticky) toastTimer = window.setTimeout(dismiss, 7000);
  };
  card.addEventListener('pointerenter', () => clearTimeout(toastTimer));
  card.addEventListener('pointerleave', arm);
  card.addEventListener('focusin', () => clearTimeout(toastTimer));
  card.addEventListener('focusout', arm);
  els.toasts.replaceChildren(card);
  arm();
}

/* ---------- Helpers ---------- */

function makeId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** @param {string} text */
function lowerFirst(text) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}
