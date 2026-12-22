import { app } from 'electron';
import path from 'node:path';
import { typedDays } from '../shared/prompts';
import * as safefile from './safefile';
import * as store from './store';

// How many messages the person sent, by day: a number a day and nothing of what they said. Counted where a person sends
// (the window, the island, the phone, the bots), never where the app, an automation, Kip or a script does. A turn is not
// a prompt: work that starts by itself has turns too.

const file = (): string => path.join(app.getPath('userData'), 'data', 'prompts.json');
let days: Record<string, number> | null = null;

export const dayKey = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** By day. The first time, it is made from the threads that are still here. */
export function byDay(): Record<string, number> {
  if (days) return days;
  const kept = safefile.readJson<{ days?: Record<string, number> }>(file(), {});
  if (kept.days) return (days = kept.days);
  days = typedDays(store.threads().map((t) => ({ meta: t, items: () => store.items(t.id) })), dayKey);
  save();
  return days;
}

function save(): void {
  try {
    safefile.writeJson(file(), { days });
  } catch {
    /* counted in memory still */
  }
}

/** The person sent one. */
export function sent(): void {
  const d = byDay();
  const k = dayKey(Date.now());
  d[k] = (d[k] ?? 0) + 1;
  save();
}
