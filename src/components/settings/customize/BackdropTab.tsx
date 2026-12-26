import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { FolderOpen, Plus, Trash2 } from 'lucide-react';
import { accentOf, LIVE_BACKDROPS, PLAIN, type Backdrop, type LiveBackdrop } from '@shared/look';
import { BackdropView } from '../../backdrops/BackdropView';
import { homesNow, patchHome, setBackdrop, useHomes } from '../../../home/useEdit';
import { backdropUrl, isVideo } from '../../../lib/backdrop';
import { cls } from '../../../lib/format';
import { modalInFront } from '../../../lib/front';
import { useApp } from '../../../state/store';
import { setGlassQuality, useStandsStill } from '../../glass/glassQuality';
import { GlassSegmented } from '../../glass/GlassSegmented';
import { BTN, Heading, Row } from '../parts';
import { lookNow, sameProfile, setLook, useLook } from './live';
import { useCustomizeTab } from './tabs';
import { Colour, FOCUS, Slide, Switch, Tile, TINY } from './ui';

export const LIVE_NAMES: Record<LiveBackdrop, string> = { aurora: 'Aurora', mesh: 'Mesh', stars: 'Stars', warp: 'Warp', waves: 'Waves', rain: 'Rain', particles: 'Particles', grid: 'Neon grid', embers: 'Embers', bubbles: 'Bubbles', marble: 'Marble', blossom: 'Blossom', city: 'Neon city' };

type Change = (patch: Partial<Backdrop>, more?: boolean) => void;

/** Pick a picture or video with the system's dialog. */
async function pick(kind: 'image' | 'video', change: Change): Promise<void> {
  // A big one is still being copied after the dialog has closed.
  const here = sameProfile();
  try {
    const r = await window.krypt.backdrops.pick(kind);
    if (r.error) useApp.getState().toast('warn', r.error);
    if (r.file && here(`the ${kind === 'video' ? 'video' : 'picture'} was not used`)) change({ kind: r.video ? 'video' : 'image', file: r.file });
  } catch (e) {
    useApp.getState().toast('warn', (e as Error).message);
  }
}

/** Parts of the window with a backdrop of their own. The # keeps them apart from a home screen's id. */
const PARTS = [
  { value: '#threads', label: 'Threads', field: 'threadBg', hint: 'Behind the conversation while a thread is open. Off: the whole app\'s.' },
  { value: '#bar', label: 'Sidebar and bar', field: 'barBg', hint: 'Behind the list of threads and the icons, wherever they stand. Off: glass over the whole app\'s.' },
] as const;

export function BackdropTab() {
  const look = useLook();
  const homes = useHomes();
  const bgFor = useCustomizeTab((s) => s.bgFor);
  const home = homes.list.find((h) => h.id === bgFor);
  /** Of the look too, but for one part of the window. */
  const part = PARTS.find((p) => p.value === bgFor);
  const own = home ? home.bg : part ? look[part.field] : look.bg;
  const bg = own ?? look.bg ?? PLAIN;
  // Onto what is there when a change lands, not when this was drawn: a file dialog can be open for a long time.
  const change: Change = (patch, more) => {
    const app = lookNow().bg ?? PLAIN;
    if (home) patchHome(home.id, { bg: { ...(homesNow().list.find((h) => h.id === home.id)?.bg ?? app), ...patch } }, { now: !more });
    else if (part) setLook({ [part.field]: { ...(lookNow()[part.field] ?? app), ...patch } }, more);
    else setLook({ bg: { ...app, ...patch } }, more);
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold text-white">For</span>
        <GlassSegmented size="xs" wrap value={home ? home.id : (part?.value ?? '')} onChange={(v) => useCustomizeTab.setState({ bgFor: v })} options={[{ value: '', label: 'The whole app' }, ...PARTS.map(({ value, label }) => ({ value, label })), ...homes.list.map((h) => ({ value: h.id, label: `Only ${h.name}` }))]} />
      </div>
      {home && (
        <Row label="Its own backdrop" hint="Off: this home screen has the whole app's.">
          <Switch on={!!home.bg} onChange={(on) => setBackdrop(home.id, on ? (look.bg ?? PLAIN) : undefined)} name="Its own backdrop" />
        </Row>
      )}
      {part && (
        <Row label="A backdrop of its own" hint={part.hint}>
          {/* It starts as something to see: a plain one over a plain one would look like nothing happened. */}
          <Switch name={`${part.label}: a backdrop of its own`} on={!!own} onChange={(on) => setLook({ [part.field]: on ? (look.bg && look.bg.kind !== 'plain' ? look.bg : { ...PLAIN, kind: 'gradient', colors: [...accentOf(look)], dim: 0.6 }) : undefined })} />
        </Row>
      )}
      {(home ? home.bg : !part || own) && <BackdropEdit bg={bg} change={change} accent={accentOf(look)} />}
      {!home && !part && (
        <Row label="Tone" hint="The black behind everything, seen when the backdrop is plain. Black is true black, kind to OLED screens.">
          <GlassSegmented
            size="xs"
            value={look.backdrop}
            onChange={(v) => setLook({ backdrop: v })}
            options={[
              { value: 'neutral', label: 'Neutral' },
              { value: 'black', label: 'Black' },
              { value: 'cool', label: 'Cool' },
              { value: 'warm', label: 'Warm' },
            ]}
          />
        </Row>
      )}
    </>
  );
}

/** A short version for Simple: the same picks, without the sliders. */
export function BackdropTiles({ bg, change }: { bg: Backdrop; change: Change }) {
  const is = (kind: Backdrop['kind']): boolean => bg.kind === kind;
  const has = (video: boolean): boolean => !!bg.file && isVideo(bg.file) === video;
  return (
    <>
      <div className="grid grid-cols-5 gap-2">
        <Tile name="Plain" on={is('plain')} onClick={() => change({ kind: 'plain' })}>
          <span className="absolute inset-0 bg-krypt-void" />
        </Tile>
        <Tile name="Colour" on={is('color')} onClick={() => change({ kind: 'color' })}>
          <BackdropView bg={{ ...bg, kind: 'color', dim: 0 }} preview />
        </Tile>
        {/* A gradient takes two colours: a lone one gets a second. */}
        <Tile name="Gradient" on={is('gradient')} onClick={() => change({ kind: 'gradient', colors: two(bg.colors) })}>
          <BackdropView bg={{ ...bg, kind: 'gradient', colors: two(bg.colors), dim: 0 }} preview />
        </Tile>
        {([['image', 'Picture', false], ['video', 'Video', true]] as const).map(([kind, name, video]) => (
          <Tile key={kind} name={name} on={is(kind)} onClick={() => (has(video) ? change({ kind }) : void pick(kind, change))}>
            {has(video) ? <BackdropView bg={{ ...bg, kind, dim: 0, blur: 0 }} preview /> : <FolderOpen className="absolute inset-0 m-auto h-5 w-5 text-white/45" />}
          </Tile>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-5 gap-2">
        {LIVE_BACKDROPS.map((l) => (
          <Tile key={l} name={LIVE_NAMES[l]} on={is('live') && bg.live === l} onClick={() => change({ kind: 'live', live: l })}>
            <BackdropView bg={{ ...bg, kind: 'live', live: l, dim: 0, blur: 0 }} preview />
          </Tile>
        ))}
      </div>
    </>
  );
}
const two = (c: string[]): string[] => (c.length > 1 ? c : [c[0], PLAIN.colors[1]]);

function BackdropEdit({ bg, change, accent }: { bg: Backdrop; change: Change; accent: string[] }) {
  const file = bg.kind === 'image' || bg.kind === 'video';
  const latest = useRef(change);
  latest.current = change;
  const [over, setOver] = useState(false);
  const stands = useStandsStill();

  // A picture dropped anywhere on the page. The whole window listens, or one let go beside the box would open in its place.
  useEffect(() => {
    const files = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files') && !modalInFront();
    const onOver = (e: DragEvent): void => {
      if (!files(e)) return;
      e.preventDefault();
      setOver(true);
    };
    const onLeave = (e: DragEvent): void => {
      if (!e.relatedTarget) setOver(false);
    };
    const onDrop = (e: DragEvent): void => {
      if (!files(e)) return;
      e.preventDefault();
      setOver(false);
      const f = e.dataTransfer?.files[0];
      const s = useApp.getState();
      if (!f) return;
      if (!f.type.startsWith('image/')) return s.toast('warn', f.type.startsWith('video/') ? 'Only pictures can be dropped. Press Video to pick one.' : 'That is not a picture.');
      const here = sameProfile();
      const put = latest.current;
      void f
        .arrayBuffer()
        .then((b) => window.krypt.backdrops.add(f.name, b))
        .then(
          (r) => {
            if (!r.file) s.toast('warn', r.error ?? 'That picture could not be used.');
            else if (here('the picture was not used')) put({ kind: r.video ? 'video' : 'image', file: r.file });
          },
          () => s.toast('warn', 'That picture could not be read.'),
        );
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  return (
    <>
      <Heading note="Moving ones stop while nobody is using the window, and with reduced motion they stand still.">Backdrop</Heading>
      <BackdropTiles bg={bg} change={change} />

      {bg.kind === 'plain' ? (
        // Nothing to preview, and what matters then (Tone) is below.
        <div className={cls('mt-3 text-center text-xs', over ? 'font-semibold text-white' : 'text-white/45')}>{over ? 'Drop the picture' : 'Drop a picture anywhere on this page to use it.'}</div>
      ) : (
        <Preview bg={bg} change={change} over={over} />
      )}
      <div className="divide-y divide-white/[0.06]">
        {file && (
          <Row label="File" hint="Copied into Kip's own folder, so the original can be moved or deleted. Drop a picture anywhere on this page to use it.">
            <button className={BTN} onClick={() => void pick(bg.kind === 'video' ? 'video' : 'image', change)}>
              {bg.kind === 'video' ? 'Pick another video' : 'Pick another picture'}
            </button>
          </Row>
        )}
        {file && (
          <Row label="Fit" hint="Fill covers the window. Whole shows all of it. Tile repeats it.">
            <GlassSegmented
              size="xs"
              value={bg.fit === 'tile' && bg.kind === 'video' ? 'cover' : bg.fit}
              onChange={(v) => change({ fit: v })}
              options={[{ value: 'cover', label: 'Fill' }, { value: 'contain', label: 'Whole' }, ...(bg.kind === 'image' ? [{ value: 'tile' as const, label: 'Tile' }] : [])]}
            />
          </Row>
        )}
        {bg.kind === 'color' && (
          <Row label="Colour" hint="Dim makes a bright one easier to read on.">
            <Colour name="Backdrop colour" value={bg.colors[0]} onChange={(c, more) => change({ colors: [c, ...bg.colors.slice(1)] }, more)} />
          </Row>
        )}
        {(bg.kind === 'gradient' || bg.kind === 'live') && (
          <Row label="Colours" hint="Up to four. A gradient runs through them in this order.">
            <Stops bg={bg} change={change} accent={accent} min={bg.kind === 'gradient' ? 2 : 1} />
          </Row>
        )}
        {bg.kind === 'gradient' && (
          <Row label="Direction" hint="Turn the dial, or press it and use the arrow keys.">
            <Dial angle={bg.angle} colors={bg.colors} onChange={(angle, more) => change({ angle }, more)} />
          </Row>
        )}
        {bg.kind !== 'plain' && <Slide label="Dim" hint="Black over the backdrop, or white in light mode, so text reads." value={bg.dim} min={0} max={0.9} step={0.01} show={`${Math.round(bg.dim * 100)}%`} onChange={(dim, more) => change({ dim }, more)} />}
        {(file || bg.kind === 'live') && <Slide label="Backdrop blur" hint="Softens it. Costs a little on weak machines." value={bg.blur} min={0} max={40} step={1} show={`${bg.blur} px`} onChange={(blur, more) => change({ blur }, more)} />}
        {bg.kind === 'live' && stands && (
          <Row label="Standing still" hint={stands === 'slow' ? 'This computer was too slow for live glass, so Kip fell back to Frost and moving backdrops stand still.' : 'Glass is set to Frost, for slow computers, so moving backdrops stand still.'}>
            <button className={BTN} onClick={() => setGlassQuality('auto')}>
              {stands === 'slow' ? 'Try again' : 'Set Glass to Auto'}
            </button>
          </Row>
        )}
        {(bg.kind === 'video' || (bg.kind === 'live' && !stands)) && <Slide label="Speed" hint="1 is normal." value={bg.speed} min={0.1} max={3} step={0.1} show={`${bg.speed.toFixed(1)}x`} onChange={(speed, more) => change({ speed }, more)} />}
      </div>
    </>
  );
}

function Stops({ bg, change, accent, min }: { bg: Backdrop; change: Change; accent: string[]; min: number }) {
  const set = (i: number, c: string, more: boolean): void => change({ colors: bg.colors.map((x, n) => (n === i ? c : x)) }, more);
  return (
    <div className="flex max-w-[420px] flex-wrap items-center justify-end gap-x-3 gap-y-2">
      {bg.colors.map((c, i) => (
        <span key={i} className="flex items-center gap-0.5">
          <Colour hex={bg.colors.length < 3} name={`Colour ${i + 1}`} value={c} onChange={(v, more) => set(i, v, more)} />
          {bg.colors.length > min && (
            <button className={TINY} onClick={() => change({ colors: bg.colors.filter((_, n) => n !== i) })} title="Remove this colour" aria-label={`Remove colour ${i + 1}`}>
              <Trash2 className="h-3 w-3" />
            </button>
          )}
        </span>
      ))}
      {bg.colors.length < 4 && (
        <button className={TINY} onClick={() => change({ colors: [...bg.colors, accent[bg.colors.length % 3]] })} title="Add a colour" aria-label="Add a colour">
          <Plus className="h-3.5 w-3.5" />
        </button>
      )}
      <button className={BTN} onClick={() => change({ colors: [...accent] })}>
        Use my accent
      </button>
    </div>
  );
}

/** The gradient's direction: a knob to turn. 0 points up, as in CSS. */
function Dial({ angle, colors, onChange }: { angle: number; colors: string[]; onChange: (deg: number, more: boolean) => void }) {
  const last = useRef(angle);
  const turn = (e: PointerEvent<HTMLDivElement>): void => {
    const r = e.currentTarget.getBoundingClientRect();
    const deg = (Math.atan2(e.clientX - r.left - r.width / 2, r.top + r.height / 2 - e.clientY) * 180) / Math.PI;
    // Every 5 degrees, free with Shift.
    const step = e.shiftKey ? 1 : 5;
    last.current = (Math.round((deg + 360) / step) * step) % 360;
    onChange(last.current, true);
  };
  const held = useRef(false);
  const done = (): void => {
    if (held.current) onChange(last.current, false);
    held.current = false;
  };
  return (
    <div className="flex items-center gap-3">
      <span className="font-mono text-xs text-white/70">{Math.round(angle)}°</span>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Direction"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(angle)}
        className={cls('relative h-14 w-14 cursor-grab touch-none rounded-full border border-white/20 active:cursor-grabbing', FOCUS)}
        style={{ background: `linear-gradient(${angle}deg, ${colors.join(', ')})` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          held.current = true;
          turn(e);
        }}
        onPointerMove={(e) => held.current && turn(e)}
        onPointerUp={done}
        onPointerCancel={done}
        onKeyDown={(e) => {
          const by = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5 }[e.key];
          if (!by) return;
          e.preventDefault();
          onChange((Math.round(angle) + by + 360) % 360, false);
        }}
      >
        <span className="pointer-events-none absolute inset-0" style={{ transform: `rotate(${angle}deg)` }}>
          <span className="absolute left-1/2 top-1 h-3 w-3 -translate-x-1/2 rounded-full border-2 border-white bg-black/60" />
        </span>
      </div>
    </div>
  );
}

/** The backdrop in the window's own shape. A picture or video is dragged to the part that stays in sight. */
function Preview({ bg, change, over }: { bg: Backdrop; change: Change; over: boolean }) {
  const movable = (bg.kind === 'image' || bg.kind === 'video') && !!bg.file;
  const size = useFileSize(movable ? bg.file! : '');
  const from = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const last = useRef({ x: bg.x, y: bg.y });
  const [shape, setShape] = useState(() => window.innerWidth / window.innerHeight);
  useEffect(() => {
    const on = (): void => setShape(window.innerWidth / window.innerHeight);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const move = (e: PointerEvent<HTMLDivElement>): void => {
    if (!from.current || !size) return;
    const box = e.currentTarget.getBoundingClientRect();
    const by = bg.fit === 'tile' ? 1 : Math[bg.fit === 'contain' ? 'min' : 'max'](box.width / size.w, box.height / size.h);
    // A percentage places the picture by the room it has left over, or lacks: that is how far the pointer carries it.
    const go = (start: number, d: number, room: number): number => (Math.abs(room) < 1 ? start : Math.min(100, Math.max(0, start + (d * 100) / room)));
    last.current = { x: go(from.current.x, e.clientX - from.current.px, box.width - size.w * by), y: go(from.current.y, e.clientY - from.current.py, box.height - size.h * by) };
    change(last.current, true);
  };
  const done = (): void => {
    if (from.current) change(last.current, false);
    from.current = null;
  };
  const key = (e: KeyboardEvent): void => {
    const by: [number, number] | undefined = ({ ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, -2], ArrowDown: [0, 2] } as Record<string, [number, number]>)[e.key];
    if (!by) return;
    e.preventDefault();
    change({ x: Math.min(100, Math.max(0, bg.x + by[0])), y: Math.min(100, Math.max(0, bg.y + by[1])) });
  };
  return (
    <div className="mt-4">
      <div
        {...(movable
          ? {
              role: 'group',
              tabIndex: 0,
              'aria-label': 'Which part stays in sight. Arrow keys move it.',
              onKeyDown: key,
              onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                from.current = { px: e.clientX, py: e.clientY, x: bg.x, y: bg.y };
                last.current = { x: bg.x, y: bg.y };
              },
              onPointerMove: move,
              onPointerUp: done,
              onPointerCancel: done,
            }
          : {})}
        className={cls('relative mx-auto w-full max-w-[520px] select-none overflow-hidden rounded-xl border bg-krypt-void', over ? 'border-white/70' : 'border-white/15', movable && 'cursor-grab touch-none active:cursor-grabbing', FOCUS)}
        style={{ aspectRatio: String(shape) }}
      >
        <BackdropView bg={bg} />
        {over && <span className="k-dark absolute inset-0 flex items-center justify-center bg-black/60 text-sm font-semibold text-white">Drop the picture</span>}
      </div>
      <div className="mt-1.5 text-center text-xs text-white/45">{movable ? 'Drag it to choose the part that stays in sight.' : 'Drop a picture anywhere on this page to use it.'}</div>
    </div>
  );
}

/** A picture's or video's own size, needed to turn a drag into a place. */
function useFileSize(file: string): { w: number; h: number } | null {
  const [size, setSize] = useState<{ file: string; w: number; h: number } | null>(null);
  useEffect(() => {
    if (!file) return;
    let on = true;
    if (isVideo(file)) {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => on && setSize({ file, w: v.videoWidth, h: v.videoHeight });
      v.src = backdropUrl(file);
      return () => {
        on = false;
        v.removeAttribute('src');
      };
    }
    const i = new Image();
    i.onload = () => on && setSize({ file, w: i.naturalWidth, h: i.naturalHeight });
    i.src = backdropUrl(file);
    return () => void (on = false);
  }, [file]);
  return size?.file === file && size.w && size.h ? size : null;
}
