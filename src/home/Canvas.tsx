import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointer } from 'react';
import { BringToFront, Copy, SendToBack, Settings2, Trash2 } from 'lucide-react';
import { COLS, MAX_ROWS, ROW, widgetDef, type HomeScreen, type Widget, type WidgetCard } from '@shared/profile';
import { HomeTop } from '../components/HomeTop';
import { cls } from '../lib/format';
import { useApp } from '../state/store';
import { bounds, boxOf, HANDLES, hits, moveBy, pullHandle, readingOrder, rowsOf, same, snapMove, snapResize, stack, type Box, type Handle } from './grid';
import { BAR, colWidth, duplicate, edgeSpeed, held, place, removeWidgets, rest, restack, setCard, shown, stage, useHome, useLive } from './useEdit';
import { pct, WidgetFrame } from './WidgetFrame';

/** Under this width the columns are too thin to read: one column instead. */
const NARROW = 720;
/** How far the pointer goes before a press is a drag, in px. */
const SLACK = 4;
const NONE: string[] = [];

type Drag = { startX: number; startY: number; on: boolean; id: number } & (
  | { kind: 'move'; hit: string; ids: string[]; boxes: Box[]; others: Box[] }
  | { kind: 'size'; hit: string; handle: Handle; box: Box; others: Box[] }
  | { kind: 'marquee'; had: string[] }
);

/** Dragging, resizing and drawing a box over the empty canvas, all from one press on the page. */
function useDrag(): (e: ReactPointer<HTMLElement>) => void {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return useCallback((e: ReactPointer<HTMLElement>) => {
    const target = e.target as HTMLElement;
    const page = stage.page;
    const canvas = stage.canvas;
    if (e.button !== 0 || !page || !canvas || stop.current || target.closest('[data-edit-ui]')) return;
    // The page's own scrollbar.
    if (target === page && e.clientX >= page.getBoundingClientRect().left + page.clientWidth) return;
    const { sel } = useHome.getState();
    const { widgets } = shown();
    const handle = target.closest<HTMLElement>('[data-handle]')?.dataset.handle as Handle | undefined;
    const hit = handle ? sel[0] : target.closest<HTMLElement>('[data-wid]')?.dataset.wid;
    // Measured from the canvas, which moves with the scrolling: a drag that scrolls stays under the pointer.
    const spot = (x: number, y: number): [number, number] => {
      const r = canvas.getBoundingClientRect();
      return [x - r.left, y - r.top];
    };
    const [startX, startY] = spot(e.clientX, e.clientY);
    const base = { startX, startY, on: false, id: e.pointerId };
    let drag: Drag;
    if (hit && handle) {
      const w = widgets.find((x) => x.id === hit)!;
      drag = { ...base, kind: 'size', hit, handle, box: boxOf(w), others: widgets.filter((x) => x.id !== hit) };
    } else if (hit) {
      if (e.shiftKey) return useHome.setState({ sel: sel.includes(hit) ? sel.filter((id) => id !== hit) : [...sel, hit], open: null });
      const ids = sel.includes(hit) ? sel : [hit];
      if (ids !== sel) useHome.setState((s) => ({ sel: ids, open: s.open === hit ? hit : null }));
      drag = { ...base, kind: 'move', hit, ids, boxes: widgets.filter((w) => ids.includes(w.id)).map(boxOf), others: widgets.filter((w) => !ids.includes(w.id)) };
    } else {
      drag = { ...base, kind: 'marquee', had: e.shiftKey ? sel : [] };
      if (!e.shiftKey) useHome.setState({ sel: [], open: null });
    }

    let at = { x: e.clientX, y: e.clientY, alt: e.altKey };
    let frame = 0;
    const draw = (): void => {
      frame = 0;
      const speed = edgeSpeed(at.y);
      const was = page.scrollTop;
      if (speed) page.scrollTop += speed;
      const [x, y] = spot(at.x, at.y);
      const cw = colWidth();
      const dx = (x - startX) / cw;
      const dy = (y - startY) / ROW;
      if (drag.kind === 'move') {
        const by = moveBy(drag.boxes, dx, dy);
        const to = snapMove(bounds(drag.boxes), by.dx, by.dy, drag.others, !at.alt);
        useLive.setState({ carry: { ids: drag.ids, dx: by.dx * cw, dy: by.dy * ROW }, land: drag.boxes.map((b) => ({ ...b, x: b.x + to.dx, y: b.y + to.dy })), guides: to.guides });
      } else if (drag.kind === 'size') {
        const def = widgetDef(widgets.find((w) => w.id === drag.hit)!.type);
        const min = { w: def.minW, h: def.minH };
        const to = snapResize(drag.box, drag.handle, dx, dy, min, drag.others, !at.alt);
        useLive.setState({ size: { id: drag.hit, box: pullHandle(drag.box, drag.handle, dx, dy, min) }, land: [to.box], guides: to.guides });
      } else {
        const box = { x: Math.min(x, startX) / cw, y: Math.min(y, startY) / ROW, w: Math.abs(dx), h: Math.abs(dy) };
        const inside = widgets.filter((w) => hits(w, box)).map((w) => w.id);
        const next = [...new Set([...drag.had, ...inside])];
        useLive.setState({ marquee: box });
        useHome.setState((s) => (s.sel.length === next.length && s.sel.every((id, i) => id === next[i]) ? s : { sel: next }));
      }
      // Held at the edge without moving: the page goes on scrolling.
      if (page.scrollTop !== was) frame = requestAnimationFrame(draw);
    };
    const move = (ev: PointerEvent): void => {
      if (ev.pointerId !== drag.id) return;
      at = { x: ev.clientX, y: ev.clientY, alt: ev.altKey };
      if (!drag.on) {
        if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < SLACK) return;
        drag.on = true;
        // Not before: a captured press gives its click and double click to the page.
        try {
          page.setPointerCapture(drag.id);
        } catch {
          /* the pointer is already up */
        }
        if (drag.kind !== 'marquee') useHome.setState({ open: null });
      }
      frame ||= requestAnimationFrame(draw);
    };
    const end = (keep: boolean): void => {
      cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', lost);
      window.removeEventListener('blur', lost);
      stop.current = held.cancel = null;
      if (page.hasPointerCapture(drag.id)) page.releasePointerCapture(drag.id);
      // Swapped or reset under the pointer: these are not the widgets it picked up.
      const mine = useApp.getState().editHome && shown().widgets === widgets;
      if (keep && mine && drag.on && drag.kind !== 'marquee') {
        // The last move may still be waiting for its frame.
        draw();
        cancelAnimationFrame(frame);
        const { land } = useLive.getState();
        const ids = drag.kind === 'move' ? widgets.filter((w) => (drag as { ids: string[] }).ids.includes(w.id)).map((w) => w.id) : [drag.hit];
        const from = drag.kind === 'move' ? drag.boxes : [drag.box];
        if (land.length === ids.length && land.some((b, i) => !same(b, from[i]))) place(new Map(ids.map((id, i) => [id, land[i]])), { now: true, drop: drag.kind === 'move' });
      } else if (keep && !drag.on && drag.kind === 'move' && drag.ids.length > 1) useHome.setState({ sel: [drag.hit] });
      rest();
    };
    const up = (ev: PointerEvent): void => {
      if (ev.pointerId !== drag.id) return;
      at = { x: ev.clientX, y: ev.clientY, alt: ev.altKey };
      end(true);
    };
    const lost = (): void => end(false);
    stop.current = held.cancel = lost;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', lost);
    window.addEventListener('blur', lost);
  }, []);
}

/** A home of widgets, as it is used and as it is arranged. */
export const Canvas = memo(function Canvas({ home, editing }: { home: HomeScreen; editing: boolean }) {
  const page = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 1000, h: 700 });
  const sel = useHome((s) => (editing ? s.sel : NONE));
  const low = useLive((s) => (editing ? rowsOf(s.land) : 0));
  const press = useDrag();

  useLayoutEffect(() => {
    const p = page.current!;
    const c = canvas.current!;
    const read = (): void => setSize((s) => (s.w === c.clientWidth && s.h === p.clientHeight ? s : { w: c.clientWidth, h: p.clientHeight }));
    read();
    const o = new ResizeObserver(read);
    o.observe(p);
    return () => o.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!editing) return;
    const mine = { page: page.current, canvas: canvas.current };
    Object.assign(stage, mine);
    return () => {
      // The next home's canvas may have taken over already.
      if (stage.page === mine.page) Object.assign(stage, { page: null, canvas: null });
    };
  }, [editing]);

  // One column in a narrow window. Not while arranging: places on 24 columns are what is being arranged.
  const narrow = size.w < NARROW && !editing;
  const column = useMemo(() => (narrow ? stack(home.widgets) : null), [narrow, home.widgets]);
  // In the order they are read, for Tab.
  const list = useMemo(() => (column ? [...column.keys()].map((id) => home.widgets.find((w) => w.id === id)!) : readingOrder(home.widgets)), [column, home.widgets]);
  // On the same level the later one in the saved list is on top, wherever they stand: moving one never flips two.
  const level = useMemo(() => new Map([...home.widgets].sort((a, b) => a.z - b.z).map((w, i) => [w.id, i])), [home.widgets]);
  const used = rowsOf(column ? [...column.values()] : list);
  const inView = Math.floor((size.h - 2 * BAR) / ROW);
  const rows = editing ? Math.min(MAX_ROWS, Math.max(used + 8, low + 2, inView)) : used;

  return (
    <div
      ref={page}
      onPointerDown={editing ? press : undefined}
      onDoubleClick={
        editing
          ? (e) => {
              const id = (e.target as HTMLElement).closest('[data-edit-ui]') ? undefined : (e.target as HTMLElement).closest<HTMLElement>('[data-wid]')?.dataset.wid;
              if (id) useHome.setState({ sel: [id], open: id, panel: null });
            }
          : undefined
      }
      onFocus={
        editing
          ? (e) => {
              // Reached with Tab: the one with the focus is the one the keys act on. A press picks for itself.
              const id = (e.target as HTMLElement).dataset.wid;
              if (id && (e.target as HTMLElement).matches(':focus-visible') && !useHome.getState().sel.includes(id)) useHome.setState({ sel: [id], open: null });
            }
          : undefined
      }
      data-home-scroll
      className={cls('absolute inset-0 overflow-y-auto overflow-x-hidden px-6 [scrollbar-gutter:stable]', editing ? 'no-drag touch-none select-none' : 'drag')}
    >
      {!editing && <HomeTop />}
      <div
        ref={canvas}
        {...(editing ? { role: 'listbox', 'aria-multiselectable': true, 'aria-label': `Widgets on ${home.name}. Arrow keys move, Shift and arrows resize, Delete removes.` } : {})}
        className="relative isolate"
        style={{ height: rows * ROW, marginTop: BAR, marginBottom: editing ? BAR : 8 }}
      >
        {editing && (
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 rounded-xl border border-white/[0.07]"
            style={{ backgroundImage: 'linear-gradient(90deg, rgb(var(--k-ink) / 0.05) 1px, transparent 1px), linear-gradient(rgb(var(--k-ink) / 0.05) 1px, transparent 1px)', backgroundSize: `${100 / COLS}% 100%, 100% ${ROW}px`, backgroundPosition: '0 0', backgroundOrigin: 'border-box' }}
          />
        )}
        {list.map((w) => (
          <WidgetFrame key={w.id} w={w} box={column?.get(w.id) ?? w} level={level.get(w.id)!} home={home.id} editing={editing} picked={sel.includes(w.id)} />
        ))}
        {editing && sel.length === 1 && <Handles w={home.widgets.find((w) => w.id === sel[0])} />}
        {editing && <Marks />}
        {editing && sel.length > 0 && <FloatBar home={home} sel={sel} width={size.w} />}
      </div>
      {!list.length && (
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 text-center text-sm text-krypt-muted">
          <span className="font-semibold text-white/75">{home.name} is empty.</span>
          {editing ? 'Press Add widget, or drag one here.' : 'Press Customize to put something on it.'}
        </div>
      )}
    </div>
  );
});

const GRIP: Record<Handle, string> = {
  n: 'left-3 right-3 -top-1.5 h-3 cursor-ns-resize',
  s: 'left-3 right-3 -bottom-1.5 h-3 cursor-ns-resize',
  e: 'top-3 bottom-3 -right-1.5 w-3 cursor-ew-resize',
  w: 'top-3 bottom-3 -left-1.5 w-3 cursor-ew-resize',
  nw: '-left-2 -top-2 h-4 w-4 cursor-nwse-resize',
  se: '-right-2 -bottom-2 h-4 w-4 cursor-nwse-resize',
  ne: '-right-2 -top-2 h-4 w-4 cursor-nesw-resize',
  sw: '-left-2 -bottom-2 h-4 w-4 cursor-nesw-resize',
};
/** What the only picked widget is sized by. Over every widget, so one lying on top never covers them. */
function Handles({ w }: { w?: Widget }) {
  const carry = useLive((s) => s.carry);
  const size = useLive((s) => s.size?.box);
  if (!w) return null;
  const b = size ?? w;
  return (
    <div
      aria-hidden
      className={cls('pointer-events-none absolute p-1', !carry && !size && 'transition-[left,top,width,height,transform] duration-150 ease-out')}
      style={{ left: pct(b.x), top: b.y * ROW, width: pct(b.w), height: b.h * ROW, zIndex: 10_001, ...(carry ? { transform: `translate3d(${carry.dx}px, ${carry.dy}px, 0)` } : {}) }}
    >
      <div className="relative h-full w-full">
        {HANDLES.map((h) => (
          // On a widget one row tall the corners would cover each other and the drag: its sides and its foot are enough.
          <span key={h} data-handle={h} className={cls('pointer-events-auto absolute flex items-center justify-center', GRIP[h], w.h < 2 && (h.length > 1 || h === 'n' ? 'hidden' : h !== 's' && '!inset-y-0'))}>
            {(h.length > 1 || (w.h < 2 && h !== 's')) && <span className="h-2.5 w-2.5 rounded-full border-2 border-krypt-purple bg-white shadow" />}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Where it lands, what it lines up with, and the box drawn over the canvas. */
function Marks() {
  const { land, guides, marquee } = useLive();
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0" style={{ zIndex: 10_001 }}>
      {land.map((b, i) => (
        <div key={i} className="absolute p-1" style={{ left: pct(b.x), top: b.y * ROW, width: pct(b.w), height: b.h * ROW }}>
          <div className="h-full w-full rounded-2xl border border-dashed border-krypt-purple/80 bg-krypt-purple/10" />
        </div>
      ))}
      {guides.map((g) => (
        <div
          key={`${g.axis}${g.at}`}
          className="absolute bg-krypt-pink"
          style={g.axis === 'x' ? { left: pct(g.at), top: g.from * ROW, height: (g.to - g.from) * ROW, width: 1 } : { top: g.at * ROW, left: pct(g.from), width: pct(g.to - g.from), height: 1 }}
        />
      ))}
      {marquee && <div className="absolute rounded border border-krypt-purple bg-krypt-purple/15" style={{ left: pct(marquee.x), top: marquee.y * ROW, width: pct(marquee.w), height: marquee.h * ROW }} />}
    </div>
  );
}

const BTN = 'flex h-7 w-7 items-center justify-center rounded-lg text-white/75 outline-none transition hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-krypt-purple';
export const CARDS: Array<{ id: WidgetCard; label: string; look: string }> = [
  { id: 'glass', label: 'Glass card', look: 'border-white/50 bg-white/25' },
  { id: 'solid', label: 'Solid card', look: 'border-white/60 bg-black' },
  { id: 'clear', label: 'No card', look: 'border-dashed border-white/60' },
];

/** What can be done with what is picked, beside it. Inside the canvas, so it scrolls with it. */
function FloatBar({ home, sel, width }: { home: HomeScreen; sel: string[]; width: number }) {
  const busy = useLive((s) => !!s.carry || !!s.size || !!s.marquee);
  const bar = useRef<HTMLDivElement>(null);
  const [own, setOwn] = useState(0);
  const [scroll, setScroll] = useState(() => stage.page?.scrollTop ?? 0);
  useLayoutEffect(() => setOwn(bar.current?.offsetWidth ?? 0), [sel, busy]);
  useEffect(() => {
    const p = stage.page;
    if (!p) return;
    const on = (): void => setScroll(p.scrollTop);
    p.addEventListener('scroll', on, { passive: true });
    return () => p.removeEventListener('scroll', on);
  }, []);
  const picked = home.widgets.filter((w) => sel.includes(w.id));
  if (busy || !picked.length) return null;
  const b = bounds(picked);
  // Over it, or under it where the edit bar is in the way, or inside its top when neither is in sight.
  const above = b.y * ROW - 42;
  const below = (b.y + b.h) * ROW + 10;
  const bottom = scroll + (stage.page?.clientHeight ?? 700) - BAR - 44;
  const y = above >= scroll ? above : below <= bottom ? below : scroll + 10;
  const x = Math.min(Math.max(0, ((b.x + b.w / 2) / COLS) * width - own / 2), Math.max(0, width - own));
  const one = picked.length === 1 ? picked[0] : null;
  const card = picked.every((w) => w.card === picked[0].card) ? picked[0].card : null;
  return (
    <div data-edit-ui role="toolbar" aria-label={one ? widgetDef(one.type).name : `${picked.length} widgets`} ref={bar} className="no-drag absolute flex animate-fade-in items-center gap-0.5 whitespace-nowrap rounded-xl border border-white/15 bg-krypt-panel p-1 shadow-xl shadow-black/60" style={{ left: x, top: y, zIndex: 10_002 }}>
      <span className="max-w-[140px] truncate px-2 text-xs font-semibold text-white/80">{one ? one.title || widgetDef(one.type).name : `${picked.length} picked`}</span>
      {one && (
        <button data-home-settings className={BTN} title="Settings (Enter)" aria-label="Settings" onClick={() => useHome.setState((s) => ({ open: s.open === one.id ? null : one.id, panel: null }))}>
          <Settings2 className="h-4 w-4" />
        </button>
      )}
      <span role="group" aria-label="Card style" className="mx-0.5 flex rounded-lg bg-white/[0.05]">
        {CARDS.map((c) => (
          <button key={c.id} className={cls(BTN, card === c.id && 'bg-white/15')} title={c.label} aria-label={c.label} aria-pressed={card === c.id} onClick={() => setCard(sel, c.id)}>
            <span className={cls('h-3 w-4 rounded-[4px] border', c.look)} />
          </button>
        ))}
      </span>
      <button className={BTN} title="Bring to front" aria-label="Bring to front" onClick={() => restack(sel, true)}>
        <BringToFront className="h-4 w-4" />
      </button>
      <button className={BTN} title="Send to back" aria-label="Send to back" onClick={() => restack(sel, false)}>
        <SendToBack className="h-4 w-4" />
      </button>
      <button className={BTN} title="Duplicate (Ctrl+D)" aria-label="Duplicate" onClick={() => duplicate(sel)}>
        <Copy className="h-4 w-4" />
      </button>
      <button className={cls(BTN, 'hover:text-rose-200')} title="Delete (Del)" aria-label="Delete" onClick={() => removeWidgets(sel)}>
        <Trash2 className="h-4 w-4" />
      </button>
    </div>
  );
}
