import { RefObject, useEffect, useRef } from 'react';

const openDialogStack: symbol[] = [];

const FOCUSABLE_SELECTOR = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(
    container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
  );
  return candidates.filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false;
    }
    return true;
  });
}

export interface DialogFocusTrapOptions {
  /** 開いたときに最初にフォーカスを移す要素 */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** 閉じたときに元の起点要素が DOM から消えていた場合の復帰先 */
  fallbackFocusRef?: RefObject<HTMLElement | null>;
}

export function useDialogFocusTrap(
  open: boolean,
  containerRef: RefObject<HTMLElement | null>,
  onEscape?: () => void,
  options?: DialogFocusTrapOptions
): void {
  const dialogIdRef = useRef<symbol | null>(null);
  if (!dialogIdRef.current) {
    dialogIdRef.current = Symbol('dialog');
  }
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  const initialFocusRefHolder = useRef(options?.initialFocusRef);
  initialFocusRefHolder.current = options?.initialFocusRef;

  const fallbackFocusRefHolder = useRef(options?.fallbackFocusRef);
  fallbackFocusRefHolder.current = options?.fallbackFocusRef;

  const previousActiveRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;

    const dialogId = dialogIdRef.current!;
    previousActiveRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    openDialogStack.push(dialogId);

    const rafId = window.requestAnimationFrame(() => {
      if (openDialogStack[openDialogStack.length - 1] !== dialogId) return;
      const container = containerRef.current;
      if (!container) return;
      if (
        document.activeElement instanceof Node &&
        container.contains(document.activeElement)
      ) {
        return;
      }
      const preferred = initialFocusRefHolder.current?.current;
      if (preferred && container.contains(preferred) && !preferred.hasAttribute('disabled')) {
        preferred.focus({ preventScroll: true });
        return;
      }
      const focusables = getFocusableElements(container);
      const target = focusables[0] ?? container;
      target.focus({ preventScroll: true });
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (openDialogStack[openDialogStack.length - 1] !== dialogId) return;
      const container = containerRef.current;
      if (!container) return;

      if (e.key === 'Escape') {
        if (onEscapeRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onEscapeRef.current();
        }
        return;
      }

      if (e.key !== 'Tab') return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement;

      if (!(active instanceof Node) || !container.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus({ preventScroll: true });
        return;
      }

      if (e.shiftKey) {
        if (active === first || active === container) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (active === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (openDialogStack[openDialogStack.length - 1] !== dialogId) return;
      const container = containerRef.current;
      if (!container) return;
      const target = e.target;
      if (target instanceof Node && !container.contains(target)) {
        const focusables = getFocusableElements(container);
        (focusables[0] ?? container).focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('focusin', handleFocusIn, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown, true);
      document.removeEventListener('focusin', handleFocusIn, true);

      const idx = openDialogStack.lastIndexOf(dialogId);
      if (idx !== -1) {
        openDialogStack.splice(idx, 1);
      }

      const prev = previousActiveRef.current;
      previousActiveRef.current = null;
      const fallbackRef = fallbackFocusRefHolder.current;

      window.requestAnimationFrame(() => {
        if (prev && prev.isConnected && !prev.hasAttribute('disabled')) {
          prev.focus({ preventScroll: true });
          return;
        }
        const fallback = fallbackRef?.current;
        if (fallback && fallback.isConnected && !fallback.hasAttribute('disabled')) {
          fallback.focus({ preventScroll: true });
        }
      });
    };
  }, [open, containerRef]);
}
