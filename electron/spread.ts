import type { LimitInfo, MoveChoice, Settings } from '../shared/types';
import { onePerService } from '../shared/accounts';
import { headLine, headOf } from '../shared/headroom';
import { pickShare } from '../shared/spread';
import * as breaker from './breaker';
import * as kip from './kip';
import * as runner from './runner';
import * as store from './store';

// Share new work (Settings, Auto model): a new thread starts on whichever of the AIs the person ticked has room.
// Asked once, when a thread begins and nobody named an AI for it. A conversation is never moved by this, one service is
// in the list once (no second account), and nothing that is not ticked is ever used. Off until somebody turns it on:
// it sends the task and the project's files to another company.

let rows: () => LimitInfo[] = () => [];
export function init(d: { rows(): LimitInfo[] }): void {
  rows = d.rows;
}

/** Picks of the last minute, by AI: a job starts its tasks faster than their threads begin to work. */
const given = new Map<string, number[]>();
const RECENT = 60_000;

/** What can be ticked: every AI that is on and can start here, A to Z. */
export const choices = (): Array<{ id: string; name: string; kind: MoveChoice['kind'] }> =>
  store
    .providers()
    .filter((p) => runner.canStart(p) && typeof kip.pickAgent(p.id) !== 'string')
    .map((p) => ({ id: p.id, name: p.name, kind: runner.kindOf(p) }))
    .sort((a, b) => a.name.localeCompare(b.name));

/** The ones in play: none while it is off, or with fewer than two left to share between. */
function ticked(s: Settings): ReturnType<typeof choices> {
  if (!s.share?.on) return [];
  // One account of a service at most: two of them would share its limits out between them.
  const l = onePerService(choices().filter((c) => s.share!.ais.includes(c.id)), store.providers(), s.defaultProvider);
  return l.length > 1 ? l : [];
}

export interface Shared {
  provider: string;
  model: string;
  named?: boolean;
  /** For the thread: where it started and why. */
  why: string;
}

/** Where a new thread starts. Null: sharing is off or every AI in it is out, so it starts where it always did. `from`: only when that AI is one of them. */
export function pick(from?: string): Shared | null {
  const l = ticked(store.settings());
  if (!l.length || (from && !l.some((c) => c.id === from))) return null;
  const now = Date.now();
  const all = rows();
  const threads = store.threads();
  const got = pickShare(
    l.map((c) => {
      const mine = threads.filter((t) => (t.provider ?? 'claude') === c.id);
      const recent = (given.get(c.id) ?? []).filter((t) => now - t < RECENT);
      const who = kip.pickAgent(c.id);
      return {
        id: c.id,
        head: headOf(c.id, all, now),
        // Also one whose other account is out: only the person moves work over to it, unless they made it the default.
        out: typeof who === 'string' || !!breaker.outOf(c.id, who.model) || (c.id !== store.settings().defaultProvider && !!breaker.accountHeld(c.id)),
        paid: c.kind === 'paid',
        busy: Math.max(mine.filter((t) => runner.isRunning(t.id)).length, recent.length),
        last: Math.max(0, ...mine.map((t) => t.createdAt), ...recent),
      };
    }),
  );
  const who = got && kip.pickAgent(got.id);
  if (!got || !who || typeof who === 'string') return null;
  given.set(got.id, [...(given.get(got.id) ?? []).filter((t) => now - t < RECENT), now]);
  const name = l.find((c) => c.id === got.id)!.name;
  const line = headLine(got.id, all, now);
  return { ...who, why: `Started on ${name}${line ? ` (${line})` : ''}. New work is shared between ${list(l.map((c) => c.name))}.` };
}

const list = (n: string[]): string => `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
