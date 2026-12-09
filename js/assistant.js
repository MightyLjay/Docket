// @ts-check
/**
 * The Assistant panel: drafting cards from notes, and questions about the
 * board. Drafted cards are shown for review and added only when the visitor
 * says so, as one change that a single Undo removes.
 */
import { h } from './view.js';
import { plural, LIMITS } from './store.js';
import { describeBoard } from './ai.js';

/** @typedef {import('./store.js').Board} Board */

/**
 * @param {{
 *   panel: HTMLElement,
 *   ai: ReturnType<typeof import('./ai.js').createAI>,
 *   getBoard: () => Board,
 *   getContext: () => Promise<{ entries: any[], ages: Record<string, number> }>,
 *   addCards: (columnId: string, cards: { title: string, notes: string }[]) => Promise<boolean>,
 *   onEngineChange: () => void,
 *   speak: (message: string) => void,
 * }} options
 */
export function createAssistant({ panel, ai, getBoard, getContext, addCards, onEngineChange, speak }) {
  const status = /** @type {HTMLElement} */ (panel.querySelector('[data-ai="status"]'));
  const draftForm = /** @type {HTMLFormElement} */ (panel.querySelector('[data-ai="draft-form"]'));
  const draftResult = /** @type {HTMLElement} */ (panel.querySelector('[data-ai="draft-result"]'));
  const askForm = /** @type {HTMLFormElement} */ (panel.querySelector('[data-ai="ask-form"]'));
  const answer = /** @type {HTMLElement} */ (panel.querySelector('[data-ai="answer"]'));
  const keyForm = /** @type {HTMLFormElement} */ (panel.querySelector('[data-ai="key-form"]'));
  const keyInput = /** @type {HTMLInputElement} */ (keyForm.elements.namedItem('key'));
  const forget = /** @type {HTMLButtonElement} */ (panel.querySelector('[data-action="forget-key"]'));
  const columnSelect = /** @type {HTMLSelectElement} */ (draftForm.elements.namedItem('column'));
  /** @type {AbortController | null} */
  let running = null;

  // The first use may download the browser's model, which can take minutes:
  // show how far it has got, in steps of 10% so screen readers are not flooded.
  let shownStep = -1;
  ai.onProgress((fraction) => {
    const step = Math.floor(fraction * 10);
    if (step === shownStep) return;
    shownStep = step;
    for (const el of panel.querySelectorAll('.ai-busy')) el.textContent = `Downloading the model: ${step * 10}%`;
  });

  /** Shows which engine runs and what leaves the device. */
  function refresh() {
    const engine = ai.engine();
    const device = ai.device();
    let text;
    if (engine === 'device') {
      text = device === 'available'
        ? 'Runs on this device, with the model built into this browser. Nothing you ask leaves the device.'
        : 'Runs on this device, with the model built into this browser. The browser downloads the model the first time, then it works offline.';
    } else if (engine === 'claude') {
      text = 'Runs on Claude, with your API key. The cards you ask about are sent to Anthropic, so it needs a connection.';
    } else if (ai.mode() === 'device') {
      text = 'This browser has no built-in model. Try recent desktop Chrome, or let the assistant use Claude with your key.';
    } else {
      text = device === 'unsupported' || device === 'unavailable'
        ? 'This browser has no built-in model. To use the assistant here, add a Claude API key below.'
        : 'Choose how the assistant runs below.';
    }
    status.textContent = text;
    for (const el of panel.querySelectorAll('[data-ai-ready]')) /** @type {HTMLElement} */ (el).hidden = !engine;
    for (const radio of panel.querySelectorAll('input[name="ai-provider"]')) {
      const input = /** @type {HTMLInputElement} */ (radio);
      input.checked = input.value === ai.mode();
    }
    forget.hidden = !ai.hasKey();
    keyInput.placeholder = ai.hasKey() ? 'A key is saved. Paste a new one to replace it.' : 'sk-ant-…';

    const board = getBoard();
    const signature = board.columns.map((c) => `${c.id}:${c.title}`).join('|');
    if (columnSelect.dataset.signature !== signature) {
      const chosen = columnSelect.value;
      columnSelect.replaceChildren(...board.columns.map((c) => h('option', { value: c.id }, c.title)));
      columnSelect.dataset.signature = signature;
      if (board.columns.some((c) => c.id === chosen)) columnSelect.value = chosen;
    }
  }

  /** @param {HTMLElement} target @param {string} text */
  function busy(target, text) {
    target.replaceChildren(h('p', { class: 'ai-busy', role: 'status' }, text));
  }

  /** @param {HTMLElement} target @param {unknown} error */
  function fail(target, error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      target.replaceChildren();
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    target.replaceChildren(h('p', { class: 'ai-error', role: 'alert' }, message));
  }

  function start() {
    running?.abort();
    running = new AbortController();
    return running.signal;
  }

  /* ---------- Draft cards ---------- */

  draftForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const text = /** @type {HTMLTextAreaElement} */ (draftForm.elements.namedItem('text')).value.trim();
    if (!text) {
      /** @type {HTMLElement} */ (draftForm.elements.namedItem('text')).focus();
      return;
    }
    const columnId = columnSelect.value;
    const signal = start();
    busy(draftResult, ai.device() === 'downloadable' && ai.engine() === 'device' ? 'Downloading the model, then drafting' : 'Drafting cards');
    let cards;
    try {
      cards = await ai.draft(text, signal);
    } catch (error) {
      fail(draftResult, error);
      return;
    }
    onEngineChange();
    if (!cards.length) {
      draftResult.replaceChildren(h('p', {}, 'No work found in that text.'));
      return;
    }
    const list = h('ul', { class: 'ai-cards' }, ...cards.map((card, i) => h('li', {},
      h('label', { class: 'ai-card' },
        h('input', { type: 'checkbox', checked: true, dataset: { index: String(i) } }),
        h('span', {}, h('span', { class: 'ai-card__title' }, card.title), card.notes ? h('span', { class: 'ai-card__notes' }, card.notes) : ''),
      ),
    )));
    const add = h('button', { type: 'button', class: 'button button--primary' }, `Add ${plural(cards.length, 'card')}`);
    const discard = h('button', { type: 'button', class: 'button button--quiet' }, 'Discard');
    const countChecked = () => [...list.querySelectorAll('input:checked')].length;
    list.addEventListener('change', () => {
      const n = countChecked();
      add.textContent = n ? `Add ${plural(n, 'card')}` : 'Add cards';
      /** @type {HTMLButtonElement} */ (add).disabled = !n;
    });
    add.addEventListener('click', async () => {
      const chosen = [...list.querySelectorAll('input:checked')].map((input) => cards[Number(/** @type {HTMLInputElement} */ (input).dataset.index)]);
      const board = getBoard();
      const room = LIMITS.cards - Object.keys(board.cards).length;
      if (chosen.length > room) {
        draftResult.prepend(h('p', { class: 'ai-error' }, `The board has room for ${plural(Math.max(0, room), 'more card')}.`));
        return;
      }
      if (await addCards(columnId, chosen)) {
        draftResult.replaceChildren(h('p', { role: 'status' }, `Added ${plural(chosen.length, 'card')}. One Undo removes them all.`));
        /** @type {HTMLTextAreaElement} */ (draftForm.elements.namedItem('text')).value = '';
      }
    });
    discard.addEventListener('click', () => {
      draftResult.replaceChildren();
      /** @type {HTMLElement} */ (draftForm.elements.namedItem('text')).focus();
    });
    draftResult.replaceChildren(
      h('p', {}, `Drafted ${plural(cards.length, 'card')}. Untick any you don’t want.`),
      list,
      h('div', { class: 'hood__actions' }, add, discard),
    );
    speak(`Drafted ${plural(cards.length, 'card')} for review.`);
  });

  /* ---------- Questions ---------- */

  /** @param {string} question */
  async function ask(question) {
    const signal = start();
    busy(answer, 'Thinking');
    try {
      const extra = await getContext();
      const limit = ai.engine() === 'device' ? 5000 : 30000;
      const text = await ai.ask(question, describeBoard(getBoard(), { ...extra, limit }), signal);
      onEngineChange();
      answer.replaceChildren(
        h('p', { class: 'ai-meta' }, question),
        h('div', { class: 'ai-answer' }, text),
        h('p', { class: 'ai-meta' }, ai.engine() === 'device' ? 'Answered on this device. Check it against your cards.' : 'Answered by Claude. Check it against your cards.'),
      );
      speak('Answer ready.');
    } catch (error) {
      fail(answer, error);
    }
  }

  askForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const input = /** @type {HTMLInputElement} */ (askForm.elements.namedItem('question'));
    const question = input.value.trim();
    if (question) ask(question);
    else input.focus();
  });
  panel.addEventListener('click', (event) => {
    const chip = /** @type {HTMLElement} */ (event.target).closest('[data-ask]');
    if (chip instanceof HTMLElement) ask(chip.dataset.ask || '');
  });

  /* ---------- Settings ---------- */

  panel.addEventListener('change', (event) => {
    const target = /** @type {HTMLInputElement} */ (event.target);
    if (target.name !== 'ai-provider') return;
    ai.setMode(/** @type {any} */ (target.value));
    refresh();
    onEngineChange();
  });
  keyForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = keyInput.value.trim();
    if (!value) {
      keyInput.focus();
      return;
    }
    ai.setKey(value);
    keyInput.value = '';
    refresh();
    onEngineChange();
    speak('Key saved in this browser.');
  });
  forget.addEventListener('click', () => {
    ai.setKey('');
    refresh();
    onEngineChange();
    keyInput.focus();
    speak('Key forgotten.');
  });

  return { refresh };
}
