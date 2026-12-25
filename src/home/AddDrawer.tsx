import { useEffect, useRef, useState, type PointerEvent as ReactPointer } from 'react';
import { createPortal } from 'react-dom';
import { Search, X } from 'lucide-react';
import { COLS, MAX_ROWS, MAX_WIDGETS, ROW, WIDGETS, widgetDef, type WidgetDef, type WidgetType } from '@shared/profile';
import { cls } from '../lib/format';
import { WidgetSketch } from './HomeThumb';
import { snapMove } from './grid';
import { addWidget, BAR, colWidth, edgeSpeed, held as carried, inView, rest, reveal, shown, stage, useHome, useLive } from './useEdit';
import { widgetIcon } from './widgets';

const GROUPS = [...new Set(WIDGETS.map((w) => w.group))];

/** Every widget there is. Press one for the first free place in sight, or drag it to where it should be. */
export function AddDrawer({ count, right, top }: { count: number; right: number; top: number }) {
  const [q, setQ] = useState('');
  const [held, setHeld] = useState<{ type: WidgetType; x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const stop = useRef<(() => void) | null>(null);
  /** The click that ends a drag adds nothing. */
  const dragged = useRef(false);
  useEffect(() => () => stop.current?.(), []);
  const words = q.trim().toLowerCase();
  const list = WIDGETS.filter((w) => !words || `${w.name} ${w.note} ${w.group}`.toLowerCase().includes(words));
  const full = count >= MAX_WIDGETS;

  const add = (type: WidgetType): void => {
    const id = addWidget(type, inView((box.current?.getBoundingClientRect().left ?? Infinity) - 8));
    if (id) reveal(id);
  };
  const press = (e: ReactPointer, def: WidgetDef): void => {
    if (e.button !== 0 || stop.current) return;
    dragged.current = false;
    const from = { x: e.clientX, y: e.clientY };
    let at = { ...from, alt: e.altKey };
    let on = false;
    let frame = 0;
    /** The place under the pointer, or null off the canvas. */
    const spot = (): { x: number; y: number } | null => {
      const p = stage.page?.getBoundingClientRect();
      const c = stage.canvas?.getBoundingClientRect();
      if (!p || !c || at.x < p.left || at.x > p.right || at.y < p.top || at.y > p.bottom) return null;
      const size = { w: def.w, h: def.h };
      const raw = { x: (at.x - c.left) / colWidth() - def.w / 2, y: (at.y - c.top) / ROW - def.h / 2 };
      const box = { x: Math.min(COLS - def.w, Math.max(0, raw.x)), y: Math.min(MAX_ROWS - def.h, Math.max(0, raw.y)) };
      const to = snapMove({ x: 0, y: 0, ...size }, box.x, box.y, shown().widgets, !at.alt);
      useLive.setState({ land: [{ x: to.dx, y: to.dy, ...size }], guides: to.guides });
      return { x: to.dx, y: to.dy };
    };
    const draw = (): void => {
      frame = 0;
      setHeld({ type: def.type, x: at.x, y: at.y });
      if (!spot()) return rest();
      const speed = edgeSpeed(at.y);
      const was = stage.page!.scrollTop;
      if (speed) stage.page!.scrollTop += speed;
      if (stage.page!.scrollTop !== was) frame = requestAnimationFrame(draw);
    };
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId !== e.pointerId) return;
      at = { x: ev.clientX, y: ev.clientY, alt: ev.altKey };
      if (!on && Math.hypot(at.x - from.x, at.y - from.y) < 6) return;
      on = dragged.current = true;
      frame ||= requestAnimationFrame(draw);
    };
    const end = (keep: boolean): void => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', lost);
      window.removeEventListener('blur', lost);
      stop.current = carried.cancel = null;
      const to = keep && on ? spot() : null;
      if (to) addWidget(def.type, to);
      rest();
      setHeld(null);
    };
    const up = (ev: PointerEvent): void => {
      if (ev.pointerId !== e.pointerId) return;
      at = { x: ev.clientX, y: ev.clientY, alt: ev.altKey };
      end(true);
    };
    const lost = (): void => end(false);
    stop.current = carried.cancel = lost;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', lost);
    window.addEventListener('blur', lost);
  };

  const def = held && widgetDef(held.type);
  return createPortal(
    <>
      <div
        ref={box}
        role="dialog"
        aria-label="Add a widget"
        style={{ right, top }}
        className={cls(
          'no-drag fixed bottom-3 z-[44] flex w-[300px] flex-col rounded-2xl border border-white/10 bg-krypt-panel shadow-2xl shadow-black/70 transition-[opacity,transform] duration-150',
          // Out of the way of what is carried out of it, so the canvas under it can take it.
          held ? 'pointer-events-none translate-x-6 opacity-0' : 'animate-fade-in',
        )}
      >
        <div className="flex shrink-0 items-center justify-between py-2 pl-4 pr-2">
          <span className="text-sm font-semibold">Add a widget</span>
          <button onClick={() => useHome.setState({ panel: null })} aria-label="Close" title="Close (Esc)" className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        <label className="relative mx-3 mb-2 block shrink-0">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/40" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search widgets" aria-label="Search widgets" className="input py-1.5 pl-8" />
        </label>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
          {full && <p className="mb-2 rounded-lg border border-amber-400/30 bg-amber-950/40 px-2.5 py-2 text-xs text-amber-100">This home holds {MAX_WIDGETS} widgets, the most there can be. Remove some first.</p>}
          {GROUPS.map((g) => {
            const mine = list.filter((w) => w.group === g);
            if (!mine.length) return null;
            return (
              <section key={g} aria-label={g} className="mb-3">
                <h3 className="px-1 pb-1.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted">{g}</h3>
                <div className="flex flex-col gap-1.5">
                  {mine.map((w) => {
                    const Icon = widgetIcon(w.type);
                    return (
                      <button
                        key={w.type}
                        disabled={full}
                        onPointerDown={(e) => press(e, w)}
                        onClick={() => {
                          if (!dragged.current) add(w.type);
                          dragged.current = false;
                        }}
                        className="group/t flex cursor-grab touch-none items-center gap-3 rounded-xl border border-white/[0.07] bg-white/[0.03] p-2 text-left outline-none transition hover:border-white/25 hover:bg-white/[0.07] focus-visible:ring-2 focus-visible:ring-krypt-purple disabled:cursor-default disabled:opacity-40"
                      >
                        <span className="flex h-12 w-[72px] shrink-0 items-center justify-center rounded-lg bg-krypt-void p-1.5">
                          <WidgetSketch type={w.type} card={w.card} w={w.w} h={w.h} className="max-h-full w-full" />
                        </span>
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 text-[13px] font-semibold text-white/90">
                            <Icon className="h-3.5 w-3.5 shrink-0 text-krypt-purple" />
                            {w.name}
                          </span>
                          <span className="mt-0.5 block text-[11px] leading-snug text-krypt-muted">{w.note}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {!list.length && <p className="px-1 py-6 text-center text-xs text-krypt-muted">No widget by that name.</p>}
        </div>
        <p className="shrink-0 border-t border-white/[0.07] px-4 py-2 text-[11px] text-krypt-muted">Press to add. Drag to put it somewhere.</p>
      </div>
      {held && def && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[47] rounded-2xl border border-krypt-purple/70 bg-krypt-panel/80 p-2 shadow-2xl shadow-black/60"
          style={{ left: 0, top: 0, width: def.w * colWidth() - 8, height: Math.max(20, def.h * ROW - 8), transform: `translate3d(${held.x}px, ${held.y}px, 0) translate(-50%, -50%)` }}
        >
          <WidgetSketch type={def.type} card="clear" w={def.w} h={def.h} className="h-full w-full" />
        </div>
      )}
    </>,
    document.body,
  );
}

/** Where the drawer and the panels start: under the edit bar. */
export const underBar = (pageTop: number): number => pageTop + BAR - 4;
