// What is out, and until when: the rules behind electron/breaker.ts, which holds the marks.

export type OutWhy = 'limit' | 'credit' | 'rate' | 'overloaded';
/** `key`: a provider id (the account) or provider::model (that model's own limit). */
export interface Mark {
  key: string;
  why: OutWhy;
  until: number;
  /** No end was given: `until` is this app's own guess. */
  guess?: true;
  /** A resting free model: not listed and not saved. */
  free?: true;
  /** How the runner put it ("usage limit"), for the person. */
  text?: string;
}

/** How long something counts as out when it did not say. Credit comes back when the person adds some, not by waiting. */
const GUESS_MS: Record<OutWhy, number> = { limit: 30 * 60_000, credit: 6 * 3600_000, rate: 2 * 60_000, overloaded: 2 * 60_000 };
const WORDS: Record<OutWhy, string> = { limit: 'usage limit', credit: 'out of credits', rate: 'rate limited', overloaded: 'overloaded' };

/** The kind of refusal behind the runner's words for it. A mark saved by an older version has only the words. */
export const whyOf = (text: string): OutWhy => (/credit|billing|balance|funds/i.test(text) ? 'credit' : /overloaded/i.test(text) ? 'overloaded' : /\brate\b/i.test(text) ? 'rate' : 'limit');

/** A mark's reason, for the person. */
export const outWords = (m: Pick<Mark, 'why' | 'text'>): string => m.text || WORDS[m.why];

/** One account has one key: `codex::` is `codex`. */
export const markKey = (key: string): string => key.replace(/::$/, '');

/**
 * The mark after a refusal. A known end holds until it passes: a later one takes its place, an earlier one does not
 * (both limits are on), and neither does a refusal that gave no time. `o.guess`: `until` is not the service's word.
 */
export function markFor(had: Mark | undefined, key: string, why: OutWhy, until: number | null, now: number, o: { free?: true; text?: string; guess?: true } = {}): Mark {
  const given = until != null && until > now;
  const known = given && !o.guess;
  const end = given ? until : now + GUESS_MS[why];
  if (had && !had.guess && had.until > now && (had.until >= end || (!known && had.why === why))) {
    const { free, ...kept } = had;
    return free && o.free ? had : kept;
  }
  return { key: markKey(key), why, until: end, ...(known ? {} : { guess: true as const }), ...(o.free ? { free: true as const } : {}), ...(o.text ? { text: o.text } : {}) };
}

/**
 * What a refusal marks: the whole account, or the one model that is too busy, that the limit names (the weekly Opus
 * one), or that an agent gives away for free (its allowance is not the person's plan there).
 */
export function scopeOf(pid: string, model: string, why: OutWhy, limitType?: string, freeAgentModel?: boolean): string {
  const one = why === 'rate' || why === 'overloaded' || !!freeAgentModel || (why === 'limit' && !!limitType && /opus|sonnet|haiku|fable/.test(limitType));
  return model && one ? `${pid}::${model}` : pid;
}
