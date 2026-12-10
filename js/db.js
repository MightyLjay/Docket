// @ts-check
/**
 * Storage. The board lives in IndexedDB as one record with a revision number,
 * and every change runs as a single read-apply-write transaction. IndexedDB
 * runs overlapping read-write transactions one at a time, across every tab of
 * this site, so two tabs changing the board at once can never overwrite each
 * other: the second change is applied to the result of the first.
 *
 * When IndexedDB is unavailable (some private modes, or storage blocked by
 * the browser), MemoryStorage keeps the same interface and says so.
 */
import { apply, summarize, validateBoard, plural } from './store.js';
import { compareOps, isOp, mergeOps, rootOf } from './history.js';

/** @typedef {import('./store.js').Board} Board */
/** @typedef {import('./store.js').Action} Action */
/** @typedef {{ board: Board, rev: number, savedAt: number }} Snapshot */
/** @typedef {{ seq?: number, rev: number, at: number, tab: string, via: string, verb: string, subject: string, detail: string }} Entry */
/** @typedef {import('./history.js').Op} Op */
/** @typedef {Snapshot & { changed: boolean, inverse: Action | null, entry: Entry | null, op: Op | null }} CommitResult */
/** @typedef {Snapshot & { changed: boolean, related: boolean, incoming: number, outgoing: Op[], entry: Entry | null }} MergeResult */

const DB_NAME = 'docket';
const DB_VERSION = 2;
const JOURNAL_LIMIT = 200;

/**
 * @param {{ onVersionChange?: () => void }} [options]
 * @returns {Promise<IdbStorage | MemoryStorage>}
 */
export async function openStorage(options = {}) {
  try {
    const db = await openDatabase();
    db.onversionchange = () => {
      db.close();
      options.onVersionChange?.();
    };
    return new IdbStorage(db);
  } catch (error) {
    return new MemoryStorage(error instanceof Error ? error.message : String(error));
  }
}

/** @returns {Promise<IDBDatabase>} */
function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in globalThis)) {
      reject(new Error('This browser has no IndexedDB.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('journal')) db.createObjectStore('journal', { keyPath: 'seq', autoIncrement: true });
      // Version 2: every change as an operation, for time travel and device sync.
      if (!db.objectStoreNames.contains('ops')) db.createObjectStore('ops', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB could not be opened.'));
    request.onblocked = () => reject(new Error('Another tab is upgrading Docket. Close it and reload.'));
  });
}

class IdbStorage {
  /** @param {IDBDatabase} db */
  constructor(db) {
    this.db = db;
    this.persistent = true;
    this.reason = '';
  }

  /**
   * Returns the saved board, creating it on the first visit. Two tabs opened
   * at once both run this, but only the first creates the board.
   * @param {() => Board} createBoard
   * @returns {Promise<Snapshot>}
   */
  init(createBoard) {
    return this.#transaction(['meta', 'ops'], 'readwrite', (tx, done) => {
      const store = tx.objectStore('meta');
      const ops = tx.objectStore('ops');
      const get = store.get('board');
      const device = store.get('device');
      const count = ops.count();
      count.onsuccess = () => {
        if (!device.result) store.put(newDeviceId(), 'device');
        let saved = readSnapshot(get.result);
        if (!saved) {
          saved = { board: createBoard(), rev: 1, savedAt: Date.now() };
          store.put(saved, 'board');
        }
        // A board saved before version 2 starts its history where it stands.
        if (!count.result) ops.put(genesis(saved.board));
        done(saved);
      };
    });
  }

  /** This device's id and the newest clock it has seen. @returns {Promise<{ device: string, clock: number }>} */
  identity() {
    return this.#transaction(['meta'], 'readonly', (tx, done) => {
      const store = tx.objectStore('meta');
      const device = store.get('device');
      const clock = store.get('clock');
      clock.onsuccess = () => done({ device: String(device.result || ''), clock: Number(clock.result) || 0 });
    });
  }

  /**
   * A small setting kept beside the board, such as the file Docket saves to.
   * @param {string} name
   * @returns {Promise<any>}
   */
  getSetting(name) {
    return this.#transaction(['meta'], 'readonly', (tx, done) => {
      const get = tx.objectStore('meta').get(`setting:${name}`);
      get.onsuccess = () => done(get.result ?? null);
    });
  }

  /** @param {string} name @param {any} value */
  setSetting(name, value) {
    return this.#transaction(['meta'], 'readwrite', (tx, done) => {
      const store = tx.objectStore('meta');
      if (value === null || value === undefined) store.delete(`setting:${name}`);
      else store.put(value, `setting:${name}`);
      done(undefined);
    });
  }

  /** Every operation, in the order all devices agree on. @returns {Promise<Op[]>} */
  ops() {
    return this.#transaction(['ops'], 'readonly', (tx, done) => {
      const all = tx.objectStore('ops').getAll();
      all.onsuccess = () => done(/** @type {Op[]} */ (all.result).filter(isOp).sort(compareOps));
    });
  }

  /**
   * Adds operations from another device and replays the board, in one
   * transaction. Histories that do not share a first operation are not merged.
   * @param {Op[]} remote
   * @param {{ tab: string, from: string }} meta
   * @returns {Promise<MergeResult>}
   */
  merge(remote, meta) {
    return this.#transaction(['meta', 'ops', 'journal'], 'readwrite', (tx, done) => {
      const store = tx.objectStore('meta');
      const opsStore = tx.objectStore('ops');
      const get = store.get('board');
      const clock = store.get('clock');
      const all = opsStore.getAll();
      all.onsuccess = () => {
        const saved = readSnapshot(get.result);
        if (!saved) throw new Error('The board is missing from storage.');
        const local = /** @type {Op[]} */ (all.result).filter(isOp).sort(compareOps);
        const result = mergeHistories(saved, local, remote, meta, Number(clock.result) || 0);
        if (result.changed) {
          for (const op of result.added) opsStore.put(op);
          store.put({ board: result.board, rev: result.rev, savedAt: result.savedAt }, 'board');
          store.put(result.clock, 'clock');
          addEntry(tx.objectStore('journal'), /** @type {Entry} */ (result.entry));
        }
        done(result.value);
      };
    });
  }

  /**
   * Replaces this device's history with another's: used when two devices with
   * unrelated boards link and this one's board is the one not kept.
   * @param {Op[]} remote
   * @param {{ tab: string, from: string }} meta
   * @returns {Promise<CommitResult & { previous: { board: Board, ops: Op[] } }>}
   */
  adopt(remote, meta) {
    return this.#transaction(['meta', 'ops', 'journal'], 'readwrite', (tx, done) => {
      const store = tx.objectStore('meta');
      const opsStore = tx.objectStore('ops');
      const get = store.get('board');
      const all = opsStore.getAll();
      all.onsuccess = () => {
        const saved = readSnapshot(get.result);
        if (!saved) throw new Error('The board is missing from storage.');
        const result = adoptHistory(saved, remote, meta);
        opsStore.clear();
        for (const op of result.ops) opsStore.put(op);
        store.put({ board: result.board, rev: result.rev, savedAt: result.savedAt }, 'board');
        store.put(result.clock, 'clock');
        addEntry(tx.objectStore('journal'), result.entry);
        done({ ...result.value, previous: { board: saved.board, ops: /** @type {Op[]} */ (all.result).filter(isOp).sort(compareOps) } });
      };
    });
  }

  /** @returns {Promise<Snapshot | null>} */
  load() {
    return this.#transaction(['meta'], 'readonly', (tx, done) => {
      const get = tx.objectStore('meta').get('board');
      get.onsuccess = () => done(readSnapshot(get.result));
    });
  }

  /**
   * Applies an action to the stored board and records it in the journal, in one
   * transaction.
   * @param {Action} action
   * @param {{ tab: string, via: string }} meta
   * @returns {Promise<CommitResult>}
   */
  commit(action, meta) {
    return this.#transaction(['meta', 'journal', 'ops'], 'readwrite', (tx, done) => {
      const store = tx.objectStore('meta');
      const get = store.get('board');
      const device = store.get('device');
      const clock = store.get('clock');
      clock.onsuccess = () => {
        const saved = readSnapshot(get.result);
        if (!saved) throw new Error('The board is missing from storage.');
        const result = apply(saved.board, action);
        if (!result.changed) {
          done({ ...saved, changed: false, inverse: null, entry: null, op: null });
          return;
        }
        const next = { board: result.board, rev: saved.rev + 1, savedAt: Date.now() };
        store.put(next, 'board');
        const op = makeOp(action, String(device.result || 'local'), (Number(clock.result) || 0) + 1);
        store.put(op.clock, 'clock');
        tx.objectStore('ops').put(op);
        /** @type {Entry} */
        const entry = { rev: next.rev, at: next.savedAt, tab: meta.tab, via: meta.via, ...summarize(action, saved.board, result.board) };
        addEntry(tx.objectStore('journal'), entry);
        done({ ...next, changed: true, inverse: result.inverse, entry, op });
      };
    });
  }

  /**
   * The newest journal entries first.
   * @param {number} limit
   * @returns {Promise<Entry[]>}
   */
  journal(limit) {
    return this.#transaction(['journal'], 'readonly', (tx, done) => {
      /** @type {Entry[]} */
      const entries = [];
      const cursor = tx.objectStore('journal').openCursor(null, 'prev');
      cursor.onsuccess = () => {
        const at = cursor.result;
        if (at && entries.length < limit) {
          entries.push(at.value);
          at.continue();
        } else {
          done(entries);
        }
      };
    });
  }

  /** @returns {Promise<number>} */
  journalSize() {
    return this.#transaction(['journal'], 'readonly', (tx, done) => {
      const count = tx.objectStore('journal').count();
      count.onsuccess = () => done(count.result);
    });
  }

  /**
   * Runs work inside a transaction and resolves once it has committed, so a
   * caller is never told a change is saved before it is.
   * @template T
   * @param {string[]} stores
   * @param {IDBTransactionMode} mode
   * @param {(tx: IDBTransaction, done: (value: T) => void) => void} work
   * @returns {Promise<T>}
   */
  #transaction(stores, mode, work) {
    return new Promise((resolve, reject) => {
      /** @type {T} */
      let value;
      let tx;
      try {
        tx = this.db.transaction(stores, mode);
      } catch (error) {
        reject(error);
        return;
      }
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error || new Error('The change could not be saved.'));
      tx.onabort = () => reject(tx.error || new Error('The change was not saved.'));
      try {
        work(tx, (result) => { value = result; });
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  }
}

/**
 * The same interface, kept in memory for this tab only.
 */
class MemoryStorage {
  /** @param {string} reason */
  constructor(reason) {
    this.persistent = false;
    this.reason = reason;
    /** @type {Snapshot | null} */
    this.saved = null;
    /** @type {Entry[]} */
    this.entries = [];
    /** @type {Op[]} */
    this.log = [];
    this.device = newDeviceId();
    this.clock = 0;
  }

  /** @param {() => Board} createBoard */
  async init(createBoard) {
    if (!this.saved) {
      this.saved = { board: createBoard(), rev: 1, savedAt: Date.now() };
      this.log = [genesis(this.saved.board)];
    }
    return this.saved;
  }

  async identity() {
    return { device: this.device, clock: this.clock };
  }

  /** @type {Map<string, any>} */
  settings = new Map();

  /** @param {string} name */
  async getSetting(name) {
    return this.settings.get(name) ?? null;
  }

  /** @param {string} name @param {any} value */
  async setSetting(name, value) {
    if (value === null || value === undefined) this.settings.delete(name);
    else this.settings.set(name, value);
  }

  async ops() {
    return [...this.log];
  }

  /**
   * @param {Op[]} remote
   * @param {{ tab: string, from: string }} meta
   * @returns {Promise<MergeResult>}
   */
  async merge(remote, meta) {
    const saved = /** @type {Snapshot} */ (this.saved);
    const result = mergeHistories(saved, this.log, remote, meta, this.clock);
    if (result.changed) {
      this.log = result.ops;
      this.saved = { board: result.board, rev: result.rev, savedAt: result.savedAt };
      this.clock = result.clock;
      this.#remember(/** @type {Entry} */ (result.entry));
    }
    return result.value;
  }

  /**
   * @param {Op[]} remote
   * @param {{ tab: string, from: string }} meta
   */
  async adopt(remote, meta) {
    const saved = /** @type {Snapshot} */ (this.saved);
    const previous = { board: saved.board, ops: this.log };
    const result = adoptHistory(saved, remote, meta);
    this.log = result.ops;
    this.saved = { board: result.board, rev: result.rev, savedAt: result.savedAt };
    this.clock = result.clock;
    this.#remember(result.entry);
    return { ...result.value, previous };
  }

  /** @param {Entry} entry */
  #remember(entry) {
    entry.seq = entry.rev;
    this.entries.unshift(entry);
    this.entries.length = Math.min(this.entries.length, JOURNAL_LIMIT);
  }

  async load() {
    return this.saved;
  }

  /**
   * @param {Action} action
   * @param {{ tab: string, via: string }} meta
   * @returns {Promise<CommitResult>}
   */
  async commit(action, meta) {
    const saved = /** @type {Snapshot} */ (this.saved);
    const result = apply(saved.board, action);
    if (!result.changed) return { ...saved, changed: false, inverse: null, entry: null, op: null };
    this.saved = { board: result.board, rev: saved.rev + 1, savedAt: Date.now() };
    this.clock++;
    const op = makeOp(action, this.device, this.clock);
    this.log.push(op);
    /** @type {Entry} */
    const entry = { rev: this.saved.rev, at: this.saved.savedAt, tab: meta.tab, via: meta.via, ...summarize(action, saved.board, result.board) };
    this.#remember(entry);
    return { ...this.saved, changed: true, inverse: result.inverse, entry, op };
  }

  /** @param {number} limit */
  async journal(limit) {
    return this.entries.slice(0, limit);
  }

  async journalSize() {
    return this.entries.length;
  }
}

/**
 * Accepts a stored record only if it still validates, so a damaged record
 * is repaired rather than crashing the app.
 * @param {any} record
 * @returns {Snapshot | null}
 */
function readSnapshot(record) {
  if (!record || typeof record !== 'object') return null;
  try {
    return { board: validateBoard(record.board), rev: Number(record.rev) || 1, savedAt: Number(record.savedAt) || 0 };
  } catch {
    return null;
  }
}

/* ---------- History helpers shared by both storages ---------- */

/**
 * @param {Action} action
 * @param {string} device
 * @param {number} clock
 * @returns {Op}
 */
function makeOp(action, device, clock) {
  return { id: `${device}:${clock}`, clock, device, action };
}

/**
 * The first operation of a history. Its id comes from the board's content, so
 * every device that starts from the same sample board shares it.
 * @param {Board} board
 * @returns {Op}
 */
export function genesis(board) {
  return { id: `genesis:${hash(JSON.stringify(board))}`, clock: 0, device: '', action: { type: 'board/replace', board, reason: 'genesis', at: 0 } };
}

/** FNV-1a, 32 bits, as hex. Enough to tell boards apart; not for security. @param {string} text */
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** @returns {string} */
/**
 * Eight characters from Crockford's alphabet, which leaves out I, L, O and U,
 * so two people comparing device ids never mistake a 0 for an O or a 1 for
 * an I. 32 symbols divide 256 evenly, so every symbol is equally likely.
 */
const DEVICE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function newDeviceId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => DEVICE_ALPHABET[b % 32]).join('');
}

/**
 * @param {IDBObjectStore} journal
 * @param {Entry} entry
 */
function addEntry(journal, entry) {
  const add = journal.add(entry);
  add.onsuccess = () => {
    entry.seq = /** @type {number} */ (add.result);
    const oldest = entry.seq - JOURNAL_LIMIT;
    if (oldest > 0) journal.delete(IDBKeyRange.upperBound(oldest));
  };
}

/**
 * @param {Snapshot} saved
 * @param {Op[]} local sorted
 * @param {Op[]} remote
 * @param {{ tab: string, from: string }} meta
 * @param {number} clock
 */
function mergeHistories(saved, local, remote, meta, clock) {
  const valid = Array.isArray(remote) ? remote.filter(isOp).sort(compareOps) : [];
  const theirs = rootOf(valid);
  const related = !theirs || !local.length || theirs === rootOf(local);
  if (!related) {
    return { changed: false, added: [], ops: local, board: saved.board, rev: saved.rev, savedAt: saved.savedAt, clock, entry: null,
      value: { ...saved, changed: false, related: false, incoming: 0, outgoing: [], entry: null } };
  }
  const merged = mergeOps(local, valid, saved.board);
  const nextClock = Math.max(clock, ...merged.incoming.map((op) => op.clock));
  if (!merged.incoming.length) {
    return { changed: false, added: [], ops: local, board: saved.board, rev: saved.rev, savedAt: saved.savedAt, clock, entry: null,
      value: { ...saved, changed: false, related: true, incoming: 0, outgoing: merged.outgoing, entry: null } };
  }
  // Stored exactly as replayed, so every device holding these operations
  // shows the same board. apply() has already checked every step.
  const board = merged.board;
  const rev = saved.rev + 1;
  const savedAt = Date.now();
  /** @type {Entry} */
  const entry = { rev, at: savedAt, tab: meta.tab, via: 'sync', verb: 'Synced', subject: plural(merged.incoming.length, 'change'), detail: `from ${meta.from}` };
  return {
    changed: true, added: merged.incoming, ops: merged.ops, board, rev, savedAt, clock: nextClock, entry,
    value: { board, rev, savedAt, changed: true, related: true, incoming: merged.incoming.length, outgoing: merged.outgoing, entry },
  };
}

/**
 * @param {Snapshot} saved
 * @param {Op[]} remote
 * @param {{ tab: string, from: string }} meta
 */
function adoptHistory(saved, remote, meta) {
  const ops = (Array.isArray(remote) ? remote.filter(isOp) : []).sort(compareOps);
  if (!ops.length) throw new Error('The other device sent no history.');
  const merged = mergeOps([], ops);
  const board = merged.board;
  if (!board.columns.length) throw new Error('The other device’s history does not make a board.');
  const rev = saved.rev + 1;
  const savedAt = Date.now();
  const clock = Math.max(0, ...ops.map((op) => op.clock));
  /** @type {Entry} */
  const entry = { rev, at: savedAt, tab: meta.tab, via: 'sync', verb: 'Replaced board', subject: board.title, detail: `with the one from ${meta.from}` };
  return { ops: merged.ops, board, rev, savedAt, clock, entry, value: { board, rev, savedAt, changed: true, inverse: null, entry, op: null } };
}
