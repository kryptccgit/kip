import { useEffect, useState } from 'react';
import { Check, ChevronDown, CircleAlert, Gauge, Loader2, Files, Repeat2, TrendingUp, Undo2 } from 'lucide-react';
import type { CostGuess, Did, ProjectChecks, ThreadMeta, Verified } from '@shared/types';
import { cls } from '../lib/format';
import { cash } from '../lib/screen';
import { useApp } from '../state/store';
import { TopDialog } from './Loops';
import { BTN, BTN_PRIMARY } from './settings/parts';

// Checked work in the window (electron/verify.ts): the offer and the progress above the message box, the verdict on a
// turn's own line, and the editor for a project's checks. Also the quiet lines for what the app did by itself, and the
// guess at what a message will cost. Nothing here runs a command: the person's yes goes to main with the exact lines.

const SMALL = 'shrink-0 rounded-lg border border-white/10 px-2.5 py-1 font-semibold text-white/80 hover:bg-white/[0.06]';
const DEFAULT_TRIES = 2;

/** Above the message box: checks found and offered, or running now. */
export function CheckBar({ meta }: { meta: ThreadMeta }) {
  const project = useApp((s) => s.projects.find((p) => p.id === meta.projectId)?.name);
  const c = meta.check;
  if (!c) return null;
  if (c.status === 'running')
    return (
      <div role="status" data-checks="running" className="mb-2 flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs text-white/75">
        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-krypt-purple" />
        <span className="min-w-0 flex-1 truncate">
          Checking the work: <span className="font-mono text-white/90">{c.commands[c.step ?? 0]}</span>
          {c.commands.length > 1 ? ` (${(c.step ?? 0) + 1} of ${c.commands.length})` : ''}
        </span>
        <button type="button" onClick={() => void window.krypt.checks.stop(meta.id)} className={SMALL}>
          Stop
        </button>
      </div>
    );
  const set = (on: boolean): void => void window.krypt.checks.set(meta.projectId, { on, commands: c.commands, tries: DEFAULT_TRIES });
  return (
    <div data-checks="offer" className="mb-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs text-white/75">
      <div className="font-semibold text-white">Check the agent&apos;s work in {project ?? 'this project'}?</div>
      <div className="mt-1 leading-relaxed">
        When it changes files, the app runs{' '}
        {c.commands.map((x, i) => (
          <span key={x}>
            {i > 0 && ' then '}
            <span className="rounded bg-white/[0.07] px-1 py-px font-mono text-white/90">{x}</span>
          </span>
        ))}{' '}
        on your computer. What fails goes back to the agent, up to {DEFAULT_TRIES} times.
      </div>
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => set(true)} className="krypt-btn-primary shrink-0 rounded-lg px-3 py-1 font-semibold text-white">
          Turn on
        </button>
        <button type="button" onClick={() => useApp.setState({ showChecks: { pid: meta.projectId } })} className={SMALL}>
          Change
        </button>
        <button type="button" onClick={() => set(false)} className={SMALL}>
          Not here
        </button>
      </div>
    </div>
  );
}

const secs = (ms: number): string => (ms >= 60_000 ? `${Math.floor(ms / 60_000)}m ${Math.floor((ms % 60_000) / 1000)}s` : `${(ms / 1000).toFixed(1)}s`);
/** The verdict in words, for the turn's line and the copied receipt. */
export const verdict = (v: Verified): string =>
  v.ok ? (v.tries ? `Checks passed after ${v.tries} ${v.tries === 1 ? 'fix' : 'fixes'}` : 'Checks passed') : v.unrun ? 'Checks could not run' : v.sent ? 'Checks failed, sent back' : v.steps.length ? 'Checks failed' : 'Still not passing';

/** On a turn's line: how the checks went. Pressed, it shows each command and what the failed one printed. */
export function VerdictButton({ v, open, setOpen }: { v: Verified; open: boolean; setOpen: (o: boolean) => void }) {
  return (
    <button type="button" data-verdict={v.ok ? 'ok' : 'failed'} aria-expanded={open} onClick={() => setOpen(!open)} className={cls('flex items-center gap-1 rounded-md px-1.5 py-0.5 font-semibold hover:bg-white/[0.06]', v.ok ? 'text-emerald-300' : v.sent || v.unrun ? 'text-amber-200' : 'text-rose-300')}>
      {v.ok ? <Check className="h-3 w-3" /> : <CircleAlert className="h-3 w-3" />}
      {verdict(v)}
      <ChevronDown className={cls('h-3 w-3 opacity-60 transition', open && 'rotate-180')} />
    </button>
  );
}

export function VerdictDetail({ v, pid }: { v: Verified; pid?: string }) {
  return (
    <div className="mx-auto mt-2 max-w-2xl rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-xs leading-relaxed text-white/70">
      {v.steps.map((s) => (
        <div key={s.command} className="flex items-center gap-2">
          {s.ok ? <Check className="h-3 w-3 shrink-0 text-emerald-300" /> : <CircleAlert className="h-3 w-3 shrink-0 text-rose-300" />}
          <span className="min-w-0 flex-1 truncate font-mono text-white/85">{s.command}</span>
          <span className="shrink-0 font-mono text-white/45">{secs(s.ms)}</span>
        </div>
      ))}
      {v.output && <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-black/40 p-2.5 font-mono text-[11px] text-white/70">{v.output}</pre>}
      {v.sent && <div className="mt-2">Sent back to the agent to fix.</div>}
      {v.note && <div className="mt-2">Not sent back: {v.note}.</div>}
      {v.task && (
        <div className="mt-2">
          The whole task: {v.task.turns} {v.task.turns === 1 ? 'turn' : 'turns'}, {cash(`$${v.task.cost.toFixed(v.task.cost < 1 ? 3 : 2)}`)} at API prices.
        </div>
      )}
      {pid && (
        <button type="button" onClick={() => useApp.setState({ showChecks: { pid } })} className="mt-2 text-white/50 underline-offset-2 hover:text-white hover:underline">
          Change this project&apos;s checks
        </button>
      )}
    </div>
  );
}

/** What the app sent back to the agent, folded to a line: the person did not write it. */
export function SentBack({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const m = /^[^`]*`([^`]+)` did not pass \((fix \d+ of \d+)\)/.exec(text);
  return (
    <div data-sent-back className="text-xs text-white/60">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex items-center gap-2 rounded-md hover:text-white">
        <Undo2 className="h-3.5 w-3.5 shrink-0 text-amber-200" />
        <span>
          Told the agent <span className="font-mono text-white/80">{m?.[1] ?? 'the checks'}</span> did not pass{m ? `, ${m[2]}` : ''}
        </span>
        <ChevronDown className={cls('h-3 w-3 opacity-60 transition', open && 'rotate-180')} />
      </button>
      {open && <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/30 p-3 font-mono text-[11px] text-white/70">{text}</pre>}
    </div>
  );
}

const DID_ICON: Record<Did, typeof Check> = { up: TrendingUp, loop: Repeat2, cache: Gauge, clash: Files };
/** Something the app did by itself, in one quiet line. */
export function DidLine({ did, text }: { did: Did; text: string }) {
  const Icon = DID_ICON[did] ?? Check;
  return (
    <div role="status" data-did={did} className="flex items-start gap-2 text-xs leading-relaxed text-white/60">
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-krypt-purple" />
      <span className="min-w-0 break-words">{text}</span>
    </div>
  );
}

/** A project's checks: which commands, how many fixes, on or off. Opened with `showChecks` in the store. */
export function ChecksDialog() {
  const show = useApp((s) => s.showChecks);
  return show ? <Editor key={show.pid ?? ''} first={show.pid} /> : null;
}

function Editor({ first }: { first?: string }) {
  // Filtered outside the selector: a new list from inside it is a new value on every read, and React stops the window.
  const all = useApp((s) => s.projects);
  const projects = all.filter((p) => !p.scan && !p.scratch);
  const close = (): void => useApp.setState({ showChecks: null });
  const [pid, setPid] = useState(first ?? projects[0]?.id ?? '');
  const [c, setC] = useState<{ on: boolean; text: string; tries: number } | null>(null);
  const [found, setFound] = useState<string[]>([]);
  useEffect(() => {
    if (!pid) return;
    let live = true;
    setC(null);
    void window.krypt.checks.get(pid).then((r) => {
      if (!live) return;
      setFound(r.found);
      setC({ on: r.now?.on ?? true, text: (r.now?.commands.length ? r.now.commands : r.found).join('\n'), tries: r.now?.tries ?? DEFAULT_TRIES });
    });
    return () => {
      live = false;
    };
  }, [pid]);
  const lines = c?.text.split('\n').map((l) => l.trim()).filter(Boolean) ?? [];
  const save = (): void => {
    if (!c) return;
    const next: ProjectChecks = { on: c.on, commands: lines, tries: c.tries };
    void window.krypt.checks.set(pid, next).then(close);
  };
  const list = projects.some((p) => p.id === pid) ? projects : [...projects, ...all.filter((p) => p.id === pid)];
  return (
    <TopDialog title="Checked work" close={close}>
      <p className="text-sm leading-relaxed text-white/75">When a turn changes files, the app runs these in the project&apos;s folder. What fails goes back to the agent, so done means it passes.</p>
      {!pid ? (
        <p className="mt-4 text-sm text-white/60">Open a project first.</p>
      ) : (
        <>
          <label className="mt-4 block text-xs font-semibold text-white/60">
            Project
            <select className="input mt-1.5 w-full py-2 text-sm font-normal text-white" value={pid} onChange={(e) => setPid(e.target.value)}>
              {list.map((p) => (
                <option key={p.id} value={p.id} className="bg-krypt-panel">
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          {c && (
            <>
              <label className="mt-3 block text-xs font-semibold text-white/60">
                Commands, one per line
                <textarea rows={3} spellCheck={false} className="input mt-1.5 block w-full resize-y py-2 font-mono text-xs font-normal text-white" placeholder="npm test" value={c.text} onChange={(e) => setC({ ...c, text: e.target.value })} />
              </label>
              <div className="mt-1.5 text-xs text-white/50">{found.length ? `Found here: ${found.join(', ')}` : 'Nothing found here by itself. Type the command you would run.'} They run on your computer, as you.</div>
              <div className="mt-4 flex items-center gap-2 text-sm text-white/75">
                Send a failure back
                <select className="input w-auto py-1 text-sm" value={c.tries} onChange={(e) => setC({ ...c, tries: Number(e.target.value) })} aria-label="How many times a failure goes back to the agent">
                  {[0, 1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n} className="bg-krypt-panel">
                      {n === 0 ? 'never, only tell me' : n === 1 ? 'once' : `up to ${n} times`}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mt-1.5 text-xs text-white/50">Each time is one more turn, billed like any other. Your spending ceiling holds.</div>
              <label className="mt-4 flex items-center gap-2 text-sm text-white/85">
                <input type="checkbox" checked={c.on} onChange={(e) => setC({ ...c, on: e.target.checked })} /> On for this project
              </label>
              <div className="mt-5 flex gap-2">
                <button className={BTN_PRIMARY} disabled={c.on && !lines.length} onClick={save}>
                  Save
                </button>
                <button className={BTN} onClick={close}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </>
      )}
    </TopDialog>
  );
}

const KIND_WORDS: Record<string, string> = { fix: 'fixes', build: 'changes like this', tests: 'test-writing tasks', tidy: 'clean-ups', other: 'messages like this' };
const money = (n: number): string => (n < 0.01 ? '$0.01' : `$${n.toFixed(2)}`);
/** In the message box footer while a message is being written: what ones like it have cost here. Nothing when too few have. */
export function CostHint({ tid, text, plan }: { tid: string; text: string; plan: boolean }) {
  const [g, setG] = useState<CostGuess | null>(null);
  const t = text.trim();
  const ask = t.length >= 12 && !t.startsWith('/');
  useEffect(() => {
    if (!ask) return setG(null);
    let live = true;
    const timer = setTimeout(() => void window.krypt.workGuess(tid, t).then((r) => live && setG(r)), 500);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [ask, t, tid]);
  if (!ask || !g) return null;
  const range = money(g.low) === money(g.high) ? `about ${money(g.high)}` : `${money(g.low)} to ${money(g.high)}`;
  return (
    <span data-cost-guess title={`From your last ${g.from} ${g.kind ? KIND_WORDS[g.kind] : 'tasks'} in this project: half of them cost this much, fixes included. A guess, not a limit.${plan ? ' At API prices: your plan covers it.' : ''}`}>
      Usually {cash(range)}
    </span>
  );
}
