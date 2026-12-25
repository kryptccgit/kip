import { useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';
import { RotateCcw } from 'lucide-react';
import { cleanHomes, DEFAULT_SHELL, HEAD_FIXED, SIDE_FIXED, type HeadPart, type Part, type Shell, type SidePart } from '@shared/profile';
import { cls } from '../../../lib/format';
import { useApp } from '../../../state/store';
import { GlassSegmented } from '../../glass/GlassSegmented';
import { BTN, Heading, Row } from '../parts';
import { setShell, useLook, useShell } from './live';
import { FOCUS, reorder, SortList, Switch } from './ui';
import { WindowThumb } from './WindowThumb';

const SIDE: Record<SidePart, { label: string; note?: string }> = {
  brand: { label: 'Name' },
  new: { label: 'New thread', note: 'And the button that opens a folder.' },
  kip: { label: 'Kip' },
  projects: { label: 'Projects and threads' },
  limits: { label: 'Limits', note: 'The rings for the AIs you use.' },
  status: { label: 'Working and waiting', note: 'Shows only while something works or needs you.' },
  version: { label: 'Version' },
};
const HEAD: Record<HeadPart, { label: string; note?: string }> = {
  chips: { label: 'Agent and mode', note: 'The labels that say who answers and how much it may do.' },
  connectors: { label: 'Connectors' },
  open: { label: 'Open in', note: 'Your editor, or the folder.' },
  side: { label: 'Side chat' },
  live: { label: 'Live', note: 'What the AI is doing, as it happens.' },
  preview: { label: 'Preview' },
  terminal: { label: 'Terminal' },
  changes: { label: 'Changes' },
  usage: { label: 'Usage' },
  help: { label: 'Help' },
};
const WHY: Partial<Record<SidePart | HeadPart, string>> = {
  brand: 'Always shown: it is the way home, and it says what app this is.',
  projects: 'Always shown: without it you could not get to your threads.',
  changes: 'Always shown: it is how you see and undo what an agent changed.',
};

const items = <T extends SidePart | HeadPart>(parts: Array<Part<T>>, say: Record<T, { label: string; note?: string }>, fixed: T[]) => parts.map((p) => ({ id: p.id, on: p.on, label: say[p.id].label, note: say[p.id].note, fixed: fixed.includes(p.id) ? WHY[p.id] : undefined }));

export function LayoutTab() {
  const shell = useShell();
  const simple = useApp((s) => s.settings.experience === 'simple');
  const toggle = <T extends string>(parts: Array<Part<T>>, id: string, on: boolean): Array<Part<T>> => parts.map((p) => (p.id === id ? { ...p, on } : p));
  return (
    <>
      <Heading note="Whole arrangements to start from. Colours and home screens stay as they are.">Layouts</Heading>
      <Layouts shell={shell} />
      <Heading note="Drag a part to where you want it, or press it to move it on. This is your window, drawn small.">Arrange</Heading>
      <Miniature shell={shell} />
      <div className="mt-2 divide-y divide-white/[0.06]">
        <Row label="Sidebar" hint="Hidden: only the icons stay. The list slides over when the pointer rests at the left edge.">
          <GlassSegmented
            size="xs"
            value={shell.sidebar}
            onChange={(sidebar) => setShell({ sidebar })}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'right', label: 'Right' },
              { value: 'hidden', label: 'Hidden' },
            ]}
          />
        </Row>
        <Row label="Icon bar" hint="Beside the list, or across the window. Pin and unpin its icons from its three dots.">
          <GlassSegmented
            size="xs"
            value={shell.rail}
            onChange={(rail) => setShell({ rail })}
            options={[
              { value: 'side', label: 'Beside the list' },
              { value: 'top', label: 'Top' },
              { value: 'bottom', label: 'Bottom' },
            ]}
          />
        </Row>
        <Row label="Names on the bar" hint="For a bar along the top or bottom: page names beside the icons, like a website's menu. In a small window the names stand alone, then the icons.">
          <Switch name="Names on the bar" on={shell.names && shell.rail !== 'side'} onChange={(names) => setShell(names && shell.rail === 'side' ? { names, rail: 'top' } : { names })} />
        </Row>
        <Row label="Side panels" hint="Where Changes, Preview and the side chat open.">
          <GlassSegmented
            size="xs"
            value={shell.panels}
            onChange={(panels) => setShell({ panels })}
            options={[
              { value: 'left', label: 'Left' },
              { value: 'right', label: 'Right' },
            ]}
          />
        </Row>
        <Row label="Message box" hint="Along the bottom of a thread, or a card that floats over it.">
          <GlassSegmented
            size="xs"
            value={shell.composer}
            onChange={(composer) => setShell({ composer })}
            options={[
              { value: 'bottom', label: 'Bottom' },
              { value: 'floating', label: 'Floating' },
            ]}
          />
        </Row>
        <Row label="Usage and Help on the home screen" hint="The two buttons at its top right. Both stay on the settings pages.">
          <Switch name="Usage and Help on the home screen" on={shell.topButtons} onChange={(topButtons) => setShell({ topButtons })} />
        </Row>
        <Row label="Krypt links" hint="krypt.cc and Discord, with the icon bar.">
          <Switch name="Krypt links" on={shell.links} onChange={(links) => setShell({ links })} />
        </Row>
      </div>

      <div className="grid gap-x-6 min-[1180px]:grid-cols-2">
        <div className="mt-6">
          <Heading note="Top to bottom. Drag, or use the arrows.">Sidebar parts</Heading>
          <SortList name="Sidebar parts" items={items(shell.side, SIDE, SIDE_FIXED)} onMove={(from, to) => setShell({ side: reorder(shell.side, from, to) })} onToggle={(id, on) => setShell({ side: toggle(shell.side, id, on) })} />
        </div>
        <div className="mt-6">
          <Heading note="Left to right, at the top of a thread. When there is little room, some move into a menu.">Thread buttons</Heading>
          <SortList name="Thread buttons" items={items(shell.head, HEAD, HEAD_FIXED)} onMove={(from, to) => setShell({ head: reorder(shell.head, from, to) })} onToggle={(id, on) => setShell({ head: toggle(shell.head, id, on) })} />
          {simple && <div className="mt-2 text-xs text-white/50">Simple leaves some of these out whatever is set here.</div>}
        </div>
      </div>
      <button className={cls(BTN, 'mt-5')} onClick={() => setShell(DEFAULT_SHELL)}>
        <span className="flex items-center gap-1.5">
          <RotateCcw size={13} /> Layout as it ships
        </span>
      </button>
    </>
  );
}

/** Whole windows, by what stands where. */
const LAYOUTS: Array<{ name: string; to: Pick<Shell, 'sidebar' | 'rail' | 'names' | 'panels' | 'composer'> }> = [
  { name: 'Classic', to: { sidebar: 'left', rail: 'side', names: false, panels: 'right', composer: 'bottom' } },
  { name: 'Top menu', to: { sidebar: 'hidden', rail: 'top', names: true, panels: 'right', composer: 'floating' } },
  { name: 'Top menu and list', to: { sidebar: 'left', rail: 'top', names: true, panels: 'right', composer: 'bottom' } },
  { name: 'Bottom menu', to: { sidebar: 'hidden', rail: 'bottom', names: true, panels: 'right', composer: 'floating' } },
  { name: 'Mirrored', to: { sidebar: 'right', rail: 'side', names: false, panels: 'left', composer: 'bottom' } },
  { name: 'Icons only', to: { sidebar: 'hidden', rail: 'side', names: false, panels: 'right', composer: 'floating' } },
];

function Layouts({ shell }: { shell: Shell }) {
  const look = useLook();
  const homes = useApp((s) => s.settings.homes);
  const all = cleanHomes(homes);
  const home = all.list.find((h) => h.id === all.at) ?? all.list[0];
  return (
    <div className="mb-6 grid grid-cols-3 gap-2 min-[1180px]:grid-cols-6">
      {LAYOUTS.map((l) => {
        const on = Object.entries(l.to).every(([k, v]) => shell[k as keyof Shell] === v);
        return (
          <button key={l.name} aria-pressed={on} onClick={() => setShell(l.to)} title={`Use ${l.name}`} className={cls('glass-tile rounded-xl p-1.5 text-left transition', FOCUS, on ? 'ring-1 ring-white/50' : 'opacity-85 hover:opacity-100')}>
            <WindowThumb look={look} shell={{ ...shell, ...l.to }} home={home} />
            <span className="mt-1 block truncate text-xs font-semibold text-white/85">{l.name}</span>
          </button>
        );
      })}
    </div>
  );
}

type Piece = 'sidebar' | 'rail' | 'panels' | 'composer';
/** Where a piece goes for a pointer at x, y, in shares of the miniature. */
function landed(p: Piece, x: number, y: number): Partial<Shell> {
  if (p === 'sidebar') return { sidebar: x < -0.04 || x > 1.04 ? 'hidden' : x < 0.5 ? 'left' : 'right' };
  if (p === 'rail') return { rail: y < 0.22 ? 'top' : y > 0.78 ? 'bottom' : 'side' };
  if (p === 'panels') return { panels: x < 0.5 ? 'left' : 'right' };
  return { composer: y > 0.86 ? 'bottom' : 'floating' };
}
/** The place after this one, for a press. */
const NEXT: Record<Piece, (s: Shell) => Partial<Shell>> = {
  sidebar: (s) => ({ sidebar: ({ left: 'right', right: 'hidden', hidden: 'left' } as const)[s.sidebar] }),
  rail: (s) => ({ rail: ({ side: 'top', top: 'bottom', bottom: 'side' } as const)[s.rail] }),
  panels: (s) => ({ panels: s.panels === 'left' ? 'right' : 'left' }),
  composer: (s) => ({ composer: s.composer === 'bottom' ? 'floating' : 'bottom' }),
};
const SAY: Record<Piece, (s: Shell) => string> = {
  sidebar: (s) => `Sidebar: ${s.sidebar}`,
  rail: (s) => `Icon bar: ${s.rail === 'side' ? 'beside the list' : s.rail}`,
  panels: (s) => `Side panels: ${s.panels}`,
  composer: (s) => `Message box: ${s.composer}`,
};

function Miniature({ shell }: { shell: Shell }) {
  const box = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<{ piece: Piece; to: Partial<Shell>; far: boolean } | null>(null);
  const from = useRef({ x: 0, y: 0 });
  /** A drag ends in a click too, which must not move the piece on. */
  const dragged = useRef(false);
  const s: Shell = held?.far ? { ...shell, ...held.to } : shell;

  // In percent of the box: what each place takes, from the outside in.
  const bar = s.rail === 'side' ? 0 : 11;
  const top = s.rail === 'top' ? bar : 0;
  const high = 100 - bar;
  const right = s.sidebar === 'right';
  const railW = s.rail === 'side' ? 5 : 0;
  const listW = s.sidebar === 'hidden' ? 0 : 19;
  const left = right ? 0 : railW + listW;
  const mainW = 100 - railW - listW;
  const panelW = 24;
  const threadL = left + (s.panels === 'left' ? panelW : 0);
  const threadW = mainW - panelW;
  const at = (l: number, t: number, w: number, h: number): CSSProperties => ({ left: `${l}%`, top: `${t}%`, width: `${w}%`, height: `${h}%` });
  const place: Record<Piece, CSSProperties> = {
    rail: s.rail === 'side' ? at(right ? 100 - railW : 0, 0, railW, 100) : at(0, s.rail === 'top' ? 0 : 100 - bar, 100, bar),
    // Hidden, a strip of it stays to take hold of.
    sidebar: s.sidebar === 'hidden' ? at(railW, top, 2.5, high) : at(right ? 100 - railW - listW : railW, top, listW, high),
    panels: at(s.panels === 'left' ? left : left + mainW - panelW, top, panelW, high),
    composer: s.composer === 'bottom' ? at(threadL, top + high - 15, threadW, 15) : at(threadL + 4, top + high - 23, threadW - 8, 16),
  };
  const grab = (piece: Piece) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      from.current = { x: e.clientX, y: e.clientY };
      dragged.current = false;
      setHeld({ piece, to: {}, far: false });
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      if (!held || !box.current) return;
      const far = held.far || Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > 6;
      const r = box.current.getBoundingClientRect();
      if (far) setHeld({ piece, far, to: landed(piece, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height) });
    },
    onPointerUp: () => {
      dragged.current = !!held?.far;
      if (held?.far) setShell(held.to);
      setHeld(null);
    },
    onPointerCancel: () => setHeld(null),
    onClick: () => {
      if (!dragged.current) setShell(NEXT[piece](shell));
      dragged.current = false;
    },
  });
  const piece = (id: Piece, name: ReactNode, more?: string) => (
    <button
      {...grab(id)}
      aria-label={`${SAY[id](s)}. Press to move it on.`}
      title="Drag it, or press to move it on"
      style={place[id]}
      className={cls('absolute flex cursor-grab touch-none items-center justify-center overflow-hidden border border-white/15 text-[10px] font-semibold text-white/75 transition-all duration-200 hover:bg-white/[0.12] active:cursor-grabbing', FOCUS, 'focus-visible:z-10', held?.piece === id ? 'z-10 bg-white/20 ring-1 ring-white/60' : 'bg-white/[0.06]', more)}
    >
      {name}
    </button>
  );
  const mac = window.krypt.platform === 'darwin';
  return (
    <div>
      <div ref={box} className="relative mx-auto aspect-[16/9] w-full max-w-[560px] select-none overflow-hidden rounded-xl border border-white/20 bg-black/50">
        <span className="absolute flex items-center gap-1 px-2 transition-all duration-200" style={at(threadL, top, threadW, 11)} aria-hidden>
          <span className="h-1.5 w-1/4 rounded-full bg-white/30" />
          <span className="flex-1" />
          {s.head.filter((p) => p.on).map((p) => (
            <span key={p.id} className="h-1.5 w-1.5 rounded-sm bg-white/25" />
          ))}
        </span>
        <span className="absolute flex flex-col gap-1.5 px-3 pt-3 transition-all duration-200" style={at(threadL, top + 11, threadW, high - 36)} aria-hidden>
          {[70, 90, 55, 80].map((w) => (
            <span key={w} className="h-1.5 rounded-full bg-white/[0.12]" style={{ width: `${w}%` }} />
          ))}
        </span>
        {piece('panels', 'Panels', 'border-dashed')}
        {piece('sidebar', s.sidebar === 'hidden' ? null : 'Sidebar', s.sidebar === 'hidden' ? 'border-dashed' : undefined)}
        {piece(
          'rail',
          <span className={cls('flex items-center gap-1.5', s.rail === 'side' && 'flex-col')}>
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} className={cls('h-1.5 rounded-sm', s.names && s.rail !== 'side' ? 'w-5' : 'w-1.5', i ? 'bg-white/40' : 'bg-krypt-gradient')} />
            ))}
          </span>,
        )}
        {piece('composer', 'Message box', s.composer === 'floating' ? 'rounded-lg shadow-lg shadow-black/50' : undefined)}
        {/* What the system draws its own buttons over. */}
        <span className={cls('pointer-events-none absolute top-1 z-20 flex gap-1', mac ? 'left-1.5' : 'right-1.5')} aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className={cls('h-1.5 w-1.5 bg-white/40', mac && 'rounded-full')} />
          ))}
        </span>
      </div>
      <div role="status" className="mt-1.5 text-center text-xs text-white/45">
        {held ? SAY[held.piece](s) : 'Drag the sidebar off the window to hide it.'}
      </div>
    </div>
  );
}
