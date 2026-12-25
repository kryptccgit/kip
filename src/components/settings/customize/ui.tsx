import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from 'lucide-react';
import { cls } from '../../../lib/format';

// The controls the Customize tabs share. Frost only: these pages are outside the live-glass budget.

/** A switch that says its name to a screen reader without writing it beside itself: the row already does. */
export function Switch({ on, onChange, name }: { on: boolean; onChange: (v: boolean) => void; name: string }) {
  return (
    <label className="relative inline-flex h-[21px] w-[38px] shrink-0 cursor-pointer items-center">
      <input type="checkbox" role="switch" className="peer sr-only" checked={on} aria-label={name} onChange={(e) => onChange(e.target.checked)} />
      <span className={cls('absolute inset-0 rounded-full border transition-colors duration-200 peer-focus-visible:ring-2 peer-focus-visible:ring-krypt-purple/60', on ? 'border-white/20 bg-krypt-gradient' : 'border-white/10 bg-white/[0.12]')} />
      <span className={cls('absolute left-[3px] h-[15px] w-[15px] rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.35)] transition-transform duration-200 ease-out', on && 'translate-x-[17px]')} />
    </label>
  );
}

export const TINY = 'rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-25';
export const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-white/70';

/** A row with a slider. `onChange` gets `more` while the thumb is being dragged. `reset` shows a way back to what ships. */
export function Slide({ label, hint, value, min, max, step, show, onChange, reset }: { label: string; hint?: string; value: number; min: number; max: number; step: number; show: string; onChange: (v: number, more: boolean) => void; reset?: () => void }) {
  const last = useRef(value);
  const held = useRef(false);
  // Let go of, wherever the pointer is by then: the last value is saved at once.
  const done = (): void => {
    if (!held.current) return;
    held.current = false;
    onChange(last.current, false);
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3">
      <div className="min-w-[min(14rem,100%)] flex-1">
        <div className="text-sm font-semibold text-white">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-krypt-muted">{hint}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2.5">
        {reset && (
          <button onClick={reset} className={TINY} title="As it ships" aria-label={`${label}: as it ships`}>
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
        <input
          type="range"
          className="krypt-range w-44"
          aria-label={label}
          aria-valuetext={show}
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            held.current = true;
            last.current = Number(e.target.value);
            onChange(last.current, true);
          }}
          onPointerUp={done}
          onKeyUp={done}
          onBlur={done}
        />
        <span className="w-14 text-right font-mono text-xs text-white/70">{show}</span>
      </div>
    </div>
  );
}

const HEX = /^#[0-9a-f]{6}$/i;
/** A colour: the system's picker and the hex beside it. */
export function Colour({ value, onChange, name, hex = true }: { value: string; onChange: (hex: string, more: boolean) => void; name: string; hex?: boolean }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  // While the picker is open it shows what is picked, not what became of it: a colour lightened to be readable would jump
  // under the pointer.
  const [picking, setPicking] = useState<string | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => {
    // React's onChange is the browser's `input`, sent all the while. `change` comes once, when the picker is done.
    const el = box.current!;
    const done = (): void => {
      setPicking(null);
      change.current(el.value.toUpperCase(), false);
    };
    el.addEventListener('change', done);
    return () => el.removeEventListener('change', done);
  }, []);
  return (
    <span className="inline-flex items-center gap-1.5">
      <input ref={box} type="color" value={picking ?? value.toLowerCase()} onChange={(e) => (setPicking(e.target.value), onChange(e.target.value.toUpperCase(), true))} className={cls('h-7 w-9 cursor-pointer rounded border border-white/15 bg-transparent p-0.5', FOCUS)} aria-label={name} />
      {hex && (
        <input
          value={text}
          onChange={(e) => {
            const t = e.target.value.trim();
            const next = t && !t.startsWith('#') ? `#${t}` : t;
            setText(next);
            if (HEX.test(next)) onChange(next.toUpperCase(), false);
          }}
          onBlur={() => setText(value)}
          spellCheck={false}
          maxLength={7}
          className="input w-[92px] py-1 font-mono text-xs"
          aria-label={`${name} as hex`}
        />
      )}
    </span>
  );
}

const moved = <T,>(list: T[], from: number, to: number): T[] => {
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
};

/** Drag to reorder: what to put on each item, and the order to draw while one is held. */
export function useSort<T>(list: T[], onMove: (from: number, to: number) => void): { order: T[]; held: T | null; item: (at: number) => { draggable: true; onDragStart: (e: DragEvent) => void; onDragOver: (e: DragEvent) => void; onDrop: (e: DragEvent) => void; onDragEnd: () => void } } {
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const order = drag ? moved(list, drag.from, drag.to) : list;
  return {
    order,
    held: drag ? list[drag.from] : null,
    item: (at) => ({
      draggable: true,
      onDragStart: (e) => {
        e.dataTransfer.effectAllowed = 'move';
        // Something must be carried, or the drag never starts. Not text a field would take.
        e.dataTransfer.setData('application/x-kip-order', String(at));
        setDrag({ from: at, to: at });
      },
      onDragOver: (e) => {
        if (!drag) return;
        e.preventDefault();
        if (drag.to !== at) setDrag({ ...drag, to: at });
      },
      onDrop: (e) => {
        if (!drag) return;
        e.preventDefault();
        if (drag.from !== drag.to) onMove(drag.from, drag.to);
        setDrag(null);
      },
      // Let go outside the list: as it was.
      onDragEnd: () => setDrag(null),
    }),
  };
}

export interface SortItem {
  id: string;
  on: boolean;
  label: string;
  note?: string;
  /** Why it has no switch. */
  fixed?: string;
}
/** Parts in the order they are drawn: drag, or the arrows, to move one; the switch hides it. */
export function SortList({ items, onMove, onToggle, name }: { items: SortItem[]; onMove: (from: number, to: number) => void; onToggle: (id: string, on: boolean) => void; name: string }) {
  const { order, held, item } = useSort(items, onMove);
  return (
    <div role="list" aria-label={name} className="glass-card divide-y divide-white/[0.06] rounded-xl">
      {order.map((x, i) => (
        <div key={x.id} role="listitem" {...item(i)} className={cls('flex items-center gap-2 px-2.5 py-1.5', held === x && 'bg-white/[0.08]')}>
          <GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-white/30" aria-hidden />
          <span className="min-w-0 flex-1">
            <span className={cls('block truncate text-[13px] font-semibold', x.on ? 'text-white' : 'text-white/45')}>{x.label}</span>
            {(x.fixed ?? x.note) && <span className="block text-[11px] text-white/45">{x.fixed ?? x.note}</span>}
          </span>
          <Arrows at={i} of={order.length} name={x.label} onMove={onMove} />
          <span className="flex w-[38px] shrink-0 justify-end">{!x.fixed && <Switch on={x.on} name={`Show ${x.label}`} onChange={(v) => onToggle(x.id, v)} />}</span>
        </div>
      ))}
    </div>
  );
}
export function Arrows({ at, of, name, onMove }: { at: number; of: number; name: string; onMove: (from: number, to: number) => void }) {
  return (
    <span className="flex shrink-0">
      <button className={TINY} disabled={at === 0} onClick={() => onMove(at, at - 1)} title="Move up" aria-label={`Move ${name} up`}>
        <ArrowUp className="h-3.5 w-3.5" />
      </button>
      <button className={TINY} disabled={at === of - 1} onClick={() => onMove(at, at + 1)} title="Move down" aria-label={`Move ${name} down`}>
        <ArrowDown className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}
export const reorder = moved;

/** A tile that is one of several choices. */
export function Tile({ on, onClick, name, note, children }: { on: boolean; onClick: () => void; name: string; note?: string; children: ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on} className={cls('glass-tile rounded-xl p-2 text-left transition', FOCUS, on ? 'ring-1 ring-white/50' : 'opacity-80 hover:opacity-100')}>
      <span className="relative block h-16 overflow-hidden rounded-md bg-black/40">{children}</span>
      <span className="mt-1.5 block truncate text-xs font-semibold text-white/85">{name}</span>
      {note && <span className="block text-[11px] leading-snug text-white/45">{note}</span>}
    </button>
  );
}
