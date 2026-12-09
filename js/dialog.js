// @ts-check
/**
 * One modal dialog, reused for passphrases, confirmations and linking a device.
 * It uses the native <dialog> element, so focus is trapped and Escape closes it
 * without extra code.
 */
import { h } from './view.js';

const dialog = /** @type {HTMLDialogElement} */ (document.getElementById('dialog'));
const title = /** @type {HTMLElement} */ (dialog.querySelector('.dialog__title'));
const body = /** @type {HTMLElement} */ (dialog.querySelector('.dialog__body'));
const actions = /** @type {HTMLElement} */ (dialog.querySelector('.dialog__actions'));

/** @type {null | ((value: string) => void)} */
let settle = null;
/** @type {Element | null} */
let returnTo = null;

dialog.addEventListener('close', () => {
  const done = settle;
  settle = null;
  done?.(dialog.returnValue || 'cancel');
  if (returnTo instanceof HTMLElement && returnTo.isConnected) returnTo.focus();
});

/**
 * Opens the dialog. Resolves with the value of the button that closed it,
 * or 'cancel'.
 * @param {{
 *   heading: string,
 *   content: (Node | string)[],
 *   buttons?: { label: string, value: string, primary?: boolean, danger?: boolean }[],
 *   onOpen?: () => void,
 * }} options
 * @returns {Promise<string>}
 */
export function openDialog({ heading, content, buttons = [], onOpen }) {
  if (dialog.open) closeDialog('cancel');
  returnTo = document.activeElement;
  title.textContent = heading;
  body.replaceChildren(...content);
  actions.replaceChildren(...buttons.map((b) => h('button', {
    type: 'submit',
    value: b.value,
    class: `button ${b.primary ? 'button--primary' : b.danger ? 'button--danger' : 'button--quiet'}`,
  }, b.label)));
  dialog.returnValue = '';
  dialog.showModal();
  onOpen?.();
  return new Promise((resolve) => { settle = resolve; });
}

/** @param {string} [value] */
export function closeDialog(value = 'cancel') {
  if (dialog.open) dialog.close(value);
}

/** Replaces what the open dialog shows, keeping it open. @param {(Node | string)[]} content */
export function setDialogContent(content) {
  body.replaceChildren(...content);
}

/** @param {{ label: string, value: string, primary?: boolean }[]} buttons */
export function setDialogButtons(buttons) {
  actions.replaceChildren(...buttons.map((b) => h('button', { type: 'submit', value: b.value, class: `button ${b.primary ? 'button--primary' : 'button--quiet'}` }, b.label)));
}

export function dialogOpen() {
  return dialog.open;
}

/**
 * Asks for a passphrase. With confirm, asks twice and checks they match.
 * Resolves with the passphrase, or null when cancelled.
 * @param {{ heading: string, intro: string, confirm?: boolean, action: string }} options
 * @returns {Promise<string | null>}
 */
export async function askPassphrase({ heading, intro, confirm = false, action }) {
  const first = /** @type {HTMLInputElement} */ (h('input', { class: 'field', id: 'pass-1', type: 'password', autocomplete: confirm ? 'new-password' : 'current-password', minlength: '8', required: true }));
  const second = /** @type {HTMLInputElement} */ (h('input', { class: 'field', id: 'pass-2', type: 'password', autocomplete: 'new-password', required: true }));
  const error = h('p', { class: 'editor__error', id: 'pass-error', hidden: true });
  first.setAttribute('aria-describedby', 'pass-error');
  const content = [
    h('p', {}, intro),
    h('label', { class: 'editor__label', for: 'pass-1' }, 'Passphrase'),
    first,
    ...(confirm ? [h('label', { class: 'editor__label', for: 'pass-2' }, 'Type it again'), second] : []),
    error,
  ];
  const form = /** @type {HTMLFormElement} */ (dialog.querySelector('form'));
  /** @param {SubmitEvent} event */
  const check = (event) => {
    const submitter = /** @type {HTMLButtonElement | null} */ (event.submitter);
    if (!submitter || submitter.value !== 'ok') return;
    let message = '';
    if (first.value.length < 8) message = 'Use at least 8 characters.';
    else if (confirm && first.value !== second.value) message = 'The two passphrases are different.';
    if (message) {
      event.preventDefault();
      error.textContent = message;
      error.hidden = false;
      first.setAttribute('aria-invalid', 'true');
      first.focus();
    }
  };
  form.addEventListener('submit', check);
  const result = await openDialog({
    heading,
    content,
    buttons: [{ label: 'Cancel', value: 'cancel' }, { label: action, value: 'ok', primary: true }],
    onOpen: () => first.focus(),
  });
  form.removeEventListener('submit', check);
  return result === 'ok' ? first.value : null;
}

/**
 * A yes-or-no question.
 * @param {{ heading: string, text: string, yes: string, no?: string, danger?: boolean }} options
 */
export async function confirmDialog({ heading, text, yes, no = 'Cancel', danger = false }) {
  const result = await openDialog({
    heading,
    content: [h('p', {}, text)],
    buttons: [{ label: no, value: 'cancel' }, { label: yes, value: 'ok', primary: !danger, danger }],
  });
  return result === 'ok';
}
