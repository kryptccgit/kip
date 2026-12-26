import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** A row in a PopMenu. */
export const MENU_ITEM = 'flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-white/80 hover:bg-white/[0.07] hover:text-white disabled:opacity-40';
/** A section heading in a PopMenu. */
export const MENU_HEAD = 'px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted';

/** The menu button pressed last (null: something else was), noted before its own click handler opens the menu. */
let pressed: Element | null = null;
window.addEventListener('click', (e) => (pressed = e.target instanceof Element ? e.target.closest('[data-menu-anchor]') : null), true);

/**
 * A small menu beside the element that opened it. Portaled to body, because a
 * glass panel (the sidebar) is the containing block for fixed children and
 * clips them; frost, not live glass. It closes on a click elsewhere, Esc, the
 * person scrolling what is behind it, or a resize. A page that scrolls by itself
 * is no reason: a working thread does all the time, and every menu in the app
 * closed under the pointer. (The wheel and touch are the person's.) Give the opening button `data-menu-anchor`, so a second
 * click on it closes the menu instead of opening it again.
 */
export function PopMenu({ anchor, onClose, children, width = 236 }: { anchor: DOMRect; onClose: () => void; children: ReactNode; width?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const opener = useRef(pressed);
  const placed = useRef<DOMRect | null>(null);

  // Below the anchor, or above it when there's no room; always inside the window, and under the title bar, where
  // Windows and Linux draw the window's own buttons over the page.
  useLayoutEffect(() => {
    const h = box.current?.offsetHeight ?? 0;
    // Placed once per anchor: drawn again (any thread's change does that) it stays where it is, or its rows would move under the pointer.
    const fits = Math.max(48, window.innerHeight - 8 - h);
    if (placed.current === anchor) return setPos((p) => (p && p.top > fits ? { ...p, top: fits } : p));
    placed.current = anchor;
    const left = Math.round(Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8)));
    const below = anchor.bottom + 4;
    const top = Math.round(below + h > window.innerHeight - 8 ? Math.max(48, anchor.top - h - 4) : below);
    setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }));
  }, [anchor, width, children]);

  // Something inside opened or closed (Snooze's times) without the menu being drawn again: moved up only as far as it needs.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const o = new ResizeObserver(() => {
      const fits = Math.max(48, window.innerHeight - 8 - el.offsetHeight);
      setPos((p) => (p && p.top > fits ? { ...p, top: fits } : p));
    });
    o.observe(el);
    return () => o.disconnect();
  }, []);

  useEffect(() => {
    const inside = (n: EventTarget | null): boolean => n instanceof Node && !!box.current?.contains(n);
    // Its own button only: a press on another menu's button closes this one, or both would be open.
    const own = (n: EventTarget | null): boolean => !!opener.current && n instanceof Element && n.closest('[data-menu-anchor]') === opener.current;
    const away = (e: MouseEvent): void => {
      if (inside(e.target) || own(e.target)) return;
      close.current();
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      // Closes the menu only: the thread behind keeps running.
      e.preventDefault();
      e.stopPropagation();
      close.current();
    };
    const scrolled = (e: Event): void => {
      if (!inside(e.target)) close.current();
    };
    const gone = (): void => close.current();
    window.addEventListener('mousedown', away, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('wheel', scrolled, { capture: true, passive: true });
    window.addEventListener('touchmove', scrolled, { capture: true, passive: true });
    window.addEventListener('resize', gone);
    window.addEventListener('blur', gone);
    return () => {
      window.removeEventListener('mousedown', away, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('wheel', scrolled, true);
      window.removeEventListener('touchmove', scrolled, true);
      window.removeEventListener('resize', gone);
      window.removeEventListener('blur', gone);
    };
  }, []);

  return createPortal(
    <div
      ref={box}
      role="menu"
      className="glass-card fixed z-[80] max-h-[80vh] overflow-y-auto rounded-xl p-1.5 text-xs"
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width, visibility: pos ? 'visible' : 'hidden' }}
    >
      {children}
    </div>,
    document.body,
  );
}
