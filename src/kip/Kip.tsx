import { useEffect, useRef, useState } from 'react';
import type { Action } from '@shared/character';
import { renderCharacter } from './char3d';

// Kip, drawn live by Krypt Marketo's character renderer (char3d.ts), as in Kippy.
// The stage is 9:16 with his focus about two thirds down, so the canvas is shown
// taller than its box and shifted up to frame him.

export type Mood = 'idle' | 'listening' | 'thinking' | 'talking' | 'oops' | 'cheer' | 'alert';

const BODY = '#8B5CF6';
const ACCENT = '#22d3ee';
const FPS = 24;
/**
 * How far the camera stands back. At 0.3 his waving hand and his open arm ran past the 9:16 picture's side and were cut
 * off; WIDE is how much bigger the picture is drawn to keep him the size he was.
 */
const ZOOM = -0.41;
const WIDE = 1.316;

function pick(mood: Mood, t: number): { action: Action; local: number; talk: number } {
  if (mood === 'thinking') return { action: 'think', local: t % 6, talk: 0 };
  if (mood === 'listening') return { action: 'present', local: 1.2 + 0.15 * Math.sin(t * 2), talk: 0 };
  if (mood === 'oops') return { action: 'shrug', local: Math.min(t, 2.5), talk: 0 };
  if (mood === 'cheer') return { action: 'cheer', local: Math.min(t, 2.4), talk: 0 };
  // Something needs the person: he waves them over.
  if (mood === 'alert') return { action: 'wave', local: t % 2.6, talk: 0 };
  if (mood === 'talking') return { action: 'talk', local: t % 8, talk: 0.25 + 0.6 * Math.abs(Math.sin(t * 11)) };
  // Idle: a wave every 15 s, otherwise standing easy.
  const c = t % 15;
  return c < 2.6 ? { action: 'wave', local: c, talk: 0 } : { action: 'present', local: 3 + (c % 6) * 0.02, talk: 0 };
}

export function Kip({ mood, size = 150, className, feet }: { mood: Mood; size?: number; className?: string; /** Room for his whole shoes: where he stands on nothing. */ feet?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [broken, setBroken] = useState(false);
  const since = useRef(performance.now());
  // Where he looks: toward the mouse (eased), back to the front when it has not moved for a while.
  const look = useRef({ x: 0, y: 0, tx: 0, ty: 0, at: 0 });
  useEffect(() => {
    const move = (e: MouseEvent): void => {
      const r = ref.current?.getBoundingClientRect();
      if (!r) return;
      const l = look.current;
      l.tx = Math.max(-1, Math.min(1, (e.clientX - (r.x + r.width / 2)) / 650));
      l.ty = Math.max(-1, Math.min(1, (e.clientY - (r.y + r.height * 0.35)) / 450));
      l.at = performance.now();
    };
    window.addEventListener('mousemove', move);
    return () => window.removeEventListener('mousemove', move);
  }, []);
  useEffect(() => {
    since.current = performance.now();
  }, [mood]);
  useEffect(() => {
    let raf = 0;
    let off = false;
    let last = 0;
    const t0 = performance.now();
    const draw = (now: number): void => {
      if (off) return;
      raf = requestAnimationFrame(draw);
      if (now - last < 1000 / FPS || document.hidden) return;
      last = now;
      const cv = ref.current;
      const ctx = cv?.getContext('2d');
      if (!cv || !ctx) return;
      const p = pick(mood, (now - since.current) / 1000);
      const l = look.current;
      const still = now - l.at > 8000;
      // Busy with something of his own: he glances at you less.
      const k = mood === 'idle' || mood === 'listening' || mood === 'alert' ? 1 : 0.4;
      l.x += ((still ? 0 : l.tx * k) - l.x) * 0.18;
      l.y += ((still ? 0 : l.ty * k) - l.y) * 0.18;
      try {
        const out = renderCharacter({ art: 'cartoon', action: p.action, local: p.local, t: (now - t0) / 1000, talk: p.talk, place: 'stage', side: 0, zoom: ZOOM, accent: ACCENT, color: BODY, look: { x: l.x, y: l.y } });
        ctx.clearRect(0, 0, cv.width, cv.height);
        ctx.drawImage(out.canvas, 0, 0, cv.width, cv.height);
      } catch (e) {
        console.warn(`[kip] drawing failed: ${(e as Error).message}`);
        off = true;
        setBroken(true);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => {
      off = true;
      cancelAnimationFrame(raf);
    };
  }, [mood]);
  const w = Math.round(size * WIDE);
  const h = Math.round((w * 16) / 9);
  return (
    <div className={`pointer-events-none relative shrink-0 overflow-hidden ${className ?? ''}`} style={{ width: w, height: Math.round(size * (feet ? 1.32 : 1.2)) }}>
      {broken ? (
        <img src="./kip.png" alt="" className="absolute inset-0 m-auto h-3/5 w-3/5 rounded-xl object-contain" />
      ) : (
        <canvas ref={ref} width={540} height={960} className="region-none absolute" style={{ width: w, height: h, left: 0, top: -Math.round(h * 0.276) }} />
      )}
    </div>
  );
}

/** Kip's screen face, for small places: two eyes that blink, and glance around while he works. */
export function KipFace({ busy, alert, className }: { busy?: boolean; alert?: boolean; className?: string }) {
  return (
    <div
      className={`relative flex h-6 w-7 shrink-0 items-center justify-center gap-1 rounded-md bg-[#2a1f45] ring-1 ${alert ? 'ring-amber-400/80' : busy ? 'ring-krypt-purple' : 'ring-white/10'} ${className ?? ''}`}
    >
      {[0, 1].map((i) => (
        <span key={i} className={`h-2 w-1.5 rounded-full bg-[#7DF9E9] shadow-[0_0_6px_#7DF9E9] ${busy ? 'animate-kip-look' : 'animate-kip-blink'}`} />
      ))}
    </div>
  );
}
