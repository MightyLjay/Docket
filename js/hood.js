// @ts-check
/**
 * "Under the hood": a side panel that reads Docket's machinery live from the
 * browser. What is stored and where, what is cached for offline use, how many
 * tabs are open, and a journal of every change.
 */
import { cacheInfo } from './offline.js';
import { cardCount, plural } from './store.js';
import { ago, h } from './view.js';

/** @typedef {import('./db.js').Entry} Entry */

/**
 * @typedef {{
 *   board: import('./store.js').Board,
 *   rev: number,
 *   savedAt: number,
 *   savedBy: string,
 *   tab: string,
 *   persistent: boolean,
 *   storageReason: string,
 *   tabs: number,
 *   tabsCountable: boolean,
 *   syncSupported: boolean,
 *   lastRemote: number,
 *   undo: number,
 *   redo: number,
 *   worker: import('./offline.js').WorkerState,
 *   installable: boolean,
 *   installed: boolean,
 *   journal: (limit: number) => Promise<Entry[]>,
 *   journalSize: () => Promise<number>,
 *   device: () => Promise<string>,
 *   opsCount: () => Promise<number>,
 *   link: { supported: boolean, state: string, peer: string, error: string, lastSync: number },
 *   file: { supported: boolean, name: string, permission: string, lastWrite: number, error: string },
 * }} Info
 */

const JOURNAL_ROWS = 40;
const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/**
 * @param {{
 *   panel: HTMLElement,
 *   toggle: HTMLButtonElement,
 *   getInfo: () => Info,
 *   onAction: (action: string, payload?: any) => void,
 *   beforeOpen?: () => void,
 * }} options
 */
export function createHood({ panel, toggle, getInfo, onAction, beforeOpen }) {
  let open = false;
  let timer = 0;
  let busy = false;
  let again = false;
  const heading = /** @type {HTMLElement} */ (panel.querySelector('#hood-title'));
  const body = /** @type {HTMLElement} */ (panel.querySelector('[data-journal]'));

  /**
   * @param {boolean} next
   * @param {{ focus?: boolean, section?: string }} [options]
   */
  function setOpen(next, { focus = true, section = '' } = {}) {
    if (next && !open) beforeOpen?.();
    open = next;
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    document.documentElement.classList.toggle('hood-open', open);
    if (open) {
      refresh();
      const target = section ? panel.querySelector(`#${section}`) : heading;
      if (target instanceof HTMLElement) {
        // Scroll the panel only; scrollIntoView would move every scrollable ancestor.
        panel.scrollTop = section ? panel.scrollTop + target.getBoundingClientRect().top - panel.getBoundingClientRect().top - 16 : 0;
        if (focus) target.focus({ preventScroll: true });
      }
    } else if (focus) {
      toggle.focus();
    }
  }

  toggle.addEventListener('click', () => setOpen(!open));
  panel.querySelector('[data-action="close"]')?.addEventListener('click', () => setOpen(false));
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      setOpen(false);
    }
  });
  panel.addEventListener('click', (event) => {
    const button = /** @type {HTMLElement} */ (event.target).closest('button[data-action]');
    if (!(button instanceof HTMLButtonElement)) return;
    const action = button.dataset.action || '';
    if (action !== 'close') onAction(action);
  });
  for (const file of /** @type {NodeListOf<HTMLInputElement>} */ (panel.querySelectorAll('input[type="file"]'))) {
    file.addEventListener('change', () => {
      const chosen = file.files?.[0];
      if (chosen) onAction(file.dataset.file === 'sync' ? 'sync-load' : 'import', chosen);
      file.value = '';
    });
  }

  async function refresh() {
    if (!open) return;
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      await fill(getInfo());
    } finally {
      busy = false;
      if (again) {
        again = false;
        refresh();
      }
    }
  }

  /** @param {Info} info */
  async function fill(info) {
    const columns = info.board.columns.length;
    const cards = cardCount(info.board);

    // Saved on this device
    if (info.persistent) {
      fact('where', 'IndexedDB, in this browser only');
      fact('board', `${plural(cards, 'card')} in ${plural(columns, 'column')}, revision ${info.rev}`);
      fact('saved', info.savedAt ? `${clock.format(info.savedAt)}, ${info.savedBy === info.tab ? 'by this tab' : info.savedBy ? `by another tab (${info.savedBy})` : 'on an earlier visit'}` : 'Not yet');
    } else {
      fact('where', `Nowhere: this browser blocked storage (${info.storageReason}). Changes last until this tab closes.`);
      fact('board', `${plural(cards, 'card')} in ${plural(columns, 'column')}, revision ${info.rev}`);
      fact('saved', 'Kept in memory only');
    }

    // Works offline
    fact('online', navigator.onLine ? 'Online' : 'Offline. Docket is running from its cache.');
    fact('worker', workerText(info));
    const install = panel.querySelector('[data-action="install"]');
    if (install instanceof HTMLButtonElement) install.hidden = !info.installable;
    fact('install', info.installed ? 'Installed as an app' : info.installable ? '' : 'Use your browser’s menu: Install, or Add to Home Screen');

    // Open tabs
    fact('tabs', !info.syncSupported
      ? 'This browser cannot sync tabs'
      : info.tabsCountable ? `${info.tabs} open. This one is tab ${info.tab}.` : `This one is tab ${info.tab}.`);
    fact('remote', info.lastRemote ? `${clock.format(info.lastRemote)} (${ago(info.lastRemote)})` : 'None yet. Open another tab and change something there.');
    fact('history', `${plural(info.undo, 'change')} to undo, ${plural(info.redo, 'change')} to redo`);

    // Devices
    fact('link', linkText(info.link));
    const linkButton = panel.querySelector('[data-action="link"]');
    if (linkButton instanceof HTMLButtonElement) {
      linkButton.hidden = !info.link.supported;
      const label = info.link.state === 'open' ? 'Linked: details' : 'Link a device';
      if (linkButton.lastChild && linkButton.lastChild.textContent !== label) linkButton.lastChild.textContent = label;
    }

    // Saving to a file
    const fileBox = panel.querySelector('[data-file-save]');
    if (fileBox instanceof HTMLElement) {
      fileBox.hidden = !info.file.supported;
      const f = info.file;
      fact('file', !f.name
        ? 'Keep a copy of the board in a file of your choice, such as one in a folder that syncs. Docket rewrites it after every change.'
        : f.permission === 'granted'
          ? `Saving to ${f.name} after every change${f.lastWrite ? `, last at ${clock.format(f.lastWrite)}` : ''}.${f.error ? ` The last write failed: ${f.error}` : ''}`
          : `Saving to ${f.name} is paused until you allow it again.`);
      /** @type {HTMLElement} */ (panel.querySelector('[data-action="file-pick"]')).hidden = Boolean(f.name);
      /** @type {HTMLElement} */ (panel.querySelector('[data-action="file-resume"]')).hidden = !f.name || f.permission === 'granted';
      /** @type {HTMLElement} */ (panel.querySelector('[data-action="file-stop"]')).hidden = !f.name;
    }

    // The slower facts: storage, cache and journal.
    const [estimate, persisted, cache, entries, size, device, ops] = await Promise.all([
      navigator.storage?.estimate?.().catch(() => null) ?? null,
      navigator.storage?.persisted?.().catch(() => false) ?? false,
      cacheInfo().catch(() => null),
      info.journal(JOURNAL_ROWS).catch(() => []),
      info.journalSize().catch(() => 0),
      info.device().catch(() => ''),
      info.opsCount().catch(() => 0),
    ]);
    if (!open) return;

    fact('usage', estimate && typeof estimate.usage === 'number'
      ? `${bytes(estimate.usage)} used by this site, of ${bytes(estimate.quota || 0)} it may use`
      : 'Not reported by this browser');
    const persistButton = panel.querySelector('[data-action="persist"]');
    if (persistButton instanceof HTMLButtonElement) persistButton.hidden = Boolean(persisted) || !navigator.storage?.persist;
    // Until the browser promises to keep the board, a copy on disk is the safe way to keep it.
    const exportLink = panel.querySelector('[data-persist-export]');
    if (exportLink instanceof HTMLElement) {
      exportLink.hidden = Boolean(persisted);
      const asking = persistButton instanceof HTMLElement && !persistButton.hidden;
      const lead = exportLink.firstChild;
      if (lead) lead.textContent = asking ? ' or ' : ' ';
      const button = exportLink.querySelector('button');
      if (button) button.textContent = asking ? 'export a copy' : 'Export a copy';
    }
    fact('persisted', persisted ? 'Yes. The browser will not clear it to free up space.' : 'Until the browser needs the space.');
    fact('cache', cache && cache.files
      ? `${plural(cache.files, 'file')}, ${bytes(cache.bytes)}, in cache “${cache.name}”`
      : info.worker.supported ? 'Nothing cached yet' : 'This browser has no service workers');

    fact('device', device ? `Device ${device}` : 'Not known');
    // The first operation is the starting board itself, which the journal doesn't list as a change.
    fact('ops', ops > 1
      ? `The starting board and ${plural(ops - 1, 'change')}, kept for time travel and merging`
      : 'The starting board, kept for time travel and merging');
    fact('journal-size', size
      ? `${plural(size, 'change')} kept on this device${size > JOURNAL_ROWS ? `, newest ${JOURNAL_ROWS} shown` : ''}.`
      : 'No changes yet. Move a card and it appears here.');
    body.replaceChildren(...entries.map((entry) => row(entry, info.tab)));
  }

  /** @param {string} name @param {string} text */
  function fact(name, text) {
    const el = panel.querySelector(`[data-fact="${name}"]`);
    if (el && el.textContent !== text) el.textContent = text;
  }

  return {
    setOpen,
    isOpen: () => open,
    /** Refreshes soon, folding bursts of changes into one read. */
    refresh() {
      if (!open) return;
      clearTimeout(timer);
      timer = window.setTimeout(refresh, 120);
    },
  };
}

/** @param {Info['link']} link */
function linkText(link) {
  if (!link.supported) return 'This browser cannot link directly. Use a sync file.';
  if (link.state === 'open') return `Linked to device ${link.peer || '…'}, live${link.lastSync ? `. Last sync ${clock.format(link.lastSync)}` : ''}`;
  if (link.state === 'connecting' || link.state === 'offering' || link.state === 'answering') return 'Linking…';
  if (link.state === 'failed' || link.state === 'closed') return `Not linked. ${link.error}`;
  return 'Not linked';
}

/** @param {Info} info */
function workerText(info) {
  const worker = info.worker;
  if (!worker.supported) return 'Not supported by this browser';
  if (worker.status === 'failed') return `Could not start: ${worker.error}`;
  if (worker.status === 'active' && worker.controlled) return 'Active. This page loads with no connection.';
  if (worker.status === 'active') return 'Active. Reload once and this page loads with no connection.';
  return 'Installing';
}

/**
 * @param {Entry} entry
 * @param {string} tab
 */
function row(entry, tab) {
  const mine = entry.tab === tab;
  return h('tr', { class: mine ? '' : 'journal__remote' },
    h('td', { class: 'journal__time' }, clock.format(entry.at)),
    h('td', { class: 'journal__change' },
      h('span', { class: 'journal__verb' }, entry.via === 'sync' ? entry.verb : entry.via === 'undo' ? `Undo: ${entry.verb.toLowerCase()}` : entry.via === 'redo' ? `Redo: ${entry.verb.toLowerCase()}` : entry.verb),
      entry.subject ? ` “${entry.subject}”` : '',
      entry.detail ? h('span', { class: 'journal__detail' }, entry.detail) : '',
    ),
    h('td', { class: 'journal__tab' }, entry.via === 'sync' ? 'Sync' : mine ? 'This tab' : entry.tab),
  );
}

/** @param {number} n */
export function bytes(n) {
  // A no-break space keeps each number on the same line as its unit.
  if (n < 1024) return `${n}\u00a0bytes`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(n < 10 * 1024 ? 1 : 0)}\u00a0KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)}\u00a0MB`;
  return `${(n / 1024 ** 3).toFixed(1)}\u00a0GB`;
}
