/* Status marks for guide blocks: a symbol and a word, colour only in the symbol (DESIGN.md). */

export const STATUSES = ['works', 'partial', 'missing', 'untested'];

const ICONS = {
  works: '<circle cx="8" cy="8" r="8" fill="currentColor"/><path d="m4.6 8.3 2.2 2.2 4.6-4.8" fill="none" stroke="#faf9fe" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  partial: '<circle cx="8" cy="8" r="6.8" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M8 1.2a6.8 6.8 0 0 1 0 13.6Z" fill="currentColor"/>',
  missing: '<circle cx="8" cy="8" r="8" fill="currentColor"/><path d="m5.3 5.3 5.4 5.4m0-5.4-5.4 5.4" fill="none" stroke="#faf9fe" stroke-width="1.9" stroke-linecap="round"/>',
  untested: '<circle cx="8" cy="8" r="6.8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-dasharray="3 2.4"/>',
};

const LEADING = new RegExp(`^\\s*(${STATUSES.join('|')})\\b\\s*:?\\s*`, 'i');

/**
 * Builds a status mark: <span class="status-mark status-works"><svg/>Works</span>
 * @param {string} status One of STATUSES
 * @returns {HTMLSpanElement}
 */
export function statusMark(status) {
  const key = status.toLowerCase();
  const span = document.createElement('span');
  span.className = `status-mark status-${key}`;
  span.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">${ICONS[key] || ICONS.untested}</svg>`;
  span.append(key[0].toUpperCase() + key.slice(1));
  return span;
}

/**
 * If an element's text starts with a status word ("Works: Claude-Agent/1.0"), removes the
 * word from the first text node and returns the status, else null. Markup after it is kept.
 * @param {Element} el The cell
 * @returns {string|null}
 */
export function takeLeadingStatus(el) {
  const match = el.textContent.match(LEADING);
  if (!match) return null;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node && !node.textContent.trim()) node = walker.nextNode();
  if (node) node.textContent = node.textContent.replace(LEADING, '');
  return match[1].toLowerCase();
}
