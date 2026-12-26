import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { savedTokens, type TokenSplit } from '../shared/savedtokens';
import { PRICES, type CacheBreak, type CacheBreaks, type Receipt, type Savings, type Tally, type UsageReport } from '../shared/types';
import * as journal from './journal';
import * as prices from './prices';
import { sum } from '../shared/prompts';
import * as prompts from './prompts';
import * as safefile from './safefile';
import * as store from './store';

// Spend and tokens per turn, one JSON line each, for the usage page. Claude
// Code reports running totals for a session: runner.ts turns them into what
// one turn used before it lands here.

interface Row {
  at: number;
  tid: string;
  project: string;
  provider: string;
  model: string;
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
  /** An Auto turn: the model it is measured against (what the person would have used). */
  routed?: string;
  /** Its cache writes were hour-long ones, which cost twice the input price, not 1.25 times. Rows from before this was kept have none. */
  w1h?: true;
  /** The id of the turn's result line in the transcript, for its receipt. Rows from before this was kept have none. */
  rid?: string;
  /** A call the app made for itself (a title, a commit message): its tokens and cost count, but it is no turn of the thread. Rows from before this was kept have none. */
  aside?: true;
}

const file = (): string => path.join(app.getPath('userData'), 'data', 'usage.jsonl');
let rows: Row[] | null = null;

function load(): Row[] {
  if (rows) return rows;
  rows = [];
  try {
    for (const line of fs.readFileSync(file(), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        rows.push(JSON.parse(line) as Row);
      } catch {
        /* a torn line */
      }
    }
  } catch {
    /* nothing yet */
  }
  rotate();
  return rows;
}

// Rotation. The usage page looks back 90 days at most and the spending ceiling a month, so rows older than KEEP_DAYS
// leave the live file (which is read whole at every report) for usage-archive.jsonl, kept for the person and never read
// back. What they counted toward the lifetime figures is kept in usage-carry.json, priced as it stood when they left.
const KEEP_DAYS = 400;
/** Rotate only once the oldest row is this much older than KEEP_DAYS, so it runs about once a month, not at every start. */
const SLACK_DAYS = 30;
const DAY = 86_400_000;
interface Carry {
  saved: number;
  savedTokens: number;
  tokens: number;
  /** Read from the prompt cache. */
  cached: number;
  turns: number;
  since: number | null;
  /** Rows (and trim rows) before this time are already in the carry, even if a failed rewrite left them in the live file. */
  through: number | null;
}
const carryFile = (): string => path.join(app.getPath('userData'), 'data', 'usage-carry.json');
let carried: Carry | null = null;
function carry(): Carry {
  if (!carried) {
    const c = safefile.readJson<Partial<Carry>>(carryFile(), {});
    carried = { saved: Number(c.saved) || 0, savedTokens: Number(c.savedTokens) || 0, tokens: Number(c.tokens) || 0, cached: Number(c.cached) || 0, turns: Number(c.turns) || 0, since: typeof c.since === 'number' ? c.since : null, through: typeof c.through === 'number' ? c.through : null };
  }
  return carried;
}

/** One turn: its result line's id, which every row of the turn carries (each row has its own time). Rows from before `rid` was kept fall back to their time. */
const turnKey = (r: Row): string => `${r.tid}:${r.rid ?? `at:${r.at}`}`;
/** Counts a row's turn in, unless the row is one of the app's own calls. */
const addTurn = (to: Set<string>, r: Row): void => {
  if (!r.aside) to.add(turnKey(r));
};

/** Write rows as a whole new file, then swap it in, so a crash leaves the old file or the new one, never half of one. */
function rewrite(target: string, list: unknown[]): void {
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, list.map((r) => `${JSON.stringify(r)}\n`).join(''));
  fs.renameSync(tmp, target);
}

function rotate(): void {
  const all = rows;
  if (!all?.length) return;
  const cut = Date.now() - KEEP_DAYS * DAY;
  if (all[0].at >= cut - SLACK_DAYS * DAY) return;
  const old = all.filter((r) => r.at < cut);
  if (!old.length) return;
  const keep = all.filter((r) => r.at >= cut);
  const ref = claudePrice(reference());
  const c = { ...carry() };
  // A rotation whose rewrite failed already carried and archived the rows before `through`: only the rest are new.
  const done = c.through ?? -Infinity;
  const fresh = old.filter((r) => r.at >= done);
  const turns = new Set<string>();
  for (const row of fresh) {
    const { r, cache, routing, models, split } = priced(row, ref);
    c.saved += cache + routing + models;
    c.savedTokens += split.cache + split.routing + split.models;
    c.tokens += r.input + r.output + r.cacheRead + r.cacheWrite;
    c.cached += r.cacheRead;
    addTurn(turns, r);
  }
  c.turns += turns.size;
  c.since = Math.min(c.since ?? old[0].at, old[0].at);
  c.through = Math.max(done, cut);
  const trimAll = loadTrims();
  const oldTrims = trimAll.filter((t) => t.at < cut);
  const freshTrims = oldTrims.filter((t) => t.at >= done);
  // Valued against every row, as the report would have: the turn that carried a cut may be just after the line.
  const cut4 = trimValue(freshTrims, all, ref);
  c.saved += cut4.value;
  c.savedTokens += cut4.tokens;
  try {
    const dir = path.dirname(file());
    // Archive first and carry second: a crash before the rewrite then shows old rows twice in the archive at worst, and
    // the carry is written before the live file loses them, so the lifetime figure never drops. The carry's `through`
    // keeps those rows from being counted again, by the report or by the next start's rotation.
    if (fresh.length) fs.appendFileSync(path.join(dir, 'usage-archive.jsonl'), fresh.map((r) => `${JSON.stringify(r)}\n`).join(''));
    if (freshTrims.length) fs.appendFileSync(path.join(dir, 'trim-archive.jsonl'), freshTrims.map((t) => `${JSON.stringify(t)}\n`).join(''));
    safefile.writeJson(carryFile(), c);
    carried = c;
    rewrite(file(), keep);
    if (oldTrims.length) {
      const keptTrims = trimAll.filter((t) => t.at >= cut);
      rewrite(trimFile(), keptTrims);
      trims = keptTrims;
    }
    rows = keep;
  } catch {
    /* left as it was: rows stay in memory and the file, and the next start tries again */
  }
}

/**
 * What a row cost, priced now when its price came later. Null: it used tokens and nobody knows a price, which is not
 * the same as free. The usage page, its export, receipts, the journal and Kip's digest all go by this.
 */
function costOf(r: Omit<Row, 'at'>): number | null {
  if (r.cost > 0 || !(r.input + r.output + r.cacheRead + r.cacheWrite)) return r.cost;
  const p = prices.of(r.provider, r.model);
  if (p) return prices.cost(p, r);
  // An agent's own free model, by its name or the public price list.
  return store.settings().agentModels?.[r.provider]?.models.some((m) => m.free && m.value === r.model) ? 0 : null;
}

export function record(r: Omit<Row, 'at'>): void {
  if (!r.cost && !r.input && !r.output && !r.cacheRead && !r.cacheWrite) return;
  const row: Row = { at: Date.now(), ...r };
  load().push(row);
  const unpriced = costOf(r) === null;
  journal.used(r.tid, { model: r.model, input: r.input, output: r.output, cacheRead: r.cacheRead, cacheWrite: r.cacheWrite, cost: r.cost, ...(unpriced ? { unpriced } : {}) });
  try {
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.appendFileSync(file(), `${JSON.stringify(row)}\n`);
  } catch {
    /* counted in memory still */
  }
}

/** What a thread has used since a moment, with the model of its last row, for the usage scan. Rows with no cost are priced as the page prices them, or by the public list for an agent. */
export function ofThread(tid: string, since = 0): { input: number; output: number; cacheRead: number; cacheWrite: number; cost: number | null; model: string; /** How many turns were counted: none means the agent said nothing, not that it used nothing. */ rows: number } {
  const t = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 as number | null, model: '', rows: 0 };
  for (const r of load()) {
    if (r.tid !== tid || r.at < since) continue;
    if (!r.aside) t.rows++;
    t.input += r.input;
    t.output += r.output;
    t.cacheRead += r.cacheRead;
    t.cacheWrite += r.cacheWrite;
    if (!r.aside) t.model = r.model || t.model;
    const p = r.cost > 0 ? null : (prices.of(r.provider, r.model) ?? prices.estimate(r.model));
    const c = r.cost > 0 ? r.cost : p ? prices.cost(p, r) : null;
    t.cost = t.cost === null || c === null ? null : t.cost + c;
  }
  return t;
}

// Trim's shortened outputs, one line each, so what it saved outlives a restart.
interface TrimRow {
  at: number;
  tid: string;
  chars: number;
}
const trimFile = (): string => path.join(app.getPath('userData'), 'data', 'trim.jsonl');
let trims: TrimRow[] | null = null;

function loadTrims(): TrimRow[] {
  if (trims) return trims;
  trims = [];
  try {
    for (const line of fs.readFileSync(trimFile(), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try {
        const r = JSON.parse(line) as TrimRow;
        if (typeof r.at === 'number' && typeof r.chars === 'number' && r.chars > 0) trims.push(r);
      } catch {
        /* a torn line */
      }
    }
  } catch {
    /* nothing yet */
  }
  return trims;
}

/** Tokens each provider used in the last 30 days, 7 days and 5 hours, counted as the usage page does (the sidebar's rings). */
export function byProvider(now = Date.now()): Map<string, { month: number; week: number; hours: number }> {
  const out = new Map<string, { month: number; week: number; hours: number }>();
  for (const r of load()) {
    const age = now - r.at;
    if (age > 30 * DAY) continue;
    const n = r.input + r.output + r.cacheRead + r.cacheWrite;
    const t = out.get(r.provider) ?? { month: 0, week: 0, hours: 0 };
    t.month += n;
    if (age <= 7 * DAY) t.week += n;
    if (age <= 5 * 3_600_000) t.hours += n;
    out.set(r.provider, t);
  }
  return out;
}

/**
 * The last `n` UTC days, oldest first: tokens the models used (everything a request carried and wrote, as the usage
 * page counts them). The Krypt Bio report (kryptbio.ts).
 */
export function utcDays(n: number): Array<{ date: string; tokens: number }> {
  const key = (t: number): string => new Date(t).toISOString().slice(0, 10);
  const now = Date.now();
  const from = Date.parse(`${key(now)}T00:00:00Z`) - (n - 1) * DAY;
  const by = new Map<string, { date: string; tokens: number }>();
  for (let i = 0; i < n; i++) by.set(key(from + i * DAY), { date: key(from + i * DAY), tokens: 0 });
  for (const r of load()) {
    const d = r.at >= from ? by.get(key(r.at)) : undefined;
    if (d) d.tokens += r.input + r.output + r.cacheRead + r.cacheWrite;
  }
  return [...by.values()];
}

/** Trim cut this many characters from a tool's output in this thread. */
export function trimmed(tid: string, chars: number): void {
  if (!(chars > 0)) return;
  const row: TrimRow = { at: Date.now(), tid, chars: Math.round(chars) };
  loadTrims().push(row);
  try {
    fs.mkdirSync(path.dirname(trimFile()), { recursive: true });
    fs.appendFileSync(trimFile(), `${JSON.stringify(row)}\n`);
  } catch {
    /* counted in memory still */
  }
}

/** The Claude model other work is measured against: the default model when it is Claude, else Sonnet 5.6. */
function reference(): string {
  const s = store.settings();
  return s.defaultProvider === 'claude' && prices.of('claude', s.defaultModel) ? s.defaultModel : 'claude-sonnet-5-6';
}
/** A Claude model's price: the app's table, else the public list's (a model newer than the table). */
const claudePrice = (model: string): prices.Price => prices.of('claude', model) ?? PRICES['claude-sonnet-5-6'];

/** What a token written to the cache cost on this row. */
const writeAt = (p: prices.Price, r: Pick<Row, 'w1h'>): number => (r.w1h ? Math.max(p.cacheWrite, p.input * 2) : p.cacheWrite);
const at = (p: prices.Price, r: Pick<Row, 'input' | 'output' | 'cacheRead' | 'cacheWrite' | 'w1h'>): number => (r.input * p.input + r.output * p.output + r.cacheRead * p.cacheRead + r.cacheWrite * writeAt(p, r)) / 1e6;

/** A row priced now when it was counted before its price was known, and what it saved, by source. */
function priced(row: Row, ref: prices.Price): { r: Row; cache: number; routing: number; models: number; off: boolean; split: TokenSplit } {
  const price = prices.of(row.provider, row.model);
  const r = !row.cost && price && row.input + row.output + row.cacheRead + row.cacheWrite > 0 ? { ...row, cost: prices.cost(price, row) } : row;
  // Read from the cache instead of sent fresh, less what writing the cache cost over plain input.
  const cache = price ? (r.cacheRead * (price.input - price.cacheRead) - r.cacheWrite * (writeAt(price, r) - price.input)) / 1e6 : 0;
  let routing = 0;
  if (r.routed) {
    const p = prices.of('claude', r.routed);
    // Unknown baseline price, or a turn whose own price is unknown (a paid server with no price typed in): claim no saving on this row.
    routing = p && (price || r.cost > 0) ? at(p, r) - r.cost : 0;
  }
  const kind = store.provider(r.provider)?.kind;
  // Claude Code on another server (free, local, a cheaper service): measured against the reference model, only when its own price is known.
  const off = kind === 'endpoint' || r.provider === 'free';
  const models = off && !r.routed && price ? Math.max(0, at(ref, r) - r.cost) : 0;
  return { r, cache, routing, models, off, split: savedTokens(r, { routing, models }) };
}

/**
 * Cache breaks: a turn that wrote more to the prompt cache than it read, after the same thread had already run on that
 * model, wrote its conversation again instead of reading it. Expired when the gap since the thread's previous turn on
 * that model was longer than the cache lasts (the thread's reported length, else the setting, else five minutes), else
 * the prompt changed (a new tool list, compaction, an edited history). The tokens counted are what it wrote above the
 * thread's usual write on a warm turn (its median), priced at the write price less the read price: an estimate.
 */
function cacheBreaks(all: Row[], from: number, threadTitle: (tid: string) => string): CacheBreaks {
  const { found, ttls, fallback } = findBreaks(all, from, threadTitle);
  const sum = (l: CacheBreak[]) => ({ count: l.length, lost: l.reduce((a, b) => a + b.lost, 0) });
  const models = new Map<string, { model: string; count: number; lost: number }>();
  for (const b of found) {
    const m = models.get(b.model) ?? { model: b.model, count: 0, lost: 0 };
    m.count++;
    m.lost += b.lost;
    models.set(b.model, m);
  }
  return {
    ...sum(found),
    expired: sum(found.filter((b) => b.why === 'expired')),
    changed: sum(found.filter((b) => b.why === 'changed')),
    byModel: [...models.values()].sort((a, b) => b.lost - a.lost),
    worst: [...found].sort((a, b) => b.lost - a.lost || b.at - a.at).slice(0, 8),
    ttlMin: Math.round((median(ttls) || fallback) / 60_000),
  };
}

/** The breaks themselves, in time order, each with the cache length its thread had. Rows of one thread alone give that thread's. */
function findBreaks(all: Row[], from: number, threadTitle: (tid: string) => string): { found: Array<CacheBreak & { ttl: number }>; ttls: number[]; fallback: number } {
  const MIN_WRITE = 4000;
  const setting = store.settings().cacheTtl;
  const fallback = setting === '1h' ? 3_600_000 : 300_000;
  const prev = new Map<string, Row>();
  const warmWrites = new Map<string, number[]>();
  const found: Array<CacheBreak & { ttl: number }> = [];
  const ttls: number[] = [];
  for (const r of all) {
    // Not the thread's conversation: the first turn after a title written by the same model is no break.
    if (r.aside) continue;
    const key = `${r.tid}|${r.model}`;
    const p = prev.get(key);
    prev.set(key, r);
    if (!p) continue;
    const broke = r.cacheWrite >= MIN_WRITE && r.cacheWrite > r.cacheRead;
    if (!broke) {
      const list = warmWrites.get(key) ?? [];
      list.push(r.cacheWrite);
      if (list.length > 50) list.shift();
      warmWrites.set(key, list);
      continue;
    }
    if (r.at < from) continue;
    const price = prices.of(r.provider, r.model);
    if (!price || price.cacheWrite <= price.cacheRead) continue;
    const usual = median(warmWrites.get(key) ?? []);
    const tokens = Math.max(0, r.cacheWrite - usual);
    if (tokens < MIN_WRITE / 2) continue;
    const ttl = store.thread(r.tid)?.cacheMs ?? fallback;
    ttls.push(ttl);
    const gap = r.at - p.at;
    found.push({ at: r.at, tid: r.tid, title: threadTitle(r.tid), model: r.model, tokens, lost: (tokens * (writeAt(price, r) - price.cacheRead)) / 1e6, why: gap > ttl ? 'expired' : 'changed', gapMin: Math.round(gap / 60_000), ttl });
  }
  return { found, ttls, fallback };
}

/**
 * A turn's receipt (`rid`: the id of its result line), or the whole thread's. Only reads what is already recorded: no
 * model is called and nothing is sent anywhere. The savings are `priced`'s and `trimValue`'s, the same ones the usage
 * page adds up, so a thread's receipts and the page agree. Null when nothing was recorded (a turn from before rows
 * carried their turn, or one that reported no usage).
 */
export function receipt(tid: string, rid?: string): Receipt | null {
  const mine = load().filter((r) => r.tid === tid);
  const its = rid ? mine.filter((r) => r.rid === rid) : mine;
  if (!its.length) return null;
  const refModel = reference();
  const ref = claudePrice(refModel);
  const total = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const saved = { cache: 0, routing: 0, models: 0, trim: 0, total: 0 };
  const models = new Map<string, Receipt['models'][number]>();
  const turns = new Set<string>();
  const providers = new Set<string>();
  let cost = 0;
  let onClaude = 0;
  let noPrice = false;
  let against: string | undefined;
  let elsewhere = false;
  for (const row of its) {
    const { r, cache, routing, models: cheaper, off } = priced(row, ref);
    // No cost and no price for tokens that were used: left out of the sum, which then says it is only part of it.
    const known = costOf(r) !== null;
    if (!known) noPrice = true;
    providers.add(r.provider || 'claude');
    total.input += r.input;
    total.output += r.output;
    total.cacheRead += r.cacheRead;
    total.cacheWrite += r.cacheWrite;
    saved.cache += cache;
    saved.routing += routing;
    saved.models += cheaper;
    if (r.routed && routing) against = r.routed;
    if (off && cheaper > 0) elsewhere = true;
    cost += r.cost;
    if ((r.provider || 'claude') === 'claude') onClaude += r.cost;
    const m = models.get(r.model) ?? { model: r.model || 'unknown', input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    m.input += r.input;
    m.output += r.output;
    m.cacheRead += r.cacheRead;
    m.cacheWrite += r.cacheWrite;
    m.cost = m.cost === null || !known ? null : m.cost + r.cost;
    models.set(r.model, m);
    addTurn(turns, r);
  }
  // Trim's cuts belong to the turn that carried them: the ones made after the thread's turn before this one, up to its end.
  const end = its[its.length - 1].at;
  const first = its[0].at;
  const before = rid ? mine.reduce((n, r) => (r.at < first && r.rid !== rid && !r.aside ? Math.max(n, r.at) : n), 0) : 0;
  const cuts = loadTrims().filter((t) => t.tid === tid && (!rid || (t.at > before && t.at <= end)));
  const tv = trimValue(cuts, mine, ref);
  saved.trim = tv.value;
  saved.total = Math.max(0, saved.cache) + Math.max(0, saved.routing) + saved.models + saved.trim;
  const ats = new Set(its.map((r) => r.at));
  const broke = findBreaks(mine, 0, () => '').found.filter((b) => !rid || ats.has(b.at));
  const last = broke[broke.length - 1];
  const prompt = total.input + total.cacheRead + total.cacheWrite;
  return {
    turns: turns.size,
    models: [...models.values()].sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || b.input + b.output - (a.input + a.output)),
    ...total,
    // Nothing priced at all: not known, which is not the same as free.
    cost: noPrice && !cost ? null : cost,
    ...(noPrice ? { noPrice: true as const } : {}),
    onClaude,
    providers: [...providers],
    cacheShare: prompt > 0 ? total.cacheRead / prompt : null,
    saved,
    without: noPrice ? null : cost + saved.total,
    ...(against ? { against } : {}),
    ...(elsewhere ? { reference: refModel } : {}),
    trimTokens: Math.round(tv.tokens),
    breaks: { count: broke.length, lost: broke.reduce((n, b) => n + b.lost, 0), ...(last ? { last: { why: last.why, tokens: last.tokens, gapMin: last.gapMin, ttlMin: Math.round(last.ttl / 60_000) } } : {}) },
  };
}

function median(l: number[]): number {
  if (!l.length) return 0;
  const s = [...l].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

/** Trim's rows priced at the input price of the turn that carried the shortened output (the thread's next row; zero on a free or local model), or the reference model's when that turn was never counted. */
function trimValue(rows: TrimRow[], all: Row[], ref: prices.Price): { value: number; tokens: number; per: number[] } {
  const byThread = new Map<string, Row[]>();
  for (const r of all) {
    if (r.aside) continue;
    const list = byThread.get(r.tid);
    if (list) list.push(r);
    else byThread.set(r.tid, [r]);
  }
  let value = 0;
  let tokens = 0;
  // Each row's own dollars, in the order of `rows`: the day bars place them by the day of the cut.
  const per: number[] = [];
  for (const t of rows) {
    const n = t.chars / 4;
    tokens += n;
    // Rows are appended as turns end, so each thread's list is in time order: find the first at or after the cut.
    const list = byThread.get(t.tid) ?? [];
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid].at < t.at) lo = mid + 1;
      else hi = mid;
    }
    const r = list[lo];
    // An agent or a server with no known price gets no dollar figure: its tokens still count.
    const p = r ? prices.of(r.provider, r.model) ?? (store.provider(r.provider)?.kind === 'claude' ? ref : null) : ref;
    const v = p ? (n * p.input) / 1e6 : 0;
    per.push(v);
    value += v;
  }
  return { value, tokens, per };
}

/** What one turn used: this report's totals minus the last ones seen. A total that went down was reset: start again from it. */
export function delta(now: Record<string, Tally>, before: Record<string, Tally> | undefined): Record<string, Tally> {
  const out: Record<string, Tally> = {};
  for (const [model, t] of Object.entries(now)) {
    const b = before?.[model];
    const reset = !!b && (t.input < b.input || t.output < b.output || t.cacheRead < b.cacheRead || t.cacheWrite < b.cacheWrite || t.cost < b.cost - 1e-9);
    const base = b && !reset ? b : undefined;
    // After a reset the new total is mostly history from elsewhere (a fork, a rewind): count nothing this once.
    if (reset) continue;
    out[model] = {
      input: t.input - (base?.input ?? 0),
      output: t.output - (base?.output ?? 0),
      cacheRead: t.cacheRead - (base?.cacheRead ?? 0),
      cacheWrite: t.cacheWrite - (base?.cacheWrite ?? 0),
      cost: Math.max(0, t.cost - (base?.cost ?? 0)),
    };
  }
  return out;
}

/** The main loop's own tokens for one turn, as a result message's `usage` gives them. */
export type TurnUse = Pick<Tally, 'input' | 'output' | 'cacheRead' | 'cacheWrite'>;
const FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite'] as const;

/**
 * What a turn used when its result is the first one from a newly started Claude Code process.
 * The running totals of a new process start from whatever its transcript last saved, which need
 * not be what the app saw last (seen on Claude, 2026-12-20): a session reopened after a clean
 * close carries on from it; a fork, a side chat and a rewind start from zero; a session whose
 * last process was killed starts from an older total. So the difference from `before` is checked
 * against `turn`, the main loop's own tokens this turn:
 *  - it covers them: the totals carried on, and the difference is the turn (subagents included);
 *  - the main model's total is no more than them: the totals started from zero, and all of `now` is the turn;
 *  - neither: the base is not known. Only the main loop's tokens are counted, priced by `priceOf`
 *    (or by their share of the total's cost); a subagent's use in that one turn is not.
 */
export function firstDelta(now: Record<string, Tally>, before: Record<string, Tally> | undefined, turn: TurnUse | undefined, main: string, priceOf: (model: string, t: TurnUse) => number | null): Record<string, Tally> {
  const carried = delta(now, before);
  if (!turn || !FIELDS.some((f) => turn[f] > 0)) return carried;
  const key = now[main] ? main : Object.entries(now).sort((a, b) => b[1].output - a[1].output)[0]?.[0];
  if (!key) return carried;
  const d = carried[key];
  if (d && Object.keys(now).every((m) => m in carried) && FIELDS.every((f) => d[f] >= turn[f] * 0.98 - 20)) return carried;
  const all = now[key];
  if (FIELDS.every((f) => all[f] <= turn[f] * 1.02 + 20)) return Object.fromEntries(Object.entries(now).map(([m, t]) => [m, { ...t }]));
  const weigh = (t: TurnUse): number => t.input + 5 * t.output + 0.1 * t.cacheRead + 1.25 * t.cacheWrite;
  const cost = priceOf(key, turn) ?? all.cost * Math.min(1, weigh(turn) / Math.max(1, weigh(all)));
  return { [key]: { input: turn.input, output: turn.output, cacheRead: turn.cacheRead, cacheWrite: turn.cacheWrite, cost } };
}

/** Nothing at all: what a crash or a startup failure reports. Not a total to count from. */
export const isZero = (now: Record<string, Tally>, totalCost: number): boolean =>
  !totalCost && Object.values(now).every((t) => !t.input && !t.output && !t.cacheRead && !t.cacheWrite && !t.cost);

const dayKey = prompts.dayKey;

/** Local midnight at the start of a span that ends today. */
function spanStart(days: number): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - (days - 1));
  return d.getTime();
}

/** Days in a span; 0 is all time: from the first thing counted (a week at least, and no longer than the rows are kept). */
function spanDays(days: number): number {
  if (days > 0) return days;
  const first = load()[0]?.at ?? Date.now();
  const typed = Object.keys(prompts.byDay()).sort()[0];
  const start = Math.min(first, typed ? new Date(`${typed}T12:00:00`).getTime() : first);
  return Math.min(KEEP_DAYS + SLACK_DAYS + 1, Math.max(7, Math.ceil((Date.now() - start) / DAY) + 1));
}

export function report(span: number, projectName: (pid: string) => string, threadTitle: (tid: string) => string = () => ''): UsageReport {
  const all = load();
  const days = spanDays(span);
  const from = spanStart(days);
  const typed = prompts.byDay();
  const byDay = new Map<string, { cost: number; tokens: number; turns: Set<string>; saved: number; savedTokens: number; fullTokens: number; cached: number }>();
  for (let i = 0; i < days; i++) {
    const d = new Date(from);
    d.setDate(d.getDate() + i);
    byDay.set(dayKey(d.getTime()), { cost: 0, tokens: 0, turns: new Set(), saved: 0, savedTokens: 0, fullTokens: 0, cached: 0 });
  }
  const byModel = new Map<string, UsageReport['byModel'][number] & { keys: Set<string> }>();
  const byProject = new Map<string, UsageReport['byProject'][number] & { keys: Set<string> }>();
  const byThread = new Map<string, UsageReport['byThread'][number] & { keys: Set<string> }>();
  const byAgent = new Map<string, UsageReport['byAgent'][number] & { keys: Set<string> }>();
  const total: UsageReport['total'] = { cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0 };
  const turns = new Set<string>();
  const routed = { turns: new Set<string>(), cost: 0, baseline: 0 };
  const refModel = reference();
  const ref = claudePrice(refModel);
  const sv: Savings = { cache: 0, routing: 0, models: 0, trim: 0, total: 0, trimTokens: 0, tokens: { cache: 0, routing: 0, models: 0, trim: 0, total: 0 } };
  const off = { tokens: 0, value: 0 };
  const old = carry();
  // By source, like the 30-day total: one that came out below zero takes nothing from the others.
  const life = { savedTokens: old.savedTokens, cache: 0, routing: 0, models: 0, trim: 0, tokens: old.tokens, cached: old.cached, turns: new Set<string>() };
  // Rows a rotation already carried are in `old`: a failed rewrite can leave them in the live file.
  const carriedTo = old.through ?? -Infinity;
  for (const row of all) {
    // A turn counted before its model had a price (tokens only) is priced now, when one is known.
    const { r, cache, routing, models, off: elsewhere, split } = priced(row, ref);
    const tokens = r.input + r.output + r.cacheRead + r.cacheWrite;
    const kept = split.cache + split.routing + split.models;
    if (row.at >= carriedTo) {
      life.cache += cache;
      life.routing += routing;
      life.models += models;
      life.tokens += tokens;
      life.cached += r.cacheRead;
      life.savedTokens += kept;
      addTurn(life.turns, r);
    }
    if (row.at < from) continue;
    sv.cache += cache;
    sv.routing += routing;
    sv.models += models;
    sv.tokens.cache += split.cache;
    sv.tokens.routing += split.routing;
    sv.tokens.models += split.models;
    if (elsewhere) {
      off.tokens += tokens;
      off.value += at(ref, r);
    }
    if (r.routed) {
      routed.turns.add(turnKey(r));
      routed.cost += r.cost;
      routed.baseline += r.cost + routing;
    }
    // One turn can have rows for several models (a subagent on Haiku): count the turn once.
    const day = byDay.get(dayKey(r.at));
    if (day) {
      day.cost += r.cost;
      day.tokens += tokens;
      addTurn(day.turns, r);
      day.saved += cache + routing + models;
      day.savedTokens += kept;
      day.cached += r.cacheRead;
      day.fullTokens += tokens - kept;
    }
    const m = byModel.get(r.model) ?? { name: r.model || 'unknown', provider: r.provider, cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0, keys: new Set(), ...(prices.of(r.provider, r.model) || store.provider(r.provider)?.kind === 'acp' ? {} : { unpriced: true }) };
    m.cost += r.cost;
    m.input += r.input;
    m.output += r.output;
    m.cacheRead += r.cacheRead;
    m.cacheWrite += r.cacheWrite;
    addTurn(m.keys, r);
    byModel.set(r.model, m);
    const pname = projectName(r.project) || 'Removed project';
    const p = byProject.get(pname) ?? { name: pname, cost: 0, tokens: 0, turns: 0, keys: new Set() };
    p.cost += r.cost;
    p.tokens += tokens;
    addTurn(p.keys, r);
    byProject.set(pname, p);
    const th = byThread.get(r.tid) ?? { tid: r.tid, name: threadTitle(r.tid) || 'Deleted thread', project: pname, cost: 0, tokens: 0, turns: 0, keys: new Set() };
    th.cost += r.cost;
    th.tokens += tokens;
    addTurn(th.keys, r);
    byThread.set(r.tid, th);
    const ag = byAgent.get(r.provider) ?? { name: store.provider(r.provider)?.name ?? (r.provider || 'unknown'), cost: 0, tokens: 0, turns: 0, keys: new Set() };
    ag.cost += r.cost;
    ag.tokens += tokens;
    addTurn(ag.keys, r);
    byAgent.set(r.provider, ag);
    // Tokens with no price anybody knows: the sums they are in say so, or they would read as free.
    if (costOf(r) === null) for (const x of [m, p, th, ag, total]) x.noPrice = true;
    total.cost += r.cost;
    total.input += r.input;
    total.output += r.output;
    total.cacheRead += r.cacheRead;
    total.cacheWrite += r.cacheWrite;
    addTurn(turns, r);
  }
  total.turns = turns.size;
  const trimAll = loadTrims();
  const trimSpan = trimAll.filter((t) => t.at >= from);
  const tv = trimValue(trimSpan, all, ref);
  sv.trim = tv.value;
  sv.trimTokens = tv.tokens;
  sv.tokens.trim = tv.tokens;
  sv.tokens.total = sv.tokens.cache + sv.tokens.routing + sv.tokens.models + tv.tokens;
  trimSpan.forEach((t, i) => {
    const day = byDay.get(dayKey(t.at));
    if (!day) return;
    day.saved += tv.per[i];
    day.savedTokens += t.chars / 4;
  });
  const lifeTrim = trimValue(trimAll.filter((t) => t.at >= carriedTo), all, ref);
  life.trim = lifeTrim.value;
  life.savedTokens += lifeTrim.tokens;
  // A source that came out below zero (a cache written and never read) saved nothing; it does not take from the others.
  sv.total = Math.max(0, sv.cache) + Math.max(0, sv.routing) + sv.models + sv.trim;
  const strip = <T extends { keys: Set<string>; turns: number }>(x: T): Omit<T, 'keys'> => {
    const { keys, ...rest } = x;
    return { ...rest, turns: keys.size };
  };
  return {
    days: [...byDay.entries()].map(([date, v]) => ({ date, cost: v.cost, tokens: v.tokens, turns: v.turns.size, saved: Math.max(0, v.saved), savedTokens: v.savedTokens, fullTokens: v.fullTokens, cached: v.cached, prompts: typed[date] ?? 0 })),
    // All time takes what rotation carried over too.
    top: span > 0 ? { used: total.input + total.output + total.cacheRead + total.cacheWrite, saved: sv.tokens.total, cached: total.cacheRead, prompts: sum(typed, dayKey(from)) } : { used: life.tokens, saved: life.savedTokens, cached: life.cached, prompts: sum(typed) },
    savings: sv,
    reference: refModel,
    offClaude: off,
    lifetime: { saved: Math.max(0, old.saved + Math.max(0, life.cache) + Math.max(0, life.routing) + life.models + life.trim), savedTokens: life.savedTokens, tokens: life.tokens, turns: life.turns.size + old.turns },
    byModel: [...byModel.values()].map(strip).sort((a, b) => b.cost - a.cost || b.input + b.output - (a.input + a.output)),
    byProject: [...byProject.values()].map(strip).sort((a, b) => b.cost - a.cost || b.tokens - a.tokens),
    byThread: [...byThread.values()].map(strip).sort((a, b) => b.cost - a.cost || b.tokens - a.tokens).slice(0, 15),
    byAgent: [...byAgent.values()].map(strip).sort((a, b) => b.cost - a.cost || b.tokens - a.tokens),
    total,
    since: old.since ?? (all.length ? all[0].at : null),
    routed: { turns: routed.turns.size, cost: routed.cost, baseline: routed.baseline },
    cacheBreaks: cacheBreaks(all, from, threadTitle),
    cache: { hitRate: total.input + total.cacheRead + total.cacheWrite > 0 ? total.cacheRead / (total.input + total.cacheRead + total.cacheWrite) : 0, saved: Math.max(0, sv.cache) },
  };
}

/** Every turn in the span, as CSV: the page's own span and prices. A cost nobody knows is an empty cell, not a zero. */
export function csv(days: number, projectName: (pid: string) => string, threadTitle: (tid: string) => string): string {
  const from = spanStart(spanDays(days));
  const q = (v: string): string => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = ['time,project,thread,agent,model,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens,cost_usd'];
  for (const r of load()) {
    if (r.at < from) continue;
    lines.push([new Date(r.at).toISOString(), q(projectName(r.project)), q(threadTitle(r.tid)), q(r.provider), q(r.model), r.input, r.output, r.cacheRead, r.cacheWrite, costOf(r)?.toFixed(6) ?? ''].join(','));
  }
  return `${lines.join('\n')}\n`;
}

/** Spend since a time, for Kip's digests. */
export const spentSince = (at: number): number => load().reduce((sum, r) => (r.at >= at ? sum + (costOf(r) ?? 0) : sum), 0);

/** What running workflows have spent that no turn has counted yet, by thread. In memory only. */
const ahead = new Map<string, { provider: string; cost: number; /** When it last grew: a workflow that was stopped counts for that day only. */ at: number }>();
/** Set by runner.ts while a workflow runs, and back to nothing once a result counts it. True: it changed. */
export function pending(tid: string, provider: string, cost: number): boolean {
  if ((ahead.get(tid)?.cost ?? 0) === cost) return false;
  if (cost > 0) ahead.set(tid, { provider, cost, at: Date.now() });
  else ahead.delete(tid);
  return true;
}

/** Spend today and this month (local time), running workflows included, for the spending ceiling. Rows are in time order, so it reads back from the end. */
export function spent(countClaude = true): { day: number; month: number } {
  const now = new Date();
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  let day = 0;
  let month = 0;
  const all = load();
  for (let i = all.length - 1; i >= 0; i--) {
    const r = all[i];
    if (r.at < monthStart) break;
    if (!countClaude && r.provider === 'claude') continue;
    const cost = costOf(r) ?? 0;
    month += cost;
    if (r.at >= dayStart) day += cost;
  }
  for (const a of ahead.values()) {
    if (!countClaude && a.provider === 'claude') continue;
    if (a.at >= dayStart) day += a.cost;
    if (a.at >= monthStart) month += a.cost;
  }
  return { day, month };
}

/** One service's turns at API prices: this month so far, where that pace ends up, and last month. For the plan comparison (any AI sold as a plan, not only Claude). */
export function plan(): { provider: string | null; choices: Array<{ id: string; name: string }>; month: number; tokens: number; noPrice: boolean; projected: number; lastMonth: number; saved: number } {
  const st = store.settings();
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  let month = 0;
  let tokens = 0;
  let noPrice = false;
  let lastMonth = 0;
  // Clamped by source over the month, as the usage page does it: a cache write is paid back by the reads that follow.
  const by = { cache: 0, routing: 0, models: 0 };
  const ref = claudePrice(reference());
  // Claude and the agents: what people have a plan for. Model servers are paid by the token, free ones not at all.
  const spent = new Map<string, number>();
  for (const r of load()) if (r.at >= prev) spent.set(r.provider, (spent.get(r.provider) ?? 0) + r.input + r.output + r.cacheRead + r.cacheWrite + 1);
  const choices = store
    .providers()
    .filter((p) => (p.kind === 'claude' && !st.claudeOut) || (p.kind === 'acp' && p.enabled) || (p.kind !== 'endpoint' && spent.has(p.id)))
    .sort((a, b) => (spent.get(b.id) ?? 0) - (spent.get(a.id) ?? 0))
    .map((p) => ({ id: p.id, name: p.name }));
  const provider = (choices.find((c) => c.id === st.planProvider) ?? (st.claudeOut ? undefined : choices.find((c) => c.id === 'claude')) ?? choices[0])?.id ?? null;
  for (const row of load()) {
    if (row.at >= start) {
      const p = priced(row, ref);
      by.cache += p.cache;
      by.routing += p.routing;
      by.models += p.models;
    }
    const r = row;
    if (r.provider !== provider) continue;
    if (r.at >= start) {
      const cost = costOf(r);
      if (cost === null) noPrice = true;
      month += cost ?? 0;
      tokens += r.input + r.output + r.cacheRead + r.cacheWrite;
    } else if (r.at >= prev) lastMonth += costOf(r) ?? 0;
  }
  // A day in, at least: a morning's work doesn't make a month.
  const elapsed = Math.max(1, (Date.now() - start) / 86_400_000);
  const saved = Math.max(0, by.cache) + Math.max(0, by.routing) + by.models + trimValue(loadTrims().filter((t) => t.at >= start), load(), ref).value;
  return { provider, choices, month, tokens, noPrice, projected: (month / elapsed) * days, lastMonth, saved };
}
