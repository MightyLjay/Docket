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
import { apply, summarize, validateBoard } from './store.js';

/** @typedef {import('./store.js').Board} Board */
/** @typedef {import('./store.js').Action} Action */
/** @typedef {{ board: Board, rev: number, savedAt: number }} Snapshot */
/** @typedef {{ seq?: number, rev: number, at: number, tab: string, via: string, verb: string, subject: string, detail: string }} Entry */
/** @typedef {Snapshot & { changed: boolean, inverse: Action | null, entry: Entry | null }} CommitResult */

const DB_NAME = 'docket';
const DB_VERSION = 1;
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
    return this.#transaction(['meta'], 'readwrite', (tx, done) => {
      const store = tx.objectStore('meta');
      const get = store.get('board');
      get.onsuccess = () => {
        const saved = readSnapshot(get.result);
        if (saved) {
          done(saved);
          return;
        }
        const fresh = { board: createBoard(), rev: 1, savedAt: Date.now() };
        store.put(fresh, 'board');
        done(fresh);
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
    return this.#transaction(['meta', 'journal'], 'readwrite', (tx, done) => {
      const store = tx.objectStore('meta');
      const journal = tx.objectStore('journal');
      const get = store.get('board');
      get.onsuccess = () => {
        const saved = readSnapshot(get.result);
        if (!saved) throw new Error('The board is missing from storage.');
        const result = apply(saved.board, action);
        if (!result.changed) {
          done({ ...saved, changed: false, inverse: null, entry: null });
          return;
        }
        const next = { board: result.board, rev: saved.rev + 1, savedAt: Date.now() };
        store.put(next, 'board');
        /** @type {Entry} */
        const entry = { rev: next.rev, at: next.savedAt, tab: meta.tab, via: meta.via, ...summarize(action, saved.board, result.board) };
        const add = journal.add(entry);
        add.onsuccess = () => {
          entry.seq = /** @type {number} */ (add.result);
          const oldest = entry.seq - JOURNAL_LIMIT;
          if (oldest > 0) journal.delete(IDBKeyRange.upperBound(oldest));
        };
        done({ ...next, changed: true, inverse: result.inverse, entry });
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
  }

  /** @param {() => Board} createBoard */
  async init(createBoard) {
    if (!this.saved) this.saved = { board: createBoard(), rev: 1, savedAt: Date.now() };
    return this.saved;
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
    if (!result.changed) return { ...saved, changed: false, inverse: null, entry: null };
    this.saved = { board: result.board, rev: saved.rev + 1, savedAt: Date.now() };
    /** @type {Entry} */
    const entry = { seq: this.saved.rev, rev: this.saved.rev, at: this.saved.savedAt, tab: meta.tab, via: meta.via, ...summarize(action, saved.board, result.board) };
    this.entries.unshift(entry);
    this.entries.length = Math.min(this.entries.length, JOURNAL_LIMIT);
    return { ...this.saved, changed: true, inverse: result.inverse, entry };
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
