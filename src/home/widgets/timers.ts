import { useSyncExternalStore } from 'react';
import { useApp } from '../../state/store';
import { hold } from '../../lib/hold';
import { advance, FRESH, pauseTurn, skipTurn, startTurn, type Lengths, type Turn } from './pure';

// The focus timers, by widget (Scope in kit.tsx). They live here and not in the widget, so one goes on while another
// page or thread is open. Not kept over a restart.

interface One {
  turn: Turn;
  len: Lengths;
  /** When a phase last ended by itself: the widget pulses for a moment after. */
  rang: number;
}
const START: One = { turn: FRESH, len: { work: 25, rest: 5 }, rang: 0 };
const all = new Map<string, One>();
hold(() => [...all.values()].some((one) => one.turn !== FRESH));
const wake = new Map<string, ReturnType<typeof setTimeout>>();
const subs = new Set<() => void>();

/** The widget was taken away since, from its home or with its profile: nobody is waiting for it. */
function gone(key: string): boolean {
  const [profile, home, id] = key.split('/');
  const s = useApp.getState().settings;
  const homes = (s.profileId ?? 'main') === profile ? s.homes : s.profiles?.find((p) => p.id === profile)?.homes;
  return !homes?.list?.find((h) => h.id === home)?.widgets?.some((w) => w.id === id && w.type === 'timer');
}
function put(key: string, one: One): void {
  all.set(key, one);
  clearTimeout(wake.get(key));
  if (one.turn.ends !== null) wake.set(key, setTimeout(() => ring(key), Math.max(0, one.turn.ends - Date.now())));
  subs.forEach((f) => f());
}
function ring(key: string): void {
  const one = all.get(key);
  if (!one) return;
  if (gone(key)) return void all.delete(key);
  const { turn, ended } = advance(one.turn, one.len, Date.now());
  put(key, { ...one, turn, rang: ended ? Date.now() : one.rang });
  if (ended) useApp.getState().toast('ok', ended === 'rest' ? 'The break is over.' : one.len.rest ? `Focus time is up. Take ${one.len.rest} ${one.len.rest === 1 ? 'minute' : 'minutes'} off.` : 'Focus time is up.');
}

export const useTimer = (key: string): One => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => all.get(key) ?? START);
/** New lengths hold from the next phase on; one that is running keeps the end it was given. */
export const timer = (key: string, len: Lengths, what: 'start' | 'pause' | 'reset' | 'skip'): void => {
  const one = all.get(key) ?? START;
  const now = Date.now();
  const turn = what === 'start' ? startTurn(one.turn, len, now) : what === 'pause' ? pauseTurn(one.turn, len, now) : what === 'skip' ? skipTurn(one.turn, len, now) : FRESH;
  put(key, { turn, len, rang: 0 });
};
