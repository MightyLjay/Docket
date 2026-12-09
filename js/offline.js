// @ts-check
/**
 * Offline support: registers the service worker, reports its state, and
 * offers a reload when a new version has been downloaded.
 */

export const CACHE_PREFIX = 'docket-';

/**
 * @typedef {{ supported: boolean, status: 'unsupported' | 'installing' | 'active' | 'failed', controlled: boolean, error: string }} WorkerState
 */

/**
 * @param {{ onChange: () => void, onUpdateReady: (apply: () => void) => void }} options
 * @returns {{ state: WorkerState }}
 */
export function registerWorker({ onChange, onUpdateReady }) {
  /** @type {WorkerState} */
  const state = { supported: false, status: 'unsupported', controlled: false, error: '' };
  if (!('serviceWorker' in navigator)) return { state };
  state.supported = true;

  /** @type {ServiceWorkerContainer} */
  let container;
  try {
    // A sandboxed frame without allow-same-origin throws on this read.
    container = navigator.serviceWorker;
  } catch (error) {
    state.status = 'failed';
    state.error = error instanceof Error ? error.message : String(error);
    return { state };
  }
  if (!container) {
    state.supported = false;
    return { state };
  }
  state.status = 'installing';
  state.controlled = Boolean(container.controller);

  let reloading = false;

  /** @param {ServiceWorker} worker */
  const offerUpdate = (worker) => onUpdateReady(() => {
    reloading = true;
    worker.postMessage({ type: 'SKIP_WAITING' });
  });

  container.addEventListener('controllerchange', () => {
    state.controlled = true;
    state.status = 'active';
    if (reloading) location.reload();
    onChange();
  });

  container.register('./sw.js').then((registration) => {
    const refresh = () => {
      state.status = registration.active ? 'active' : 'installing';
      state.controlled = Boolean(container.controller);
      onChange();
    };
    if (registration.waiting && container.controller) offerUpdate(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      if (!worker) return;
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' && container.controller) offerUpdate(worker);
        refresh();
      });
    });
    refresh();
    container.ready.then(refresh);
    // Look for a new version whenever the tab comes back into view.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') registration.update().catch(() => {});
    });
  }).catch((error) => {
    state.status = 'failed';
    state.error = error instanceof Error ? error.message : String(error);
    onChange();
  });

  return { state };
}

/**
 * What the service worker has stored for offline use.
 * @returns {Promise<{ name: string, files: number, bytes: number } | null>}
 */
export async function cacheInfo() {
  if (!('caches' in globalThis)) return null;
  const names = (await caches.keys())
    .filter((name) => name.startsWith(CACHE_PREFIX))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const name = names.at(-1);
  if (!name) return { name: '', files: 0, bytes: 0 };
  const cache = await caches.open(name);
  const requests = await cache.keys();
  let bytes = 0;
  for (const request of requests) {
    const response = await cache.match(request);
    if (response) bytes += (await response.blob()).size;
  }
  return { name, files: requests.length, bytes };
}
