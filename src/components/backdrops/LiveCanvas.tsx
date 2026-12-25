import { useEffect, useRef, useState } from 'react';
import type { Backdrop } from '@shared/look';
import { canAnimate, holdGl, inTurn, made, paintShader } from './gl';
import { drawParticles, drawStars } from './particles';
import { CALM, HALF } from './shaders';

/** The most pixels drawn: a 4K window gets the same work as a 1440p one, a touch softer. */
const MOST = 2560 * 1440;
const FRAME_MS = 1000 / 30;
/** Where the clock starts: at zero several of them have not spread out yet. */
const BEGIN = 40;

/** What stands in when the picture can't be drawn, and until its first frame. */
const instead = (colors: string[]): string => {
  const dark = (c: string, share: number): string => `color-mix(in srgb, ${c} ${share}%, #07070A)`;
  return `linear-gradient(160deg, ${colors.map((c) => dark(c, 34)).join(', ')}${colors.length < 2 ? `, ${dark(colors[0], 8)}` : ''})`;
};

/** A moving backdrop. It moves only while `run`; a frame is drawn either way, and again when its size or colours change. */
export function LiveCanvas({ bg, run, wait = false }: { bg: Backdrop; run: boolean; /** A preview tile: its first frame waits its turn, the gradient shows until then. */ wait?: boolean }) {
  const el = useRef<HTMLCanvasElement>(null);
  const clock = useRef(BEGIN);
  const [failed, setFailed] = useState(false);
  const now = useRef(bg);
  now.current = bg;

  const draw = useRef(() => {});
  draw.current = () => {
    const g = el.current?.getContext('2d', { alpha: false });
    if (!g || !el.current) return;
    const { width: w, height: h } = el.current;
    const { live, colors } = now.current;
    let ok = true;
    if (live === 'particles') drawParticles(g, w, h, clock.current, colors);
    else ok = paintShader(g, live, w, h, clock.current, colors, HALF.has(live) && el.current.clientHeight > 300);
    if (ok && live === 'aurora') drawStars(g, w, h, clock.current);
    setFailed(!ok);
  };

  useEffect(() => holdGl(() => draw.current()), []);

  useEffect(() => {
    const c = el.current;
    if (!c) return;
    let off = (): void => {};
    const fit = (): void => {
      // The screen's own pixels, not the page's: with Windows at 125% a picture drawn for the page is stretched, and stars smear.
      const [w, h] = [c.clientWidth * devicePixelRatio, c.clientHeight * devicePixelRatio];
      if (!w || !h) return;
      const share = Math.min(1, Math.sqrt(MOST / (w * h)));
      const [cw, ch] = [Math.max(2, Math.round(w * share)), Math.max(2, Math.round(h * share))];
      if (c.width !== cw) c.width = cw;
      if (c.height !== ch) c.height = ch;
      // A canvas empties when its size is set.
      off();
      if (wait && !made(bg.live)) off = inTurn(() => draw.current());
      else draw.current();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(c);
    return () => {
      off();
      ro.disconnect();
    };
  }, [bg.live, wait]);

  const colors = bg.colors.join();
  useEffect(() => {
    if (!wait || made(now.current.live)) draw.current();
  }, [colors, wait]);

  useEffect(() => {
    if (!run || (bg.live !== 'particles' && !canAnimate())) return;
    let frame = 0;
    let last = performance.now();
    const tick = (at: number): void => {
      frame = requestAnimationFrame(tick);
      // A little early counts: waiting for the next refresh would make it 20 a second on a 60 Hz screen.
      const gap = at - last;
      if (gap < FRAME_MS * (CALM.has(bg.live) ? 2 : 1) - 4) return;
      last = at;
      clock.current += Math.min(0.1, gap / 1000) * now.current.speed;
      draw.current();
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [run, bg.live]);

  return (
    <div className="absolute inset-0" style={{ background: instead(bg.colors) }}>
      <canvas ref={el} className="absolute inset-0 h-full w-full" style={failed ? { visibility: 'hidden' } : undefined} />
    </div>
  );
}
