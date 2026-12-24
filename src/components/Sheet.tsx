import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';

function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
}

/** Adds 1:1 drag-to-dismiss with velocity projection to a sheet header or grabber. */
export function useDragHandle(panelRef: RefObject<HTMLElement | null>, onDismiss: () => void, enabled = true) {
  const cbRef = useRef(onDismiss);
  cbRef.current = onDismiss;

  return (el: HTMLElement | null) => {
    if (!el || !enabled) return;
    let dragging = false;
    let pid = 0;
    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let vy = 0;

    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const panel = panelRef.current;
      if (!panel) return;
      // Do not start a drag from interactive controls inside the header.
      if ((e.target as HTMLElement).closest('button, a, input, [role="slider"]')) return;
      dragging = true;
      pid = e.pointerId;
      startY = e.clientY;
      lastY = startY;
      lastT = performance.now();
      vy = 0;
      try {
        el.setPointerCapture(pid);
      } catch {
        /* ignore */
      }
      panel.style.transition = 'none';
    };
    const move = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== pid) return;
      const panel = panelRef.current;
      if (!panel) return;
      const now = performance.now();
      const raw = e.clientY - startY;
      const dy = raw < 0 ? -rubberband(-raw, 420) * 0.55 : raw;
      const dt = Math.max(1, now - lastT);
      vy = 0.7 * vy + 0.3 * ((e.clientY - lastY) / dt);
      lastY = e.clientY;
      lastT = now;
      panel.style.transform = `translate3d(0, ${dy}px, 0)`;
      if (raw > 4) e.preventDefault();
    };
    const up = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      const panel = panelRef.current;
      if (!panel) return;
      const h = panel.getBoundingClientRect().height || 420;
      const dy = Math.max(0, e.clientY - startY);
      const projected = dy + vy * 180;
      if (projected > h * 0.3 || vy > 0.62) {
        panel.style.transition = '';
        panel.style.transform = '';
        cbRef.current();
      } else {
        panel.style.transition = 'transform .42s cubic-bezier(.2,.9,.25,1.06)';
        panel.style.transform = 'translate3d(0, 0, 0)';
        window.setTimeout(() => {
          panel.style.transition = '';
          panel.style.transform = '';
        }, 440);
      }
    };
    const cancel = () => {
      if (!dragging) return;
      dragging = false;
      const panel = panelRef.current;
      if (!panel) return;
      panel.style.transition = 'transform .3s cubic-bezier(.2,.9,.25,1)';
      panel.style.transform = 'translate3d(0, 0, 0)';
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', cancel);
  };
}

interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  hideTitle?: boolean;
}

export function Sheet({ open, onClose, title, children, hideTitle }: SheetProps) {
  const [mounted, setMounted] = useState(open);
  const [closing, setClosing] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<ReactNode>(children);
  const titleRef = useRef(title);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  if (open) {
    contentRef.current = children;
    titleRef.current = title;
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (open) {
      setMounted(true);
      setClosing(false);
    } else if (mounted) {
      setClosing(true);
      timer = setTimeout(() => {
        setMounted(false);
        setClosing(false);
      }, 210);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [open, mounted]);

  useEffect(() => {
    if (!open || !mounted) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const panel = panelRef.current;
    const focusTimer = setTimeout(() => {
      if (!panel) return;
      const target = panel.querySelector<HTMLElement>('[data-autofocus]') || panel;
      target.focus({ preventScroll: true });
    }, 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), textarea, select, [tabindex]:not([tabindex="-1"])')].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true });
    };
  }, [open, mounted]);

  const bindHandle = useDragHandle(panelRef, () => closeRef.current());

  if (!mounted) return null;

  return createPortal(
    <div className={`sheet-layer ${closing ? 'is-closing' : ''}`}>
      <div className="sheet-scrim" onClick={() => closeRef.current()} aria-hidden="true" />
      <div className="sheet glass glass-5" role="dialog" aria-modal="true" aria-label={titleRef.current} tabIndex={-1} ref={panelRef}>
        <div className="sheet-grab" ref={bindHandle} aria-hidden="true">
          <span />
        </div>
        <div className="sheet-head">
          {!hideTitle && <h2 className="sheet-title">{titleRef.current}</h2>}
          <button type="button" className="icon-btn" onClick={() => closeRef.current()} aria-label="Close">
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="sheet-body">{contentRef.current}</div>
      </div>
    </div>,
    document.body,
  );
}
