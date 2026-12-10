// @ts-check
/**
 * A side panel opened from a band button: History and Assistant use it.
 * Under the hood has its own controller with the same behaviour.
 */

/**
 * @param {{ panel: HTMLElement, toggle: HTMLButtonElement, onOpen?: () => void, beforeOpen?: () => void }} options
 */
export function createPanel({ panel, toggle, onOpen, beforeOpen }) {
  let open = false;
  const heading = /** @type {HTMLElement} */ (panel.querySelector('.hood__title'));

  /**
   * @param {boolean} next
   * @param {{ focus?: boolean, section?: string }} [options]
   */
  function setOpen(next, { focus = true, section = '' } = {}) {
    if (next === open && !section) return;
    if (next) beforeOpen?.();
    open = next;
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    document.documentElement.classList.toggle(`${panel.id}-open`, open);
    if (open) {
      onOpen?.();
      const target = section ? panel.querySelector(`#${section}`) : heading;
      if (target instanceof HTMLElement) {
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
    if (event.key === 'Escape' && !(/** @type {HTMLElement} */ (event.target).closest('dialog'))) {
      event.stopPropagation();
      setOpen(false);
    }
  });

  return { setOpen, isOpen: () => open, panel };
}
