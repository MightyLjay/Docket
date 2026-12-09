// @ts-check
/**
 * A split-flap display, as on a station departures board. When a value
 * changes, each changed cell steps through the characters before the new
 * one, 40 ms a step. Under reduced motion the new value simply appears.
 */

const SEQUENCES = [' 0123456789', ' ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
const STEP_MS = 40;
const MAX_STEPS = 6;
const SETTLE_MS = 220;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** @type {WeakMap<Element, number[]>} */
const timers = new WeakMap();

/**
 * @param {HTMLElement} el The .flap element.
 * @param {string} text
 * @param {{ animate?: boolean, stagger?: number, minSteps?: number, fromBlank?: boolean }} [options]
 */
export function setFlap(el, text, { animate = false, stagger = 0, minSteps = 3, fromBlank = false } = {}) {
  for (const id of timers.get(el) || []) clearTimeout(id);
  for (const cell of el.children) cell.classList.remove('is-flipping');
  /** @type {number[]} */
  const pending = [];
  timers.set(el, pending);

  const chars = Array.from(String(text).toUpperCase());
  while (el.children.length < chars.length) {
    const cell = document.createElement('span');
    cell.className = 'flap__cell';
    cell.dataset.char = ' ';
    el.append(cell);
  }
  while (el.children.length > chars.length) el.lastElementChild?.remove();

  chars.forEach((char, i) => {
    const cell = /** @type {HTMLElement} */ (el.children[i]);
    const current = fromBlank ? ' ' : cell.dataset.char ?? ' ';
    cell.dataset.char = char;
    const sequence = SEQUENCES.find((s) => s.includes(char) && s.includes(current)) || SEQUENCES.find((s) => s.includes(char));
    if (!animate || reducedMotion.matches || current === char || !sequence) {
      cell.textContent = char;
      return;
    }
    const target = sequence.indexOf(char);
    const from = sequence.indexOf(current);
    const distance = from < 0 ? MAX_STEPS : (target - from + sequence.length) % sequence.length;
    const steps = Math.min(MAX_STEPS, Math.max(minSteps, distance));
    for (let k = steps; k >= 0; k--) {
      const shown = sequence[(target - k + sequence.length * 2) % sequence.length];
      const delay = stagger * i + (steps - k) * STEP_MS;
      pending.push(window.setTimeout(() => {
        cell.textContent = shown;
        // The cell shows departure yellow while it turns, like a board taking a new value.
        cell.classList.add('is-flipping');
        // Alternating between two identical animations restarts it without a forced layout.
        cell.classList.toggle('is-step-a', !cell.classList.contains('is-step-a'));
        cell.classList.toggle('is-step-b', !cell.classList.contains('is-step-a'));
      }, delay));
    }
    pending.push(window.setTimeout(() => cell.classList.remove('is-flipping'), stagger * i + steps * STEP_MS + SETTLE_MS));
  });
}

/**
 * Counts read like a departures board: 04, 12. Past 99 a third tile is added
 * rather than showing a wrong number.
 * @param {number} n
 */
export function flapCount(n) {
  return String(Math.max(0, Math.floor(n) || 0)).padStart(2, '0');
}
