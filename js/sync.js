// @ts-check
/**
 * Keeps open tabs in step, with no server.
 *
 * After a tab saves a change it posts the new revision on a BroadcastChannel;
 * other tabs read the board back from IndexedDB, which is the single source of
 * truth. Open tabs are counted with the Web Locks API: each tab holds a lock
 * named after itself for as long as it is open, and the browser releases it
 * when the tab closes or crashes, so the count needs no heartbeat.
 */

const CHANNEL = 'docket';
const LOCK_PREFIX = 'docket-tab:';

/**
 * @typedef {{ type: 'commit', tab: string, rev: number }} CommitMessage
 * @typedef {{ type: 'hello' | 'bye', tab: string }} PresenceMessage
 */

/**
 * @param {{
 *   tab: string,
 *   onCommit: (message: CommitMessage) => void,
 *   onTabsChange: (count: number) => void,
 * }} options
 */
export function createSync({ tab, onCommit, onTabsChange }) {
  const channel = 'BroadcastChannel' in globalThis ? new BroadcastChannel(CHANNEL) : null;
  const locks = typeof navigator !== 'undefined' && navigator.locks ? navigator.locks : null;
  let count = 1;
  let counting = false;
  let again = false;

  if (locks) {
    // Held until the tab goes away; the promise never settles on purpose.
    locks.request(LOCK_PREFIX + tab, () => new Promise(() => {})).catch(() => {});
  }

  async function recount() {
    if (!locks) return;
    if (counting) {
      again = true;
      return;
    }
    counting = true;
    try {
      const state = await locks.query();
      const held = new Set((state.held || []).map((lock) => lock.name).filter((name) => name && name.startsWith(LOCK_PREFIX)));
      const next = Math.max(1, held.size);
      if (next !== count) {
        count = next;
        onTabsChange(count);
      }
    } catch {
      // Counting is a nicety; the board works without it.
    } finally {
      counting = false;
      if (again) {
        again = false;
        recount();
      }
    }
  }

  if (channel) {
    channel.onmessage = (event) => {
      const message = event.data;
      if (!message || message.tab === tab) return;
      if (message.type === 'commit') onCommit(message);
      if (message.type === 'hello' || message.type === 'bye') setTimeout(recount, 50);
      // A closing tab still holds its lock while it says bye; look again once it has gone.
      if (message.type === 'bye') setTimeout(recount, 700);
    };
    channel.postMessage({ type: 'hello', tab });
  }

  // A closed tab sends "bye", but a crashed one cannot, so look again now and then.
  const timer = setInterval(recount, 5000);
  addEventListener('pagehide', () => channel?.postMessage({ type: 'bye', tab }));
  addEventListener('pageshow', (event) => {
    if (event.persisted) {
      channel?.postMessage({ type: 'hello', tab });
      recount();
    }
  });
  setTimeout(recount, 100);

  return {
    /** Whether this browser can sync tabs at all. */
    supported: Boolean(channel),
    /** Whether open tabs can be counted. */
    countable: Boolean(locks),
    /** @param {number} rev */
    announce(rev) {
      channel?.postMessage({ type: 'commit', tab, rev });
    },
    tabs: () => count,
    recount,
    close() {
      clearInterval(timer);
      channel?.close();
    },
  };
}
