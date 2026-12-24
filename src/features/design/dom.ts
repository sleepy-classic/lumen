/**
 * Small DOM helpers shared by the views.
 */

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

export function qs<T extends Element = HTMLElement>(root: ParentNode, selector: string): T | null {
  return root.querySelector<T>(selector);
}

export function qsa<T extends Element = HTMLElement>(root: ParentNode, selector: string): T[] {
  return Array.from(root.querySelectorAll<T>(selector));
}

let uidCounter = 0;

/** Unique, selector-safe id fragment for SVG gradient ids. */
export function nextUid(prefix = 'lu'): string {
  uidCounter += 1;
  return `${prefix}${uidCounter}`;
}

/** True when the user or the device asks for less motion. */
export function devicePrefersReducedMotion(): boolean {
  try {
    return Boolean(
      typeof globalThis.matchMedia === 'function' &&
        globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches,
    );
  } catch {
    return false;
  }
}

/** Focused element's `data-focus-key`, used to restore focus after a re-render. */
export function activeFocusKey(root: ParentNode): string | null {
  const active = root.ownerDocument?.activeElement as HTMLElement | null;
  if (!active) return null;
  const key = active.getAttribute('data-focus-key');
  return key && root.contains(active) ? key : null;
}

export function restoreFocus(root: ParentNode, key: string | null): void {
  if (!key) return;
  const target = qs<HTMLElement>(root, `[data-focus-key="${key}"]`);
  if (target && typeof target.focus === 'function') {
    try {
      target.focus({ preventScroll: true });
    } catch {
      target.focus();
    }
  }
}

/** Inline visually-hidden style for elements that live outside `.lu-app`. */
export const VISUALLY_HIDDEN_STYLE =
  'position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap;border:0;';
