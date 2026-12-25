import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import { cls } from '../../lib/format';
import { FOCUS, num, oneOf, useNow, useScope, useSize, type BodyProps } from './kit';
import { firstDay, fullOf, leftOf, mmss, monthGrid, type Lengths } from './pure';
import { timer, useTimer } from './timers';

// The clock, the calendar and the focus timer.

export function Clock({ w }: BodyProps) {
  const seconds = w.opts.seconds === true;
  const now = new Date(useNow(seconds ? 'second' : 'minute'));
  const date = w.opts.date !== false;
  const h24 = oneOf(w.opts.h24, ['system', '12', '24'] as const);
  const parts = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}), ...(h24 === 'system' ? {} : { hourCycle: h24 === '24' ? 'h23' : 'h12' }) }).formatToParts(now);
  const main = parts.filter((p) => p.type !== 'dayPeriod').map((p) => p.value).join('').trim();
  const half = parts.find((p) => p.type === 'dayPeriod')?.value;
  const day = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  // The label is by the minute: a screen reader is not told every second.
  const said = `${now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}, ${day}`;
  if (w.opts.face === 'analog') {
    const s = now.getSeconds();
    const m = now.getMinutes() + (seconds ? s / 60 : 0);
    const h = (now.getHours() % 12) + m / 60;
    const hand = (deg: number, to: number, width: number, color: string) => <line x1="50" y1="50" x2="50" y2={to} stroke={color} strokeWidth={width} strokeLinecap="round" transform={`rotate(${deg} 50 50)`} />;
    return (
      <div role="img" aria-label={said} className="flex h-full flex-col items-center justify-center gap-1 overflow-hidden">
        <svg viewBox="0 0 100 100" className="min-h-0 w-full flex-1" aria-hidden>
          <circle cx="50" cy="50" r="48" fill="rgb(var(--k-black, 0 0 0) / 0.28)" stroke="rgb(var(--k-ink) / 0.14)" />
          {Array.from({ length: 12 }, (_, i) => <line key={i} x1="50" y1="6" x2="50" y2={i % 3 ? 9 : 12} stroke={i % 3 ? 'rgb(var(--k-ink) / 0.35)' : 'rgb(var(--k-ink) / 0.8)'} strokeWidth={i % 3 ? 1 : 1.8} strokeLinecap="round" transform={`rotate(${i * 30} 50 50)`} />)}
          {hand(h * 30, 26, 3.4, 'rgb(var(--k-ink))')}
          {hand(m * 6, 13, 2.2, 'rgb(var(--k-ink) / 0.85)')}
          {seconds && hand(s * 6, 11, 0.9, 'rgb(var(--k-a2))')}
          <circle cx="50" cy="50" r="2.4" style={{ fill: 'rgb(var(--k-a2))' }} />
        </svg>
        {date && <div className="max-w-full shrink-0 truncate text-[11px] text-white/60 [text-shadow:0_1px_8px_rgb(0_0_0/calc(0.6*var(--k-lit,1)))]">{day}</div>}
      </div>
    );
  }
  // Wide enough for its own digits, whatever their number.
  const size = `max(18px, min(${Math.round(150 / (main.length + (half ? 1.6 : 0)))}cqw, ${date ? 56 : 82}cqh))`;
  return (
    <div role="img" aria-label={said} className="flex h-full flex-col items-center justify-center overflow-hidden [text-shadow:0_1px_14px_rgb(0_0_0/calc(0.45*var(--k-lit,1)))]">
      <div className="flex items-baseline whitespace-nowrap font-bold leading-none tracking-tight text-white tabular-nums" style={{ fontSize: size }}>
        {main}
        {half && <span className="ml-[0.18em] text-[0.32em] font-semibold tracking-normal text-white/60">{half}</span>}
      </div>
      {date && <div className="mt-[0.5em] max-w-full truncate text-white/65" style={{ fontSize: 'clamp(11px, min(6cqw, 14cqh), 24px)' }}>{day}</div>}
    </div>
  );
}

export function Calendar() {
  const today = new Date(useNow('minute'));
  // Months from this one, so it follows into the next by itself.
  const [by, setBy] = useState(0);
  const at = new Date(today.getFullYear(), today.getMonth() + by, 1);
  const first = useMemo(() => firstDay(navigator.language), []);
  const [y, m] = [at.getFullYear(), at.getMonth()];
  const weeks = useMemo(() => monthGrid(y, m, first), [y, m, first]);
  const nav = cls('rounded-md p-1 text-white/45 transition hover:bg-white/10 hover:text-white', FOCUS);
  return (
    <div className="flex h-full flex-col px-1">
      <div className="flex h-7 shrink-0 items-center gap-0.5">
        <span aria-live="polite" className="min-w-0 flex-1 truncate pl-1 text-[13px] font-semibold text-white">
          {at.toLocaleDateString(undefined, { month: 'long' })} <span className="font-normal text-white/45">{y}</span>
        </span>
        {by !== 0 && <button onClick={() => setBy(0)} className={cls('rounded-md px-1.5 py-0.5 text-[11px] text-white/55 hover:bg-white/10 hover:text-white', FOCUS)}>Today</button>}
        <button onClick={() => setBy(by - 1)} aria-label="Previous month" title="Previous month" className={nav}><ChevronLeft className="h-3.5 w-3.5" /></button>
        <button onClick={() => setBy(by + 1)} aria-label="Next month" title="Next month" className={nav}><ChevronRight className="h-3.5 w-3.5" /></button>
      </div>
      <table className="min-h-0 w-full flex-1 table-fixed border-collapse text-center tabular-nums" style={{ fontSize: 'clamp(10px, min(4.6cqw, 5cqh), 20px)' }}>
        <thead>
          <tr>
            {weeks[0].map((d) => {
              const on = new Date(d.y, d.m, d.d);
              return <th key={d.d} scope="col" abbr={on.toLocaleDateString(undefined, { weekday: 'long' })} className="pb-0.5 text-[0.82em] font-semibold text-white/35">{on.toLocaleDateString(undefined, { weekday: 'narrow' })}</th>;
            })}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, i) => (
            <tr key={i}>
              {week.map((d) => {
                const now = d.d === today.getDate() && d.m === today.getMonth() && d.y === today.getFullYear();
                return (
                  <td key={`${d.m}-${d.d}`} aria-current={now ? 'date' : undefined} className="p-0 align-middle leading-none">
                    <span className={cls('inline-flex h-[1.9em] w-[1.9em] items-center justify-center rounded-full', now ? 'krypt-btn-primary border-0 font-bold text-white' : d.own ? 'text-white/85' : 'text-white/20')}>{d.d}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 0 for a break is no break. */
export const lengths = (o: BodyProps['w']['opts']): Lengths => ({ work: Math.round(num(o.work, 25, 1, 600)), rest: Math.round(num(o.rest, 5, 0, 600)) });
const RING = 2 * Math.PI * 46;
export function Timer({ w }: BodyProps) {
  const key = useScope();
  const len = lengths(w.opts);
  const { turn, len: ran, rang } = useTimer(key);
  const runs = turn.ends !== null;
  const now = runs ? 'second' : 'minute';
  // The shared second may be one old; a phase just begun would show more than it has.
  const left = Math.min(leftOf(turn, len, useNow(now)), fullOf(turn, runs ? ran : len));
  const [box, { w: wide, h }] = useSize<HTMLDivElement>();
  // Low and wide: the buttons go beside the ring.
  const beside = wide > h * 1.7;
  const name = turn.phase === 'work' ? 'Focus' : 'Break';
  const act = (what: Parameters<typeof timer>[2]) => () => timer(key, len, what);
  const side = cls('flex h-8 w-8 items-center justify-center rounded-full text-white/55 transition hover:bg-white/10 hover:text-white', FOCUS);
  const fresh = !runs && turn.left === null && turn.phase === 'work';
  return (
    <div ref={box} className={cls('flex h-full items-center justify-center gap-2 overflow-hidden', !beside && 'flex-col')}>
      <div className="relative aspect-square min-h-0 [container-type:size]" style={beside ? { height: '100%' } : { height: `min(${Math.max(0, h - 42)}px, 100cqw)` }}>
        {Date.now() - rang < 6000 && <span key={rang} aria-hidden className="absolute inset-0 animate-ping-slow rounded-full border-2 border-krypt-pink opacity-0 [animation-iteration-count:5]" />}
        <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden>
          <circle cx="50" cy="50" r="46" fill="none" stroke="rgb(var(--k-ink) / 0.09)" strokeWidth="5" />
          <circle cx="50" cy="50" r="46" fill="none" strokeWidth="5" strokeLinecap="round" style={{ stroke: turn.phase === 'work' ? 'rgb(var(--k-a2))' : '#34d399', transition: 'stroke-dasharray 0.4s linear' }} strokeDasharray={`${(left / Math.max(1, fullOf(turn, runs ? ran : len))) * RING} ${RING}`} opacity={left > 0 ? 1 : 0} />
        </svg>
        <div role="timer" aria-label={`${name}, ${Math.ceil(left / 60_000)} minutes left${runs ? '' : ', stopped'}`} className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-bold leading-none tabular-nums text-white" style={{ fontSize: left >= 6_000_000 ? '21cqw' : '25cqw' }}>{mmss(left)}</span>
          <span className="mt-[4cqw] leading-none text-white/50" style={{ fontSize: 'max(9px, 9cqw)' }}>{name}</span>
        </div>
      </div>
      <div className={cls('flex shrink-0 items-center gap-1', beside && h > 110 && 'flex-col')}>
        <button onClick={act('reset')} disabled={fresh} aria-label="Reset" title="Back to the start" className={cls(side, 'disabled:opacity-30')}><RotateCcw className="h-4 w-4" /></button>
        <button onClick={act(runs ? 'pause' : 'start')} aria-label={runs ? 'Pause' : 'Start'} title={runs ? 'Pause' : 'Start'} className={cls('krypt-btn-primary flex h-9 w-9 items-center justify-center rounded-full text-white', FOCUS)}>{runs ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}</button>
        <button onClick={act('skip')} aria-label={turn.phase === 'work' ? 'Skip to the break' : 'Skip the break'} title={turn.phase === 'work' ? 'Skip to the break' : 'Skip the break'} className={side}><SkipForward className="h-4 w-4" /></button>
      </div>
    </div>
  );
}
