// @ts-check
/**
 * The board's history as data. Every saved change is kept as an operation
 * with a Lamport clock, and the board is whatever replaying them gives.
 *
 * That one idea pays three times:
 * - Time travel replays the operations up to any point.
 * - Flow insights read when each card entered each column.
 * - Two devices sync by swapping operations. Sorting the union by
 *   (clock, device, id) gives every device the same order, and apply() is
 *   pure and turns a stale step (moving a card the other device deleted)
 *   into a no-op, so both devices replay to the same board. That makes the
 *   log a conflict-free replicated data type, with no server to referee.
 */
import { apply, summarize, cardCount } from './store.js';

/** @typedef {import('./store.js').Board} Board */
/** @typedef {import('./store.js').Action} Action */
/** @typedef {{ id: string, clock: number, device: string, action: Action }} Op */
/** @typedef {{ at: number, verb: string, subject: string, detail: string, device: string }} Step */

export const EMPTY = Object.freeze({ title: '', columns: [], cards: {} });
const CHECKPOINT_EVERY = 64;
const DAY = 86400000;

/**
 * The order every device agrees on.
 * @param {Op} a @param {Op} b
 */
export function compareOps(a, b) {
  return a.clock - b.clock || compare(a.device, b.device) || compare(a.id, b.id);
}

/** @param {string} a @param {string} b */
function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Checks an operation from another device before it is trusted.
 * @param {any} op
 * @returns {op is Op}
 */
export function isOp(op) {
  return Boolean(op) && typeof op === 'object'
    && typeof op.id === 'string' && op.id.length <= 120
    && typeof op.device === 'string' && op.device.length <= 64
    && Number.isSafeInteger(op.clock) && op.clock >= 0
    && Boolean(op.action) && typeof op.action === 'object' && typeof op.action.type === 'string';
}

/**
 * Replays operations from an empty board.
 * @param {Op[]} ops sorted with compareOps
 * @param {number} [count] how many to replay; all by default
 * @returns {Board}
 */
export function replay(ops, count = ops.length) {
  /** @type {Board} */
  let board = EMPTY;
  for (let i = 0; i < count; i++) board = apply(board, ops[i].action).board;
  return board;
}

/**
 * The first operation of a history (clock 0). Two devices can merge only if
 * they share it. A live update that carries only new operations has no root:
 * it returns '' and counts as related.
 * @param {Op[]} ops
 */
export function rootOf(ops) {
  return ops.find((op) => op.clock === 0)?.id || '';
}

/**
 * Joins two histories. Returns the merged, sorted log, the operations each
 * side was missing and the board both sides now agree on.
 * @param {Op[]} local sorted
 * @param {Op[]} remote any order
 * @param {Board} [current] the board `local` adds up to. When every new
 *   operation sorts after the local ones (the usual case for a live link),
 *   they are applied to it instead of replaying the whole history.
 */
export function mergeOps(local, remote, current) {
  const known = new Set(local.map((op) => op.id));
  const incoming = [];
  const seen = new Set();
  for (const op of remote) {
    if (!isOp(op) || known.has(op.id) || seen.has(op.id)) continue;
    seen.add(op.id);
    incoming.push(op);
  }
  const remoteIds = new Set(remote.filter(isOp).map((op) => op.id));
  const outgoing = local.filter((op) => !remoteIds.has(op.id));
  incoming.sort(compareOps);
  const ops = incoming.length ? [...local, ...incoming].sort(compareOps) : local;
  const last = local[local.length - 1];
  if (current && incoming.length && (!last || compareOps(last, incoming[0]) < 0)) {
    let board = current;
    for (const op of incoming) board = apply(board, op.action).board;
    return { ops, incoming, outgoing, board };
  }
  return { ops, incoming, outgoing, board: replay(ops) };
}

/**
 * A scrubbable history: the board after any step, without keeping every
 * board in memory. Every 64th board is kept and the rest are replayed from
 * the nearest one.
 * @param {Op[]} ops sorted
 */
export function timeline(ops) {
  /** @type {Board[]} */
  const checkpoints = [EMPTY];
  /** @type {Step[]} */
  const steps = [];
  let board = /** @type {Board} */ (EMPTY);
  ops.forEach((op, i) => {
    const result = apply(board, op.action);
    steps.push({
      at: Number(op.action.at) || 0,
      device: op.device,
      ...(result.changed ? summarize(op.action, board, result.board) : { verb: 'No change', subject: '', detail: 'already undone elsewhere' }),
    });
    board = result.board;
    if ((i + 1) % CHECKPOINT_EVERY === 0) checkpoints.push(board);
  });

  return {
    /** How many steps there are; boardAt(length) is the board now. */
    length: ops.length,
    steps,
    /**
     * The board after the first `count` steps.
     * @param {number} count
     */
    boardAt(count) {
      const n = Math.max(0, Math.min(ops.length, Math.trunc(count)));
      const base = Math.floor(n / CHECKPOINT_EVERY);
      let at = checkpoints[base];
      for (let i = base * CHECKPOINT_EVERY; i < n; i++) at = apply(at, ops[i].action).board;
      return at;
    },
  };
}

/* ---------- Flow insights ---------- */

/**
 * @typedef {{
 *   columns: { id: string, title: string, cards: number, avgDays: number | null, samples: number }[],
 *   done: { id: string, title: string } | null,
 *   cycle: { avgDays: number | null, medianDays: number | null, samples: number },
 *   throughput: { day: number, count: number }[],
 *   flow: { day: number, counts: number[] }[],
 *   aging: { cardId: string, title: string, column: string, days: number }[],
 *   total: number,
 *   since: number,
 *   ages: Record<string, number>,
 * }} Insights
 */

/**
 * Works out how cards flow across the board from its history. The column named
 * like Done counts as done (see doneColumn). Times of 0 (the shared sample
 * cards) are unknown and left out.
 * @param {Op[]} ops sorted
 * @param {{ now?: number, days?: number }} [options]
 * @returns {Insights}
 */
/** Column titles that mean finished, in English. */
const DONE_NAME = /\b(done|finished|complete|completed|shipped|closed|resolved)\b/i;

/**
 * The column that counts as done: the last one named like Done, or else the
 * last column. A column added after Done (Waiting on others, Archive) no
 * longer turns every finished card back into work in progress.
 * @param {Board} board
 */
export function doneColumn(board) {
  const named = board.columns.filter((c) => DONE_NAME.test(c.title));
  return named.at(-1) || board.columns.at(-1) || null;
}

export function insights(ops, { now = Date.now(), days = 14 } = {}) {
  /** @type {Map<string, { columnId: string, since: number, created: number, doneAt: number }>} */
  const where = new Map();
  /** @type {Map<string, { total: number, n: number }>} */
  const stay = new Map();
  /** @type {number[]} */
  const cycles = [];
  /** @type {number[]} */
  const doneTimes = [];
  /** @type {{ at: number, counts: Map<string, number> }[]} */
  const samples = [];

  let board = /** @type {Board} */ (EMPTY);
  let since = 0;

  for (const op of ops) {
    const at = Number(op.action.at) || 0;
    const result = apply(board, op.action);
    if (!result.changed) continue;
    const before = board;
    board = result.board;
    if (at && !since) since = at;
    const doneId = doneColumn(board)?.id;

    // Compare where each card sits before and after this step.
    const after = locations(board);
    for (const [cardId, place] of where) {
      const next = after.get(cardId);
      if (next === place.columnId) continue;
      if (place.since && at) {
        const s = stay.get(place.columnId) || { total: 0, n: 0 };
        s.total += at - place.since;
        s.n++;
        stay.set(place.columnId, s);
      }
      if (next === undefined) {
        where.delete(cardId);
      } else {
        place.columnId = next;
        place.since = at;
        if (next === doneId && !place.doneAt && at) {
          place.doneAt = at;
          doneTimes.push(at);
          if (place.created) cycles.push(at - place.created);
        }
      }
    }
    for (const [cardId, columnId] of after) {
      if (where.has(cardId)) continue;
      const created = before.cards[cardId] ? 0 : (board.cards[cardId]?.createdAt || at);
      where.set(cardId, { columnId, since: at, created: created > 0 ? created : 0, doneAt: 0 });
    }
    if (at) samples.push({ at, counts: counts(board) });
  }

  const start = startOfDay(now) - (days - 1) * DAY;
  /** @type {{ day: number, count: number }[]} */
  const throughput = [];
  /** @type {{ day: number, counts: number[] }[]} */
  const flow = [];
  let sample = -1;
  for (let d = 0; d < days; d++) {
    const day = start + d * DAY;
    const end = day + DAY;
    throughput.push({ day, count: doneTimes.filter((t) => t >= day && t < end).length });
    while (sample + 1 < samples.length && samples[sample + 1].at < end) sample++;
    const known = sample >= 0 ? samples[sample].counts : new Map();
    flow.push({ day, counts: board.columns.map((c) => known.get(c.id) || 0) });
  }

  const sorted = [...cycles].sort((a, b) => a - b);
  const toDays = (/** @type {number} */ ms) => ms / DAY;
  const done = board.columns.length > 1 ? doneColumn(board) : null;
  const aging = [];
  for (const [cardId, place] of where) {
    const index = board.columns.findIndex((c) => c.id === place.columnId);
    if (index <= 0 || board.columns[index].id === done?.id || !place.since) continue;
    aging.push({ cardId, title: board.cards[cardId]?.title || '', column: board.columns[index].title, days: toDays(now - place.since) });
  }
  aging.sort((a, b) => b.days - a.days);
  /** @type {Record<string, number>} */
  const ages = {};
  for (const [cardId, place] of where) if (place.since) ages[cardId] = toDays(now - place.since);

  return {
    columns: board.columns.map((c) => {
      const s = stay.get(c.id);
      const open = [...where.values()].filter((p) => p.columnId === c.id && p.since);
      const total = (s ? s.total : 0) + open.reduce((sum, p) => sum + (now - p.since), 0);
      const n = (s ? s.n : 0) + open.length;
      return { id: c.id, title: c.title, cards: c.cardIds.length, avgDays: n ? toDays(total / n) : null, samples: n };
    }),
    done: done ? { id: done.id, title: done.title } : null,
    cycle: {
      avgDays: sorted.length ? toDays(sorted.reduce((a, b) => a + b, 0) / sorted.length) : null,
      medianDays: sorted.length ? toDays(sorted[Math.floor((sorted.length - 1) / 2)] / 2 + sorted[Math.ceil((sorted.length - 1) / 2)] / 2) : null,
      samples: sorted.length,
    },
    throughput,
    flow,
    aging: aging.slice(0, 5),
    total: cardCount(board),
    since,
    ages,
  };
}

/** @param {Board} board */
function locations(board) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const column of board.columns) for (const id of column.cardIds) map.set(id, column.id);
  return map;
}

/** @param {Board} board */
function counts(board) {
  /** @type {Map<string, number>} */
  const map = new Map();
  for (const column of board.columns) map.set(column.id, column.cardIds.length);
  return map;
}

/** @param {number} time */
export function startOfDay(time) {
  const d = new Date(time);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
