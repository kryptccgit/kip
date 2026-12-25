// How much of its allowance an AI has left, read off the limit rows (electron/main.ts, electron/agentlimits.ts).
import type { LimitInfo } from './types';

export interface Head {
  /** The highest share used of any of its windows, 0 to 1. Null: not known. */
  use: number | null;
  /** One of its windows refused. */
  out: boolean;
  /** When the window behind `use` resets. While out: when the last of the full ones does. */
  resetsAt?: number;
  /** When this was read. */
  at?: number;
  /** For a service that gives a balance and no share: "$4.12 left". */
  value?: string;
}

/** The Claude plan's own windows. A turn's event can leave the type out. Extra usage (`overage`) is a budget of its own, and a week for one model binds only that model (modelFull). */
const PLAN = new Set([undefined, 'five_hour', 'seven_day']);
/** What an AI's own reading can hold that is no window of its models: tools, its own token count, a refusal to say. */
const NOT_USE = new Set(['tools', 'own', 'refused']);
/** A turn's rate-limit event gives seconds, the plan's own reading milliseconds. */
const ms = (t: number): number => (t < 1e12 ? t * 1000 : t);
const share = (u: number): number => (u > 1 ? u / 100 : u);
const pct = (u: number): number => Math.round(u * 100);
/** A window that has reset since it was read says nothing about the new one. */
const over = (r: LimitInfo, now: number): boolean => !!r.resetsAt && ms(r.resetsAt) <= now;

/** An AI with no reading of its own answers "not known", which counts as room. The free models are many services: none of them speaks for all. */
export function headOf(pid: string, rows: LimitInfo[], now: number): Head {
  const h: Head = { use: null, out: false };
  if (pid === 'free') return h;
  const own = `agent:${pid}:`;
  const values: string[] = [];
  for (const r of rows) {
    if (over(r, now)) continue;
    const window = r.type?.startsWith(own) ? r.type.slice(own.length) : null;
    if (pid === 'claude' ? !PLAN.has(r.type) : window == null || NOT_USE.has(window)) continue;
    const use = r.utilization == null ? null : share(r.utilization);
    // A balance, or the spending limit on a key: money, with no window that comes back. Auto does not save it up.
    if (window === 'key' || (window != null && use == null)) {
      const said = window === 'key' && use != null ? `${pct(use)}% of the key's limit used` : r.value;
      if (said) values.push(said);
      if (said) h.at ??= r.at;
      continue;
    }
    const resetsAt = r.resetsAt ? ms(r.resetsAt) : undefined;
    const out = r.status === 'rejected';
    const fuller = out === h.out ? (out ? (resetsAt ?? 0) > (h.resetsAt ?? 0) : (use ?? 0) > (h.use ?? -1)) : out;
    if (fuller) {
      h.resetsAt = resetsAt;
      h.at = r.at;
    }
    h.out ||= out;
    if (use != null) h.use = Math.max(h.use ?? 0, use);
  }
  if (values.length) h.value = values.join(', ');
  return h;
}

/** Whether a Claude model's own weekly window is full. The plan as a whole may still have room. */
export function modelFull(model: string, rows: LimitInfo[], now: number): boolean {
  const name = model.toLowerCase();
  return rows.some((r) => {
    const own = /^seven_day_(?:model:)?(.+)$/.exec(r.type ?? '')?.[1];
    if (!own || own.startsWith('overage') || over(r, now)) return false;
    // "opus", or the plan's name for it: "fable", "opus-5.6".
    const words = own.split(/[^a-z0-9]+/).filter(Boolean);
    return !!words.length && words.every((w) => name.includes(w)) && (r.status === 'rejected' || share(r.utilization ?? 0) >= 1);
  });
}

const HOUR = 3600_000;
const when = (t: number, now: number): string =>
  new Date(t).toLocaleString(undefined, { ...(t - now < 6 * 24 * HOUR ? { weekday: 'short' } : { month: 'short', day: 'numeric' }), hour: 'numeric', minute: '2-digit' });

/** One line on how much is left, for a list of AIs. '' when nothing is known. */
export function headLine(pid: string, rows: LimitInfo[], now: number): string {
  const h = headOf(pid, rows, now);
  const used = h.out ? 'limit reached' : h.use != null ? `${pct(h.use)}% of its limit used` : '';
  const said = [used, used && h.resetsAt ? `resets ${when(h.resetsAt, now)}` : '', h.value ?? ''].filter(Boolean);
  // Read after its last turn, which can be days ago.
  const hours = h.at ? Math.floor((now - h.at) / HOUR) : 0;
  if (said.length && hours >= 1) said.push(`as of ${hours < 48 ? `${hours} h` : `${Math.floor(hours / 24)} days`} ago`);
  return said.join(', ');
}
