// Dots that drift and hold on to the ones near them. Where each is follows from the time alone, like the shaders.

const seeded = (n: number): number => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const rgba = (c: string, a: number): string => `rgb(${parseInt(c.slice(1, 3), 16)} ${parseInt(c.slice(3, 5), 16)} ${parseInt(c.slice(5, 7), 16)} / ${a})`;
const wrap = (v: number, size: number): number => ((v % size) + size) % size;

/** Steps between no line and the strongest. */
const STEPS = 16;

export function drawParticles(g: CanvasRenderingContext2D, w: number, h: number, t: number, colors: string[]): void {
  // A small preview is the same picture seen from further away.
  const unit = Math.min(1, Math.max(0.3, h / 700));
  const reach = 158 * unit;
  const edge = 40;
  const base = g.createLinearGradient(0, 0, w * 0.4, h);
  base.addColorStop(0, '#08080C');
  base.addColorStop(1, '#050507');
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  g.globalCompositeOperation = 'lighter';
  colors.forEach((c, i) => {
    const x = w * (0.15 + 0.7 * seeded(i + 1)) + Math.sin(t * 0.05 + i * 2) * w * 0.08;
    const y = h * (0.2 + 0.6 * seeded(i + 9)) + Math.cos(t * 0.04 + i) * h * 0.08;
    const r = Math.max(w, h) * 0.5;
    const glow = g.createRadialGradient(x, y, 0, x, y, r);
    glow.addColorStop(0, rgba(c, 0.13));
    glow.addColorStop(1, rgba(c, 0));
    g.fillStyle = glow;
    g.fillRect(0, 0, w, h);
  });
  const count = Math.round(Math.min(140, Math.max(30, (w * h) / (7_500 * unit * unit))));
  const dots = Array.from({ length: count }, (_, i) => {
    const near = 0.35 + 0.65 * seeded(i + 0.5);
    const a = seeded(i + 0.7) * Math.PI * 2;
    const v = 12 * near * unit * t;
    return {
      x: wrap(seeded(i + 0.1) * w + Math.cos(a) * v + Math.sin(t * 0.21 + i) * 14 * unit, w + edge * 2) - edge,
      y: wrap(seeded(i + 0.3) * h + Math.sin(a) * v + Math.cos(t * 0.17 + i) * 14 * unit, h + edge * 2) - edge,
      near,
      c: colors[i % colors.length],
    };
  });
  g.lineWidth = Math.max(0.6, unit);
  // Lines of one colour and about one strength are drawn in one go.
  const lines = new Map<number, Path2D>();
  for (let i = 0; i < count; i++)
    for (let j = i + 1; j < count; j++) {
      const a = dots[i];
      const b = dots[j];
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > reach * reach) continue;
      const strength = Math.ceil((1 - Math.sqrt(d2) / reach) ** 1.4 * Math.min(a.near, b.near) * STEPS);
      if (!strength) continue;
      const key = (i % colors.length) * (STEPS + 1) + strength;
      let path = lines.get(key);
      if (!path) lines.set(key, (path = new Path2D()));
      path.moveTo(a.x, a.y);
      path.lineTo(b.x, b.y);
    }
  for (const [key, path] of lines) {
    g.strokeStyle = rgba(colors[Math.floor(key / (STEPS + 1))], ((key % (STEPS + 1)) - 0.5) / STEPS * 0.6);
    g.stroke(path);
  }
  for (const p of dots) {
    const r = (1 + 2.1 * p.near) * Math.max(0.55, unit);
    g.fillStyle = rgba(p.c, 0.13 * p.near);
    g.beginPath();
    g.arc(p.x, p.y, r * 4, 0, 7);
    g.fill();
    g.fillStyle = rgba(p.c, 0.35 + 0.6 * p.near);
    g.beginPath();
    g.arc(p.x, p.y, r, 0, 7);
    g.fill();
    g.fillStyle = `rgb(255 255 255 / ${0.55 * p.near})`;
    g.beginPath();
    g.arc(p.x, p.y, r * 0.45, 0, 7);
    g.fill();
  }
}

/** Aurora's stars: always the same sky, each with a place, a size and a blink of its own. */
const SKY = Array.from({ length: 130 }, (_, i) => {
  const r = (n: number): number => {
    const x = Math.sin(i * 127.1 + n * 311.7) * 43758.5453;
    return x - Math.floor(x);
  };
  return { x: r(1), y: r(2), size: 0.0007 + 0.0011 * r(3) ** 3, pace: 0.5 + r(4), at: r(5) * 30 };
});
export function drawStars(g: CanvasRenderingContext2D, w: number, h: number, t: number): void {
  g.fillStyle = '#fff';
  for (const s of SKY) {
    g.globalAlpha = 0.5 + 0.3 * Math.sin(t * s.pace + s.at);
    g.beginPath();
    g.arc(s.x * w, s.y * h, Math.max(0.6, s.size * h), 0, 6.2832);
    g.fill();
  }
  g.globalAlpha = 1;
}
