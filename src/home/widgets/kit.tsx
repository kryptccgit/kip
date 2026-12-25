import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { ArrowDown, ArrowUp, Plus, X, type LucideIcon } from 'lucide-react';
import type { Widget, WidgetOpt } from '@shared/profile';
import { GlassSegmented } from '../../components/glass/GlassSegmented';
import { Toggle } from '../../components/ui';
import { cls, smallUsd } from '../../lib/format';
import { cash } from '../../lib/screen';
import { useApp } from '../../state/store';
import { flushHomes } from '../useEdit';
import { clamp, Kept } from './pure';

// What every widget is made of: sizes, clocks, typing that survives a round trip to main, and the fields of the options.

export type SetOpts = (opts: Partial<Record<string, WidgetOpt>>) => void;
export interface BodyProps {
  w: Widget;
  set: SetOpts;
}

/** Which copy of a widget this is (profile/home/widget): two profiles may use the same ids. */
export const Scope = createContext('');
export const useScope = (): string => useContext(Scope);
export const profileNow = (): string => useApp.getState().settings.profileId ?? 'main';

export const FOCUS = 'outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-krypt-purple/70';
export const ROW = cls('group flex w-full items-center rounded-lg text-left transition hover:bg-white/[0.06]', FOCUS);
export const CHIP = cls('glass-chip flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl font-semibold text-white/85 hover:text-white', FOCUS);
const SMALL = cls('rounded-md p-1 text-white/45 transition hover:bg-white/10 hover:text-white disabled:pointer-events-none disabled:opacity-25', FOCUS);

/** An element's size, for what CSS can't decide: how many bars, which parts to leave out. */
export function useSize<T extends HTMLElement>(): [RefObject<T>, { w: number; h: number }] {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = (): void => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, size];
}

/** One timer for everything that shows the time, on the second or the minute, and none while the window is hidden. */
function ticker(unit: number): { on: (f: () => void) => () => void; at: () => number } {
  const subs = new Set<() => void>();
  let now = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const beat = (): void => {
    clearTimeout(timer);
    now = Date.now();
    if (!document.hidden) timer = setTimeout(beat, unit - (now % unit) + 5);
    subs.forEach((f) => f());
  };
  return {
    on: (f) => {
      subs.add(f);
      if (subs.size === 1) {
        document.addEventListener('visibilitychange', beat);
        beat();
      }
      return () => {
        subs.delete(f);
        if (subs.size) return;
        clearTimeout(timer);
        document.removeEventListener('visibilitychange', beat);
      };
    },
    at: () => now,
  };
}
const TICK = { second: ticker(1000), minute: ticker(60_000) };
export const useNow = (unit: 'second' | 'minute'): number => useSyncExternalStore(TICK[unit].on, TICK[unit].at);

/** Less motion was asked for (lib/look.ts puts the class on the page). */
const watchStill = (f: () => void): (() => void) => {
  const o = new MutationObserver(f);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  return () => o.disconnect();
};
export const useStill = (): boolean => useSyncExternalStore(watchStill, () => document.documentElement.classList.contains('look-still'));

/**
 * A value edited here and saved a moment after (`wait` ms, at once with `now`), when its field loses focus (`flush`)
 * and when the widget goes. Each of these goes to main at once: a profile put in use, or the window closing, right after
 * would throw away what still waits (useEdit.ts). See Kept in pure.ts for what comes back.
 */
export function useKept<T>(value: T, save: (v: T) => void, wait: number): { value: T; change: (v: T, now?: boolean) => void; flush: () => void } {
  const box = useRef<Kept<T>>();
  const k = (box.current ??= new Kept(value));
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const live = useRef({ save, profile: '', since: 0, timer: undefined as ReturnType<typeof setTimeout> | undefined });
  live.current.save = save;
  const flush = useCallback((): void => {
    const l = live.current;
    clearTimeout(l.timer);
    l.since = 0;
    // Another profile is in use by now: its widget of the same id must not get these words.
    if (l.profile && l.profile !== profileNow()) return;
    const out = k.take(Date.now());
    if (!out) return;
    l.save(out.value);
    flushHomes();
  }, [k]);
  const change = useCallback(
    (v: T, now?: boolean): void => {
      const l = live.current;
      k.change(v);
      l.profile = profileNow();
      l.since ||= Date.now();
      draw();
      clearTimeout(l.timer);
      // Somebody who never stops typing is saved now and then too.
      if (now || Date.now() - l.since > 4000) flush();
      else l.timer = setTimeout(flush, wait);
    },
    [k, flush, wait],
  );
  const came = JSON.stringify(value);
  useEffect(() => {
    if (k.back(JSON.parse(came) as T, Date.now())) draw();
  }, [came, k]);
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);
  return { value: k.value, change, flush };
}

/** Runs one thing at a time: a second press while the first still works does nothing. */
export function useOnce(): [boolean, (run: () => Promise<unknown>) => void] {
  const [busy, setBusy] = useState(false);
  const on = useRef(false);
  const go = useCallback((run: () => Promise<unknown>): void => {
    if (on.current) return;
    on.current = true;
    setBusy(true);
    void run()
      .catch((e: unknown) => useApp.getState().toast('error', e instanceof Error ? e.message : String(e)))
      .finally(() => {
        on.current = false;
        setBusy(false);
      });
  }, []);
  return [busy, go];
}

export const tokens = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));
export const money = (n: number): string => cash(n >= 1000 ? `$${Math.round(n).toLocaleString()}` : n >= 1 ? `$${n.toFixed(2)}` : smallUsd(n));

/** The quiet line over a widget's content. The person's own heading, when there is one, takes its place in the frame, and a very low box has no room for either. */
export function Label({ w, children, right }: { w: Widget; children: ReactNode; right?: ReactNode }) {
  if (w.title && !right) return null;
  return (
    <div className="flex h-6 shrink-0 items-center gap-2 px-1.5 [@container_(max-height:76px)]:hidden">
      <span className="min-w-0 flex-1 truncate text-[10px] font-semibold uppercase tracking-[0.16em] text-white/40">{!w.title && children}</span>
      {right}
    </div>
  );
}

/** Nothing to show: what would be here, and the way to get it. In a small box the picture and the second line go. */
export function Blank({ icon: Icon, children, note, action }: { icon?: LucideIcon; children: ReactNode; note?: ReactNode; action?: { label: string; run: () => void; off?: boolean } }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-1 overflow-y-auto px-2 text-center">
      {Icon && <Icon className="mb-1 h-5 w-5 shrink-0 text-white/25 [@container_(max-height:130px)]:hidden" />}
      <div className={cls('text-[13px] font-semibold text-white/75', action && '[@container_(max-height:56px)]:hidden')}>{children}</div>
      {note && <div className="max-w-[34ch] text-[11px] leading-snug text-white/45 [@container_(max-height:100px)]:hidden">{note}</div>}
      {action && (
        <button onClick={action.run} disabled={action.off} className={cls(CHIP, 'mt-1.5 h-8 px-3 text-xs disabled:opacity-50 [@container_(max-height:56px)]:mt-0 [@container_(max-height:56px)]:h-7')}>
          {action.label}
        </button>
      )}
    </div>
  );
}

// ── The options' fields ──

export const str = (v: WidgetOpt | undefined): string => (typeof v === 'string' ? v : '');
export const num = (v: WidgetOpt | undefined, unless: number, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : unless);
/** One of the choices, or the first. */
export const oneOf = <T extends string>(v: WidgetOpt | undefined, of: readonly T[]): T => of.find((x) => x === v) ?? of[0];
/** Memoised by content: the settings bring a new array each time they are saved. */
export function useList(v: WidgetOpt | undefined): string[] {
  const key = Array.isArray(v) ? JSON.stringify(v) : '[]';
  return useMemo(() => JSON.parse(key) as string[], [key]);
}
export const HEX = /^#[0-9a-f]{6}$/i;

export function Field({ label, note, children }: { label: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold text-white/80">{label}</div>
      {children}
      {note && <div className="mt-1.5 text-[11px] leading-snug text-white/45">{note}</div>}
    </div>
  );
}
export function Choice<T extends string>({ label, note, value, of, onPick }: { label: string; note?: ReactNode; value: T; of: Array<[T, string]>; onPick: (v: T) => void }) {
  return (
    <Field label={label} note={note}>
      <GlassSegmented<T> size="xs" wrap value={value} onChange={onPick} options={of.map(([v, l]) => ({ value: v, label: l }))} />
    </Field>
  );
}
export function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return <Toggle frost label={label} on={on} onChange={onChange} />;
}
export function TextBox({ label, note, value, placeholder, rows, max, onSave }: { label: string; note?: ReactNode; value: string; placeholder?: string; rows?: number; max: number; onSave: (v: string) => void }) {
  const t = useKept(value, onSave, 400);
  const p = { value: t.value, placeholder, maxLength: max, 'aria-label': label, onBlur: t.flush, className: 'input' };
  return (
    <Field label={label} note={note}>
      {rows ? <textarea {...p} rows={rows} onChange={(e) => t.change(e.target.value)} className="input resize-y" /> : <input {...p} onChange={(e) => t.change(e.target.value)} />}
    </Field>
  );
}
/** A whole number. What is half typed waits; leaving the box puts it in range. */
export function NumBox({ label, note, value, lo, hi, unit, onSave }: { label: string; note?: ReactNode; value: number; lo: number; hi: number; unit?: string; onSave: (v: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  const done = (): void => {
    const n = Number(typed);
    if (typed !== null && typed.trim() && Number.isFinite(n) && clamp(Math.round(n), lo, hi) !== value) onSave(clamp(Math.round(n), lo, hi));
    setTyped(null);
  };
  return (
    <Field label={label} note={note}>
      <span className="flex items-center gap-2">
        <input
          type="number"
          inputMode="numeric"
          aria-label={label}
          min={lo}
          max={hi}
          value={typed ?? value}
          onChange={(e) => {
            setTyped(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value && Number.isInteger(n) && n >= lo && n <= hi) onSave(n);
          }}
          onBlur={done}
          className="input !w-24 tabular-nums"
        />
        {unit && <span className="text-xs text-white/50">{unit}</span>}
      </span>
    </Field>
  );
}

const SWATCHES = ['#F87171', '#FB923C', '#FACC15', '#4ADE80', '#22D3EE', '#60A5FA', '#A78BFA', '#F472B6'];
/** A colour, or none ('' : the app's own). */
export function Color({ label, value, none, onPick }: { label: string; value: string; none: string; onPick: (v: string) => void }) {
  const own = HEX.test(value) && !SWATCHES.includes(value.toUpperCase());
  const dot = (on: boolean): string => cls('relative h-6 w-6 shrink-0 rounded-full border transition hover:scale-110', FOCUS, on ? 'border-white ring-2 ring-white/40' : 'border-white/20');
  // The system's picker sends every colour the pointer passes.
  const t = useKept(own ? value : '#FFFFFF', onPick, 250);
  return (
    <Field label={label}>
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => onPick('')} aria-pressed={!value} title={none} aria-label={none} className={cls(dot(!value), 'bg-[linear-gradient(135deg,transparent_46%,rgba(255,255,255,0.6)_46%,rgba(255,255,255,0.6)_54%,transparent_54%)]')} />
        {SWATCHES.map((c) => (
          <button key={c} onClick={() => onPick(c)} aria-pressed={value.toUpperCase() === c} aria-label={c} title={c} style={{ background: c }} className={dot(value.toUpperCase() === c)} />
        ))}
        <label title="Your own colour" className={cls(dot(own), 'cursor-pointer overflow-hidden focus-within:ring-2 focus-within:ring-krypt-purple/70')} style={{ background: own ? t.value : 'conic-gradient(#f87171, #facc15, #4ade80, #22d3ee, #a78bfa, #f472b6, #f87171)' }}>
          <input type="color" aria-label="Your own colour" value={t.value} onChange={(e) => t.change(e.target.value.toUpperCase())} onBlur={t.flush} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </label>
      </div>
    </Field>
  );
}

/** Which of a list are shown and in what order: the picked ones on top, the rest under them. */
export function PickList({ label, all, picked, onPick }: { label: string; all: Array<{ id: string; name: string; icon: LucideIcon }>; picked: string[]; onPick: (ids: string[]) => void }) {
  const on = picked.map((id) => all.find((a) => a.id === id)).filter((a) => !!a);
  const ids = on.map((a) => a.id);
  const swap = (i: number, by: number): void => {
    const next = [...ids];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    onPick(next);
  };
  return (
    <Field label={label}>
      <div className="space-y-0.5">
        {on.map((a, i) => (
          <div key={a.id} className="flex items-center gap-2 rounded-lg bg-white/[0.05] px-2 py-1 text-xs text-white/90">
            <a.icon className="h-3.5 w-3.5 shrink-0 text-white/60" />
            <span className="min-w-0 flex-1 truncate">{a.name}</span>
            <button disabled={!i} onClick={() => swap(i, -1)} aria-label={`Move ${a.name} up`} title="Up" className={SMALL}><ArrowUp className="h-3.5 w-3.5" /></button>
            <button disabled={i === on.length - 1} onClick={() => swap(i, 1)} aria-label={`Move ${a.name} down`} title="Down" className={SMALL}><ArrowDown className="h-3.5 w-3.5" /></button>
            <button onClick={() => onPick(ids.filter((x) => x !== a.id))} aria-label={`Take ${a.name} away`} title="Take away" className={SMALL}><X className="h-3.5 w-3.5" /></button>
          </div>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {all.filter((a) => !ids.includes(a.id)).map((a) => (
          <button key={a.id} onClick={() => onPick([...ids, a.id])} className={cls(CHIP, '!gap-1.5 px-2 py-1 text-[11px]')}>
            <Plus className="h-3 w-3 text-white/45" /> {a.name}
          </button>
        ))}
      </div>
    </Field>
  );
}
