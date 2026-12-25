import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { ROW, widgetDef, type Widget } from '@shared/profile';
import { cls } from '../lib/format';
import { frameFit } from './grid';
import { CARDS } from './Canvas';
import { BAR, colWidth, setCard, setOpts, setTitle, stage, useHome } from './useEdit';
import { WidgetOptions } from './widgets';

const WIDTH = 300;
const GAP = 12;

/** One widget's settings, beside it. Every change shows on the canvas at once and can be undone. */
export function WidgetSettings({ w, home }: { w: Widget; home: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  // From its cells, not from the element: that may still be sliding to its place.
  useLayoutEffect(() => {
    const put = (): void => {
      const c = stage.canvas?.getBoundingClientRect();
      if (!c) return;
      const cw = colWidth();
      const left = c.left + w.x * cw;
      const right = left + w.w * cw;
      const side = right + GAP + WIDTH <= window.innerWidth - GAP ? right + GAP : left - GAP - WIDTH >= GAP ? left - GAP - WIDTH : window.innerWidth - GAP - WIDTH;
      const h = box.current?.offsetHeight ?? 0;
      const top = Math.max(BAR, Math.min(c.top + w.y * ROW, window.innerHeight - GAP - h));
      setPos((p) => (p && p.left === side && p.top === top ? p : { left: side, top }));
    };
    put();
    const page = stage.page;
    const o = new ResizeObserver(put);
    if (box.current) o.observe(box.current);
    if (page) o.observe(page);
    page?.addEventListener('scroll', put, { passive: true });
    window.addEventListener('resize', put);
    return () => {
      o.disconnect();
      page?.removeEventListener('scroll', put);
      window.removeEventListener('resize', put);
    };
  }, [w.x, w.y, w.w, w.h]);
  // The keyboard goes in with it and back to the widget after.
  const ready = !!pos;
  useEffect(() => {
    // Not while it is still hidden, waiting for its place: that takes no focus.
    if (ready) box.current?.focus({ preventScroll: true });
    return () => {
      if (document.activeElement === document.body && useHome.getState().sel.includes(w.id)) stage.canvas?.querySelector<HTMLElement>(`[data-wid="${w.id}"]`)?.focus({ preventScroll: true });
    };
  }, [w.id, ready]);
  const def = widgetDef(w.type);
  return createPortal(
    <div
      ref={box}
      role="dialog"
      tabIndex={-1}
      aria-label={`${def.name} settings`}
      data-own-keys
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, width: WIDTH, maxHeight: `calc(100vh - ${BAR + GAP}px)`, visibility: pos ? 'visible' : 'hidden' }}
      className="no-drag fixed z-[46] flex flex-col rounded-2xl border border-white/10 bg-krypt-panel shadow-2xl shadow-black/70 outline-none"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-white/[0.07] py-2 pl-4 pr-2">
        <span className="text-sm font-semibold">{def.name}</span>
        <button onClick={() => useHome.setState({ open: null })} aria-label="Close" title="Close (Esc)" className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
        <label>
          <span className="mb-1.5 block text-xs font-semibold text-white/80">Heading</span>
          <input className="input py-1.5" value={w.title ?? ''} maxLength={80} placeholder="None" onChange={(e) => setTitle(w.id, e.target.value)} />
          {w.title && !frameFit(w.h, def.minH, w.card !== 'clear', true).title && <span className="mt-1.5 block text-[11px] leading-snug text-white/45">It is too low to show its heading. Make it taller.</span>}
        </label>
        <div>
          <div className="mb-1.5 text-xs font-semibold text-white/80">Card</div>
          <div role="group" aria-label="Card" className="grid grid-cols-3 gap-1.5">
            {CARDS.map((c) => (
              <button
                key={c.id}
                aria-pressed={w.card === c.id}
                onClick={() => setCard([w.id], c.id)}
                className={cls('flex flex-col items-center gap-1.5 rounded-lg border px-2 py-2 text-[11px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-krypt-purple', w.card === c.id ? 'border-white/40 bg-white/10 text-white' : 'border-white/10 text-white/60 hover:border-white/25 hover:text-white')}
              >
                <span className={cls('h-4 w-7 rounded border', c.look)} />
                {c.id === 'glass' ? 'Glass' : c.id === 'solid' ? 'Solid' : 'None'}
              </button>
            ))}
          </div>
        </div>
        <WidgetOptions w={w} set={(o) => setOpts(home, w.id, o)} />
      </div>
    </div>,
    document.body,
  );
}
