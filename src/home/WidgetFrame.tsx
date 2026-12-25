import { Component, memo, useCallback, useMemo, type ReactNode } from 'react';
import { COLS, ROW, widgetDef, type Widget, type WidgetOpt } from '@shared/profile';
import { cls } from '../lib/format';
import { frameFit, type Box } from './grid';
import { useLive, setOpts } from './useEdit';
import { WidgetBody } from './widgets';

/** One broken widget says so in its own box, and the rest of the home lives on. A change to it tries again. */
class Safe extends Component<{ w: Widget; children: ReactNode }, { broke: Widget | null }> {
  state = { broke: null as Widget | null };
  static getDerivedStateFromProps(p: { w: Widget }, s: { broke: Widget | null }): { broke: null } | null {
    return s.broke && s.broke !== p.w ? { broke: null } : null;
  }
  componentDidCatch(e: Error): void {
    console.error(`[home] ${this.props.w.type}: ${e?.message || String(e)}`);
    this.setState({ broke: this.props.w });
  }
  render(): ReactNode {
    if (!this.state.broke) return this.props.children;
    return (
      <div className="no-drag flex h-full flex-col items-center justify-center gap-1 overflow-hidden p-2 text-center text-xs text-krypt-muted">
        {widgetDef(this.props.w.type).name} hit an error.
        <button onClick={() => this.setState({ broke: null })} className="rounded px-1.5 py-0.5 font-semibold text-white/80 hover:bg-white/10 hover:text-white">
          Try again
        </button>
      </div>
    );
  }
}

/** What is inside. It draws again when its own widget changes, never because something is dragged. */
const Body = memo(function Body({ w, home, editing }: { w: Widget; home: string; editing: boolean }) {
  const set = useCallback((o: Partial<Record<string, WidgetOpt>>) => setOpts(home, w.id, o), [home, w.id]);
  return (
    <Safe w={w}>
      <WidgetBody w={w} editing={editing} set={set} />
    </Safe>
  );
});

const CARD: Record<Widget['card'], string> = {
  glass: 'glass-card overflow-hidden px-2',
  solid: 'overflow-hidden border border-white/10 bg-krypt-panel px-2',
  clear: 'k-over',
};
const PAD = { 0: '', 4: 'py-1', 8: 'py-2' };
/** Words right on the backdrop. The others without a card are pictures, or have something of their own behind them. */
const BARE: Array<Widget['type']> = ['image', 'kip', 'divider', 'actions'];

export const pct = (cells: number): string => `${(cells / COLS) * 100}%`;

/** A widget in its place. `box` is where it is drawn: its own cells, or its row in the one column of a narrow window. */
export const WidgetFrame = memo(function WidgetFrame({ w, box, level, home, editing, picked }: { w: Widget; box: Box; /** Its place in the stack. */ level: number; home: string; editing: boolean; picked: boolean }) {
  const carry = useLive((s) => (s.carry?.ids.includes(w.id) ? s.carry : null));
  const size = useLive((s) => (s.size?.id === w.id ? s.size.box : null));
  const at = size ?? box;
  const held = !!carry || !!size;
  const def = widgetDef(w.type);
  const name = w.title || def.name;
  const fit = frameFit(at.h, def.minH, w.card !== 'clear', !!w.title);
  // With no room for the person's heading the widget has its own back, where it has one.
  const inside = useMemo(() => (fit.title || !w.title ? w : { ...w, title: undefined }), [w, fit.title]);
  return (
    <div
      data-wid={w.id}
      className={cls(
        // Not no-drag by itself: a widget that is only to look at (a clock, a line) still moves the window.
        'group/w absolute p-1',
        editing && 'scroll-mb-10 scroll-mt-28 outline-none',
        editing && !held && 'cursor-grab transition-[left,top,width,height,transform] duration-150 ease-out',
        held && 'cursor-grabbing',
      )}
      style={{
        left: pct(at.x),
        top: at.y * ROW,
        width: pct(at.w),
        height: at.h * ROW,
        zIndex: held ? 10_000 : level,
        ...(carry ? { transform: `translate3d(${carry.dx}px, ${carry.dy}px, 0)`, willChange: 'transform' } : {}),
      }}
      {...(editing ? { tabIndex: 0, role: 'option', 'aria-selected': picked, 'aria-label': `${name}. Column ${w.x + 1}, row ${w.y + 1}, ${w.w} by ${w.h}.` } : {})}
    >
      {/* The body is out of reach while arranging, for the mouse and for Tab alike. */}
      <div ref={(el) => void el?.toggleAttribute('inert', editing)} className={cls('relative flex h-full w-full flex-col rounded-2xl', CARD[w.card], w.card === 'clear' && 'k-words', PAD[fit.pad], editing && 'pointer-events-none select-none')}>
        {/* On a bright backdrop only, as strong as it needs (--k-veil, lib/look.ts): a shadow in the shape of the words (k-words), and on the brightest a soft dark patch as well. */}
        {w.card === 'clear' && !BARE.includes(w.type) && <span aria-hidden className="pointer-events-none absolute inset-0 -z-10 hidden rounded-2xl blur-md [html.look-bg_&]:block" style={{ background: 'rgb(var(--k-wash, 0 0 0) / calc((var(--k-veil, 0) - 0.55) * 2.2))' }} />}
        {fit.title && <div className="shrink-0 truncate px-1.5 text-[10px] font-semibold uppercase leading-6 tracking-[0.16em] text-white/55">{w.title}</div>}
        <div className="min-h-0 flex-1">
          <Body w={inside} home={home} editing={editing} />
        </div>
      </div>
      {editing && (
        <div
          className={cls(
            'pointer-events-none absolute inset-1 rounded-2xl ring-1 transition-shadow',
            picked ? 'ring-2 ring-krypt-purple' : 'ring-white/0 group-hover/w:ring-white/40 group-focus-visible/w:ring-white/70',
          )}
        />
      )}
    </div>
  );
});
