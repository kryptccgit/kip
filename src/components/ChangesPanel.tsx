import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpFromLine, Check, Eye, EyeOff, GitBranch, GitCommitHorizontal, GitPullRequest, Loader2, Plus, RefreshCw, Rocket, ScanSearch, Settings2, Sparkles, Undo2, X } from 'lucide-react';
import type { DiffScope, GitFile, GitState, PullRequestWatch, ScopeState } from '@shared/types';
import { cls, timeAgo } from '../lib/format';
import { hold } from '../lib/hold';
import { modelGroups } from '../lib/models';
import { NO_COMMENTS, useReview } from '../state/review';
import { useApp } from '../state/store';
import { DiffView, ReviewBar } from './DiffView';
import { GlassSegmented } from './glass/GlassSegmented';
import { ResizeHandle, usePanelSize } from './Resize';
import { usePanel } from '../lib/shell';
import { PanelHead } from './PanelHead';
import { PopMenu } from './PopMenu';
import { PullRequestView } from './PullRequestView';

// What changed in the thread's folder: git status plus a diff for the picked
// file (DiffView.tsx: comments on its lines go to the agent as one message),
// the branch's pull request read in place (PullRequestView.tsx), and the
// actions that ship it: commit, push, pull request. Refreshes when a turn
// ends, and on demand.

const STATUS_COLOR: Record<string, string> = {
  M: 'text-amber-300',
  A: 'text-emerald-300',
  '??': 'text-emerald-300',
  D: 'text-rose-300',
  R: 'text-sky-300',
};

function BranchMenu({ tid, current, onDone }: { tid: string; current: string; onDone: () => void }) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const [list, setList] = useState<string[]>([]);
  const [name, setName] = useState('');
  const toast = useApp((s) => s.toast);
  useEffect(() => {
    if (at) void window.krypt.gitBranches(tid).then((b) => setList(b.list));
  }, [at, tid]);
  const go = async (branch: string, create: boolean): Promise<void> => {
    const r = await window.krypt.gitCheckout(tid, branch, create);
    toast(r.ok ? 'ok' : 'warn', r.message);
    if (r.ok) {
      setAt(null);
      setName('');
      onDone();
    }
  };
  return (
    <div className="no-drag min-w-0">
      <button data-menu-anchor onClick={(e) => setAt(at ? null : e.currentTarget.getBoundingClientRect())} title={`Switch branch (now ${current || 'none'})`} className="flex max-w-full items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] text-white/60 hover:bg-white/10 hover:text-white">
        <GitBranch className="h-3 w-3 shrink-0" /> <span className="truncate">{current || 'no branch'}</span>
      </button>
      {at && (
        <PopMenu anchor={at} onClose={() => setAt(null)} width={260}>
          <div className="max-h-[220px] overflow-y-auto">
            {list.map((b) => (
              <button key={b} onClick={() => b !== current && void go(b, false)} className={cls('flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left font-mono', b === current ? 'text-white' : 'text-white/70 hover:bg-white/[0.07]')}>
                {b === current ? <Check className="h-3 w-3 text-krypt-purple" /> : <span className="w-3" />} <span className="truncate">{b}</span>
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (name.trim()) void go(name.trim(), true);
            }}
            className="mt-1 flex gap-1 border-t border-white/[0.06] pt-1.5"
          >
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="New branch" className="input min-w-0 flex-1 py-1 font-mono text-[11px]" />
            <button type="submit" disabled={!name.trim()} className="rounded-lg px-2 text-krypt-muted hover:bg-white/10 hover:text-white disabled:opacity-30" title="Create and switch">
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
        </PopMenu>
      )}
    </div>
  );
}

/** "#12" on GitHub, "!12" on GitLab: each host's own mark. */
const prRef = (pr: Pick<PullRequestWatch, 'host' | 'number'>): string => `${pr.host === 'gitlab' ? '!' : '#'}${pr.number}`;
const ACTION = 'glass-chip flex shrink-0 items-center whitespace-nowrap gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white/80 hover:text-white disabled:opacity-35';

const CI: Record<NonNullable<PullRequestWatch['checks']>, { label: string; tone: string }> = {
  passing: { label: 'CI passing', tone: 'text-emerald-300' },
  failing: { label: 'CI failing', tone: 'text-rose-300' },
  pending: { label: 'CI running', tone: 'text-amber-200' },
  none: { label: 'no CI', tone: 'text-white/40' },
};

/**
 * Review changes: a second agent reads this view's diff in Plan mode (it can't edit) and its findings
 * come back as comments on the lines. The cog picks who reviews and what else to look for.
 */
function ReviewButton({ tid, scope }: { tid: string; scope: DiffScope }) {
  const live = useApp((s) => s.reviewing.includes(tid));
  const prefs = useApp((s) => s.settings.review);
  const providers = useApp((s) => s.providers);
  const save = useApp((s) => s.saveSettings);
  const toast = useApp((s) => s.toast);
  const [open, setOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const groups = useMemo(() => modelGroups(providers), [providers]);
  const set = (patch: Partial<NonNullable<typeof prefs>>): void => void save({ review: { ...(prefs ?? {}), ...patch } });
  const go = (): void => {
    setStarting(true);
    void window.krypt
      .review(tid, scope)
      .then((r) => toast(r.ok ? 'ok' : 'warn', r.ok ? 'Review started in its own thread (Plan mode: it only reads). Findings land here as comments.' : r.message))
      .finally(() => setStarting(false));
  };
  const busy = live || starting;
  // The little settings box closes on Escape and on a click anywhere else.
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  return (
    <span ref={box} className="relative flex shrink-0 items-center gap-1">
      <button onClick={go} disabled={busy} title="A second agent reads these changes without editing anything. What it finds comes back as comments on the lines. Billed like any thread." className="flex items-center gap-1.5 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] font-semibold text-white/80 hover:bg-white/[0.06] disabled:opacity-50">
        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ScanSearch className="h-3 w-3" />} {live ? 'Reviewing…' : 'Review'}
      </button>
      <button onClick={() => setOpen(!open)} title="Who reviews, and what to look for" className={cls('rounded-lg border border-white/10 p-1 text-white/55 hover:bg-white/[0.06] hover:text-white', open && 'bg-white/[0.08] text-white')}>
        <Settings2 className="h-3 w-3" />
      </button>
      {open && (
        <div className="absolute right-0 top-full z-20 mt-1.5 w-[300px] space-y-2.5 rounded-xl border border-white/10 bg-[#0b0a12] p-3 text-xs shadow-xl">
          <label className="block">
            <span className="mb-1 block text-white/55">Reviewer</span>
            <select className="input w-full py-1.5 text-xs" value={prefs?.model ?? ''} onChange={(e) => set({ model: e.target.value })}>
              <option value="">The thread's own model</option>
              {groups.map((g) => (
                <optgroup key={g.label} label={g.label}>
                  {g.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <span className="mt-1 block text-[11px] text-white/35">Another model catches what the author's own model misses.</span>
          </label>
          <label className="block">
            <span className="mb-1 block text-white/55">Also look for</span>
            <textarea rows={2} className="input w-full resize-none py-1.5 text-xs" placeholder="Missing tests, SQL built from strings, anything touching auth" defaultValue={prefs?.focus ?? ''} onBlur={(e) => e.target.value !== (prefs?.focus ?? '') && set({ focus: e.target.value })} />
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={prefs?.shortcuts !== false} onChange={(e) => set({ shortcuts: e.target.checked })} />
            <span>
              <span className="block text-white/75">Check for shortcuts</span>
              <span className="block text-[11px] text-white/35">Tests weakened or skipped, expected values changed to match, errors swallowed: green without a fix.</span>
            </span>
          </label>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5" checked={prefs?.security !== false} onChange={(e) => set({ security: e.target.checked })} />
            <span>
              <span className="block text-white/75">Look for security flaws</span>
              <span className="block text-[11px] text-white/35">Each names what triggers it. Prove sends them to the agent to show with a failing test before anything is fixed.</span>
            </span>
          </label>
          <label className="flex items-center justify-between gap-2">
            <span className="text-white/55">Findings at most</span>
            <input type="number" min={1} max={40} className="input w-[64px] py-1 text-xs" defaultValue={prefs?.max ?? 15} onBlur={(e) => set({ max: Math.min(40, Math.max(1, parseInt(e.target.value, 10) || 15)) })} />
          </label>
        </div>
      )}
    </span>
  );
}

/** The branch's pull request, and PR Watch: the agent is woken for failed CI, reviews, comments and conflicts. */
function PrRow({ tid }: { tid: string }) {
  const pr = useApp((s) => s.threads.find((t) => t.id === tid)?.pr);
  const toast = useApp((s) => s.toast);
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (what: string, fn: () => Promise<{ pr: PullRequestWatch | null; error: string | null }>): Promise<void> => {
    setBusy(what);
    try {
      const r = await fn();
      if (r.error) toast('warn', r.error);
      else if (what === 'watch' && r.pr?.watch && r.pr.error) toast('warn', r.pr.error);
      else if (what === 'watch' && r.pr) toast('ok', r.pr.watch ? `Watching ${prRef(r.pr)}. Failed CI, reviews, comments and conflicts go to the agent.` : `Stopped watching ${prRef(r.pr)}.`);
    } finally {
      setBusy(null);
    }
  };
  if (!pr) {
    return (
      <button disabled={!!busy} onClick={() => void act('find', () => window.krypt.prCheck(tid))} className="flex items-center gap-1.5 text-[11px] text-white/45 hover:text-white" title="Look for this branch's pull request on GitHub, or its merge request on GitLab">
        {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <GitPullRequest className="h-3 w-3" />} Find its pull request for PR Watch
      </button>
    );
  }
  const ci = pr.checks ? CI[pr.checks] : null;
  return (
    <div className="flex items-center gap-2 text-[11px]">
      <GitPullRequest className={cls('h-3.5 w-3.5 shrink-0', pr.state === 'merged' ? 'text-violet-300' : pr.state === 'closed' ? 'text-rose-300' : 'text-emerald-300')} />
      <button onClick={() => void window.krypt.openExternal(pr.url)} className="min-w-0 truncate text-left text-white/80 hover:text-white" title={pr.url}>
        {prRef(pr)} {pr.title}
      </button>
      <span className="shrink-0 text-white/35">{pr.state}</span>
      {pr.state === 'open' && ci && <span className={cls('shrink-0', ci.tone)}>{ci.label}</span>}
      {pr.state === 'open' && pr.conflicts && <span className="shrink-0 text-rose-300">conflicts</span>}
      {pr.error && <span className="min-w-0 truncate text-amber-200/80" title={pr.error}>{pr.error}</span>}
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {pr.checkedAt && <span className="text-white/30" title="Last looked">{timeAgo(new Date(pr.checkedAt).toISOString())}</span>}
        <button disabled={!!busy} onClick={() => void act('check', () => window.krypt.prCheck(tid))} title="Look now" className="rounded p-1 text-white/45 hover:bg-white/10 hover:text-white">
          <RefreshCw className={cls('h-3 w-3', busy === 'check' && 'animate-spin')} />
        </button>
        {pr.state === 'open' && (
          <button
            disabled={!!busy}
            onClick={() => void act('watch', () => window.krypt.prWatch(tid, !pr.watch))}
            title={pr.watch ? 'Stop PR Watch' : 'PR Watch: check every 2 minutes and wake the agent for failed CI, reviews, comments and conflicts. A merge archives the thread.'}
            className={cls('flex items-center gap-1 rounded-md border px-1.5 py-0.5 font-semibold', pr.watch ? 'border-krypt-purple/50 bg-krypt-purple/15 text-white' : 'border-white/10 text-white/60 hover:text-white')}
          >
            {busy === 'watch' ? <Loader2 className="h-3 w-3 animate-spin" /> : pr.watch ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />} {pr.watch ? 'Watching' : 'Watch'}
          </button>
        )}
      </span>
    </div>
  );
}

/** The app's tick box (the one Token use has), small enough for a file row. */
const TICK = 'h-3 w-3 shrink-0 cursor-pointer accent-white';
const NO_PATHS: ReadonlySet<string> = new Set();

const baseName = (path: string): string => path.split('/').pop() || path;

/**
 * What putting a file back does, in words, before it is done (`discard` in electron/git.ts): a file the
 * last commit (or the turn's start) does not hold goes to the recycle bin, anything else loses its edits for good.
 */
function PutBackAsk({ file, scope, onYes, onNo }: { file: GitFile; scope: DiffScope; onYes: () => void; onNo: () => void }) {
  const name = <span className="font-mono text-white">{baseName(file.path)}</span>;
  const since = scope === 'turn' ? 'the start of the last turn' : 'the last commit';
  const isNew = file.status === '??' || file.status[0] === 'A' || file.status[0] === 'C';
  // A staged rename is listed under its new name, which the last commit does not hold.
  const renamed = file.status[0] === 'R';
  const back = file.status === 'D';
  return (
    <div
      className="mx-4 mb-1.5 rounded-lg border border-rose-300/20 bg-rose-500/[0.07] px-2.5 py-2 font-sans text-[11.5px] leading-snug text-white/75"
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        // Closes the question only: the thread behind carries on.
        e.preventDefault();
        e.stopPropagation();
        onNo();
      }}
    >
      {renamed ? (
        <>{name} is the new name of a renamed file, so it goes to the recycle bin. The old name then shows as deleted: put that one back too.</>
      ) : isNew ? (
        <>{name} is new, so it goes to the recycle bin.</>
      ) : back ? (
        <>{name} was deleted. It comes back as it was at {since}.</>
      ) : (
        <>Your edits to {name} since {since} are thrown away. This can not be undone.</>
      )}
      <div className="mt-1.5 flex items-center gap-1">
        <button onClick={onYes} className="rounded px-1.5 py-0.5 font-semibold text-rose-200 hover:bg-rose-500/20">
          {renamed || isNew ? 'Move to recycle bin' : 'Put it back'}
        </button>
        <button autoFocus onClick={onNo} className="rounded px-1.5 py-0.5 text-white/60 hover:bg-white/10 hover:text-white">
          Cancel
        </button>
      </div>
    </div>
  );
}

const SCOPES: Array<{ value: DiffScope; label: string; title: string }> = [
  { value: 'turn', label: 'Last turn', title: 'Only what the newest turn changed' },
  { value: 'uncommitted', label: 'Uncommitted', title: 'Everything not committed yet' },
  { value: 'branch', label: 'Branch', title: 'The whole branch against its base, commits and all' },
];

export function ChangesPanel({ tid, refreshKey, onClose }: { tid: string; refreshKey: number; onClose: () => void }) {
  const [width, setWidth, resetWidth] = usePanelSize('changes', Math.min(window.innerWidth * 0.46, 620));
  const panel = usePanel();
  const [state, setState] = useState<GitState | null>(null);
  const [lastScope, setScopeState] = useState<DiffScope>(() => (localStorage.getItem('changes.scope') as DiffScope) || 'uncommitted');
  // The view is remembered for every thread. One with no turn yet has nothing under "Last turn": it opens on what is not
  // committed, unless the person picks that view here.
  const [pickedIn, setPickedIn] = useState('');
  const noTurn = useApp((s) => !s.threads.find((t) => t.id === tid)?.turnSnap);
  const scope: DiffScope = lastScope === 'turn' && noTurn && pickedIn !== tid ? 'uncommitted' : lastScope;
  const setScope = (v: DiffScope): void => {
    localStorage.setItem('changes.scope', v);
    setScopeState(v);
    setPickedIn(tid);
  };
  const [view, setView] = useState<ScopeState | null>(null);
  const [picked, setPicked] = useState<GitFile | null>(null);
  const tour = useReview((s) => s.tours[tid]);
  /** Show one file's diff, from the review bar or the tour. */
  const openPath = (path: string): void => {
    const f = files.find((x) => x.path === path);
    if (!f) return void toast('warn', `${path} is not in this view. Look under another scope.`);
    setPrView(false);
    setPicked(f);
  };
  const [diff, setDiff] = useState('');
  // The file `diff` is of. It arrives a moment after another file is picked, and a comment on a line
  // has to be filed under the file that line is in.
  const [diffPath, setDiffPath] = useState('');
  // The Pull request view, in place of the files and the diff. Only for a thread that has a pull request.
  const pr = useApp((s) => s.threads.find((t) => t.id === tid)?.pr);
  const [prView, setPrView] = useState(false);
  const showPr = prView && !!pr;
  const comments = useReview((s) => s.byThread[tid] ?? NO_COMMENTS);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState<string | null>(null);
  const toast = useApp((s) => s.toast);
  const worktree = useApp((s) => s.threads.find((t) => t.id === tid)?.worktree);
  // A thread started from an issue: before its pull request is made, the person says whether merging closes the issue.
  // On Auto or Full access nobody is asked and it closes (issues.closing in main decides).
  const issue = useApp((s) => s.threads.find((t) => t.id === tid)?.issue);
  const mode = useApp((s) => s.threads.find((t) => t.id === tid)?.mode);
  const autoMode = mode === 'auto' || mode === 'bypassPermissions';
  const [askClose, setAskClose] = useState<null | (() => void)>(null);
  const closes = issue ? (typeof issue.close === 'boolean' ? issue.close : autoMode ? true : null) : null;
  /** Run a step that makes the pull request, after the close question when it is still open. */
  const withIssue = (go: () => void): void => {
    if (!issue || closes !== null) return go();
    setAskClose(() => go);
  };
  const answerClose = (close: boolean): void => {
    const go = askClose;
    setAskClose(null);
    void window.krypt.issues.setClose(tid, close).then(() => go?.());
  };
  const snapAfter = useApp((s) => s.threads.find((t) => t.id === tid)?.turnSnap?.after);
  const filesRev = useApp((s) => s.filesRev);
  const running = useApp((s) => !!s.running[tid]);
  // Files left out of the next commit, by path. Everything else is ticked, so a file that turns up is ticked.
  const [off, setOff] = useState<ReadonlySet<string>>(NO_PATHS);
  useEffect(() => (off.size ? hold(() => true) : undefined), [off]);
  // The file whose "put it back?" question is open, and the button that opened it (focus goes back there).
  const [asking, setAsking] = useState<string | null>(null);
  const askedFrom = useRef<HTMLButtonElement | null>(null);

  // Only the newest refresh may land: a slow answer for the last thread (or scope) must not
  // show its files here.
  const seq = useRef(0);
  const tidNow = useRef(tid);
  tidNow.current = tid;
  const refresh = useCallback(async () => {
    const my = ++seq.current;
    setBusy(true);
    try {
      const [s, v] = await Promise.all([window.krypt.gitStatus(tid), window.krypt.gitScope(tid, scope)]);
      if (my !== seq.current) return;
      setState(s);
      setView(v);
      setPicked((p) => (p && v.files.some((f) => f.path === p.path) ? v.files.find((f) => f.path === p.path)! : v.files[0] ?? null));
      // A file that is gone is forgotten: if it comes back it is ticked again, and its question is not waiting.
      // Not when git itself could not answer: its empty list would tick everything the person had left out.
      if (s.isRepo)
        setOff((o) => {
          const kept = [...o].filter((x) => s.files.some((f) => f.path === x));
          return kept.length === o.size ? o : new Set(kept);
        });
      setAsking((a) => (a && v.files.some((f) => f.path === a) ? a : null));
    } finally {
      if (my === seq.current) setBusy(false);
    }
  }, [tid, scope]);

  // Another thread: nothing of the last one's stays (its files, its diff, its commit message).
  useEffect(() => {
    setState(null);
    setView(null);
    setPicked(null);
    setDiff('');
    setDiffPath('');
    setPrView(false);
    setMessage('');
    setOff(NO_PATHS);
    setAsking(null);
    // The open close-issue question holds the last thread's ship or pull request step: it is dropped, never run here.
    setAskClose(null);
  }, [tid]);
  // The question is about one view's file, and main refuses while a turn runs.
  useEffect(() => setAsking(null), [scope, prView]);
  useEffect(() => {
    if (running) setAsking(null);
  }, [running]);
  useEffect(() => void refresh(), [refresh, refreshKey, snapAfter, filesRev]);
  useEffect(() => {
    if (!picked) return setDiff('');
    let live = true;
    void window.krypt.gitScopeDiff(tid, scope, picked.path, picked.status).then((d) => {
      if (!live) return;
      setDiff(d);
      setDiffPath(picked.path);
    });
    return () => {
      live = false;
    };
  }, [tid, scope, picked, refreshKey, view]);
  const files = view?.files ?? [];

  // What goes in the commit: every file git lists unless some are unticked, and then only the ticked ones by name.
  const listed = state?.files ?? [];
  const ticked = listed.filter((f) => !off.has(f.path)).map((f) => f.path);
  const allTicked = ticked.length === listed.length;
  const noneTicked = listed.length > 0 && ticked.length === 0;
  const only = allTicked ? undefined : ticked;
  const tick = (path: string, on: boolean): void =>
    setOff((o) => {
      const n = new Set(o);
      if (on) n.delete(path);
      else n.add(path);
      return n;
    });
  const tickAll = (on: boolean): void => setOff(on ? NO_PATHS : new Set(listed.map((f) => f.path)));
  const canPutBack = scope !== 'branch';

  const run = async (what: string, fn: () => Promise<{ ok: boolean; message: string }>, after?: () => void): Promise<void> => {
    setWorking(what);
    // Another thread may be on screen by the time it answers: this refresh is for the thread it
    // was started on, and even calling it would throw away the shown thread's own.
    const same = (): boolean => tidNow.current === tid;
    try {
      const r = await fn();
      toast(r.ok ? 'ok' : 'warn', r.message);
      if (r.ok && same()) after?.();
    } finally {
      setWorking(null);
      if (same()) void refresh();
    }
  };

  const write = async (): Promise<void> => {
    setWorking('write');
    try {
      const r = await window.krypt.gitMessage(tid, only);
      if (tidNow.current !== tid) return;
      if (r.ok) setMessage(r.message);
      else toast('warn', r.message);
    } finally {
      setWorking(null);
    }
  };

  const closeAsk = (): void => {
    setAsking(null);
    askedFrom.current?.focus();
  };
  const putBack = (f: GitFile): void => {
    setAsking(null);
    void run(`discard:${f.path}`, () => window.krypt.gitDiscard(tid, scope, f.path), () => {
      // Its diff is of edits that are gone now.
      setPicked((p) => (p?.path === f.path ? null : p));
      setDiffPath((d) => (d === f.path ? '' : d));
    });
  };

  return (
    <div style={{ width, ...panel.style }} className={cls('glass-card relative z-10 flex h-full min-w-[min(300px,calc(100%-340px))] shrink flex-col overflow-hidden rounded-none', panel.border)}>
      <ResizeHandle side={panel.handle} size={width} set={setWidth} reset={resetWidth} min={300} max={panel.room} label="Changes panel" />
      <PanelHead
        drag
        lead={
          <>
            <div className="shrink-0 pl-1 text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Changes</div>
            {state?.isRepo && <BranchMenu tid={tid} current={state.branch} onDone={() => void refresh()} />}
            {worktree && (
              <span title={`Its own folder: ${worktree.path}`} className="min-w-0 truncate rounded-full border border-krypt-purple/40 bg-krypt-purple/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-violet-200">
                Worktree{worktree.base ? ` off ${worktree.base}` : ''}
              </span>
            )}
          </>
        }
        tools={
          <>
            <button onClick={() => void refresh()} title="Refresh" className="rounded-md p-1 text-krypt-muted hover:bg-white/10 hover:text-white">
              <RefreshCw className={cls('h-3.5 w-3.5', busy && 'animate-spin')} />
            </button>
            <button onClick={onClose} title="Close" className="rounded-md p-1 text-krypt-muted hover:bg-white/10 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </>
        }
      />
      {!state ? null : !state.isRepo ? (
        <div className="p-5 text-sm text-krypt-muted">
          {state.error ? (
            state.error
          ) : (
            <>
              <div>Nothing keeps track of this folder yet. Start a git repository and every edit from then on shows here. Your files stay as they are.</div>
              <button disabled={!!working} onClick={() => void run('init', () => window.krypt.gitInit(tid))} className={cls(ACTION, 'mt-3')} title="Runs git init in this folder. Nothing is added or committed.">
                {working === 'init' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <GitBranch className="h-3.5 w-3.5" />} Start a git repository
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-white/[0.06] px-4 py-2">
            <GlassSegmented<DiffScope | 'pr'>
              size="xs"
              value={showPr ? 'pr' : scope}
              onChange={(v) => {
                setPrView(v === 'pr');
                if (v !== 'pr') setScope(v);
              }}
              options={pr ? [...SCOPES, { value: 'pr', label: 'Pull request', title: `${prRef(pr)}: its checks, reviews and comments` }] : SCOPES}
            />
            {!showPr && view?.against && <span className="min-w-0 flex-1 truncate text-[11px] text-white/35">against {view.against}</span>}
            {!showPr && files.length > 0 && <ReviewButton tid={tid} scope={scope} />}
          </div>
          {!showPr && scope === 'branch' && view?.commits && view.commits.length > 0 && (
            <div className="max-h-[18%] shrink-0 overflow-y-auto border-b border-white/[0.06] py-1">
              {view.commits.map((c) => (
                <div key={c.sha} className="flex items-center gap-2 px-4 py-0.5 text-[11.5px]">
                  <GitCommitHorizontal className="h-3 w-3 shrink-0 text-white/30" />
                  <span className="shrink-0 font-mono text-krypt-purple/80">{c.sha}</span>
                  <span className="truncate text-white/70">{c.subject}</span>
                </div>
              ))}
            </div>
          )}
          {showPr ? (
            <PullRequestView
              tid={tid}
              refreshKey={refreshKey}
              onDiff={() => {
                setPrView(false);
                setScope('branch');
              }}
            />
          ) : files.length === 0 ? (
            <div className="min-h-0 flex-1 p-5 text-sm text-krypt-muted">{view?.note ?? (scope === 'uncommitted' ? 'No changes. The working tree is clean.' : 'No changes.')}</div>
          ) : (
            <>
              {view?.note && <div className="shrink-0 px-4 pt-2 text-[11px] text-amber-200/70">{view.note}</div>}
              {tour && (
                <div className="shrink-0 border-b border-white/[0.06] px-4 py-2">
                  <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted">
                    Tour of the change
                    <button onClick={() => useReview.getState().setTour(tid, null)} title="Dismiss the tour" aria-label="Dismiss the tour" className="ml-auto rounded p-0.5 text-white/40 hover:bg-white/10 hover:text-white">
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                  <ol className="mt-1 space-y-0.5">
                    {tour.map((s, i) => (
                      <li key={s.path}>
                        <button onClick={() => openPath(s.path)} className="flex w-full items-start gap-2 rounded px-1 py-0.5 text-left text-[11.5px] hover:bg-white/[0.04]" title="Show this file">
                          <span className="w-4 shrink-0 text-right font-mono text-white/35">{i + 1}</span>
                          <span className="min-w-0">
                            <span className="block truncate font-mono text-white/60">{s.path}</span>
                            <span className="block text-white/80">{s.text}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </div>
              )}
              {scope === 'uncommitted' && listed.length > 0 && (
                <label className="flex shrink-0 cursor-pointer items-center gap-2 px-4 pt-2 text-[11px] text-white/45 hover:text-white/70" title={allTicked ? 'Leave every file out of the commit' : 'Put every file in the commit'}>
                  <input
                    type="checkbox"
                    className={TICK}
                    aria-label="Every file goes in the commit"
                    ref={(el) => {
                      if (el) el.indeterminate = !allTicked && ticked.length > 0;
                    }}
                    checked={allTicked}
                    onChange={() => tickAll(!allTicked)}
                  />
                  <span>
                    {ticked.length} of {listed.length} {listed.length === 1 ? 'file' : 'files'} in the commit
                  </span>
                </label>
              )}
              <div className="max-h-[30%] shrink-0 overflow-y-auto border-b border-white/[0.06] py-1">
                {files.map((f) => {
                  const notes = comments.filter((c) => c.path === f.path).length;
                  const going = working === `discard:${f.path}`;
                  const open = canPutBack && asking === f.path;
                  return (
                    <div key={f.path} className={cls('group/f font-mono text-[11.5px]', picked?.path === f.path ? 'bg-krypt-purple/15 text-white' : 'text-white/70 hover:bg-white/5')}>
                      <div className={cls('flex items-center gap-2 pl-4', canPutBack ? 'pr-2' : 'pr-4')}>
                        {scope === 'uncommitted' && (
                          <input
                            type="checkbox"
                            className={TICK}
                            title={off.has(f.path) ? 'Left out of the commit' : 'Goes in the commit'}
                            aria-label={`${f.path} goes in the commit`}
                            checked={!off.has(f.path)}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => tick(f.path, e.target.checked)}
                          />
                        )}
                        <button onClick={() => setPicked(f)} className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left">
                          <span className={cls('w-5 shrink-0 font-semibold', STATUS_COLOR[f.status] ?? STATUS_COLOR[f.status[0]] ?? 'text-white/50')}>{f.status === '??' ? 'U' : f.status}</span>
                          <span className="truncate">{f.path}</span>
                          {notes > 0 && (
                            <span className="ml-auto shrink-0 rounded-full bg-white/10 px-1.5 font-sans text-[10px] text-white/70" title="Comments waiting on this file">
                              {notes}
                            </span>
                          )}
                        </button>
                        {canPutBack && (
                          <button
                            disabled={running || !!working}
                            title={running ? 'Stop the agent first' : scope === 'turn' ? 'Put this file back to how it was before the last turn' : 'Put this file back to the last commit'}
                            aria-label={`Put ${f.path} back`}
                            onClick={(e) => {
                              askedFrom.current = e.currentTarget;
                              setPicked(f);
                              setAsking(open ? null : f.path);
                            }}
                            className={cls(
                              'shrink-0 rounded p-1 text-white/45 focus-visible:opacity-100 enabled:hover:bg-white/10 enabled:hover:text-white group-hover/f:opacity-100 disabled:text-white/25',
                              open || going ? 'opacity-100' : 'opacity-0',
                            )}
                          >
                            {going ? <Loader2 className="h-3 w-3 animate-spin" /> : <Undo2 className="h-3 w-3" />}
                          </button>
                        )}
                      </div>
                      {open && <PutBackAsk file={f} scope={scope} onYes={() => putBack(f)} onNo={closeAsk} />}
                    </div>
                  );
                })}
              </div>
              <DiffView tid={tid} path={diffPath} text={diff} />
            </>
          )}
          <ReviewBar tid={tid} onOpen={openPath} />
          <div className="shrink-0 space-y-2 border-t border-white/[0.06] p-3">
            <PrRow tid={tid} />
            {worktree && state.files.length === 0 && state.branch && !state.branch.startsWith('HEAD ') && (
              <div className="text-[11px] leading-relaxed text-white/45">What is committed in this thread goes to branch {state.branch}, not to the project folder. To bring it in, start a thread in the project and ask it to merge {state.branch}.</div>
            )}
            {state.files.length > 0 && (
              <div className="relative">
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  rows={2}
                  placeholder="Commit message"
                  className="input block w-full resize-none py-2 pr-9 font-mono text-[12px]"
                />
                <button onClick={() => void write()} disabled={!!working || noneTicked} title={noneTicked ? 'Tick at least one file first' : allTicked ? 'Write it from the diff (a quick model call)' : 'Write it from the diff of the ticked files (a quick model call)'} className="absolute right-2 top-2 rounded-md p-1 text-krypt-muted hover:bg-white/10 hover:text-krypt-purple disabled:opacity-40">
                  {working === 'write' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                </button>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {state.files.length > 0 && (
                <button
                  disabled={!message.trim() || !!working || running || noneTicked}
                  title={running ? 'Wait for the agent to finish' : noneTicked ? 'Tick at least one file' : !message.trim() ? 'Write a commit message first, or press the sparkle button in the box to have one written' : allTicked ? 'Stage everything and commit' : 'Commit only the ticked files. The others stay as they are, staged or not.'}
                  onClick={() => void run('commit', () => window.krypt.gitCommit(tid, message.trim(), only), () => setMessage(''))}
                  className={cls(ACTION, 'krypt-btn-primary border-0 text-white')}
                >
                  {working === 'commit' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} {allTicked ? 'Commit all' : noneTicked ? 'Commit' : `Commit ${ticked.length} ${ticked.length === 1 ? 'file' : 'files'}`}
                </button>
              )}
              <button disabled={!!working} onClick={() => void run('push', () => window.krypt.gitPush(tid))} className={ACTION} title="Push this branch to origin">
                {working === 'push' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUpFromLine className="h-3.5 w-3.5" />} Push
              </button>
              <button disabled={!!working} onClick={() => withIssue(() => void run('pr', () => window.krypt.gitPullRequest(tid)))} className={ACTION} title="Open the page for a new pull request from this branch">
                <GitPullRequest className="h-3.5 w-3.5" /> Pull request
              </button>
              <button
                disabled={!!working || running || noneTicked}
                onClick={(e) => {
                  const draft = e.shiftKey;
                  withIssue(() => void run('ship', () => window.krypt.gitShip(tid, message.trim(), draft, only), () => setMessage('')));
                }}
                className={ACTION}
                title={
                  running
                    ? 'Wait for the agent to finish'
                    : noneTicked
                      ? 'No file is ticked. Tick one to commit, or use Push and Pull request for what is already committed.'
                      : `Commit ${allTicked ? 'what is here' : 'the ticked files'} (the message is written for you if the box is empty), push, and open the pull request (on GitLab, a merge request). Hold Shift for a draft.`
                }
              >
                {working === 'ship' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />} Commit, push, PR
              </button>
            </div>
            {issue && askClose && (
              <div data-issue-close-ask className="mt-2 rounded-xl border border-white/[0.12] bg-white/[0.03] px-3 py-2.5">
                <div className="text-xs font-semibold text-white/90">Close {issue.ref} when this merges?</div>
                <div className="mt-0.5 text-[11px] leading-relaxed text-white/45">
                  {issue.kind === 'linear'
                    ? 'Closing adds "Closes ' + issue.ref + '" to the pull request. Linear acts on it only when its GitHub or GitLab integration is set up for your workspace.'
                    : 'Closing adds a "Closes" line to the pull request, and the host closes the issue when it merges into the default branch. Otherwise the issue is only mentioned.'}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button className={cls(ACTION, 'krypt-btn-primary border-0 text-white')} onClick={() => answerClose(true)} data-issue-close-yes>
                    Close it
                  </button>
                  <button className={ACTION} onClick={() => answerClose(false)} data-issue-close-no>
                    Only mention it
                  </button>
                  <button className={ACTION} onClick={() => setAskClose(null)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
            {issue && !askClose && closes !== null && (
              <div data-issue-close-line className="mt-2 flex items-center gap-2 text-[11px] text-white/45">
                <span className="min-w-0 truncate">
                  {issue.ref}: {closes ? 'a pull request from here closes it on merge' : 'a pull request from here only mentions it'}
                  {typeof issue.close !== 'boolean' && autoMode ? ' (this thread is on Auto, so you were not asked)' : ''}.
                </span>
                <button className="shrink-0 underline decoration-white/25 underline-offset-2 hover:text-white/75" onClick={() => void window.krypt.issues.setClose(tid, !closes)} data-issue-close-flip>
                  {closes ? 'Only mention it' : 'Close it'}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
