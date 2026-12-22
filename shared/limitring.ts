// Which of a service's readings its ring in the sidebar shows, and the words for the rest (Sidebar.tsx).
import type { LimitInfo } from './types';

/** How long a reading's window is: a month before a week before some days before some hours. 0: not a window of use (a balance, a tool count). */
export function reach(l: LimitInfo): number {
  if (l.utilization == null) return 0;
  const t = `${l.type ?? ''} ${l.name ?? ''}`.toLowerCase();
  // One model's own share of the week, or a count of tool calls: not the account's use.
  if (/seven_day_|tools/.test(t)) return 0.5;
  const days = /\b(\d+)-day/.exec(t);
  if (/month/.test(t)) return 30;
  if (/week|seven_day/.test(t)) return 7;
  if (days) return Number(days[1]);
  if (/hour|minute/.test(t)) return 0.9;
  return 0.8;
}
/** The reading on the ring: the longest window there is. The rest are in its card. */
export const main = (rows: LimitInfo[]): LimitInfo | undefined => [...rows].sort((a, b) => reach(b) - reach(a))[0];
export const longestFirst = (rows: LimitInfo[]): LimitInfo[] => [...rows].sort((a, b) => reach(b) - reach(a));
/** 1234567 as "1.2M", short enough to stand under a ring. */
export const short = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e8 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(Math.round(n)));
