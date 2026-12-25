// When a wait ends, in the same words wherever they are read: the window, the Board, the kip command.

const midnight = (t: number): number => new Date(t).setHours(0, 0, 0, 0);
/** Whole days between two dates, whatever the clocks did in between. */
const daysTo = (at: number, now: number): number => Math.round((midnight(at) - midnight(now)) / 86_400_000);

/** "5:00 PM", "tomorrow at 5:00 PM", "Friday at 5:00 PM". From a week on the date: the weekday would read as this week's. */
export function dayTime(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const days = daysTo(at, now);
  if (days <= 0) return time;
  return `${days === 1 ? 'tomorrow' : d.toLocaleDateString('en-US', days < 7 ? { weekday: 'long' } : { month: 'short', day: 'numeric' })} at ${time}`;
}
/** The same after a verb: "carries on at 5:00 PM", "carries on Friday at 5:00 PM". */
export const whenText = (at: number, now = Date.now()): string => `${daysTo(at, now) <= 0 ? 'at ' : ''}${dayTime(at, now)}`;

/** Why nothing carries on after a wait, for whoever waits on the thread (a lead, Kip, a goal, a reping). `reason`: the runner's own, in whole sentences. */
export function overWords(how: 'capped' | 'stopped' | 'noWayBack' | 'moved', reason?: string): string {
  const more = reason?.trim();
  if (how === 'moved') return more || 'the person picked another model for it, and it goes on once they press Carry on in its thread';
  if (how === 'capped') return 'its limit has reset, but the spending ceiling is reached';
  if (how === 'noWayBack') return `its limit has reset, but it did not carry on.${more ? ` ${more}` : ''}`;
  return `its wait for the limit to reset was stopped${more ? `: ${more}` : ''}`;
}

/** The free router's own reason when its models are not resting: it reached nobody, or got no answer (free.whyNone). Null: they rest. */
export const freeWhy = (why: string): string | null => (/^no free service/i.test(why) ? `${why[0].toUpperCase()}${why.slice(1)}` : null);
