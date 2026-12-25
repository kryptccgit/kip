import type { ReactNode } from 'react';
import { COLS, type HomeScreen, type WidgetType } from '@shared/profile';
import { rowsOf } from './grid';
import { classicWidgets } from './templates';

// Widgets drawn small: shapes only, never a figure or a word, since nothing here was read from anywhere.

const SOFT = 'rgb(var(--k-ink) / 0.22)';
const LIT = 'rgb(var(--k-ink) / 0.6)';
const ACCENT = 'rgb(var(--k-a2))';

const bar = (key: string | number, x: number, y: number, w: number, h: number, fill = SOFT): ReactNode => <rect key={key} x={x} y={y} width={Math.max(0.5, w)} height={h} rx={h / 2} fill={fill} />;
/** Lines of a list, as many as fit. */
function lines(w: number, h: number, mark?: 'dot' | 'box'): ReactNode {
  const n = Math.max(1, Math.floor((h - 4) / 5));
  return Array.from({ length: n }, (_, i) => {
    const y = 4 + i * 5;
    return (
      <g key={i}>
        {mark === 'dot' && <circle cx={4.5} cy={y + 0.8} r={1} fill={i ? SOFT : ACCENT} />}
        {mark === 'box' && <rect x={3.4} y={y - 0.5} width={2.6} height={2.6} rx={0.7} fill={i ? 'none' : ACCENT} stroke={i ? SOFT : ACCENT} strokeWidth={0.5} />}
        {bar(0, mark ? 8 : 4, y, (w - (mark ? 12 : 8)) * [1, 0.7, 0.85, 0.55][i % 4], 1.6, i ? SOFT : LIT)}
      </g>
    );
  });
}
function chips(w: number, h: number, n: number): ReactNode {
  const s = (w - 4 - (n - 1) * 2) / n;
  const t = Math.min(6, h - 2);
  return Array.from({ length: n }, (_, i) => <rect key={i} x={2 + i * (s + 2)} y={(h - t) / 2} width={s} height={t} rx={1.8} fill={SOFT} />);
}

/** What a widget looks like, in a box this big. */
function sketch(type: WidgetType, w: number, h: number): ReactNode {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.max(1, Math.min(w, h) / 2 - 2);
  switch (type) {
    case 'title':
      return bar(0, 2, cy - 1.6, w * 0.7, 3.2, LIT);
    case 'text':
      return bar(0, 2, cy - 1.2, w * 0.6, 2.4, LIT);
    case 'divider':
      return bar(0, 1, cy - 0.3, w - 2, 0.6, SOFT);
    case 'ask':
      return (
        <>
          {bar(0, 4, 5, w * 0.45, 1.8)}
          {bar(1, 4, h - 6, w * 0.18, 2.4)}
          {bar(2, 6 + w * 0.18, h - 6, w * 0.14, 2.4)}
          <rect x={w - 9} y={h - 7.5} width={5.5} height={4.5} rx={1.4} fill={ACCENT} />
        </>
      );
    case 'actions':
      return chips(w, h, 3);
    case 'links':
    case 'pages':
    case 'profiles':
      return chips(w, h, 4);
    case 'clock':
      return (
        <g stroke={LIT} strokeWidth={0.7} strokeLinecap="round" fill="none">
          <circle cx={cx} cy={cy} r={r} stroke={SOFT} />
          <path d={`M${cx} ${cy}V${cy - r * 0.65}`} />
          <path d={`M${cx} ${cy}L${cx + r * 0.5} ${cy + r * 0.2}`} stroke={ACCENT} />
        </g>
      );
    case 'timer':
      return (
        <g fill="none" strokeWidth={1.6} strokeLinecap="round">
          <circle cx={cx} cy={cy} r={r} stroke={SOFT} />
          <path d={`M${cx} ${cy - r}A${r} ${r} 0 0 1 ${cx + r} ${cy}`} stroke={ACCENT} />
        </g>
      );
    case 'calendar': {
      const gx = (w - 6) / 7;
      const gy = (h - 8) / 5;
      return Array.from({ length: 35 }, (_, i) => <circle key={i} cx={3 + gx * ((i % 7) + 0.5)} cy={6 + gy * (Math.floor(i / 7) + 0.5)} r={0.9} fill={i === 17 ? ACCENT : SOFT} />);
    }
    case 'chart': {
      const n = Math.max(5, Math.floor(w / 6));
      const s = (w - 6) / n;
      return Array.from({ length: n }, (_, i) => {
        const t = (h - 6) * [0.35, 0.6, 0.45, 0.8, 0.55, 0.9, 0.7][i % 7];
        return <rect key={i} x={3 + i * s} y={h - 3 - t} width={s * 0.62} height={t} rx={0.6} fill={i % 7 === 5 ? ACCENT : SOFT} />;
      });
    }
    case 'usage':
      return (
        <>
          {bar(0, 4, 4, w * 0.35, 1.6)}
          {bar(1, 4, cy - 1.4, w * 0.5, 3.2, LIT)}
          {bar(2, 4, h - 5, w - 8, 1.4)}
          {bar(3, 4, h - 5, (w - 8) * 0.4, 1.4, ACCENT)}
        </>
      );
    case 'limits': {
      const s = Math.min(5, h / 2 - 3, w / 6 - 1);
      return [0.2, 0.5, 0.8].map((x, i) => <circle key={i} cx={w * x} cy={cy} r={Math.max(1, s)} fill="none" stroke={i ? SOFT : ACCENT} strokeWidth={1.2} />);
    }
    case 'status':
      return [0.3, 0.7].map((x, i) => (
        <g key={i}>
          <circle cx={w * x} cy={cy - 1.5} r={Math.min(3, h / 5)} fill={i ? SOFT : ACCENT} />
          {bar(0, w * x - w * 0.12, h - 4.5, w * 0.24, 1.3)}
        </g>
      ));
    case 'projects': {
      const n = Math.max(2, Math.floor(w / 26));
      const s = (w - 4 - (n - 1) * 2) / n;
      return Array.from({ length: n * 2 }, (_, i) => <rect key={i} x={2 + (i % n) * (s + 2)} y={2.5 + Math.floor(i / n) * (cy - 1)} width={s} height={Math.max(1, cy - 3.5)} rx={1.4} fill={i ? SOFT : LIT} opacity={0.7} />);
    }
    case 'made':
      return (
        <>
          {bar(0, 3, 4, w * 0.4, 1.8, LIT)}
          <rect x={3} y={9} width={Math.max(1, w - 6)} height={Math.max(1, h - 12)} rx={2} fill={SOFT} />
        </>
      );
    case 'image':
      return (
        <>
          <circle cx={w * 0.72} cy={h * 0.28} r={Math.min(w, h) * 0.09} fill={LIT} />
          <path d={`M2 ${h - 2}L${w * 0.35} ${h * 0.45}L${w * 0.55} ${h * 0.7}L${w * 0.7} ${h * 0.55}L${w - 2} ${h - 2}Z`} fill={SOFT} />
        </>
      );
    case 'kip':
      return (
        <>
          <rect x={cx - r} y={cy - r * 0.8} width={r * 2} height={r * 1.6} rx={r * 0.6} fill={SOFT} />
          <circle cx={cx - r * 0.4} cy={cy} r={Math.max(0.6, r * 0.17)} fill={ACCENT} />
          <circle cx={cx + r * 0.4} cy={cy} r={Math.max(0.6, r * 0.17)} fill={ACCENT} />
        </>
      );
    case 'brain':
      return (
        <g stroke={SOFT} strokeWidth={0.5}>
          <path d={`M${w * 0.25} ${cy}L${cx} ${h * 0.28}L${w * 0.75} ${cy}L${cx} ${h * 0.75}Z`} fill="none" />
          {[[0.25, 0.5], [0.5, 0.28], [0.75, 0.5], [0.5, 0.75]].map(([x, y], i) => <circle key={i} cx={w * x} cy={h * y} r={1.4} fill={i === 1 ? ACCENT : LIT} stroke="none" />)}
        </g>
      );
    case 'todo':
      return lines(w, h, 'box');
    case 'note':
      return lines(w, h);
    case 'pickup':
    case 'threads':
    case 'automations':
      return lines(w, h, 'dot');
  }
}

/** A cell in the drawing: about as wide to its height as on a real window. */
const CW = 8;
const CH = 4.2;

function Piece({ type, card, x, y, w, h }: { type: WidgetType; card: string; x: number; y: number; w: number; h: number }) {
  const pw = w * CW - 1.6;
  const ph = Math.max(1, h * CH - 1.4);
  return (
    <g transform={`translate(${x * CW + 0.8} ${y * CH + 0.7})`}>
      {card !== 'clear' && <rect width={pw} height={ph} rx={2} fill="rgb(var(--k-ink) / 0.06)" stroke="rgb(var(--k-ink) / 0.13)" strokeWidth={0.4} />}
      {sketch(type, pw, ph)}
    </g>
  );
}

/** One widget for the picker, in its own proportions. */
export function WidgetSketch({ type, card, w, h, className }: { type: WidgetType; card: string; w: number; h: number; className?: string }) {
  return (
    <svg viewBox={`0 0 ${w * CW} ${h * CH}`} className={className} aria-hidden>
      <Piece type={type} card={card} x={0} y={0} w={w} h={h} />
    </svg>
  );
}

/** A home screen drawn small, from its own widgets. The classic one is drawn as the card it is. */
export function HomeThumb({ screen, className }: { screen: Pick<HomeScreen, 'kind' | 'widgets'>; className?: string }) {
  const classic = screen.kind === 'classic';
  const list = classic ? classicWidgets(false) : [...screen.widgets].sort((a, b) => a.z - b.z);
  const rows = Math.min(36, Math.max(26, rowsOf(list) + 2));
  return (
    <svg viewBox={`${-CW} ${-CH} ${(COLS + 2) * CW} ${rows * CH}`} preserveAspectRatio="xMidYMin slice" className={className ?? 'aspect-[16/9] w-full'} aria-hidden>
      {classic && <rect x={4 * CW} y={-CH * 0.4} width={16 * CW} height={24.6 * CH} rx={5} fill="rgb(var(--k-ink) / 0.04)" stroke="rgb(var(--k-ink) / 0.13)" strokeWidth={0.4} />}
      {list.map((w) => (
        <Piece key={w.id} type={w.type} card={classic && w.type !== 'ask' ? 'clear' : w.card} x={w.x} y={w.y} w={w.w} h={w.h} />
      ))}
      {!list.length && <rect x={2 * CW} y={2 * CH} width={(COLS - 4) * CW} height={(rows - 6) * CH} rx={4} fill="none" stroke="rgb(var(--k-ink) / 0.2)" strokeWidth={0.6} strokeDasharray="3 3" />}
    </svg>
  );
}
