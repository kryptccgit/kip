import type { ThreadMeta } from '@shared/types';

// Snoozing a thread: out of the sidebar's list until a time. The time is kept
// in the thread's meta (snoozeUntil); a snooze that has passed simply stops
// counting, and main clears it early when the thread needs the person.

export interface SnoozeChoice {
  id: '1h' | '3h' | 'tomorrow' | 'monday';
  label: string;
  until: number;
}

/** 9:00 local time, some days after the given moment's day. */
function nineOclock(now: Date, daysAhead: number): number {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead, 9, 0, 0, 0);
  return d.getTime();
}

/** The four snoozes on offer, from a moment. Next Monday is never today: on a Monday it is a week away. */
export function snoozeChoices(now = new Date()): SnoozeChoice[] {
  const toMonday = (8 - now.getDay()) % 7 || 7;
  return [
    { id: '1h', label: '1 hour', until: now.getTime() + 3600_000 },
    { id: '3h', label: '3 hours', until: now.getTime() + 3 * 3600_000 },
    { id: 'tomorrow', label: 'Until tomorrow, 9:00', until: nineOclock(now, 1) },
    { id: 'monday', label: 'Until Monday, 9:00', until: nineOclock(now, toMonday) },
  ];
}

export const isSnoozed = (t: Pick<ThreadMeta, 'snoozeUntil'>, now = Date.now()): boolean => !!t.snoozeUntil && t.snoozeUntil > now;

/** "today 15:40", "tomorrow 9:00", "Mon 9:00", "Dec 21 9:00": when a snoozed thread comes back. */
export function wakesAt(until: number, now = new Date()): string {
  const d = new Date(until);
  const time = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
  const day = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(d) - day(now)) / 86_400_000);
  if (days <= 0) return `today ${time}`;
  if (days === 1) return `tomorrow ${time}`;
  if (days < 7) return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${time}`;
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${time}`;
}
