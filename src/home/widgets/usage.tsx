import { useCallback, useEffect, useState, useSyncExternalStore, type KeyboardEvent } from 'react';
import { BarChart3, Gauge } from 'lucide-react';
import type { LimitInfo, UsageReport } from '@shared/types';
import { nameOf, Ring, serviceOf } from '../../components/LimitRing';
import { useUnit, type Unit } from '../../components/UnitToggle';
import { cls } from '../../lib/format';
import { useApp } from '../../state/store';
import { Blank, FOCUS, Label, money, tokens, useNow, useSize, type BodyProps } from './kit';
import { clamp, niceMax } from './pure';

// Usage: one reading per span, shared by every widget that shows it. Read when a widget first asks, when a turn ends,
// when the window comes back and when the day changes: never on a timer.

interface Reading {
  r?: UsageReport;
  bad?: boolean;
  at: number;
  busy?: boolean;
  /** Something ended while it was being read, or while the window was hidden. */
  old?: boolean;
  subs: Set<() => void>;
}
const kept = new Map<number, Reading>();
const GAP = 10_000;
let later: ReturnType<typeof setTimeout> | undefined;
let stop: (() => void) | undefined;

function read(days: number): void {
  const k = kept.get(days)!;
  if (k.busy) return void (k.old = true);
  k.busy = true;
  k.old = false;
  void window.krypt
    .usageReport(days)
    .then(
      (r) => void ((k.r = r), (k.bad = false)),
      () => void (k.bad = true),
    )
    .finally(() => {
      k.busy = false;
      k.at = Date.now();
      k.subs.forEach((f) => f());
      if (k.old && k.subs.size) soon();
    });
}
const refresh = (age: number): void => kept.forEach((k, days) => k.subs.size > 0 && (k.old || Date.now() - k.at >= age) && read(days));
/** After a turn: its tokens are written a moment later, and many agents ending at once are one reading. */
function soon(): void {
  kept.forEach((k) => (k.old = true));
  if (document.hidden) return;
  later ??= setTimeout(() => {
    later = undefined;
    refresh(0);
  }, Math.max(2000, GAP - (Date.now() - Math.max(0, ...[...kept.values()].map((k) => k.at)))));
}
function watch(): () => void {
  const off = useApp.subscribe((s, was) => {
    if (s.running !== was.running && Object.keys(was.running).some((id) => was.running[id] && !s.running[id])) soon();
  });
  const back = (): void => refresh(60_000);
  window.addEventListener('focus', back);
  return () => {
    off();
    window.removeEventListener('focus', back);
    clearTimeout(later);
    later = undefined;
  };
}
function useUsage(days: number): { r?: UsageReport; bad?: boolean; again: () => void } {
  const on = useCallback(
    (f: () => void) => {
      const k = kept.get(days) ?? { at: 0, subs: new Set() };
      kept.set(days, k);
      k.subs.add(f);
      stop ??= watch();
      if (!k.busy && (k.old || Date.now() - k.at >= 60_000)) read(days);
      return () => {
        k.subs.delete(f);
        if ([...kept.values()].some((x) => x.subs.size)) return;
        stop?.();
        stop = undefined;
      };
    },
    [days],
  );
  const r = useSyncExternalStore(on, () => kept.get(days)?.r);
  const bad = useSyncExternalStore(on, () => kept.get(days)?.bad);
  const today = new Date(useNow('minute')).toDateString();
  useEffect(() => {
    const k = kept.get(days);
    if (k?.at && new Date(k.at).toDateString() !== today) read(days);
  }, [days, today]);
  return { r, bad, again: () => read(days) };
}

export const USAGE_DAYS: Array<[string, string]> = [['1', 'Today'], ['7', 'Week'], ['30', 'Month'], ['90', '90 days']];
export const CHART_DAYS: Array<[string, string]> = [['7', '7 days'], ['14', '14 days'], ['30', '30 days'], ['90', '90 days']];
export const spanOf = (v: unknown, of: Array<[string, string]>): number => Number(of.find(([d]) => Number(d) === v)?.[0] ?? 30);
const SPAN: Record<number, string> = { 1: 'Today', 7: 'Last 7 days', 14: 'Last 14 days', 30: 'Last 30 days', 90: 'Last 90 days' };

type D = UsageReport['days'][number];
const used = (d: D, u: Unit): number => (u === 'cost' ? d.cost : d.tokens);
const saved = (d: D, u: Unit): number => (u === 'cost' ? d.saved : d.savedTokens);
const show = (n: number, u: Unit): string => (u === 'cost' ? money(n) : tokens(n));
/** What was used over a span. A plus: some of its work has no known price. */
const sum = (r: UsageReport, u: Unit): string => {
  const t = r.total;
  if (u === 'tokens') return tokens(t.input + t.output + t.cacheRead + t.cacheWrite);
  return t.noPrice ? (t.cost > 0 ? `${money(t.cost)}+` : 'No price') : money(t.cost);
};
const empty = (r: UsageReport): boolean => r.total.turns === 0 && r.total.input + r.total.output + r.total.cacheRead + r.total.cacheWrite === 0;
const EST = 'An estimate at list prices, not a bill.';
const openUsage = (): void => useApp.getState().setShowActivity(true);

function Wait({ bad, again }: { bad?: boolean; again: () => void }) {
  return bad ? <Blank icon={BarChart3} action={{ label: 'Try again', run: again }}>Usage could not be read</Blank> : null;
}

export function Usage({ w }: BodyProps) {
  const days = spanOf(w.opts.days, USAGE_DAYS);
  const { r, bad, again } = useUsage(days);
  const u = useUnit(r);
  const [box, { w: wide, h }] = useSize<HTMLDivElement>();
  const max = r ? Math.max(...r.days.map((d) => used(d, u)), 0) : 0;
  const line = (k: string, v: string) => (
    <span className="flex items-baseline justify-between gap-2 text-[12px]">
      <span className="truncate text-white/45">{k}</span>
      <span className="shrink-0 font-semibold tabular-nums text-white/85">{v}</span>
    </span>
  );
  return (
    <div ref={box} className="h-full">
      {!r ? (
        <Wait bad={bad} again={again} />
      ) : empty(r) ? (
        <Blank icon={Gauge} note="What your next turn uses shows here.">Nothing counted yet</Blank>
      ) : (
        <button onClick={openUsage} title={`${u === 'cost' ? `${EST} ` : ''}Press for the whole page.`} className={cls('flex h-full w-full flex-col overflow-hidden rounded-xl px-1.5 pb-1 text-left transition hover:bg-white/[0.04]', FOCUS)}>
          {h > 120 && <Label w={w}>{SPAN[days]}</Label>}
          <span className="flex min-h-0 flex-1 flex-col justify-center px-1.5">
            <span className="block truncate font-bold leading-none tracking-tight text-white tabular-nums" style={{ fontSize: 'clamp(20px, min(19cqw, 30cqh), 76px)' }}>{sum(r, u)}</span>
            <span className="mt-1 block truncate text-[11px] text-white/45">{u === 'cost' ? 'spent' : 'tokens used'}{(h <= 120 || w.title) && `, ${SPAN[days].toLowerCase()}`}</span>
          </span>
          {h > 190 && wide > 130 && r.days.length > 1 && max > 0 && (
            <span aria-hidden className="mx-1.5 mb-2 flex h-[22%] shrink-0 items-end gap-px">
              {r.days.map((d) => <span key={d.date} className="min-w-0 flex-1 rounded-t-[2px] bg-krypt-purple/60" style={{ height: used(d, u) > 0 ? `max(2px, ${(used(d, u) / max) * 100}%)` : 0 }} />)}
            </span>
          )}
          <span className="block shrink-0 space-y-0.5 border-t border-white/[0.07] px-1.5 pt-1.5">
            {line('Saved', show(u === 'cost' ? r.savings.total : r.savings.tokens.total, u))}
            {h > 160 && line('Messages you sent', r.top.prompts.toLocaleString())}
            {h > 230 && line('Read from the cache', `${Math.round(r.cache.hitRate * 100)}%`)}
          </span>
        </button>
      )}
    </div>
  );
}

const dayName = (d: string, long = false): string => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, long ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' });

export function Chart({ w }: BodyProps) {
  const span = spanOf(w.opts.days, CHART_DAYS);
  const { r, bad, again } = useUsage(span);
  const u = useUnit(r);
  return (
    <div className="flex h-full flex-col">
      {!r ? (
        <Wait bad={bad} again={again} />
      ) : empty(r) ? (
        <Blank icon={BarChart3} note="A bar for each day, from your next turn on.">Nothing counted yet</Blank>
      ) : (
        <>
          <Label w={w} right={<span className="shrink-0 text-[12px] font-semibold tabular-nums text-white/85" title={u === 'cost' ? EST : undefined}>{sum(r, u)} <span className="font-normal text-white/45">{SPAN[span].toLowerCase()}</span></span>}>
            {u === 'cost' ? 'Spent per day' : 'Tokens per day'}
          </Label>
          <Bars days={r.days} u={u} />
        </>
      )}
    </div>
  );
}

function Bars({ days, u }: { days: D[]; u: Unit }) {
  const [box, { w, h }] = useSize<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const [top, foot, left] = [8, 20, w > 260 ? 46 : 0];
  const plot = Math.max(0, h - top - foot);
  const max = niceMax(Math.max(...days.map((d) => used(d, u))));
  const y = (v: number): number => top + plot * (1 - v / max);
  const slot = Math.max(0, w - left) / days.length;
  const bar = Math.min(28, Math.max(1, slot - 2));
  // As many dates as have room, counted back from today so today is always named.
  const every = Math.max(1, Math.ceil(days.length / Math.max(1, Math.floor((w - left) / 58))));
  const pick = at !== null ? days[at] : undefined;
  const total = days.reduce((a, d) => a + used(d, u), 0);
  const best = days.reduce((a, d) => (used(d, u) > used(a, u) ? d : a));
  const key = (e: KeyboardEvent): void => {
    const last = days.length - 1;
    const now = at ?? last;
    const to = { ArrowLeft: now - (at === null ? 0 : 1), ArrowRight: now + 1, Home: 0, End: last }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    setAt(clamp(to, 0, last));
  };
  const path = (x: number, v: number): string => {
    const t = Math.min(y(v), top + plot - 1);
    const k = Math.min(4, bar / 2, top + plot - t);
    return `M${x},${top + plot} V${t + k} Q${x},${t} ${x + k},${t} H${x + bar - k} Q${x + bar},${t} ${x + bar},${t + k} V${top + plot} Z`;
  };
  return (
    <div
      ref={box}
      tabIndex={0}
      role="img"
      aria-label={`${u === 'cost' ? 'Spent' : 'Tokens used'} per day, ${dayName(days[0].date)} to ${dayName(days[days.length - 1].date)}: ${show(total, u)} in all, most on ${dayName(best.date, true)} with ${show(used(best, u), u)}. Arrow keys go through the days.`}
      onKeyDown={key}
      onBlur={() => setAt(null)}
      onMouseLeave={() => setAt(null)}
      className={cls('relative min-h-0 flex-1 overflow-hidden rounded-lg', FOCUS)}
    >
      {plot > 10 && slot > 0 && (
        <svg width={w} height={h} className="absolute inset-0 text-[10px] tabular-nums" aria-hidden>
          {(plot > 70 ? [0, max / 2, max] : [0, max]).map((v) => (
            <g key={v}>
              <line x1={left} x2={w} y1={y(v)} y2={y(v)} stroke="rgb(var(--k-ink) / 0.07)" />
              {left > 0 && <text x={left - 6} y={y(v) + 3} textAnchor="end" fill="rgb(var(--k-ink) / 0.45)">{show(v, u)}</text>}
            </g>
          ))}
          {days.map((d, i) => {
            const x = left + i * slot + (slot - bar) / 2;
            const back = days.length - 1 - i;
            return (
              <g key={d.date} onMouseEnter={() => setAt(i)}>
                <rect x={left + i * slot} y={0} width={slot} height={h} fill={at === i ? 'rgb(var(--k-ink) / 0.05)' : 'transparent'} />
                {used(d, u) > 0 && <path d={path(x, used(d, u))} style={{ fill: `rgb(var(--k-a2) / ${at === null || at === i ? 0.9 : 0.45})` }} />}
                {back % every === 0 && (back === 0 || x > left + 14) && <text x={back ? x + bar / 2 : w - 2} y={h - 5} textAnchor={back ? 'middle' : 'end'} fill="rgb(var(--k-ink) / 0.45)">{dayName(d.date)}</text>}
              </g>
            );
          })}
        </svg>
      )}
      {pick && at !== null && (
        <div className="pointer-events-none absolute top-0 w-max max-w-full -translate-x-1/2 rounded-lg border border-white/10 bg-[#121018] px-2.5 py-1.5 text-[11px] shadow-xl" style={{ left: clamp(left + (at + 0.5) * slot, Math.min(74, w / 2), Math.max(w - 74, w / 2)) }}>
          <div className="text-white/50">{dayName(pick.date, true)}</div>
          <div className="font-semibold tabular-nums text-white">{show(used(pick, u), u)} {u === 'cost' ? 'spent' : 'tokens'}</div>
          {saved(pick, u) > 0 && <div className="tabular-nums text-white/60">{show(saved(pick, u), u)} saved</div>}
        </div>
      )}
      <span className="sr-only" aria-live="polite">{pick ? `${dayName(pick.date, true)}: ${show(used(pick, u), u)}` : ''}</span>
    </div>
  );
}

/** The sidebar's rings. The same rule for which services have one as `Limits` in Sidebar.tsx. */
export function Limits({ w }: BodyProps) {
  const list = useApp((s) => s.limits);
  const [reading, setReading] = useState(false);
  const [box, { w: wide, h }] = useSize<HTMLDivElement>();
  const again = (): void => {
    if (reading) return;
    setReading(true);
    void window.krypt.refreshLimits().then(useApp.getState().setLimits, () => undefined).finally(() => setReading(false));
  };
  const by = new Map<string, LimitInfo[]>();
  for (const l of list) {
    const id = serviceOf(l);
    if (id && (l.utilization != null || l.value || l.used || l.status !== 'allowed')) by.set(id, [...(by.get(id) ?? []), l]);
  }
  const all = [...by].sort(([a, x], [b, y]) => nameOf(a, x).localeCompare(nameOf(b, y)));
  if (!all.length) return <Blank icon={Gauge} note="They come from the AIs you use, once one has said how much is left. Which are asked is set beside each one." action={{ label: 'Open Agent programs', run: () => useApp.getState().openSettings('agents') }}>No limits to show</Blank>;
  // As large as lets every ring fit: a ring is 48 by 66 with its gaps at size 1.
  let zoom = 1;
  for (let z = 2.4; z > 1; z -= 0.1) {
    const across = Math.floor(wide / (54 * z));
    if (across > 0 && Math.ceil(all.length / across) * 70 * z <= h) {
      zoom = z;
      break;
    }
  }
  return (
    <div className="flex h-full flex-col">
      <Label w={w}>Plan limits</Label>
      <div ref={box} className="min-h-0 flex-1 overflow-y-auto">
        <svg width="0" height="0" className="absolute" aria-hidden>
          <defs>
            {/* The rings draw with this name; the sidebar's own may be switched off. */}
            <linearGradient id="krypt-ring" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" style={{ stopColor: 'rgb(var(--k-ring))' }} />
              <stop offset="100%" style={{ stopColor: 'rgb(var(--k-a3))' }} />
            </linearGradient>
          </defs>
        </svg>
        <div className="flex min-h-full flex-wrap content-center justify-center gap-1" style={{ zoom }}>
          {all.map(([id, rows]) => <Ring key={id} id={id} rows={rows} reading={reading} onRead={again} />)}
        </div>
      </div>
    </div>
  );
}
