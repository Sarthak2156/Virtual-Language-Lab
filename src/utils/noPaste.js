export const COPY_PASTE_DISABLED_NOTICE =
  'Please type your answer manually. Copy-paste is disabled for this activity.';

/**
 * Create React event handlers that deter copy/paste/cut and context-menu paste
 * inside designated student writing fields without interfering with normal typing,
 * selection, backspace, delete, or assistive navigation.
 *
 * Limitation: Client-side paste restrictions are only an educational deterrent
 * and cannot prevent external tools, browser extensions, or devtools from modifying fields.
 *
 * @param {(message: string) => void} onBlocked
 * @returns {object}
 */
export function createNoPasteHandlers(onBlocked) {
  function triggerNotice(event) {
    event.preventDefault();
    if (typeof onBlocked === 'function') {
      onBlocked(COPY_PASTE_DISABLED_NOTICE);
    }
  }

  return {
    onPaste: triggerNotice,
    onCopy: triggerNotice,
    onCut: triggerNotice,
    onContextMenu: triggerNotice,
    onKeyDown: (event) => {
      const hasModifier = Boolean(event.ctrlKey || event.metaKey);
      const key = String(event.key ?? '').toLowerCase();
      if (hasModifier && (key === 'v' || key === 'c' || key === 'x')) {
        triggerNotice(event);
      }
    },
  };
}
