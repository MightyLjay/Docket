// @ts-check
/**
 * The board model: plain data and pure functions, with no DOM and no storage.
 *
 * Every change is an action. apply() returns the next board and the action
 * that reverses it, so undo is just another action. That keeps undo correct
 * when several tabs edit the same board: undoing your move does not roll back
 * a card someone added in another tab.
 */

/** @typedef {{ id: string, title: string, notes: string, createdAt: number, updatedAt: number }} Card */
/** @typedef {{ id: string, title: string, cardIds: string[] }} Column */
/** @typedef {{ title: string, columns: Column[], cards: Record<string, Card> }} Board */
/** @typedef {{ type: string, at?: number, [key: string]: any }} Action */
/** @typedef {{ board: Board, inverse: Action | null, changed: boolean }} Result */
/** @typedef {{ verb: string, subject: string, detail: string }} Summary */

export const LIMITS = Object.freeze({
  boardTitle: 60,
  columnTitle: 40,
  cardTitle: 200,
  notes: 5000,
  columns: 12,
  cards: 2000,
});

/**
 * @param {Board} board
 * @param {Action} action
 * @returns {Result}
 */
export function apply(board, action) {
  // Actions can come from another device or a file, so ids are checked here
  // as well as where they are made.
  if (!action || typeof action !== 'object' || !idsAreValid(action)) return unchanged(board);
  switch (action.type) {
    case 'card/add': return addCard(board, action);
    case 'card/edit': return editCard(board, action);
    case 'card/move': return moveCard(board, action);
    case 'card/delete': return deleteCard(board, action);
    case 'column/add': return addColumn(board, action);
    case 'column/rename': return renameColumn(board, action);
    case 'column/move': return moveColumn(board, action);
    case 'column/delete': return deleteColumn(board, action);
    case 'board/rename': return renameBoard(board, action);
    case 'board/replace': return replaceBoard(board, action);
    case 'batch': return batch(board, action);
    default: return unchanged(board);
  }
}

/** @param {any} action */
function idsAreValid(action) {
  for (const key of ['cardId', 'columnId', 'toColumnId']) {
    if (action[key] !== undefined && !isId(action[key])) return false;
  }
  if (action.card !== undefined && !(action.card && isId(action.card.id))) return false;
  if (action.column !== undefined && !(action.column && isId(action.column.id))) return false;
  return true;
}

/** @param {Board} board @returns {Result} */
function unchanged(board) {
  return { board, inverse: null, changed: false };
}

/* ---------- Cards ---------- */

/** @param {Board} board @param {Action} action @returns {Result} */
function addCard(board, { card, columnId, index, at }) {
  const column = board.columns.find((c) => c.id === columnId);
  if (!column || !card || Object.hasOwn(board.cards, card.id)) return unchanged(board);
  if (Object.keys(board.cards).length >= LIMITS.cards) return unchanged(board);
  const title = cleanLine(card.title, LIMITS.cardTitle);
  if (!title) return unchanged(board);
  const time = at ?? 0;
  /** @type {Card} */
  const next = {
    id: card.id,
    title,
    notes: cleanText(card.notes, LIMITS.notes),
    createdAt: finite(card.createdAt, time),
    updatedAt: finite(card.updatedAt, time),
  };
  const cardIds = insertAt(column.cardIds, next.id, index ?? column.cardIds.length);
  return {
    board: {
      ...board,
      columns: replaceColumn(board.columns, { ...column, cardIds }),
      cards: { ...board.cards, [next.id]: next },
    },
    inverse: { type: 'card/delete', cardId: next.id },
    changed: true,
  };
}

/** @param {Board} board @param {Action} action @returns {Result} */
function editCard(board, { cardId, changes, at }) {
  const card = board.cards[cardId];
  if (!card || !changes) return unchanged(board);
  /** @type {Partial<Card>} */
  const before = {};
  const next = { ...card };
  if (changes.title !== undefined) {
    const title = cleanLine(changes.title, LIMITS.cardTitle);
    if (title && title !== card.title) {
      before.title = card.title;
      next.title = title;
    }
  }
  if (changes.notes !== undefined) {
    const notes = cleanText(changes.notes, LIMITS.notes);
    if (notes !== card.notes) {
      before.notes = card.notes;
      next.notes = notes;
    }
  }
  if (!Object.keys(before).length) return unchanged(board);
  next.updatedAt = at ?? card.updatedAt;
  return {
    board: { ...board, cards: { ...board.cards, [cardId]: next } },
    inverse: { type: 'card/edit', cardId, changes: before },
    changed: true,
  };
}

/** @param {Board} board @param {Action} action @returns {Result} */
function moveCard(board, { cardId, toColumnId, toIndex }) {
  const from = locate(board, cardId);
  const target = board.columns.find((c) => c.id === toColumnId);
  if (!from || !target) return unchanged(board);
  const source = board.columns[from.columnIndex];
  const sourceIds = source.cardIds.filter((id) => id !== cardId);

  if (source.id === target.id) {
    const cardIds = insertAt(sourceIds, cardId, toIndex);
    if (sameList(cardIds, source.cardIds)) return unchanged(board);
    return {
      board: { ...board, columns: replaceColumn(board.columns, { ...source, cardIds }) },
      inverse: { type: 'card/move', cardId, toColumnId: source.id, toIndex: from.index },
      changed: true,
    };
  }

  const targetIds = insertAt(target.cardIds, cardId, toIndex);
  const columns = replaceColumn(
    replaceColumn(board.columns, { ...source, cardIds: sourceIds }),
    { ...target, cardIds: targetIds },
  );
  return {
    board: { ...board, columns },
    inverse: { type: 'card/move', cardId, toColumnId: source.id, toIndex: from.index },
    changed: true,
  };
}

/** @param {Board} board @param {Action} action @returns {Result} */
function deleteCard(board, { cardId }) {
  const from = locate(board, cardId);
  if (!from) return unchanged(board);
  const column = board.columns[from.columnIndex];
  const card = board.cards[cardId];
  const cards = { ...board.cards };
  delete cards[cardId];
  return {
    board: {
      ...board,
      columns: replaceColumn(board.columns, { ...column, cardIds: column.cardIds.filter((id) => id !== cardId) }),
      cards,
    },
    inverse: { type: 'card/add', card: { ...card }, columnId: column.id, index: from.index },
    changed: true,
  };
}

/* ---------- Columns ---------- */

/** @param {Board} board @param {Action} action @returns {Result} */
function addColumn(board, { column, index, cards = [] }) {
  if (!column) return unchanged(board);
  if (board.columns.length >= LIMITS.columns) return unchanged(board);
  if (board.columns.some((c) => c.id === column.id)) return unchanged(board);
  const title = cleanLine(column.title, LIMITS.columnTitle) || 'Untitled';
  const nextCards = { ...board.cards };
  let count = Object.keys(nextCards).length;
  /** @type {string[]} */
  const cardIds = [];
  for (const card of Array.isArray(cards) ? cards : []) {
    if (!card || !isId(card.id) || Object.hasOwn(nextCards, card.id) || count >= LIMITS.cards) continue;
    const cardTitle = cleanLine(card.title, LIMITS.cardTitle);
    if (!cardTitle) continue;
    nextCards[card.id] = {
      id: card.id,
      title: cardTitle,
      notes: cleanText(card.notes, LIMITS.notes),
      createdAt: finite(card.createdAt, 0),
      updatedAt: finite(card.updatedAt, 0),
    };
    cardIds.push(card.id);
    count++;
  }
  return {
    board: {
      ...board,
      columns: insertAt(board.columns, { id: column.id, title, cardIds }, index ?? board.columns.length),
      cards: nextCards,
    },
    inverse: { type: 'column/delete', columnId: column.id },
    changed: true,
  };
}

/** @param {Board} board @param {Action} action @returns {Result} */
function renameColumn(board, { columnId, title }) {
  const column = board.columns.find((c) => c.id === columnId);
  const clean = cleanLine(title, LIMITS.columnTitle);
  if (!column || !clean || clean === column.title) return unchanged(board);
  return {
    board: { ...board, columns: replaceColumn(board.columns, { ...column, title: clean }) },
    inverse: { type: 'column/rename', columnId, title: column.title },
    changed: true,
  };
}

/** @param {Board} board @param {Action} action @returns {Result} */
function moveColumn(board, { columnId, toIndex }) {
  const fromIndex = board.columns.findIndex((c) => c.id === columnId);
  if (fromIndex < 0) return unchanged(board);
  const rest = board.columns.filter((c) => c.id !== columnId);
  const columns = insertAt(rest, board.columns[fromIndex], toIndex);
  if (columns.every((c, i) => c === board.columns[i])) return unchanged(board);
  return {
    board: { ...board, columns },
    inverse: { type: 'column/move', columnId, toIndex: fromIndex },
    changed: true,
  };
}

/** @param {Board} board @param {Action} action @returns {Result} */
function deleteColumn(board, { columnId }) {
  const index = board.columns.findIndex((c) => c.id === columnId);
  if (index < 0 || board.columns.length <= 1) return unchanged(board);
  const column = board.columns[index];
  const cards = { ...board.cards };
  const removed = column.cardIds.map((id) => board.cards[id]).filter(Boolean);
  for (const id of column.cardIds) delete cards[id];
  return {
    board: { ...board, columns: board.columns.filter((c) => c.id !== columnId), cards },
    inverse: {
      type: 'column/add',
      column: { id: column.id, title: column.title },
      index,
      cards: removed.map((card) => ({ ...card })),
    },
    changed: true,
  };
}

/* ---------- Board ---------- */

/** @param {Board} board @param {Action} action @returns {Result} */
function renameBoard(board, { title }) {
  const clean = cleanLine(title, LIMITS.boardTitle);
  if (!clean || clean === board.title) return unchanged(board);
  return {
    board: { ...board, title: clean },
    inverse: { type: 'board/rename', title: board.title },
    changed: true,
  };
}

/** @param {Board} board @param {Action} action @returns {Result} */
function replaceBoard(board, action) {
  if (!action.board || action.board === board) return unchanged(board);
  let next;
  try {
    next = validateBoard(action.board, action.at ?? 0);
  } catch {
    return unchanged(board);
  }
  return {
    board: next,
    inverse: { type: 'board/replace', board, reason: 'restore' },
    changed: true,
  };
}

/**
 * Several changes saved, journalled and undone as one: the assistant's new
 * cards, for example. Steps that change nothing are dropped.
 * @param {Board} board @param {Action} action @returns {Result}
 */
function batch(board, { actions, at, label }) {
  if (!Array.isArray(actions)) return unchanged(board);
  let next = board;
  /** @type {Action[]} */
  const inverses = [];
  for (const step of actions) {
    if (!step || step.type === 'batch') continue;
    const result = apply(next, { ...step, at: step.at ?? at });
    if (!result.changed || !result.inverse) continue;
    next = result.board;
    inverses.unshift(result.inverse);
  }
  if (!inverses.length) return unchanged(board);
  return {
    board: next,
    inverse: { type: 'batch', actions: inverses, label: label ? `Undo: ${label}` : undefined, undoes: true },
    changed: true,
  };
}

/**
 * The steps that turn one board into another. Saving a whole-board change
 * (import, reset, restoring a past version) as these steps, not as a single
 * replacement, lets it merge with changes made meanwhile on another device:
 * a card added there survives an import here unless the import removed it.
 * Returns null when the steps cannot reproduce the target exactly.
 * @param {Board} before
 * @param {Board} after
 * @returns {Action[] | null}
 */
export function replaceSteps(before, after) {
  /** @type {Action[]} */
  const steps = [];
  const had = new Set(before.columns.map((c) => c.id));
  const keeps = new Set(after.columns.map((c) => c.id));
  const placed = new Set(after.columns.flatMap((c) => c.cardIds));
  for (const column of after.columns) {
    if (!had.has(column.id)) steps.push({ type: 'column/add', column: { id: column.id, title: column.title } });
  }
  for (const id of Object.keys(before.cards)) {
    if (!placed.has(id) || !after.cards[id]) steps.push({ type: 'card/delete', cardId: id });
  }
  for (const column of after.columns) {
    column.cardIds.forEach((id, index) => {
      const card = after.cards[id];
      if (!card) return;
      if (before.cards[id]) steps.push({ type: 'card/move', cardId: id, toColumnId: column.id, toIndex: index });
      else steps.push({ type: 'card/add', card: { ...card }, columnId: column.id, index });
    });
  }
  for (const column of before.columns) {
    if (!keeps.has(column.id)) steps.push({ type: 'column/delete', columnId: column.id });
  }
  after.columns.forEach((column, index) => {
    steps.push({ type: 'column/rename', columnId: column.id, title: column.title });
    steps.push({ type: 'column/move', columnId: column.id, toIndex: index });
  });
  for (const id of placed) {
    const was = before.cards[id];
    const now = after.cards[id];
    if (was && now && (was.title !== now.title || was.notes !== now.notes)) {
      steps.push({ type: 'card/edit', cardId: id, changes: { title: now.title, notes: now.notes } });
    }
  }
  steps.push({ type: 'board/rename', title: after.title });

  const result = apply(before, { type: 'batch', actions: steps });
  return sameShape(result.board, after) ? steps : null;
}

/** @param {Board} a @param {Board} b */
function sameShape(a, b) {
  if (a.title !== b.title || a.columns.length !== b.columns.length) return false;
  for (let i = 0; i < a.columns.length; i++) {
    const x = a.columns[i];
    const y = b.columns[i];
    if (x.id !== y.id || x.title !== y.title || !sameList(x.cardIds, y.cardIds)) return false;
  }
  const ids = Object.keys(b.cards);
  if (Object.keys(a.cards).length !== ids.length) return false;
  return ids.every((id) => a.cards[id] && a.cards[id].title === b.cards[id].title && a.cards[id].notes === b.cards[id].notes);
}

/* ---------- Queries ---------- */

/**
 * Where a card sits.
 * @param {Board} board
 * @param {string} cardId
 * @returns {{ columnIndex: number, index: number } | null}
 */
export function locate(board, cardId) {
  for (let columnIndex = 0; columnIndex < board.columns.length; columnIndex++) {
    const index = board.columns[columnIndex].cardIds.indexOf(cardId);
    if (index >= 0) return { columnIndex, index };
  }
  return null;
}

/** @param {Board} board */
export function cardCount(board) {
  return board.columns.reduce((sum, column) => sum + column.cardIds.length, 0);
}

/**
 * Case- and accent-insensitive search over a card's title and notes.
 * @param {Card} card
 * @param {string} query
 */
export function matches(card, query) {
  const needle = fold(query).trim();
  if (!needle) return true;
  const haystack = fold(`${card.title}\n${card.notes}`);
  return needle.split(/\s+/).every((word) => haystack.includes(word));
}

/** @param {string} text */
function fold(text) {
  return String(text).normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/* ---------- Journal wording ---------- */

/**
 * A short, human description of a change, for the journal and announcements.
 * @param {Action} action
 * @param {Board} before
 * @param {Board} after
 * @returns {Summary}
 */
export function summarize(action, before, after) {
  const columnTitle = (/** @type {Board} */ board, /** @type {string} */ id) =>
    (board.columns.find((c) => c.id === id) || { title: '' }).title;
  const columnOf = (/** @type {Board} */ board, /** @type {string} */ cardId) => {
    const at = locate(board, cardId);
    return at ? board.columns[at.columnIndex].title : '';
  };
  switch (action.type) {
    case 'card/add':
      return { verb: 'Added', subject: after.cards[action.card.id]?.title ?? '', detail: `to ${columnTitle(after, action.columnId)}` };
    case 'card/edit': {
      const fields = ['title', 'notes'].filter((key) => action.changes && action.changes[key] !== undefined);
      return {
        verb: 'Edited',
        subject: after.cards[action.cardId]?.title ?? '',
        detail: fields.length === 2 ? 'title and notes' : fields[0] || '',
      };
    }
    case 'card/move': {
      const from = columnOf(before, action.cardId);
      const to = columnOf(after, action.cardId);
      const title = after.cards[action.cardId]?.title ?? '';
      if (from === to) {
        const at = locate(after, action.cardId);
        return { verb: 'Reordered', subject: title, detail: `${to}, position ${at ? at.index + 1 : ''}` };
      }
      return { verb: 'Moved', subject: title, detail: `${from} → ${to}` };
    }
    case 'card/delete':
      return { verb: 'Deleted', subject: before.cards[action.cardId]?.title ?? '', detail: `from ${columnOf(before, action.cardId)}` };
    case 'column/add': {
      const count = (action.cards || []).length;
      return { verb: 'Added column', subject: columnTitle(after, action.column.id), detail: count ? plural(count, 'card') : '' };
    }
    case 'column/rename':
      return { verb: 'Renamed column', subject: columnTitle(after, action.columnId), detail: `was ${columnTitle(before, action.columnId)}` };
    case 'column/move': {
      const index = after.columns.findIndex((c) => c.id === action.columnId);
      return { verb: 'Moved column', subject: columnTitle(after, action.columnId), detail: `to position ${index + 1}` };
    }
    case 'column/delete': {
      const column = before.columns.find((c) => c.id === action.columnId);
      return { verb: 'Deleted column', subject: column ? column.title : '', detail: plural(column ? column.cardIds.length : 0, 'card') };
    }
    case 'board/rename':
      return { verb: 'Renamed board', subject: after.title, detail: `was ${before.title}` };
    case 'batch': {
      if (action.reason) return summarize({ ...action, type: 'board/replace' }, before, after);
      const steps = (action.actions || []).filter(Boolean);
      const count = (/** @type {string} */ type) => steps.filter((/** @type {Action} */ step) => step.type === type).length;
      if (steps.length && count('card/add') === steps.length) {
        const columns = new Set(steps.map((/** @type {Action} */ step) => step.columnId));
        const detail = columns.size === 1 ? `to ${columnTitle(after, steps[0].columnId)}` : `to ${plural(columns.size, 'column')}`;
        return { verb: 'Added', subject: plural(steps.length, 'card'), detail };
      }
      if (steps.length && count('card/delete') === steps.length) {
        return { verb: 'Removed', subject: plural(steps.length, 'card'), detail: '' };
      }
      return { verb: 'Made', subject: plural(steps.length, 'change'), detail: action.label || '' };
    }
    case 'board/replace':
      return {
        verb: action.reason === 'import' ? 'Imported board'
          : action.reason === 'reset' ? 'Reset board'
          : action.reason === 'empty' ? 'Removed every card from'
          : action.reason === 'shared' ? 'Opened shared board'
          : action.reason === 'history' ? 'Went back to an earlier version'
          : action.reason === 'genesis' ? 'Started board'
          : 'Restored board',
        subject: after.title,
        detail: plural(cardCount(after), 'card'),
      };
    default:
      return { verb: 'Changed', subject: '', detail: '' };
  }
}

/** @param {number} n @param {string} word */
export function plural(n, word) {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}

/* ---------- Import and validation ---------- */

/**
 * Checks and repairs a board from storage or an imported file. Throws an Error
 * with a message fit to show the visitor when the data is not a board at all.
 * @param {any} data
 * @param {number} [now]
 * @returns {Board}
 */
export function validateBoard(data, now = Date.now()) {
  const source = data && data.format === 'docket' ? data.board : data;
  if (!source || typeof source !== 'object' || !Array.isArray(source.columns) || !source.cards || typeof source.cards !== 'object') {
    throw new Error('This file is not a Docket board.');
  }
  if (!source.columns.length) throw new Error('This board has no columns.');
  if (source.columns.length > LIMITS.columns) throw new Error(`Docket boards have at most ${LIMITS.columns} columns.`);

  /** @type {Set<string>} */
  const seenColumns = new Set();
  /** @type {Set<string>} */
  const seenCards = new Set();
  /** @type {Record<string, Card>} */
  const cards = {};
  /** @type {Column[]} */
  const columns = [];

  for (const raw of source.columns) {
    if (!raw || !isId(raw.id) || seenColumns.has(raw.id)) continue;
    seenColumns.add(raw.id);
    /** @type {string[]} */
    const cardIds = [];
    for (const id of Array.isArray(raw.cardIds) ? raw.cardIds : []) {
      const card = isId(id) && Object.hasOwn(source.cards, id) ? source.cards[id] : null;
      if (seenCards.has(id) || !card || typeof card !== 'object') continue;
      const title = cleanLine(card.title, LIMITS.cardTitle);
      if (!title) continue;
      if (seenCards.size >= LIMITS.cards) break;
      seenCards.add(id);
      cards[id] = {
        id,
        title,
        notes: cleanText(card.notes, LIMITS.notes),
        createdAt: finite(card.createdAt, now),
        updatedAt: finite(card.updatedAt, now),
      };
      cardIds.push(id);
    }
    columns.push({ id: raw.id, title: cleanLine(raw.title, LIMITS.columnTitle) || 'Untitled', cardIds });
  }
  if (!columns.length) throw new Error('This board has no usable columns.');
  return { title: cleanLine(source.title, LIMITS.boardTitle) || 'My board', columns, cards };
}

/**
 * The file a board is exported as.
 * @param {Board} board
 * @param {number} [now]
 */
export function exportBoard(board, now = Date.now()) {
  return { format: 'docket', version: 1, exportedAt: new Date(now).toISOString(), board };
}

/* ---------- The first-visit board ---------- */

/**
 * Ids for the sample board that are the same on every device, so two fresh
 * devices start from the same history and can sync without a conflict.
 * @returns {() => string}
 */
export function sampleIds() {
  let n = 0;
  return () => `sample-${++n}`;
}

/**
 * Sample cards that teach the features. They read as samples on purpose.
 * @param {() => string} makeId
 * @param {number} [now]
 * @returns {Board}
 */
export function sampleBoard(makeId, now = Date.now()) {
  /** @type {Record<string, Card>} */
  const cards = {};
  const make = (/** @type {string} */ title, /** @type {string} */ notes) => {
    const id = makeId();
    cards[id] = { id, title, notes, createdAt: now, updatedAt: now };
    return id;
  };
  return {
    title: 'My board',
    columns: [
      {
        id: makeId(),
        title: 'To do',
        cardIds: [
          make('Drag this card to Doing', 'With a keyboard: focus the card, press Space, move it with the arrow keys and press Space again to drop it. On a touchscreen: press and hold, then drag.'),
          make('Open Docket in a second tab', 'Put the two tabs side by side and move a card in one of them. The other tab follows straight away, without a server.'),
          make('Go offline and reload', 'Turn off Wi-Fi, or tick Offline in your browser’s developer tools, then reload. Docket keeps working and nothing is lost.'),
        ],
      },
      {
        id: makeId(),
        title: 'Doing',
        cardIds: [
          make('Open Under the hood', 'It shows what is saved on this device, what is cached for offline use, how many tabs are open, and a journal of every change.'),
        ],
      },
      {
        id: makeId(),
        title: 'Done',
        cardIds: [
          make('Every change is saved as you make it', 'Undo with Ctrl+Z (⌘Z on a Mac) and redo with Ctrl+Shift+Z (⌘⇧Z).'),
          make('These cards are samples', 'Edit or delete them, or reset the board from Under the hood.'),
        ],
      },
    ],
    cards,
  };
}

/* ---------- Helpers ---------- */

/**
 * Ids become element ids and attribute values, so only plain ones are allowed.
 * @param {unknown} value
 * @returns {value is string}
 */
export function isId(value) {
  // Names like __proto__ or constructor would reach Object.prototype.
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value) && !(value in Object.prototype);
}

/**
 * @template T
 * @param {readonly T[]} list
 * @param {T} item
 * @param {number} index
 * @returns {T[]}
 */
function insertAt(list, item, index) {
  const at = Math.max(0, Math.min(list.length, Number.isFinite(index) ? Math.trunc(index) : list.length));
  return [...list.slice(0, at), item, ...list.slice(at)];
}

/** @param {Column[]} columns @param {Column} column */
function replaceColumn(columns, column) {
  return columns.map((c) => (c.id === column.id ? column : c));
}

/** @param {string[]} a @param {string[]} b */
function sameList(a, b) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** @param {unknown} value @param {number} max */
export function cleanLine(value, max) {
  // Cut long input before the work below, so a huge value costs nothing.
  const text = (typeof value === 'string' ? value.slice(0, max * 4) : typeof value === 'number' ? String(value) : '').replace(/\s+/g, ' ').trim();
  return Array.from(text).slice(0, max).join('').trim();
}

/** @param {unknown} value @param {number} max */
export function cleanText(value, max) {
  const text = (typeof value === 'string' ? value.slice(0, max * 2 + 2) : '').replace(/\r\n?/g, '\n').trim();
  return Array.from(text).slice(0, max).join('').trim();
}

/** @param {unknown} value @param {number} fallback */
function finite(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
