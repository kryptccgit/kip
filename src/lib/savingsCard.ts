import type { UsageReport } from '@shared/types';

// The shareable savings card: a 1200×630 picture drawn here, from figures only (never a project, a thread or a
// model's name of the person's own), copied or saved through main. Nothing is uploaded.

const W = 1200;
const H = 630;
export const FONT = "'Chakra Petch', Inter, system-ui, sans-serif";
const BRAND = ['#6366F1', '#A855F7', '#EC4899'];

const money = (n: number): string =>
  n >= 10_000 ? `$${Math.round(n).toLocaleString('en-US')}` : n >= 100 ? `$${n.toFixed(0)}` : n >= 0.01 ? `$${n.toFixed(2)}` : `$${n.toFixed(3)}`;
const tokens = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(0)}k` : String(Math.round(n)));

export function gradient(c: CanvasRenderingContext2D, x0: number, x1: number): CanvasGradient {
  const g = c.createLinearGradient(x0, 0, x1, 0);
  BRAND.forEach((col, i) => g.addColorStop(i / (BRAND.length - 1), col));
  return g;
}

export function round(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** Draw the card for a usage report over `days`, in dollars or in tokens. */
export async function drawSavingsCard(r: UsageReport, days: number, unit: 'cost' | 'tokens' = 'cost'): Promise<HTMLCanvasElement> {
  await Promise.all([document.fonts.load(`700 120px ${FONT}`), document.fonts.load(`500 24px ${FONT}`)]).catch(() => undefined);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  const tok = unit === 'tokens';
  const sv = tok ? r.savings.tokens : r.savings;
  const fmt = tok ? tokens : money;
  const t = r.total;
  const all = t.input + t.output + t.cacheRead + t.cacheWrite;
  const without = t.cost + sv.total;

  // Backdrop: near-black, a hairline frame, a faint grid. No glow.
  c.fillStyle = '#050409';
  c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(255,255,255,0.035)';
  c.lineWidth = 1;
  for (let x = 40; x < W; x += 40) {
    c.beginPath();
    c.moveTo(x + 0.5, 0);
    c.lineTo(x + 0.5, H);
    c.stroke();
  }
  for (let y = 40; y < H; y += 40) {
    c.beginPath();
    c.moveTo(0, y + 0.5);
    c.lineTo(W, y + 0.5);
    c.stroke();
  }
  round(c, 16, 16, W - 32, H - 32, 28);
  c.strokeStyle = 'rgba(255,255,255,0.10)';
  c.lineWidth = 2;
  c.stroke();

  // Wordmark.
  c.textBaseline = 'alphabetic';
  c.font = `700 34px ${FONT}`;
  c.fillStyle = gradient(c, 64, 64 + c.measureText('Kip').width);
  c.fillText('Kip', 64, 92);
  const kw = c.measureText('Kip ').width;
  c.font = `500 20px ${FONT}`;
  c.fillStyle = 'rgba(255,255,255,0.55)';
  c.fillText('AGENT', 64 + kw + 2, 92);

  // The figure.
  c.font = `600 20px ${FONT}`;
  c.fillStyle = 'rgba(255,255,255,0.5)';
  c.fillText(`${tok ? 'TOKENS USED' : 'SAVED'} ${days ? `IN THE LAST ${days} DAYS` : 'SO FAR'}`, 64, 172);
  c.font = `700 128px ${FONT}`;
  c.fillStyle = '#ffffff';
  c.fillText(fmt(tok ? r.top.used : Math.max(0, sv.total)), 58, 296);
  c.font = `500 26px ${FONT}`;
  c.fillStyle = 'rgba(255,255,255,0.75)';
  const pct = without > 0 ? (sv.total / without) * 100 : 0;
  const free = all > 0 ? ((sv.total - sv.trim) / all) * 100 : 0;
  if (tok) c.fillText(free >= 1 ? `${Math.floor(free)}% not paid for at full price` : 'by my AI agents', 64, 346);
  else c.fillText(without > 0 ? `${pct < 1 ? 'Under 1' : Math.round(pct)}% less than the same work at API prices` : 'at API prices', 64, 346);

  // Where it came from: the top sources, as bars in the accent.
  const sources = [
    { name: 'Prompt cache', value: Math.max(0, sv.cache) },
    { name: 'Cheaper models', value: Math.max(0, sv.models) },
    { name: 'Auto model', value: Math.max(0, sv.routing) },
    { name: 'Trim', value: Math.max(0, sv.trim) },
  ]
    .filter((s) => s.value >= (tok ? 1 : 0.001))
    .sort((a, b) => b.value - a.value)
    .slice(0, 3);
  const top = Math.max(...sources.map((s) => s.value), 0);
  const bx = 720;
  const bw = W - bx - 72;
  sources.forEach((s, i) => {
    const y = 176 + i * 62;
    c.font = `500 20px ${FONT}`;
    c.fillStyle = 'rgba(255,255,255,0.7)';
    c.fillText(s.name, bx, y);
    c.textAlign = 'right';
    c.fillStyle = '#ffffff';
    c.fillText(fmt(s.value), bx + bw, y);
    c.textAlign = 'left';
    round(c, bx, y + 12, bw, 10, 5);
    c.fillStyle = 'rgba(255,255,255,0.07)';
    c.fill();
    round(c, bx, y + 12, Math.max(10, (bw * s.value) / (top || 1)), 10, 5);
    c.fillStyle = gradient(c, bx, bx + bw);
    c.fill();
  });

  // Three figures along the bottom.
  const tiles = [
    tok ? { label: 'Tokens saved', value: tokens(r.top.saved) } : { label: 'Tokens used', value: tokens(r.top.used) },
    { label: 'Tokens cached', value: tokens(r.top.cached) },
    { label: 'Prompts sent', value: r.top.prompts < 100_000 ? r.top.prompts.toLocaleString('en-US') : tokens(r.top.prompts) },
  ];
  const ty = 430;
  const tw = (W - 128 - 2 * 24) / 3;
  tiles.forEach((tile, i) => {
    const x = 64 + i * (tw + 24);
    round(c, x, ty, tw, 112, 18);
    c.fillStyle = 'rgba(255,255,255,0.035)';
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.08)';
    c.lineWidth = 1.5;
    c.stroke();
    c.font = `500 18px ${FONT}`;
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fillText(tile.label, x + 24, ty + 40);
    c.font = `700 44px ${FONT}`;
    c.fillStyle = '#ffffff';
    c.fillText(tile.value, x + 24, ty + 92);
  });

  c.font = `500 18px ${FONT}`;
  c.fillStyle = 'rgba(255,255,255,0.4)';
  c.fillText(tok ? 'Saved: read from cache, run on cheaper models, or trimmed' : 'Estimates at list prices', 64, H - 44);
  c.textAlign = 'right';
  c.fillStyle = 'rgba(255,255,255,0.6)';
  c.fillText('krypt.cc/kip', W - 64, H - 44);
  c.textAlign = 'left';
  return cv;
}
