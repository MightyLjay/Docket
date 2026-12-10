// @ts-check
/**
 * Docket's controller: it owns the board in memory, sends every change through
 * storage, keeps this tab's undo history, and wires the interface together.
 *
 * A change is applied to the screen at once, then saved in one IndexedDB
 * transaction. When the save returns, the saved board becomes the board on
 * screen, so a change another tab made in the meantime is never lost.
 */
import { apply, replaceSteps, sampleBoard, sampleIds, validateBoard, exportBoard, cardCount, plural, cleanLine, matches, LIMITS } from './store.js';
import { openStorage } from './db.js';
import { insights, isOp, replay, rootOf } from './history.js';
import { createTravel } from './travel.js';
import { renderInsights } from './insights-view.js';
import { createPanel } from './panel.js';
import { createLink } from './devices.js';
import { shareLink, readShareHash, encrypt, decrypt, isEncrypted, WrongPassphrase, createFileSave, LINK_LIMIT } from './share.js';
import { askPassphrase, confirmDialog, openDialog, dialogOpen } from './dialog.js';
import { createAI } from './ai.js';
import { createAssistant } from './assistant.js';
import { createSync } from './sync.js';
import { createView, renameInPlace, h, icon } from './view.js';
import { createDrag } from './drag.js';
import { createHood } from './hood.js';
import { setFlap, flapCount } from './flap.js';
import { registerWorker } from './offline.js';

/** @typedef {import('./store.js').Board} Board */
/** @typedef {import('./store.js').Action} Action */
/** @typedef {{ action: Action, label: string, opId?: string }} HistoryItem */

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
  history: $('#history'),
  historyToggle: /** @type {HTMLButtonElement} */ ($('#history-toggle')),
  insights: $('#history [data-insights]'),
  assistant: $('#assistant'),
  assistantToggle: /** @type {HTMLButtonElement} */ ($('#assistant-toggle')),
  travel: $('#travel'),
  wordmark: $('#wordmark-flap'),
  searchResult: $('#search-result'),
  searchResultText: $('#search-result-text'),
  searchClear: $('#search-clear'),
  saved: $('#status-saved'),
  savedIcon: $('#status-saved-icon'),
  savedText: $('#status-saved-text'),
  savedClock: $('#status-saved-clock'),
  savedTime: $('#status-saved-time'),
  offline: $('#status-offline'),
  offlineIcon: $('#status-offline-icon'),
  offlineText: $('#status-offline-text'),
  tabs: $('#status-tabs'),
  tabsFlap: $('#status-tabs-flap'),
  tabsText: $('#status-tabs-text'),
  toasts: $('#toasts'),
  announcer: $('#announcer'),
  polite: $('#polite'),
};

const tab = makeId().replace(/-/g, '').slice(0, 4).toUpperCase();
const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const state = {
  /** @type {Board} */
  board: { title: '', columns: [], cards: {} },
  rev: 0,
  savedAt: 0,
  savedBy: '',
  query: '',
  /** Dismisses the "Your search hides it" message, if it is showing. @type {null | (() => void)} */
  dismissSearchToast: null,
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
// The sample board is the same on every device, so two fresh devices share a history.
const first = await storage.init(() => sampleBoard(sampleIds(), 0));
state.board = first.board;
state.rev = first.rev;
state.savedAt = first.savedAt;
const me = await storage.identity().catch(() => ({ device: '', clock: 0 }));
const ai = createAI();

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
      const where = column ? column.title : 'the column';
      // A card the search leaves out would seem to vanish, so say where it went.
      if (state.query.trim() && !matches(/** @type {any} */ ({ title, notes: '' }), state.query)) {
        state.dismissSearchToast = toast(`Added to ${where}. Your search hides it.`, { action: 'Clear search', onAction: () => clearSearch() });
      } else {
        speak(`Added to ${where}.`);
      }
      return true;
    },
    onColumnCommand: (columnId, command) => columnCommand(columnId, command),
    onRenameColumn: (columnId, title) => { dispatch({ type: 'column/rename', columnId, title }); },
    onAddColumn: () => addColumn(state.board.columns.length),
    canSuggest: () => Boolean(ai.engine()),
    suggestEngine: () => ai.engine(),
    onSuggestSteps: (cardId, values) => ai.steps(values),
  },
});

const drag = createDrag({
  root: els.board,
  canDrag: () => !travel.active(),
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

const travel = createTravel({
  bar: els.travel,
  getOps: () => storage.ops(),
  device: () => me.device,
  onShow: () => render({ animate: true }),
  onRestore: async (board) => {
    const result = await dispatch({ type: 'board/replace', board, reason: 'history' });
    if (result?.changed) toastUndo('The board is back to that version.');
  },
  onExit: () => els.historyToggle.focus(),
  speak: (message) => speak(message),
});

const link = createLink({
  identity: () => storage.identity(),
  getOps: () => storage.ops(),
  onOps: (ops, from, role, root) => mergeFrom(ops, from, { live: true, role, root }),
  onState: () => {
    link.updateDialog();
    hood.refresh();
  },
  pageUrl: () => location.href.split('#')[0],
});

const fileSave = createFileSave({
  load: () => storage.getSetting('file'),
  store: (handle) => storage.setSetting('file', handle),
  onChange: () => hood.refresh(),
});

const historyPanel = createPanel({
  panel: els.history,
  toggle: els.historyToggle,
  beforeOpen: () => closePanels('history'),
  onOpen: () => refreshInsights(),
});
/** Opens the time bar, saving any card being edited first. */
function startTravel() {
  view.closeEditor({ focus: false });
  travel.start();
}

els.history.querySelector('[data-action="travel"]')?.addEventListener('click', () => {
  historyPanel.setOpen(false, { focus: false });
  startTravel();
});

const assistantPanel = createPanel({
  panel: els.assistant,
  toggle: els.assistantToggle,
  beforeOpen: () => closePanels('assistant'),
  onOpen: () => {
    ai.check().then(() => assistant.refresh());
    assistant.refresh();
  },
});
const assistant = createAssistant({
  panel: els.assistant,
  ai,
  getBoard: () => state.board,
  getContext: async () => {
    const [entries, ops] = await Promise.all([storage.journal(40).catch(() => []), storage.ops().catch(() => [])]);
    return { entries, ages: insights(ops).ages };
  },
  addCards: async (columnId, cards) => {
    const result = await dispatch({
      type: 'batch',
      actions: cards.map((card) => ({ type: 'card/add', card: { id: makeId(), title: card.title, notes: card.notes }, columnId })),
    });
    if (result?.changed) toastUndo(`Added ${plural(cards.length, 'card')} from the assistant.`);
    return Boolean(result?.changed);
  },
  onEngineChange: () => {},
  speak: (message) => speak(message),
});

const hood = createHood({
  panel: els.hood,
  toggle: els.hoodToggle,
  beforeOpen: () => closePanels('hood'),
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
    device: async () => (await storage.identity()).device,
    opsCount: async () => (await storage.ops()).length,
    link: { supported: link.supported, ...link.state() },
    file: fileSave.state(),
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
fileSave.init();
ai.check();
openFromHash();

/* ---------- Changes ---------- */

/**
 * Applies a change on screen, saves it, and records how to undo it.
 * @param {Action} action
 * @param {{ via?: 'edit' | 'undo' | 'redo', label?: string }} [options]
 */
async function dispatch(action, { via = 'edit', label = '' } = {}) {
  if (travel.active() && !(action.type === 'board/replace' && action.reason === 'history')) {
    toast('You are looking at the past. Choose Back to now to make changes.');
    return null;
  }
  // A whole-board change is saved as the steps that make it, so it merges
  // with changes from other devices instead of overwriting them.
  if (action.type === 'board/replace') {
    const steps = replaceSteps(state.board, action.board);
    if (steps) action = { type: 'batch', actions: steps, reason: action.reason };
  }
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
    toast(`That change could not be saved. ${plainError(error)} The last saved board is back.`);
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
      state.redo.push({ action: result.inverse, label: text, opId: result.op?.id });
    } else {
      state.undo.push({ action: result.inverse, label: text, opId: result.op?.id });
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
  afterChange();
  if (via === 'edit') keepBoard();
  return result;
}

let keepAsked = false;
/**
 * Once the board holds something of yours, asks the browser not to clear it
 * when space runs low. Most browsers decide without asking you.
 */
async function keepBoard() {
  if (keepAsked || !storage.persistent || !navigator.storage?.persist) return;
  keepAsked = true;
  try {
    if (await navigator.storage.persisted()) return;
    await navigator.storage.persist();
  } catch {
    // The Kept row in Under the hood still shows the answer and offers an export.
  }
  hood.refresh();
}

/** Everything that follows a saved change, whoever made it. */
function afterChange() {
  updateChrome();
  hood.refresh();
  link.flush();
  fileSave.write(JSON.stringify(exportBoard(state.board), null, 2));
  if (historyPanel.isOpen()) refreshInsightsSoon();
  if (travel.active()) travel.refresh();
}

/**
 * The action that reverses a saved change. With only this device's changes
 * in the log, that is the inverse kept when it was made. Once another
 * device's changes are merged in, one may sort before this change (a card
 * added on a phone to the column deleted here), so the inverse is worked out
 * again from the board as it stood just before the change in the merged log.
 * @param {{ action: any, opId?: string }} item
 */
async function reverseOf(item) {
  if (!item.opId) return item.action;
  const ops = await storage.ops().catch(() => []);
  const index = ops.findIndex((op) => op.id === item.opId);
  if (index < 0 || !ops.some((op) => op.device && op.device !== me.device)) return item.action;
  const result = apply(replay(ops, index), ops[index].action);
  return result.changed ? result.inverse : null;
}

async function undo() {
  if (drag.active()) return;
  if (travel.active()) {
    toast('You are looking at the past. Choose Back to now to undo.');
    return;
  }
  const item = state.undo.pop();
  if (!item) {
    speak('Nothing to undo.');
    return;
  }
  const action = await reverseOf(item);
  const result = action ? await dispatch(action, { via: 'undo', label: item.label }) : null;
  speak(result?.changed ? `Undone: ${item.label}.` : `Could not undo ${item.label}: it was already changed in another tab or on another device.`);
  updateChrome();
}

async function redo() {
  if (drag.active()) return;
  if (travel.active()) {
    toast('You are looking at the past. Choose Back to now to redo.');
    return;
  }
  const item = state.redo.pop();
  if (!item) {
    speak('Nothing to redo.');
    return;
  }
  const action = await reverseOf(item);
  const result = action ? await dispatch(action, { via: 'redo', label: item.label }) : null;
  speak(result?.changed ? `Redone: ${item.label}.` : `Could not redo ${item.label}: it was already changed in another tab or on another device.`);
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
  // Another tab may have taken another device's board, with a new history.
  localRoot = '';
  const editing = view.editing();
  state.board = saved.board;
  state.rev = saved.rev;
  state.savedAt = saved.savedAt;
  render({ animate: true, remote });
  if (editing && !state.board.cards[editing]) {
    toast('The card you were editing was deleted in another tab.');
  }
  if (remote) speak('Updated from another tab.');
  afterChange();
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
  if (action === 'export' || action === 'export-copy') {
    const saved = await download(exportBoard(state.board), 'board');
    if (saved) toast(`Exported the board as ${saved}.`);
  } else if (action === 'import' && payload instanceof File) {
    let board;
    try {
      board = validateBoard(await readFile(payload));
    } catch (error) {
      if (error instanceof Cancelled) return;
      toast(`Could not import ${payload.name}: ${lowerFirst(plainError(error))}`);
      return;
    }
    const result = await dispatch({ type: 'board/replace', board, reason: 'import' });
    if (result?.changed) toastUndo(`Imported “${board.title}” with ${plural(cardCount(board), 'card')}. History can take you back further.`, { sticky: true });
    else if (!travel.active()) toast('Nothing changed: that file matches this board.');
  } else if (action === 'reset') {
    const result = await dispatch({ type: 'board/replace', board: sampleBoard(sampleIds(), 0), reason: 'reset' });
    if (result?.changed) toastUndo('The board is back to the sample cards. History can take you back further.', { sticky: true });
  } else if (action === 'empty') {
    const empty = { ...state.board, cards: {}, columns: state.board.columns.map((c) => ({ ...c, cardIds: [] })) };
    const result = await dispatch({ type: 'board/replace', board: empty, reason: 'empty' });
    if (result?.changed) toastUndo('Removed every card and kept the columns. History can take you back further.', { sticky: true });
  } else if (action === 'persist') {
    const granted = await navigator.storage?.persist?.().catch(() => false);
    toast(granted
      ? 'Done. The browser will keep your board even when space runs low.'
      : 'The browser said no. Browsers usually agree once a site is installed or used often.');
    hood.refresh();
  } else if (action === 'link') {
    link.openFlow();
  } else if (action === 'sync-save') {
    const { device } = await storage.identity();
    const ops = await storage.ops();
    const saved = await download({ format: 'docket-sync', version: 1, device, exportedAt: new Date().toISOString(), ops }, 'sync');
    if (saved) toast(`Saved ${plural(ops.length, 'change')} as ${saved}. Merge it on the other device.`);
  } else if (action === 'sync-load' && payload instanceof File) {
    let data;
    try {
      data = await readFile(payload);
      if (!data || data.format !== 'docket-sync' || !Array.isArray(data.ops)) throw new Error('It is not a Docket sync file. Use Import for an exported board.');
    } catch (error) {
      if (error instanceof Cancelled) return;
      toast(`Could not merge ${payload.name}: ${lowerFirst(plainError(error))}`);
      return;
    }
    mergeFrom(data.ops, `device ${String(data.device || '?').slice(0, 16)}`, { live: false, role: 'join' });
  } else if (action === 'share') {
    const url = await shareLink(state.board, location.href.split('#')[0]);
    if (url.length > LINK_LIMIT) {
      toast('This board is too big for a link. Export it as a file instead.');
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast(`Copied a link holding “${state.board.title}”. The board travels inside the link; nothing is uploaded.`);
    } catch {
      const field = /** @type {HTMLTextAreaElement} */ (h('textarea', { class: 'code-box', readonly: true, rows: '4', 'aria-label': 'Share link' }));
      field.value = url;
      openDialog({ heading: 'Share link', content: [h('p', {}, 'Copy this link. The board travels inside it; nothing is uploaded.'), field], buttons: [{ label: 'Done', value: 'ok', primary: true }], onOpen: () => field.select() });
    }
  } else if (action === 'file-pick') {
    try {
      await fileSave.pick();
      fileSave.write(JSON.stringify(exportBoard(state.board), null, 2));
      toast(`Docket now saves the board to ${fileSave.state().name} after every change.`);
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'AbortError')) toast(`Could not use that file. ${plainError(error)} Choose the file again, or use Export instead.`);
    }
  } else if (action === 'file-resume') {
    if (await fileSave.resume()) fileSave.write(JSON.stringify(exportBoard(state.board), null, 2));
  } else if (action === 'file-stop') {
    await fileSave.stop();
    toast('Stopped saving to the file. The file itself is left as it is.');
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

/** @param {{ animate?: boolean, remote?: boolean }} [options] */
function render(options = {}) {
  const board = (travel.active() && travel.board()) || state.board;
  view.render(board, { query: state.query, animate: options.animate, remote: options.remote });
  // While travelling, the name is the one the board had at that point.
  const shownTitle = (travel.active() && travel.board()?.title) || state.board.title;
  if (!state.renamingTitle && els.title.textContent !== shownTitle) els.title.textContent = shownTitle;
  document.title = `${shownTitle} · Docket`;
  updateSearchResult();
}

/** While a search is on, one line under the band says how many cards it found. */
function updateSearchResult() {
  const query = state.query.trim();
  els.searchResult.hidden = !query;
  if (!query) {
    els.board.classList.remove('has-no-matches');
    return;
  }
  const found = els.board.querySelectorAll('.card:not([hidden])').length;
  els.board.classList.toggle('has-no-matches', !found);
  els.searchResultText.textContent = found
    ? `${plural(found, 'card')} ${found === 1 ? 'matches' : 'match'} “${query}”.`
    : `No cards match “${query}”.`;
}

/** Empties the search box and shows every card again. */
function clearSearch() {
  if (!state.query && !els.search.value) return;
  state.dismissSearchToast?.();
  state.dismissSearchToast = null;
  els.search.value = '';
  state.query = '';
  render();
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
    els.savedIcon.setAttribute('href', '#i-alert');
    els.savedText.textContent = 'Not saved';
    els.savedClock.hidden = true;
    els.savedTime.textContent = '';
    els.saved.title = 'This browser blocked storage. Changes last until this tab closes.';
  } else {
    els.saved.dataset.state = 'ok';
    els.savedIcon.setAttribute('href', '#i-check');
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
  // Offline gets its own glyph as well as its colour, and keeps its word at every width.
  els.offlineIcon.setAttribute('href', online ? '#i-plane' : '#i-plane-off');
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
  els.tabs.title = tabs === 1
    ? '1 tab open. Open Docket in another tab and the two stay in step.'
    : `${tabs} tabs open, kept in step: a change in one shows in the others.`;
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
        clearSearch();
      } else {
        els.board.focus();
      }
    }
  });

  for (const button of document.querySelectorAll('.status__button')) {
    button.addEventListener('click', () => hood.setOpen(true, { section: /** @type {HTMLElement} */ (button).dataset.section }));
  }

  els.searchClear.addEventListener('click', () => {
    clearSearch();
    els.search.focus();
  });

  els.board.addEventListener('click', (event) => {
    const body = /** @type {HTMLElement} */ (event.target).closest('.card__body');
    if (body && !drag.active() && !travel.active()) view.openEditor(/** @type {HTMLElement} */ (body.closest('.card')).dataset.id || '');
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
  // A share link or device code opened in a tab that already shows Docket.
  addEventListener('hashchange', () => openFromHash());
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
  if (travel.active() && !event.key.startsWith('Arrow') && event.key !== 'Home' && event.key !== 'End') return;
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
      // Backspace deletes only on a Mac, whose keyboards often have no Delete key.
      if (event.key === 'Backspace' && !isMac) break;
      event.preventDefault();
      deleteCard(cardId);
      break;
    default:
  }
}

/** @param {KeyboardEvent} event */
function globalKeys(event) {
  const target = /** @type {HTMLElement} */ (event.target);
  // Sliders, checkboxes and the like take no text, so shortcuts still work there.
  const typing = target.closest?.('input:not([type="range"]):not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"]');
  const mod = event.ctrlKey || event.metaKey;
  if (drag.active()) return;
  // Nothing behind a modal dialog should react to the keyboard.
  if (dialogOpen() || target.closest?.('dialog')) return;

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
    if (travel.active() && !event.defaultPrevented) {
      event.preventDefault();
      travel.stop();
    }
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
  } else if (event.key === 'h' || event.key === 'H') {
    event.preventDefault();
    closePanels('');
    startTravel();
  } else if (event.key === '?') {
    event.preventDefault();
    hood.setOpen(true, { section: 'hood-keys' });
  }
}

/** Opens the add-card form in the column you are in, or the first. */
function newCard() {
  if (travel.active()) {
    toast('You are looking at the past. Choose Back to now to make changes.');
    return;
  }
  const focused = /** @type {HTMLElement | null} */ (document.activeElement?.closest?.('.column') || null);
  const columnId = focused?.dataset.id || state.board.columns[0]?.id;
  if (!columnId) return;
  view.openComposer(columnId);
}

/* ---------- History, sync and files ---------- */

/** Only one side panel is open at a time. @param {string} keep */
function closePanels(keep) {
  if (keep !== 'hood' && hood.isOpen()) hood.setOpen(false, { focus: false });
  if (keep !== 'history' && historyPanel.isOpen()) historyPanel.setOpen(false, { focus: false });
  if (keep !== 'assistant' && assistantPanel.isOpen()) assistantPanel.setOpen(false, { focus: false });
}

let insightsTimer = 0;
function refreshInsightsSoon() {
  clearTimeout(insightsTimer);
  insightsTimer = window.setTimeout(refreshInsights, 300);
}

async function refreshInsights() {
  const ops = await storage.ops().catch(() => []);
  const lede = els.history.querySelector('[data-history="lede"]');
  if (lede) lede.textContent = `Worked out in this browser from the ${plural(ops.length, 'change')} saved on this device. Nothing is sent anywhere.`;
  renderInsights(els.insights, insights(ops), {
    onFocusCard: (cardId) => {
      historyPanel.setOpen(false, { focus: false });
      clearSearch();
      view.card(cardId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      view.focusCard(cardId);
    },
  });
}

/**
 * Merges operations from another device into this one's history.
 * @param {any[]} ops
 * @param {string} from
 * @param {{ live: boolean, role: 'host' | 'join' }} options
 */
/**
 * Changes from a linked device whose board began somewhere else, held while
 * this device asks whether to take that board. Everything that arrives
 * meanwhile is kept here, so taking it takes all of it, and declining
 * leaves nothing of it behind.
 * @type {{ root: string, ops: any[] } | null}
 */
let foreign = null;
/** The first operation of this device's history, cached; '' when unknown. */
let localRoot = '';

async function currentRoot() {
  if (!localRoot) localRoot = rootOf(await storage.ops().catch(() => []));
  return localRoot;
}

/**
 * @param {any[]} ops
 * @param {string} from
 * @param {{ live: boolean, role?: 'host' | 'join', root?: string }} options
 */
async function mergeFrom(ops, from, { live, role, root = '' }) {
  const valid = ops.filter(isOp);
  const theirs = root || rootOf(valid);
  const mine = await currentRoot();
  if (theirs && mine && theirs !== mine) {
    await differentBoard(valid, from, { live, role, theirs });
    return;
  }
  let result;
  try {
    result = await storage.merge(valid, { tab, from });
  } catch (error) {
    toast(`Could not merge the changes from ${from}. ${plainError(error)} Save a sync file there and merge it here instead.`);
    return;
  }
  if (!result.related) {
    // The cached root was out of date; storage knows better.
    localRoot = '';
    await differentBoard(valid, from, { live, role, theirs: theirs || 'unknown' });
    return;
  }
  if (result.changed) {
    showSaved(result);
    speak(`Synced ${plural(result.incoming, 'change')} from ${from}.`);
    if (!live) toast(`Merged ${plural(result.incoming, 'change')} from ${from}. Changes made on both devices are kept.`);
  } else if (!live) {
    toast(`Nothing new in that file: this device already has all ${plural(valid.length, 'change')}.`);
  }
  if (!live && result.outgoing.length) {
    // The file lacked some of this device's changes; offer the way back.
    setTimeout(() => toast(`${from} lacks ${plural(result.outgoing.length, 'change')} from this device. Save a sync file here and merge it there.`), 7200);
  }
}

/**
 * Two boards with different beginnings cannot be merged. Over a link, the
 * device that joins decides; the one that showed the code keeps its board.
 * A file is always this device's own choice. Changes that keep arriving
 * while the question is open, or while the other board is being saved, are
 * held and go with it.
 * @param {any[]} ops
 * @param {string} from
 * @param {{ live: boolean, role?: 'host' | 'join', theirs: string }} options
 */
async function differentBoard(ops, from, { live, role, theirs }) {
  if (live && role === 'host') return;
  if (foreign) {
    if (live && foreign.root === theirs) foreign.ops.push(...ops);
    else if (!live) toast('Answer the question about the other board first.');
    return;
  }
  const held = { root: theirs, ops: [...ops] };
  foreign = held;
  let replace = false;
  try {
    replace = await confirmDialog({
      heading: 'Different boards',
      text: `This device and ${from} started from different boards, so they cannot be merged. Replace the board on this device with the one from ${from}? You can undo it from the message that follows.`,
      yes: 'Replace this board',
      no: live ? 'Unlink' : 'Cancel',
      danger: true,
    });
  } catch {
    replace = false;
  }
  if (!replace) {
    foreign = null;
    if (live) link.disconnect();
    return;
  }
  const count = held.ops.length;
  let adopted = false;
  try {
    adopted = await adoptFrom(held.ops.slice(), from, live);
  } finally {
    foreign = null;
  }
  // Anything that arrived while the other board was being saved.
  const late = held.ops.slice(count);
  if (adopted && late.length) await mergeFrom(late, from, { live, role, root: theirs === 'unknown' ? '' : theirs });
}

/**
 * Replaces this device's history with another one. Undo and redo are
 * cleared, because their steps belong to the board that was replaced.
 * @param {any[]} ops
 * @param {string} from
 * @param {boolean} live
 */
async function adoptFrom(ops, from, live) {
  if (travel.active()) travel.stop({ restoreFocus: false });
  let adopted;
  try {
    adopted = await storage.adopt(ops.filter(isOp), { tab, from });
  } catch (error) {
    toast(`Could not take the board from ${from}. ${plainError(error)} Link the devices again to retry.`);
    if (live) link.disconnect();
    return false;
  }
  localRoot = '';
  state.undo.length = 0;
  state.redo.length = 0;
  showSaved(adopted);
  toast(`This device now has the board from ${from}.`, {
    action: 'Undo',
    onAction: async () => {
      if (live) link.disconnect();
      const back = await storage.adopt(adopted.previous.ops, { tab, from: 'the earlier copy on this device' });
      localRoot = '';
      state.undo.length = 0;
      state.redo.length = 0;
      showSaved(back);
      toast('Your earlier board is back.');
    },
  });
  return true;
}

/** Shows a board that storage just saved outside dispatch(). @param {{ board: Board, rev: number, savedAt: number }} saved */
function showSaved(saved) {
  state.board = saved.board;
  state.rev = saved.rev;
  state.savedAt = saved.savedAt;
  state.savedBy = tab;
  if (!state.pending && !drag.active()) render({ animate: true });
  else state.reloadQueued = true;
  sync.announce(saved.rev);
  afterChange();
}

/** Thrown when someone cancels a passphrase prompt. */
class Cancelled extends Error {}

/**
 * Reads a JSON file, asking for the passphrase when it is protected.
 * @param {File} file
 */
async function readFile(file) {
  const text = await file.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('it is not a JSON file');
  }
  if (!isEncrypted(data)) return data;
  for (;;) {
    const passphrase = await askPassphrase({ heading: 'Protected file', intro: `${file.name} is protected with a passphrase.`, action: 'Open' });
    if (passphrase === null) throw new Cancelled();
    try {
      return await decrypt(data, passphrase);
    } catch (error) {
      // Ask again only for a wrong passphrase; a damaged file never opens.
      if (!(error instanceof WrongPassphrase)) throw error;
      toast(error.message);
    }
  }
}

/**
 * Downloads data as a JSON file, encrypted if the visitor asked for that.
 * Returns the file name, or '' when cancelled.
 * @param {unknown} data
 * @param {'board' | 'sync'} kind
 */
async function download(data, kind) {
  const protect = /** @type {HTMLInputElement | null} */ (els.hood.querySelector('[data-option="encrypt"]'))?.checked;
  let body = data;
  if (protect) {
    const passphrase = await askPassphrase({
      heading: 'Protect the file',
      intro: 'Anyone with the file and this passphrase can open it. Docket cannot recover a forgotten passphrase.',
      confirm: true,
      action: 'Protect and save',
    });
    if (passphrase === null) return '';
    body = await encrypt(data, passphrase);
  }
  const day = new Date().toISOString().slice(0, 10);
  const slug = state.board.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'board';
  const name = `docket-${slug}${kind === 'sync' ? '-sync' : ''}${protect ? '-protected' : ''}-${day}.json`;
  const url = URL.createObjectURL(new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' }));
  const anchor = h('a', { href: url, download: name, hidden: true });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return name;
}

/** Opens a shared board or a device link that arrived in the address. */
async function openFromHash() {
  const hash = location.hash;
  if (!hash.startsWith('#board=') && !hash.startsWith('#link=')) return;
  clearHash();
  if (hash.startsWith('#link=')) {
    link.openFlow(hash.slice('#link='.length));
    return;
  }
  let board;
  try {
    board = validateBoard(await readShareHash(hash));
  } catch {
    toast('That share link is damaged or incomplete.');
    return;
  }
  const open = await confirmDialog({
    heading: 'Open a shared board',
    text: `Someone shared “${board.title}” with ${plural(cardCount(board), 'card')}. Open it in place of the board on this device? Undo brings yours back.`,
    yes: 'Open shared board',
    no: 'Keep my board',
  });
  if (!open) return;
  // Opening a shared board is a change, so it happens in the present.
  if (travel.active()) travel.stop({ restoreFocus: false });
  const result = await dispatch({ type: 'board/replace', board, reason: 'shared' });
  if (result?.changed) toastUndo(`Opened “${board.title}”.`);
}

/** Takes the shared board or code out of the address, so a reload does not repeat it. */
function clearHash() {
  globalThis.history.replaceState(null, '', location.pathname + location.search);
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
function toastUndo(message, { sticky = false } = {}) {
  const item = state.undo.at(-1);
  toast(message, {
    sticky,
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
  return dismiss;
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

/** Plain words for the browser's own failures, by DOMException name. */
const BROWSER_ERRORS = {
  QuotaExceededError: 'The browser has no more room for this site.',
  NotAllowedError: 'The browser did not allow it.',
  SecurityError: 'The browser did not allow it.',
  NotFoundError: 'The file is no longer there.',
  NotReadableError: 'The file could not be read.',
  InvalidStateError: 'The connection closed before it finished.',
  AbortError: 'It stopped before it finished.',
  OperationError: 'The browser could not finish it.',
  DataError: 'The data was not in the form Docket expects.',
};

/**
 * A sentence for a message. Docket's own errors are already written for
 * people; the browser's (a DOMException, a TypeError) would show its
 * technical wording, so those get plain words instead.
 * @param {unknown} error
 */
function plainError(error) {
  if (error instanceof Error && error.constructor === Error && error.message) {
    return /[.!?]$/.test(error.message) ? error.message : `${error.message}.`;
  }
  const name = error instanceof Error ? error.name : '';
  return BROWSER_ERRORS[/** @type {keyof typeof BROWSER_ERRORS} */ (name)] || 'Something went wrong in the browser.';
}
