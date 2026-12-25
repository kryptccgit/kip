import type { Item, ModelScore, TaskRow, Waste, WorkKind } from './types';

// What the run journal says about finished work: which kind of task a message asks for, how each model has done on
// the person's own projects, what a task like this one has cost, and what a turn spent for nothing. Pure, so it is
// unit tested and shared by main and the window. Nothing here calls a model.

/** Every message a failed check sends starts with this: the window folds those to one line. */
export const CHECKS_HEAD = 'The checks failed after your last turn.';

/**
 * A check that failed because it never started: the shell found no such program (127; cmd says it in words, and its
 * code is often 1), or Python has no pytest. Only the end of the output is read: a test may print such words itself.
 */
export function couldNotRun(code: number | null | undefined, output: string): boolean {
  if (code === 127 || code === 9009) return true;
  // npm, pnpm and yarn add lines of their own after the shell's.
  const end = output.trim().slice(-1500).replace(/(\r?\n\s*((npm (err!|error|warn|notice)|error command|info visit)[^\n]*|elifecycle[^\n]*)?)+$/i, '').slice(-400);
  return /is not recognized as an internal or external command,\s*operable program or batch file\.?$/i.test(end) || /No module named '?pytest'?$/.test(end);
}

/** The kind of work a message asks for, by its words. Only the kind is kept in the journal, never the message. */
export function kindOf(text: string): WorkKind {
  const t = text.slice(0, 1500);
  if (/\b(refactor\w*|renam\w+|clean ?up|simplif\w+|reorgani[sz]\w*|extract|migrat\w+|tidy)\b/i.test(t)) return 'tidy';
  if (/\b(add|write|cover|more|missing)\b[^.\n]{0,40}\b(tests?|specs?|coverage)\b/i.test(t)) return 'tests';
  if (/\b(fix\w*|bugs?|broken|errors?|crash\w*|fail(?:s|ing|ed|ure)?|regression|does(?:n'?t| not) work|not working|wrong)\b/i.test(t)) return 'fix';
  if (/\b(add|build|create|implement\w*|make|write|support|new|set up|wire|convert|update|change)\b/i.test(t)) return 'build';
  return 'other';
}

/** One task: the person's message, and every turn the app added to get it right. */
export interface Task {
  id: string;
  kind: WorkKind;
  project: string;
  at: number;
  /** provider::model of its first turn. */
  key: string;
  turns: number;
  /** Null when a turn's price is not known. */
  cost: number | null;
  /** How the checks went after the first turn, and after the last one checked. Undefined: never checked. */
  first?: boolean;
  last?: boolean;
}

/** Rows (one per turn, in order) into tasks. */
export function tasksOf(rows: TaskRow[]): Task[] {
  const by = new Map<string, Task>();
  for (const r of rows) {
    let t = by.get(r.task);
    if (!t) by.set(r.task, (t = { id: r.task, kind: r.kind, project: r.project, at: r.at, key: r.key, turns: 0, cost: 0 }));
    t.turns++;
    t.cost = t.cost === null || r.cost === null ? null : t.cost + r.cost;
    if (r.ok !== undefined) {
      if (t.first === undefined) t.first = r.ok;
      t.last = r.ok;
    }
  }
  return [...by.values()];
}

/** Fewer checked tasks than this say nothing about a model. */
export const SCORE_MIN = 5;

/** How each model did on tasks a check looked at. The task counts for the model it started on. */
export function scoresOf(rows: TaskRow[], o: { project?: string; kind?: WorkKind } = {}): ModelScore[] {
  const by = new Map<string, ModelScore & { sum: number; priced: number }>();
  for (const t of tasksOf(rows)) {
    if (t.first === undefined || (o.project && t.project !== o.project) || (o.kind && t.kind !== o.kind)) continue;
    let m = by.get(t.key);
    if (!m) by.set(t.key, (m = { key: t.key, tasks: 0, first: 0, passed: 0, cost: null, sum: 0, priced: 0 }));
    m.tasks++;
    if (t.first) m.first++;
    if (t.last) m.passed++;
    if (t.cost !== null) {
      m.sum += t.cost;
      m.priced++;
    }
  }
  return [...by.values()]
    .map(({ sum, priced, ...m }) => ({ ...m, cost: priced === m.tasks ? sum / priced : null }))
    .sort((a, b) => b.tasks - a.tasks || b.passed / b.tasks - a.passed / a.tasks);
}

/** The cheapest model that is known well enough and gets at least four in five right. Needs two known models to mean anything. */
export function bestValue(scores: ModelScore[]): string | null {
  const known = scores.filter((s) => s.tasks >= SCORE_MIN && s.cost !== null);
  if (known.length < 2) return null;
  const good = known.filter((s) => s.passed / s.tasks >= 0.8).sort((a, b) => a.cost! - b.cost!);
  return good[0]?.key ?? null;
}

/**
 * What a task like this has cost before: the middle half of past ones in the project on the same model (any model on
 * Auto). Same kind of work when there are five of those, else any kind when there are eight. Null: too little to say.
 */
export function guessOf(rows: TaskRow[], o: { project: string; key?: string; kind: WorkKind }): { low: number; high: number; from: number; kind: WorkKind | null } | null {
  const mine = tasksOf(rows).filter((t) => t.project === o.project && (!o.key || t.key === o.key) && t.cost !== null && t.cost > 0);
  const same = mine.filter((t) => t.kind === o.kind);
  const use = same.length >= 5 ? same : mine.length >= 8 ? mine : null;
  if (!use) return null;
  const c = use.slice(-40).map((t) => t.cost!).sort((a, b) => a - b);
  const at = (p: number): number => c[Math.min(c.length - 1, Math.max(0, Math.round(p * (c.length - 1))))];
  return { low: at(0.25), high: at(0.75), from: c.length, kind: use === same ? o.kind : null };
}

const WHOLE_READ = (i: Record<string, unknown>): boolean => i.offset === undefined && i.limit === undefined && i.pages === undefined;
/** A tool answer from about this many tokens is worth a word. */
const BIG = 6000;

/** What a turn paid for and did not need: a file read whole again with no change in between, and very long tool answers. Sizes at four characters a token. */
export function wasteOf(items: readonly Item[]): Waste[] {
  const out: Waste[] = [];
  const seen = new Map<string, { n: number; tokens: number; name: string; stale?: boolean }>();
  for (const it of items) {
    if (it.kind !== 'tool' || it.status === 'running') continue;
    const file = typeof it.input?.file_path === 'string' ? it.input.file_path : '';
    const tokens = Math.round((it.result?.length ?? 0) / 4);
    const name = file.split(/[\\/]/).pop() ?? file;
    if (it.name === 'Read' && file && it.status === 'done' && WHOLE_READ(it.input)) {
      // A subagent reads for itself: its reads are not repeats of the thread's own.
      const k = `${it.parentToolId ?? ''}|${file}`;
      const s = seen.get(k);
      if (s?.stale) s.stale = false;
      else if (s) {
        s.n++;
        s.tokens += tokens;
      } else seen.set(k, { n: 1, tokens: 0, name });
      if (!s && tokens >= BIG) out.push({ kind: 'big', what: name, tokens });
    } else {
      if (file) for (const k of [...seen.keys()]) if (k.endsWith(`|${file}`)) seen.get(k)!.stale = true;
      if (tokens >= BIG) out.push({ kind: 'big', what: typeof it.input?.command === 'string' ? it.input.command.slice(0, 60) : name || it.title || it.name, tokens });
    }
  }
  for (const s of seen.values()) if (s.n > 1 && s.tokens > 200) out.push({ kind: 'again', what: s.name, tokens: s.tokens, n: s.n });
  return out.sort((a, b) => b.tokens - a.tokens).slice(0, 3);
}
