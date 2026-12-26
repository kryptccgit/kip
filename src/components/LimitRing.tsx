import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { longestFirst, main, short } from '@shared/limitring';
import type { LimitInfo } from '@shared/types';
import { cls } from '../lib/format';
import { ServiceLogo, serviceName } from './ServiceLogo';

const PLAN: Record<string, string> = { five_hour: '5-hour', seven_day: 'Weekly' };

/** The service a reading belongs to: claude for the plan's windows, the agent or server for agent:<id>:<window> and used:<id>. */
export const serviceOf = (l: LimitInfo): string | null => {
  const t = l.type ?? '';
  if (t === 'five_hour' || t.startsWith('seven_day')) return 'claude';
  return /^agent:([^:]+):/.exec(t)?.[1] ?? /^used:(.+)$/.exec(t)?.[1] ?? null;
};
export const pctOf = (l: LimitInfo): number | null => (l.utilization != null ? Math.round(l.utilization * (l.utilization <= 1 ? 100 : 1)) : null);
export const whenOf = (at?: number): string | null => (at ? new Date(at * (at < 1e12 ? 1000 : 1)).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null);
const agoOf = (at: number): string => {
  const age = Date.now() - at;
  return age < 90_000 ? 'just now' : age < 3600_000 ? `${Math.round(age / 60_000)} min ago` : `${Math.round(age / 3600_000)} h ago`;
};
export const nameOf = (id: string, rows: LimitInfo[]): string => (serviceName(id) !== id ? serviceName(id) : (rows.find((l) => l.used)?.name ?? id));
const labelOf = (id: string, l: LimitInfo, name: string): string => {
  const known = PLAN[l.type ?? ''];
  if (known) return known;
  const n = l.name ?? l.type ?? '';
  const own = [name, serviceName(id), 'Claude'].find((s) => n.startsWith(`${s} `));
  const s = own ? n.slice(own.length + 1) : n;
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/**
 * One AI: a ring for its longest window (the month where there is one, else the week), its mark inside and the share
 * under it. One that publishes no limit shows the tokens Kip counted over 30 days instead. Pointing at it opens a card
 * with every window. It turns red when any window is used up, whichever the ring shows.
 */
export function Ring({ id, rows, reading, onRead }: { id: string; rows: LimitInfo[]; reading: boolean; onRead?: () => void }) {
  const at = useRef<HTMLButtonElement>(null);
  const [box, setBox] = useState<{ left: number; bottom?: number; top?: number } | null>(null);
  const asks = rows.find((l) => /:refused$/.test(l.type ?? ''));
  const own = rows.filter((l) => !l.used && l !== asks);
  const counted = rows.find((l) => l.used)?.used;
  // Beside a limit of its own, nothing counted is nothing to say.
  const used = counted && (counted.month > 0 || !own.length || id === 'free') ? counted : undefined;
  const top = main(own);
  const pct = top ? pctOf(top) : null;
  const reached = own.some((l) => l.status === 'rejected');
  const warn = own.some((l) => l.status === 'allowed_warning' || (pctOf(l) ?? 0) >= 80);
  const oldest = own.length ? Math.min(...own.map((l) => l.at)) : Date.now();
  const stale = Date.now() - oldest >= 15 * 60_000;
  const R = 15;
  const C = 2 * Math.PI * R;
  const fill = reached ? 100 : Math.min(pct ?? 0, 100);
  const name = nameOf(id, rows);
  const lines = longestFirst(own).map((l) => ({ key: l.type ?? '', label: labelOf(id, l, name), pct: pctOf(l), said: l.value ?? (l.status === 'rejected' ? 'Used up' : pctOf(l) != null ? `${pctOf(l)}%` : 'Nearly used up'), out: l.status === 'rejected', warn: l.status === 'allowed_warning' || (pctOf(l) ?? 0) >= 80, resets: whenOf(l.resetsAt) }));
  const said = [name, ...lines.map((l) => `${l.label}: ${l.said}`), ...(used ? [`${used.today != null ? 'In' : 'Through Kip in'} 30 days: ${short(used.month)} tokens`] : [])].join('. ');
  const open = (): void => {
    const r = at.current?.getBoundingClientRect();
    // Over the ring, as in the sidebar's foot; under it when the ring sits near the top (a widget on the home screen) and there is more room there.
    if (r) setBox({ left: Math.max(12, Math.min(r.left, window.innerWidth - 276)), ...(r.top < 340 && window.innerHeight - r.bottom > r.top ? { top: r.bottom + 8 } : { bottom: window.innerHeight - r.top + 8 }) });
  };
  const under = id === 'free' && used ? short(used.month) : reached ? 'max' : pct != null ? `${pct}%` : (top?.value ?? (used ? short(used.month) : 'near'));
  return (
    <>
      <button
        ref={at}
        type="button"
        aria-label={said}
        onClick={onRead}
        onMouseEnter={open}
        onMouseLeave={() => setBox(null)}
        onFocus={open}
        onBlur={() => setBox(null)}
        data-limit={id}
        className={cls('flex w-12 flex-col items-center gap-0.5 rounded-lg py-1 transition-opacity hover:bg-white/[0.04]', reading && own.length > 0 && 'opacity-60')}
      >
        <span className="relative flex h-9 w-9 items-center justify-center text-white/80">
          <svg className="absolute inset-0 -rotate-90" viewBox="0 0 36 36" aria-hidden>
            <circle cx="18" cy="18" r={R} fill="none" stroke="currentColor" strokeWidth="2.5" className="text-white/10" />
            <circle cx="18" cy="18" r={R} fill="none" strokeWidth="2.5" strokeLinecap="round" stroke={reached ? '#fb7185' : warn ? '#fbbf24' : 'url(#krypt-ring)'} strokeDasharray={`${(fill / 100) * C} ${C}`} opacity={fill ? 1 : 0} />
          </svg>
          <ServiceLogo id={id} name={name} size={14} />
        </span>
        <span className={cls('max-w-full truncate font-mono text-[10px]', reached ? 'text-rose-300' : 'text-white/55')}>{under}</span>
        {(reading || stale) && own.length > 0 && <span className="text-[9px] leading-none text-white/30" data-limit-age>{reading ? 'reading' : agoOf(oldest).replace(' ago', '')}</span>}
      </button>
      {box &&
        createPortal(
          <div role="tooltip" data-limit-card={id} style={box} className="pointer-events-none fixed z-[90] w-[264px] rounded-xl border border-white/10 bg-[#121018] p-3.5 text-left shadow-2xl">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ServiceLogo id={id} name={name} size={14} /> {name}
            </div>
            {lines.map((l) => (
              <div key={l.key} className="mt-2.5">
                <div className="flex justify-between gap-3 text-xs">
                  <span className="text-white/70">{l.label}</span>
                  <span className={cls('font-mono', l.out ? 'text-rose-300' : l.warn ? 'text-amber-300' : 'text-white/90')}>{l.said}</span>
                </div>
                {l.pct != null && (
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
                    <div className={cls('h-full rounded-full', l.out ? 'bg-rose-400' : l.warn ? 'bg-amber-400' : 'bg-krypt-gradient')} style={{ width: `${Math.min(100, Math.max(l.pct ? 2 : 0, l.pct))}%` }} />
                  </div>
                )}
                {l.resets && <div className="mt-1 text-[11px] text-white/40">Resets {l.resets}</div>}
              </div>
            ))}
            {used && (
              <div className={cls('mt-3 text-xs', lines.length > 0 && 'border-t border-white/[0.08] pt-2.5')}>
                <div className="mb-1 text-white/45">{used.today != null ? `Tokens, by ${name}'s own count` : 'Tokens through Kip'}</div>
                {([['Last 30 days', used.month], ['Last 7 days', used.week], used.today != null ? (['Today', used.today] as const) : (['Last 5 hours', used.hours] as const)] as const).map(([k, n]) => (
                  <div key={k} className="flex justify-between py-0.5">
                    <span className="text-white/70">{k}</span>
                    <span className="font-mono text-white/90">{short(n)}</span>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-2.5 text-[11px] leading-snug text-white/35">{asks ? asks.why : used?.today != null && !own.length ? `${name} has no plan limit to show here. Press to count again.` : id === 'free' ? 'Free services do not say how much is left. One that rests comes back by itself, and Kip uses the next one until then.' : own.length ? `Read ${agoOf(oldest)}. Press to read it now.` : `Kip can't read a limit for ${name}, so this is what Kip counted.`}</div>
          </div>,
          document.body,
        )}
    </>
  );
}
