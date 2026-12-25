import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react';
import { onPaper, type Backdrop } from '@shared/look';
import { useAppActive } from '../../lib/appActive';
import { backdropUrl } from '../../lib/backdrop';
import { useLookNow } from '../../lib/look';
import { useApp } from '../../state/store';
import { useRoomToMove } from '../glass/glassQuality';
import { LiveCanvas } from './LiveCanvas';

/** How long a backdrop goes on moving after the window lost its focus: a glance at another window does not stop it dead. */
const GRACE_MS = 4000;

function useSeen(): boolean {
  return useSyncExternalStore(
    (f) => (document.addEventListener('visibilitychange', f), () => document.removeEventListener('visibilitychange', f)),
    () => !document.hidden,
  );
}
function useActiveOrJustWas(): boolean {
  const active = useAppActive();
  const [on, setOn] = useState(active);
  useEffect(() => {
    if (active) return setOn(true);
    const t = setTimeout(() => setOn(false), GRACE_MS);
    return () => clearTimeout(t);
  }, [active]);
  return active || on;
}

/** Whether the pointer or the keyboard is on the tile this preview sits in: the button around it, or itself. */
function useHover(el: RefObject<HTMLElement>, on: boolean): boolean {
  const [over, setOver] = useState(false);
  useEffect(() => {
    const tile = on ? (el.current?.closest<HTMLElement>('button, a, label, [role="button"], [role="radio"], [role="option"]') ?? el.current) : null;
    if (!tile) return setOver(false);
    const yes = (): void => setOver(true);
    const no = (): void => setOver(false);
    const events = [['pointerenter', yes], ['pointerleave', no], ['focus', yes], ['blur', no]] as const;
    for (const [name, f] of events) tile.addEventListener(name, f);
    return () => {
      for (const [name, f] of events) tile.removeEventListener(name, f);
    };
  }, [el, on]);
  return over;
}

/** The kinds of picture that can move. What is in the file can't be read here, so all of these count as moving. */
const MOVES = /\.(gif|webp|avif)$/;
/** The most pixels of a picture held still: past a 4K window's nobody sees more. */
const HELD = 3840 * 2160;

/** A moving picture's first frame: drawn on a canvas a picture stands still, and as a background it never does. */
function Held({ img, bg }: { img: HTMLImageElement; bg: Backdrop }) {
  const el = useRef<HTMLCanvasElement>(null);
  const tile = bg.fit === 'tile';
  useLayoutEffect(() => {
    const c = el.current;
    const g = c?.getContext('2d');
    if (!c || !g) return;
    const { naturalWidth: w, naturalHeight: h } = img;
    if (!tile) {
      const share = Math.min(1, Math.sqrt(HELD / (w * h)));
      c.width = Math.max(1, Math.round(w * share));
      c.height = Math.max(1, Math.round(h * share));
      g.drawImage(img, 0, 0, c.width, c.height);
      return;
    }
    const draw = (): void => {
      c.width = c.clientWidth;
      c.height = c.clientHeight;
      const p = g.createPattern(img, 'repeat');
      if (!p) return;
      p.setTransform(new DOMMatrix().translate(((c.width - w) * bg.x) / 100, ((c.height - h) * bg.y) / 100));
      g.fillStyle = p;
      g.fillRect(0, 0, c.width, c.height);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [img, tile, tile && bg.x, tile && bg.y]);
  return <canvas ref={el} className="absolute" style={{ ...soft(bg.blur), ...(tile ? {} : { objectFit: bg.fit as 'cover' | 'contain', objectPosition: `${bg.x}% ${bg.y}%` }) }} />;
}

function Picture({ bg, run, onReady, onFail }: { bg: Backdrop; run: boolean; onReady: () => void; onFail: () => void }) {
  const src = backdropUrl(bg.file!);
  const [loaded, setLoaded] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    setLoaded(null);
    const img = new Image();
    img.onload = () => (setLoaded(img), onReady());
    img.onerror = onFail;
    img.src = src;
    return () => {
      img.onload = null;
      img.onerror = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);
  if (!loaded) return null;
  if (!run && MOVES.test(src)) return <Held img={loaded} bg={bg} />;
  return (
    <div
      className="absolute"
      style={{ ...soft(bg.blur), backgroundImage: `url("${src}")`, backgroundSize: bg.fit === 'tile' ? 'auto' : bg.fit, backgroundRepeat: bg.fit === 'tile' ? 'repeat' : 'no-repeat', backgroundPosition: `${bg.x}% ${bg.y}%` }}
    />
  );
}

function Film({ bg, run, onReady, onFail }: { bg: Backdrop; run: boolean; onReady: () => void; onFail: () => void }) {
  const el = useRef<HTMLVideoElement>(null);
  const src = backdropUrl(bg.file!);
  useEffect(() => {
    const v = el.current;
    if (!v) return;
    v.muted = true;
    v.src = src;
    return () => {
      // Lets go of the file and the decoder at once.
      v.pause();
      v.removeAttribute('src');
      v.load();
    };
  }, [src]);
  useEffect(() => {
    if (el.current) el.current.playbackRate = el.current.defaultPlaybackRate = bg.speed;
  }, [bg.speed, src]);
  useEffect(() => {
    if (run) void el.current?.play().catch(() => {});
    else el.current?.pause();
  }, [run, src]);
  return (
    <video
      ref={el}
      muted
      loop
      playsInline
      preload="auto"
      disablePictureInPicture
      tabIndex={-1}
      onLoadedData={onReady}
      // Taking the source away on the way out says "error" too.
      onError={(e) => e.currentTarget.hasAttribute('src') && onFail()}
      className="absolute"
      style={{ ...soft(bg.blur), objectFit: bg.fit === 'contain' ? 'contain' : 'cover', objectPosition: `${bg.x}% ${bg.y}%` }}
    />
  );
}

/** Fills the box, and past it by as much as a blur eats from the edges. */
const soft = (blur: number): CSSProperties => {
  const over = blur * 2;
  return { inset: -over, width: `calc(100% + ${over * 2}px)`, height: `calc(100% + ${over * 2}px)`, ...(blur ? { filter: `blur(${blur}px)` } : {}) };
};

/**
 * One backdrop, filling the box it is put in (which must be `relative`). `preview`: a small tile, still until the pointer
 * or the keyboard is on it. `still`: never moves. `light`: as on a light page, when that is not the page's own mode. `onReady` says when there is something to see.
 */
export function BackdropView({ bg, still = false, preview = false, light: given, onReady }: { bg: Backdrop; still?: boolean; preview?: boolean; light?: boolean; onReady?: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const over = useHover(box, preview);
  const seen = useSeen();
  const active = useActiveOrJustWas();
  const room = useRoomToMove();
  const pageLight = useLookNow((s) => s.light);
  const light = given ?? pageLight;
  const tint = (c: string): string => (light ? onPaper(c) : c);
  const lookStill = useLookNow((s) => s.still);
  const flat = useApp((s) => !!s.settings.flatVisuals);
  // A picture or video that is gone or won't load leaves the app's own backdrop.
  const [broken, setBroken] = useState<string>();
  const kind = bg.file && bg.file === broken ? 'plain' : bg.kind;
  const run = !still && !lookStill && !flat && seen && active && (!preview || over);

  const ready = useRef(onReady);
  ready.current = onReady;
  const say = (): void => ready.current?.();
  const waits = kind === 'image' || kind === 'video';
  useLayoutEffect(() => {
    if (!waits) ready.current?.();
  }, [waits]);
  const fail = (): void => setBroken(bg.file);

  return (
    <div ref={box} aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {kind === 'plain' ? (
        <div className="bg-plain">
          <div className="glass-grid" />
          <div className="glass-grain" />
          <div className="glass-vignette" />
        </div>
      ) : (
        <>
          {kind === 'color' && <div className="absolute inset-0" style={{ background: tint(bg.colors[0]) }} />}
          {kind === 'gradient' && <div className="absolute inset-0" style={{ background: `linear-gradient(${bg.angle}deg, ${(bg.colors.length < 2 ? [...bg.colors, '#07070A'] : bg.colors).map(tint).join(', ')})` }} />}
          {kind === 'image' && <Picture bg={bg} run={run} onReady={say} onFail={fail} />}
          {kind === 'video' && <Film bg={bg} run={run} onReady={say} onFail={fail} />}
          {kind === 'live' && (
            // Frost means a slow machine: one frame, then nothing to pay for. They are drawn as light on black: a light
            // page shows them turned over, in the same colours.
            <div className="absolute" style={{ ...soft(bg.blur), ...(light ? { filter: `${bg.blur ? `blur(${bg.blur}px) ` : ''}invert(1) hue-rotate(180deg)` } : {}) }}>
              <LiveCanvas bg={bg} run={run && room} wait={preview} />
            </div>
          )}
          {bg.dim > 0 && <div className="absolute inset-0" style={{ background: light ? '#fff' : '#000', opacity: bg.dim }} />}
          <div className="glass-grain" />
        </>
      )}
    </div>
  );
}
