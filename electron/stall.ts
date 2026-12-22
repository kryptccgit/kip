// Stalled work: a loop that runs by itself (a thread goal, a reping run) and has stopped moving. A try is stalled when
// no file in the folder changed and the check failed the same way as the try before (or, with no check, the agent
// said the same thing is left). Two stalled tries in a row pause the loop: more of them would cost money and change
// nothing. Only for folders git can snapshot: without one the app can't tell whether anything changed.
import crypto from 'node:crypto';

/** Stalled tries in a row that pause the loop. */
export const STALL_LIMIT = 2;

/**
 * A short fingerprint of a check's output (or of what an agent said is left), with what changes on every run taken
 * out: colours, clock times, timestamps and durations. Counts stay: "3 failed" and "2 failed" differ.
 */
export function fingerprint(text: string): string {
  const t = String(text ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/\b\d{4}-\d{2}-\d{2}[T ][\d:.]+(?:Z|[+-]\d{2}:?\d{2})?/g, 'T')
    .replace(/\b\d{1,2}:\d{2}:\d{2}(?:\.\d+)?\b/g, 'T')
    .replace(/\b\d+(?:\.\d+)?\s?(?:ms|s|sec|secs|seconds|m|min)\b/gi, 'D')
    .replace(/\s+/g, ' ')
    .trim();
  return crypto.createHash('sha256').update(t).digest('hex').slice(0, 16);
}

export interface StallState {
  /** The folder's git tree after the last try. */
  tree?: string;
  /** fingerprint() of the last try's failure. */
  out?: string;
  /** Stalled tries in a row. */
  stalls?: number;
}

/**
 * The state after a failed try. tree: the folder now (null when git can't say); out: the failure's text. A try counts
 * as stalled only when both the tree and the failure match the try before.
 */
export function next(prev: StallState | undefined, tree: string | null, out: string): StallState & { stalled: boolean } {
  const fp = fingerprint(out);
  const stalled = !!tree && !!prev?.tree && prev.tree === tree && prev.out === fp;
  return { tree: tree ?? undefined, out: fp, stalls: stalled ? (prev?.stalls ?? 0) + 1 : 0, stalled };
}
