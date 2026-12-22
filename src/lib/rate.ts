// Live output speed while a reply streams: characters of streamed text over the last two seconds, at four characters
// a token, so it is an estimate (the exact figure per call arrives as a 'speed' event when the call ends).

const WINDOW_MS = 2000;
const samples = new Map<string, Array<[number, number]>>();

export function feed(tid: string, chars: number): void {
  const now = performance.now();
  const kept = (samples.get(tid) ?? []).filter(([t]) => now - t <= WINDOW_MS);
  kept.push([now, chars]);
  samples.set(tid, kept);
}

/** Tokens a second over the last two seconds, or null when nothing streamed in the last second. */
export function live(tid: string): number | null {
  const list = samples.get(tid);
  const now = performance.now();
  if (!list?.length || now - list[list.length - 1][0] > 1000) return null;
  const recent = list.filter(([t]) => now - t <= WINDOW_MS);
  // From the first piece to the last: the first piece's characters arrived before the span began.
  const span = recent[recent.length - 1][0] - recent[0][0];
  if (recent.length < 4 || span < 500) return null;
  const chars = recent.slice(1).reduce((n, [, c]) => n + c, 0);
  return Math.round(chars / 4 / (span / 1000));
}
