import type { shown } from '@shared/tune';
import { FONT, gradient, round } from './savingsCard';

// The picture of a tuning result, for posting: wide (1200x630) or tall (1080x1350). Every figure on it is the scan's
// own; it says what it was measured on, so it cannot be read as a promise. Drawn here, nothing is uploaded.

export type Shown = NonNullable<ReturnType<typeof shown>>;
export type Shape = 'wide' | 'tall';

const count = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));
/** Both sides with the same number of decimals, enough to tell the cheaper one apart from zero. */
export function amounts(s: Shown): { was: string; now: string } {
  if (!s.dollars) return { was: count(s.was), now: count(s.now) };
  const d = s.now >= 0.1 ? 2 : s.now >= 0.01 ? 3 : 4;
  return { was: `$${s.was.toFixed(d)}`, now: `$${s.now.toFixed(d)}` };
}

export async function drawResultCard(s: Shown, o: { shape: Shape; model?: string; tasks: number; tile?: string }): Promise<HTMLCanvasElement> {
  await Promise.all([document.fonts.load(`700 120px ${FONT}`), document.fonts.load(`500 24px ${FONT}`)]).catch(() => undefined);
  const tall = o.shape === 'tall';
  const W = tall ? 1080 : 1200;
  const H = tall ? 1350 : 630;
  const M = tall ? 84 : 64;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  const text = (t: string, x: number, y: number, size: number, ink: string | CanvasGradient, weight = 500, right = false): number => {
    c.font = `${weight} ${size}px ${FONT}`;
    c.textAlign = right ? 'right' : 'left';
    c.fillStyle = ink;
    c.fillText(t, x, y);
    c.textAlign = 'left';
    return c.measureText(t).width;
  };
  /** As large as fits. */
  const fit = (t: string, size: number, max: number, weight = 700): number => {
    c.font = `${weight} ${size}px ${FONT}`;
    return Math.min(size, Math.floor((size * max) / c.measureText(t).width));
  };

  c.fillStyle = '#050409';
  c.fillRect(0, 0, W, H);
  round(c, 16, 16, W - 32, H - 32, 28);
  c.strokeStyle = 'rgba(255,255,255,0.10)';
  c.lineWidth = 2;
  c.stroke();

  const k = tall ? 1.35 : 1;
  const top = tall ? 130 : 92;
  c.font = `700 ${34 * k}px ${FONT}`;
  const kw = c.measureText('Kip').width;
  text('Kip', M, top, 34 * k, gradient(c, M, M + kw), 700);
  text('AGENT', M + kw + 12 * k, top, 20 * k, 'rgba(255,255,255,0.6)');

  // The one figure.
  const col = tall ? W - 2 * M : 500;
  const big = `${s.saves}%`;
  const hy = tall ? 470 : 300;
  const size = fit(big, tall ? 320 : 190, col);
  text(big, M - size * 0.005, hy, size, '#ffffff', 700);
  text('lower cost per task', M, hy + 56 * k, 34 * k, 'rgba(255,255,255,0.85)', 600);
  if (o.model) text(`on ${o.model}`, M, hy + 98 * k, fit(`on ${o.model}`, 24 * k, col, 500), 'rgba(255,255,255,0.6)');

  // Before and after: length is the cost, from a common start. Grey was, the accent is now.
  const bx = tall ? M : 640;
  const bw = W - M - bx;
  const by = tall ? 740 : 172;
  const bh = tall ? 34 : 24;
  const step = tall ? 150 : 108;
  const a = amounts(s);
  ([[s.from, a.was, s.was, 'rgba(255,255,255,0.34)'], [s.to, a.now, s.now, null]] as const).forEach(([label, amount, value, ink], i) => {
    const y = by + i * step;
    text(label, bx, y, fit(label, 24 * k, bw * 0.55, 500), 'rgba(255,255,255,0.75)');
    text(amount, bx + bw, y, 34 * k, '#ffffff', 700, true);
    round(c, bx, y + 18 * k, bw, bh, 6);
    c.fillStyle = 'rgba(255,255,255,0.06)';
    c.fill();
    round(c, bx, y + 18 * k, Math.max(12, (bw * value) / s.was), bh, 6);
    c.fillStyle = ink ?? gradient(c, bx, bx + bw);
    c.fill();
  });

  // Checked, not only cheaper.
  const ty = tall ? 1040 : 410;
  const th = tall ? 150 : 108;
  const gap = 20;
  const tw = (bw - gap) / 2;
  ([['Checks passed', `${s.ok}/${s.runs}`], [o.tile ?? 'Best setting', s.to]] as const).forEach(([label, value], i) => {
    const x = bx + i * (tw + gap);
    round(c, x, ty, tw, th, 18);
    c.fillStyle = 'rgba(255,255,255,0.04)';
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.10)';
    c.stroke();
    text(label, x + 22, ty + 38 * k, 18 * k, 'rgba(255,255,255,0.6)');
    text(value, x + 22, ty + 84 * k, fit(value, 40 * k, tw - 44), '#ffffff', 700);
  });

  text(`${o.tasks} small tasks on my own setup, ${s.dollars ? 'list prices' : 'tokens weighed by type'}`, M, H - (tall ? 72 : 46), 18 * k, 'rgba(255,255,255,0.5)');
  text('krypt.cc', W - M, H - (tall ? 72 : 46), 20 * k, 'rgba(255,255,255,0.75)', 600, true);
  return cv;
}
