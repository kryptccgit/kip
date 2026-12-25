import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { cls } from '../lib/format';

// Drag-to-resize for the sidebar, the side panels and the terminal. A size is kept per panel in the window's
// localStorage; a second press on the edge right after the first puts it back. While dragging, a clear layer covers the page (portaled to
// body, no-drag) so a preview's webview or a terminal can't swallow the mouse.

const KEY = (name: string): string => `agent.size.${name}`;

/** A panel's size in pixels, remembered across starts. */
export function usePanelSize(name: string, initial: number): [number, (n: number) => void, () => void] {
  const [size, setSize] = useState<number>(() => {
    const n = Number(localStorage.getItem(KEY(name)));
    return Number.isFinite(n) && n > 0 ? n : initial;
  });
  const set = useCallback(
    (n: number) => {
      setSize(n);
      localStorage.setItem(KEY(name), String(Math.round(n)));
    },
    [name],
  );
  const reset = useCallback(() => {
    setSize(initial);
    localStorage.removeItem(KEY(name));
  }, [name, initial]);
  return [size, set, reset];
}

/**
 * The edge to drag. side: which edge of the panel it sits on (the one towards the thread: left for a panel on the right,
 * right for one on the left or the sidebar, top for the terminal). min and max bound the size; max may be a function
 * read at drag time (the window's width).
 */
export function ResizeHandle({
  side,
  size,
  set,
  reset,
  min,
  max,
  label,
}: {
  side: 'left' | 'right' | 'top';
  size: number;
  set: (n: number) => void;
  reset: () => void;
  min: number;
  max: number | (() => number);
  label: string;
}) {
  const [drag, setDrag] = useState(false);
  const start = useRef<{ at: number; size: number } | null>(null);
  /** When the edge was last pressed and let go without dragging. The layer below takes the click, so the browser's own double click never reaches the edge. */
  const pressed = useRef(-Infinity);

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent): void => {
      const s = start.current;
      if (!s) return;
      const pos = side === 'top' ? e.clientY : e.clientX;
      if (Math.abs(pos - s.at) > 3) pressed.current = -Infinity;
      const d = side === 'left' || side === 'top' ? s.at - pos : pos - s.at;
      const hi = typeof max === 'function' ? max() : max;
      set(Math.round(Math.max(min, Math.min(Math.max(min, hi), s.size + d))));
    };
    const up = (): void => {
      start.current = null;
      setDrag(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('blur', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('blur', up);
    };
  }, [drag, side, min, max, set]);

  const across = side === 'top';
  return (
    <>
      <div
        role="separator"
        aria-orientation={across ? 'horizontal' : 'vertical'}
        aria-label={label}
        title={`${label}: drag to resize, double-click to reset`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          if (e.timeStamp - pressed.current < 400) {
            pressed.current = -Infinity;
            return reset();
          }
          pressed.current = e.timeStamp;
          // From the size on screen: a panel whose kept size no longer fits is drawn smaller, and must follow at once.
          const box = e.currentTarget.parentElement;
          const drawn = (across ? box?.offsetHeight : box?.offsetWidth) || size;
          start.current = { at: across ? e.clientY : e.clientX, size: Math.min(size, drawn) };
          setDrag(true);
        }}
        className={cls(
          'no-drag group absolute z-30',
          across ? 'inset-x-0 -top-1 h-2 cursor-row-resize' : 'inset-y-0 w-2 cursor-col-resize',
          side === 'left' && '-left-1',
          side === 'right' && '-right-1',
        )}
      >
        <span
          className={cls(
            'pointer-events-none absolute bg-krypt-purple/70 opacity-0 transition-opacity group-hover:opacity-100',
            drag && 'opacity-100',
            across ? 'inset-x-0 top-[3px] h-[2px]' : 'inset-y-0 left-[3px] w-[2px]',
          )}
        />
      </div>
      {drag && createPortal(<div className={cls('no-drag fixed inset-0 z-[200]', across ? 'cursor-row-resize' : 'cursor-col-resize')} />, document.body)}
    </>
  );
}

/** A panel's kept size, for what has to know it without drawing it (`usePanel` in lib/shell.ts). */
export const savedSize = (name: string, unless: number): number => Number(localStorage.getItem(KEY(name))) || unless;
