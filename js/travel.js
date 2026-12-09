// @ts-check
/**
 * Time travel: a slider over every change in the board's history. Moving it
 * replays the history up to that point and draws the board as it was, with
 * the same glides and flips as a live change. Restoring a past version is an
 * ordinary change, so it can be undone.
 */
import { timeline } from './history.js';
import { setFlap } from './flap.js';

/** @typedef {import('./store.js').Board} Board */
/** @typedef {import('./history.js').Op} Op */

const PLAY_MS = 650;
const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

/**
 * @param {{
 *   bar: HTMLElement,
 *   getOps: () => Promise<Op[]>,
 *   device: () => string,
 *   onShow: (board: Board | null) => void,
 *   onRestore: (board: Board) => void,
 *   onExit: () => void,
 *   speak: (message: string) => void,
 * }} options
 */
export function createTravel({ bar, getOps, device, onShow, onRestore, onExit, speak }) {
  const range = /** @type {HTMLInputElement} */ (bar.querySelector('input[type="range"]'));
  const flap = /** @type {HTMLElement} */ (bar.querySelector('[data-travel="flap"]'));
  const what = /** @type {HTMLElement} */ (bar.querySelector('[data-travel="what"]'));
  const play = /** @type {HTMLButtonElement} */ (bar.querySelector('[data-travel="play"]'));
  const restore = /** @type {HTMLButtonElement} */ (bar.querySelector('[data-travel="restore"]'));
  const done = /** @type {HTMLButtonElement} */ (bar.querySelector('[data-travel="done"]'));

  let active = false;
  /** @type {ReturnType<typeof timeline> | null} */
  let line = null;
  /** @type {Board | null} */
  let shown = null;
  let timer = 0;
  let announceTimer = 0;
  // Messages rise above the bar while it is open, so they never cover the slider.
  const sizer = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => document.documentElement.style.setProperty('--travel-space', `${bar.offsetHeight}px`))
    : null;

  async function start() {
    if (active) {
      range.focus();
      return;
    }
    const ops = await getOps();
    line = timeline(ops);
    active = true;
    bar.hidden = false;
    document.documentElement.style.setProperty('--travel-space', `${bar.offsetHeight}px`);
    sizer?.observe(bar);
    document.documentElement.classList.add('is-travelling');
    range.min = '1';
    range.max = String(line.length);
    range.value = String(line.length);
    update({ announce: false });
    range.focus();
    speak(`Time travel. ${line.length} steps of history. Use the arrow keys on the slider to step back.`);
  }

  /** @param {{ restoreFocus?: boolean }} [options] */
  function stop({ restoreFocus = true } = {}) {
    if (!active) return;
    pause();
    active = false;
    line = null;
    shown = null;
    bar.hidden = true;
    sizer?.disconnect();
    document.documentElement.classList.remove('is-travelling');
    onShow(null);
    if (restoreFocus) onExit();
  }

  /** Rebuilds the timeline after a change from another tab or device. */
  async function refresh() {
    if (!active || !line) return;
    const atEnd = Number(range.value) >= line.length;
    line = timeline(await getOps());
    range.max = String(line.length);
    if (atEnd) range.value = String(line.length);
    update({ announce: false });
  }

  /** @param {{ announce?: boolean }} [options] */
  function update({ announce = true } = {}) {
    if (!line) return;
    const n = Number(range.value);
    const step = line.steps[n - 1];
    shown = line.boardAt(n);
    onShow(shown);
    const now = n >= line.length;
    restore.disabled = now;
    restore.title = now ? 'This is the board as it is now' : '';
    const when = step && step.at ? `${date.format(step.at)}, ${time.format(step.at)}` : 'The start';
    const change = step ? [step.verb, step.subject ? `“${step.subject}”` : '', step.detail].filter(Boolean).join(' ') : '';
    const from = step && step.device && step.device !== device() ? `, on device ${step.device}` : '';
    setFlap(flap, step && step.at ? time.format(step.at) : '--:--', { animate: true, minSteps: 1 });
    what.replaceChildren(document.createTextNode(`${change}${from} `), Object.assign(document.createElement('span'), { textContent: `· ${when} · step ${n} of ${line.length}` }));
    const text = `Step ${n} of ${line.length}. ${when}. ${change}${from}.${now ? ' This is now.' : ''}`;
    range.setAttribute('aria-valuetext', text);
    clearTimeout(announceTimer);
    // Arrow keys move the slider fast; say where it settled, not every step.
    if (announce && !timer) announceTimer = window.setTimeout(() => speak(text), 400);
  }

  function pause() {
    clearInterval(timer);
    timer = 0;
    setPlayIcon(false);
  }

  function togglePlay() {
    if (!line) return;
    if (timer) {
      pause();
      return;
    }
    if (Number(range.value) >= line.length) range.value = '1';
    setPlayIcon(true);
    update({ announce: false });
    timer = window.setInterval(() => {
      if (!line || Number(range.value) >= line.length) {
        pause();
        speak('Replay finished. This is the board now.');
        return;
      }
      range.value = String(Number(range.value) + 1);
      update({ announce: false });
    }, PLAY_MS);
  }

  /** @param {boolean} playing */
  function setPlayIcon(playing) {
    play.querySelector('use')?.setAttribute('href', playing ? '#i-pause' : '#i-play');
    const label = play.querySelector('.sr-only');
    if (label) label.textContent = playing ? 'Pause' : 'Play';
  }

  range.addEventListener('input', () => {
    pause();
    update();
  });
  play.addEventListener('click', togglePlay);
  done.addEventListener('click', () => stop());
  restore.addEventListener('click', () => {
    if (!shown) return;
    const board = shown;
    stop();
    onRestore(board);
  });
  bar.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      stop();
    }
  });

  return {
    start,
    stop,
    refresh,
    active: () => active,
    board: () => shown,
  };
}
