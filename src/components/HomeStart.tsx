import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, GitBranch, Zap } from 'lucide-react';
import { KIP, type CutOff, type ThreadMeta } from '@shared/types';
import { useApp } from '../state/store';
import { STARTERS } from '../lib/simple';
import { cls, timeAgo } from '../lib/format';

// The home screen's "pick up where you left off" and the starters in an empty thread. Both read what the window
// already holds (and, for starters, the thread's git status); neither sends anything.

const at = (ms: number): string => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/** Under the home card: what waits on you first, then the latest threads, then automations in one line. */
export function PickUp() {
  const threads = useApp((s) => s.threads);
  const projects = useApp((s) => s.projects);
  const needs = useApp((s) => s.needs);
  const running = useApp((s) => s.running);
  const automations = useApp((s) => s.automations);
  const select = useApp((s) => s.selectThread);
  const openAutomations = useApp((s) => s.setShowAutomations);
  // Turns the app's last close cut off (the execution journal): main lists them and says when the list changes.
  const [cut, setCut] = useState<CutOff[]>([]);
  useEffect(() => {
    void window.krypt.cutOff().then(setCut);
    return window.krypt.onCutOff(setCut);
  }, []);

  const { waiting, recent } = useMemo(() => {
    const now = Date.now();
    const shown = (t: ThreadMeta): boolean => !t.side && !t.settledAt && t.projectId !== KIP && !(t.snoozeUntil && t.snoozeUntil > now);
    const list = threads.filter(shown).sort((a, b) => b.updatedAt - a.updatedAt);
    const cutIds = new Set(cut.map((c) => c.tid));
    const waiting = list.filter((t) => needs[t.id] && !cutIds.has(t.id)).slice(0, 4);
    // Everything working now, then the latest few.
    const rest = list.filter((t) => !needs[t.id] && !cutIds.has(t.id));
    const recent = [...rest.filter((t) => running[t.id]).slice(0, 5), ...rest.filter((t) => !running[t.id]).slice(0, 3)];
    return { waiting, recent };
  }, [threads, needs, cut, running]);

  const auto = useMemo(() => {
    const on = automations.filter((a) => a.enabled);
    const busy = automations.filter((a) => a.runs.some((r) => r.status === 'running')).length;
    const asks = automations.filter((a) => a.runs.some((r) => r.status === 'waiting')).length;
    const next = on.map((a) => ({ a, t: a.nextRun ?? 0 })).filter((x) => x.t > Date.now()).sort((x, y) => x.t - y.t)[0];
    return { on: on.length, busy, asks, next };
  }, [automations]);

  if (!cut.length && !waiting.length && !recent.length && !auto.on && !auto.busy && !auto.asks) return null;
  const projectName = (pid: string): string => projects.find((p) => p.id === pid)?.name ?? '';

  const row = (t: ThreadMeta, needsYou: boolean) => (
    <button
      key={t.id}
      onClick={() => void select(t.id)}
      className="group flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition hover:bg-white/[0.05]"
    >
      <span
        className={cls('h-1.5 w-1.5 shrink-0 rounded-full', needsYou ? 'bg-amber-400' : running[t.id] ? 'animate-pulse bg-krypt-purple' : t.unread ? 'bg-white' : 'bg-white/20')}
      />
      <span className="min-w-0 flex-1">
        <span className={cls('block truncate text-sm', needsYou || t.unread ? 'font-semibold text-white' : 'text-white/80')}>{t.title || 'New thread'}</span>
        <span className="block truncate text-[11px] text-white/40">
          {needsYou ? 'Waiting for you' : running[t.id] ? 'Working' : timeAgo(new Date(t.updatedAt).toISOString())}
          {projectName(t.projectId) ? ` · ${projectName(t.projectId)}` : ''}
        </span>
      </span>
      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/25 transition group-hover:text-white/70" />
    </button>
  );

  return (
    <div className="no-drag mt-8 border-t border-white/[0.07] pt-5">
      <div className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-white/40">Pick up where you left off</div>
      {cut.length > 0 && (
        <div className="mb-2 rounded-xl border border-amber-400/20 bg-amber-400/[0.04] p-1">
          <div className="px-2.5 pb-1 pt-1.5 text-[11px] text-amber-200/80">
            {cut.length === 1 ? 'This thread was working when the app last closed, so its turn was cut off.' : 'These threads were working when the app last closed, so their turns were cut off.'}
          </div>
          {cut.map((c) => (
            <div key={c.tid} className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 hover:bg-white/[0.04]">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
              <button onClick={() => void select(c.tid)} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm font-semibold text-white">{c.title || 'New thread'}</span>
                <span className="block truncate text-[11px] text-white/40">
                  Cut off {timeAgo(new Date(c.at).toISOString())}
                  {c.project ? ` · ${c.project}` : ''}
                </span>
              </button>
              <button
                onClick={() => void window.krypt.carryOn(c.tid).then(() => select(c.tid))}
                title="Tell it the app closed mid-turn and to carry on from where it stopped"
                className="shrink-0 rounded-lg border border-white/10 px-2.5 py-1 text-xs text-white/85 hover:bg-white/[0.08]"
              >
                Carry on
              </button>
              <button onClick={() => void window.krypt.dismissCutOff(c.tid)} title="Leave it as it is" className="shrink-0 rounded-lg px-2 py-1 text-xs text-white/45 hover:bg-white/[0.06] hover:text-white/80">
                Dismiss
              </button>
            </div>
          ))}
        </div>
      )}
      {waiting.length > 0 && <div className="mb-1">{waiting.map((t) => row(t, true))}</div>}
      {recent.map((t) => row(t, false))}
      {(auto.on > 0 || auto.busy > 0 || auto.asks > 0) && (
        <button onClick={() => openAutomations(true)} className="group mt-1 flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-xs text-white/55 transition hover:bg-white/[0.05] hover:text-white/85">
          <Zap className={cls('h-3.5 w-3.5 shrink-0', auto.asks ? 'text-amber-400' : auto.busy ? 'text-emerald-400' : 'text-krypt-purple')} />
          <span className="min-w-0 flex-1 truncate">
            {[
              auto.asks ? `${auto.asks} ${auto.asks === 1 ? 'run waits' : 'runs wait'} for you` : '',
              auto.busy ? `${auto.busy} running` : '',
              auto.next ? `next: ${auto.next.a.name} at ${at(auto.next.t)}` : auto.on ? `${auto.on} on` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/25 transition group-hover:text-white/70" />
        </button>
      )}
    </div>
  );
}

interface Idea {
  label: string;
  text: string;
  /** Shown under the label instead of the text. */
  note?: string;
}

/** A scratch chat starts in an empty folder of its own: nothing there to explain, test or review yet. */
const SCRATCH_IDEAS: Idea[] = [
  { label: 'Ask a question', text: 'Explain ', note: 'You finish the sentence.' },
  { label: 'Write a quick script', text: 'Write a script here that ', note: 'You finish the sentence.' },
  { label: 'Try an idea', text: 'Make a small working version of this idea here, then tell me how to run it: ', note: 'You finish the sentence.' },
  { label: 'Start a new project', text: 'Set up a new project in this folder: ', note: 'You finish the sentence.' },
];

/** Ideas from the project itself: work in progress first, then what fits a folder like this one. */
function ideasFor(git: { isRepo: boolean; branch: string; files: number; empty?: boolean } | null, scratch?: boolean): Idea[] {
  if ((scratch || git?.empty) && !git?.files) return SCRATCH_IDEAS;
  const out: Idea[] = [];
  if (git?.isRepo && git.files > 0) {
    const on = git.branch ? ` on ${git.branch}` : '';
    out.push({
      label: 'Finish what is in progress',
      text: `There are uncommitted changes${on} (${git.files} ${git.files === 1 ? 'file' : 'files'}). Read them, tell me in two lines what they were for, then finish that change and run the tests.`,
      note: `${git.files} changed ${git.files === 1 ? 'file' : 'files'}${on}`,
    });
    out.push({ label: 'Review my changes', text: 'Look at my uncommitted changes and tell me what could break. Change nothing.' });
  } else if (git?.isRepo) {
    out.push({ label: 'Check the last commits', text: 'Read the last five commits and look for bugs or loose ends they left. List what you find, most serious first. Change nothing.' });
  }
  out.push(STARTERS.find((s) => s.label === 'Explain this project')!);
  for (const s of STARTERS) if (!out.some((o) => o.label === s.label) && s.label !== 'Review my changes') out.push(s);
  return out;
}

/** An empty thread: Kip's greeting sits above; these put words in the message box, never send. */
export function ThreadStarters({ tid, count }: { tid: string; count: number }) {
  const setDraft = useApp((s) => s.setDraft);
  const scratch = useApp((s) => s.projects.find((p) => p.id === s.threads.find((t) => t.id === tid)?.projectId)?.scratch);
  const [git, setGit] = useState<{ isRepo: boolean; branch: string; files: number; empty?: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    window.krypt
      .gitStatus(tid)
      .then((g) => live && setGit({ isRepo: g.isRepo, branch: g.branch, files: g.files.length, empty: g.empty }))
      .catch(() => live && setGit({ isRepo: false, branch: '', files: 0 }));
    return () => {
      live = false;
    };
  }, [tid]);
  const ideas = ideasFor(git, scratch).slice(0, count);
  return (
    <div className={cls('no-drag mt-6 grid gap-2 text-left', count > 3 ? 'grid-cols-2' : 'grid-cols-3')}>
      {ideas.map((s, i) => (
        <button
          key={s.label}
          onClick={() => setDraft(tid, s.text)}
          className={cls(
            'flex flex-col rounded-xl border bg-white/[0.02] px-3.5 py-2.5 text-left transition hover:border-white/25 hover:bg-white/[0.05]',
            i === 0 && git?.files ? 'border-krypt-purple/35' : 'border-white/10',
          )}
        >
          <div className="flex items-center gap-1.5 text-sm font-semibold text-white/90">
            {i === 0 && !!git?.files && <GitBranch className="h-3.5 w-3.5 shrink-0 text-krypt-purple" />}
            <span className="truncate">{s.label}</span>
          </div>
          <div className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-white/45">{s.note ?? (s.text.endsWith(': ') ? 'You finish the sentence.' : s.text)}</div>
        </button>
      ))}
    </div>
  );
}
