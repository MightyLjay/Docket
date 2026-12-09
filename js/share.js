// @ts-check
/**
 * Moving a board without a server: share links, passphrase-protected files
 * and a copy kept in a file of the visitor's choosing.
 *
 * - A share link carries the whole board, compressed, after the # of the
 *   address. Browsers never send that part to a server, so the board goes
 *   only where the link goes.
 * - A protected export is encrypted in the browser with AES-GCM, using a key
 *   derived from the passphrase with PBKDF2 (SHA-256, 310,000 rounds).
 * - Where the File System Access API exists, Docket can write the board to a
 *   file after every change, such as one in a folder that syncs elsewhere.
 */

const ITERATIONS = 310000;
export const LINK_LIMIT = 16000;
/** Largest packed text read, and largest it may expand to: far above any real board. */
const PACKED_LIMIT = 400000;
const UNPACKED_LIMIT = 4 * 1024 * 1024;

/* ---------- Compression and base64url ---------- */

/** @param {string} text @returns {Promise<string>} */
export async function pack(text) {
  const bytes = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'undefined') return `r${toBase64Url(bytes)}`;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return `z${toBase64Url(new Uint8Array(await new Response(stream).arrayBuffer()))}`;
}

/** @param {string} packed @returns {Promise<string>} */
export async function unpack(packed) {
  if (packed.length > PACKED_LIMIT) throw new Error('This link is too large to be a Docket board.');
  const kind = packed[0];
  const bytes = fromBase64Url(packed.slice(1));
  if (kind === 'r') return new TextDecoder().decode(bytes);
  if (kind !== 'z' || typeof DecompressionStream === 'undefined') throw new Error('This link cannot be read in this browser.');
  // Read piece by piece and stop early, so a small link cannot expand into
  // gigabytes (a "zip bomb").
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  /** @type {Uint8Array[]} */
  const parts = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > UNPACKED_LIMIT) {
      await reader.cancel().catch(() => {});
      throw new Error('This link is too large to be a Docket board.');
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return new TextDecoder().decode(all);
}

/** @param {Uint8Array} bytes */
export function toBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** @param {string} text @returns {Uint8Array<ArrayBuffer>} */
export function fromBase64Url(text) {
  const clean = text.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '');
  const binary = atob(clean + '='.repeat((4 - (clean.length % 4)) % 4));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

/* ---------- Share links ---------- */

/**
 * @param {import('./store.js').Board} board
 * @param {string} base the page address without its hash
 */
export async function shareLink(board, base) {
  const packed = await pack(JSON.stringify({ format: 'docket', version: 1, board }));
  return `${base}#board=${packed}`;
}

/** @param {string} hash */
export async function readShareHash(hash) {
  const match = /^#board=([A-Za-z0-9_-]+)$/.exec(hash);
  if (!match) return null;
  return JSON.parse(await unpack(match[1]));
}

/* ---------- Encryption ---------- */

/**
 * @param {string} passphrase
 * @param {Uint8Array<ArrayBuffer>} salt
 * @param {number} [iterations]
 */
async function deriveKey(passphrase, salt, iterations = ITERATIONS) {
  const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/**
 * @param {unknown} data any JSON value
 * @param {string} passphrase
 */
export async function encrypt(data, passphrase) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const plain = new TextEncoder().encode(JSON.stringify(data));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  return {
    format: 'docket-encrypted',
    version: 1,
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: ITERATIONS, salt: toBase64Url(salt) },
    cipher: { name: 'AES-GCM', iv: toBase64Url(iv) },
    data: toBase64Url(sealed),
  };
}

/** @param {any} file */
export function isEncrypted(file) {
  return Boolean(file) && file.format === 'docket-encrypted';
}

/**
 * @param {any} file
 * @param {string} passphrase
 */
/** Thrown only when the passphrase is wrong, so callers can ask again. */
export class WrongPassphrase extends Error {
  constructor() {
    super('That passphrase does not open this file.');
    this.name = 'WrongPassphrase';
  }
}

export async function decrypt(file, passphrase) {
  if (!isEncrypted(file) || file.kdf?.name !== 'PBKDF2' || file.cipher?.name !== 'AES-GCM') throw new Error('This protected file is in a form Docket cannot read.');
  const iterations = Number(file.kdf.iterations);
  const damaged = () => new Error('This protected file is damaged.');
  if (!Number.isSafeInteger(iterations) || iterations < 1000 || iterations > 10000000) throw damaged();
  if (typeof file.kdf.salt !== 'string' || typeof file.cipher.iv !== 'string' || typeof file.data !== 'string') throw damaged();
  let salt, iv, data;
  try {
    salt = fromBase64Url(file.kdf.salt);
    iv = fromBase64Url(file.cipher.iv);
    data = fromBase64Url(file.data);
  } catch {
    throw damaged();
  }
  if (salt.length < 8 || iv.length !== 12 || data.length < 16) throw damaged();
  const key = await deriveKey(passphrase, salt, iterations);
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  } catch {
    throw new WrongPassphrase();
  }
  try {
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw damaged();
  }
}

/* ---------- Saving to a file ---------- */

export const canSaveToFile = typeof globalThis.showSaveFilePicker === 'function';

/**
 * Keeps one file in step with the board. The handle is remembered in
 * IndexedDB by the caller; browsers ask again for permission after a restart.
 * @param {{ load: () => Promise<any>, store: (handle: any) => Promise<void>, onChange: () => void }} options
 */
export function createFileSave({ load, store, onChange }) {
  /** @type {any} */
  let handle = null;
  let permission = 'none';
  let lastWrite = 0;
  let error = '';
  let timer = 0;
  /** @type {string | null} */
  let pending = null;
  let writing = false;

  async function init() {
    if (!canSaveToFile) return;
    try {
      handle = await load();
      if (handle) permission = await handle.queryPermission({ mode: 'readwrite' });
    } catch {
      handle = null;
    }
    onChange();
  }

  async function pick() {
    // @ts-ignore showSaveFilePicker is not in every browser's types.
    const chosen = await globalThis.showSaveFilePicker({
      suggestedName: 'docket-board.json',
      types: [{ description: 'Docket board', accept: { 'application/json': ['.json'] } }],
    });
    handle = chosen;
    permission = 'granted';
    error = '';
    await store(handle);
    onChange();
  }

  async function resume() {
    if (!handle) return false;
    permission = await handle.requestPermission({ mode: 'readwrite' });
    onChange();
    return permission === 'granted';
  }

  async function stop() {
    handle = null;
    permission = 'none';
    await store(null);
    onChange();
  }

  /** Writes soon, folding bursts of changes into one write. @param {string} text */
  function write(text) {
    if (!handle || permission !== 'granted') return;
    pending = text;
    clearTimeout(timer);
    timer = window.setTimeout(flush, 400);
  }

  async function flush() {
    if (writing || pending === null || !handle) return;
    writing = true;
    const text = pending;
    pending = null;
    let failed = false;
    try {
      const stream = await handle.createWritable();
      await stream.write(text);
      await stream.close();
      lastWrite = Date.now();
      error = '';
    } catch (e) {
      failed = true;
      error = e instanceof Error ? e.message : String(e);
      // Keep the text, so the next change or a resumed permission writes it.
      if (pending === null) pending = text;
      const current = handle;
      permission = current ? await current.queryPermission({ mode: 'readwrite' }).catch(() => 'prompt') : 'prompt';
    } finally {
      writing = false;
      onChange();
      // After a failure, wait for the next change rather than retrying at once.
      if (pending !== null && !failed) flush();
    }
  }

  return {
    init,
    pick,
    resume,
    stop,
    write,
    state: () => ({ supported: canSaveToFile, name: handle ? String(handle.name) : '', permission, lastWrite, error }),
  };
}
