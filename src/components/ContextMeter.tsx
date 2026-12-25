import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MoveChoice, ThreadMeta } from '@shared/types';
import { useApp } from '../state/store';
import { CheckBar } from './Checks';
import { cls } from '../lib/format';
import { threadPick } from '../lib/models';
import { useSimple } from '../lib/simple';
import { autoLabel } from '../lib/threadPick';
import { choiceText, waitLine } from '../lib/waitText';

// The context meter in the composer's footer, and the note that shows when a
// long conversation has left the prompt cache. Numbers come from Claude
// Code's own count after each turn (runner.contextAfter).

const k = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}k` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

/** A conversation this long is worth a word before it is sent again at full price. */
const COLD_MIN_TOKENS = 60_000;

function compact(tid: string): void {
  void window.krypt.send(tid, '/compact', []);
}

export function ContextMeter({ meta, running }: { meta: ThreadMeta; running: boolean }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ left: number; bottom: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const newThread = useApp((s) => s.newThread);
  const c = meta.context;
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent): void => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        // Closes this only: marked as used, and caught first, so the thread behind doesn't also stop its turn.
        e.preventDefault();
      } else if ((e.target as HTMLElement).closest('[data-context-meter]')) return;
      setOpen(false);
    };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', close, true);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', close, true);
    };
  }, [open]);
  if (!c || c.max <= 0) return null;
  const pct = Math.round((c.used / c.max) * 100);
  const parts = c.parts ?? [];
  const top = Math.max(...parts.map((p) => p.tokens), 1);
  const canCompact = !running && !!meta.sessionId && (meta.commands ?? []).some((x) => x.name === 'compact');
  return (
    <>
      <button
        ref={btn}
        type="button"
        data-context-meter
        title="What fills the model's window"
        onClick={() => {
          const r = btn.current!.getBoundingClientRect();
          setAt({ left: Math.max(12, r.right - 320), bottom: window.innerHeight - r.top + 8 });
          setOpen((v) => !v);
        }}
        className={cls('rounded px-1 font-mono hover:bg-white/[0.06] hover:text-white/70', pct >= 85 ? 'text-amber-300/80' : '')}
      >
        context {pct}%
      </button>
      {open &&
        at &&
        createPortal(
          <div data-context-meter className="glass-card fixed z-50 w-[320px] rounded-xl p-3.5 text-xs" style={{ left: at.left, bottom: at.bottom }}>
            <div className="flex items-baseline justify-between">
              <div className="font-semibold text-white">Context</div>
              <div className="font-mono text-white/60">
                {k(c.used)} of {k(c.max)}
              </div>
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
              <div className={cls('h-full rounded-full', pct >= 85 ? 'bg-amber-300/80' : 'bg-white/60')} style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
            {parts.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {parts.map((p) => (
                  <div key={p.name}>
                    <div className="flex justify-between gap-3 text-white/70">
                      <span className="truncate">{p.name}</span>
                      <span className="shrink-0 font-mono text-white/45">{k(p.tokens)}</span>
                    </div>
                    <div className="mt-0.5 h-[3px] rounded-full bg-white/[0.06]">
                      <div className="h-full rounded-full bg-white/35" style={{ width: `${Math.max(2, (p.tokens / top) * 100)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-3 leading-relaxed text-white/45">
              Every step sends all of this again. The cache bills it at a tenth or less while the conversation is warm{meta.cacheMs ? ` (${meta.cacheMs >= 3_600_000 ? 'an hour' : `${Math.round(meta.cacheMs / 60_000)} minutes`} here)` : ''}. Older turns are summarized automatically when the window
              fills.
            </div>
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={!canCompact}
                title={canCompact ? 'Summarize the older turns now. The next message sends the summary, not the whole conversation.' : running ? 'Wait for the turn to end.' : 'Send a message first.'}
                onClick={() => {
                  setOpen(false);
                  compact(meta.id);
                }}
                className="rounded-lg border border-white/10 px-2.5 py-1 font-semibold text-white/80 hover:bg-white/[0.06] disabled:opacity-40"
              >
                Compact now
              </button>
              <button
                type="button"
                title="Start over in a new thread in this project. This one stays."
                onClick={() => {
                  setOpen(false);
                  void newThread(meta.projectId);
                }}
                className="rounded-lg border border-white/10 px-2.5 py-1 font-semibold text-white/80 hover:bg-white/[0.06]"
              >
                New thread
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Ask the goal editor above the message box to open (the palette and /goal do). */
export const openGoalEditor = (tid: string, text = ''): void => void window.dispatchEvent(new CustomEvent('krypt:goal', { detail: { tid, text } }));

/** A thread's goal: what it is, which turn it is on, and pause, carry on or clear. Also where one is written. */
function GoalBar({ meta }: { meta: ThreadMeta }) {
  const toast = useApp((s) => s.toast);
  const turns = useApp((s) => s.settings.goalTurns ?? 5);
  const [edit, setEdit] = useState<{ text: string; check: string; attempts: number } | null>(null);
  const g = meta.goal;
  useEffect(() => {
    const on = (e: Event): void => {
      const d = (e as CustomEvent<{ tid: string; text: string }>).detail;
      if (d.tid === meta.id) setEdit({ text: d.text || g?.text || '', check: g?.check ?? '', attempts: g?.attempts ?? turns });
    };
    window.addEventListener('krypt:goal', on);
    return () => window.removeEventListener('krypt:goal', on);
  }, [meta.id, g?.text, g?.check, g?.attempts, turns]);
  const BTN = 'shrink-0 rounded-lg border border-white/10 px-2.5 py-1 font-semibold text-white/80 hover:bg-white/[0.06] disabled:opacity-40';
  const tell = (p: Promise<string | null>): void => void p.then((err) => err && toast('warn', err));
  if (edit) {
    const start = (): void => {
      tell(window.krypt.goal.set(meta.id, { text: edit.text, check: edit.check, attempts: edit.attempts }));
      setEdit(null);
    };
    return (
      <div className="mb-2 space-y-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-xs text-white/75">
        <div className="font-semibold text-white">Goal: the agent keeps taking turns until this is done</div>
        <textarea autoFocus rows={2} className="input block w-full resize-none py-1.5 text-sm" placeholder="All tests pass and the linter is clean" value={edit.text} onChange={(e) => setEdit({ ...edit, text: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && edit.text.trim() && start()} />
        <div className="flex flex-wrap items-center gap-2">
          <input className="input min-w-[200px] flex-1 py-1 font-mono text-xs" spellCheck={false} placeholder="Check command, optional: npm test" title="Runs in the thread's folder after each turn. The goal is met when it exits with 0. Empty: the agent says when it is done." value={edit.check} onChange={(e) => setEdit({ ...edit, check: e.target.value })} />
          <span className="text-white/45">up to</span>
          <input type="number" min={1} max={20} className="input w-[64px] py-1 text-xs" value={edit.attempts} onChange={(e) => setEdit({ ...edit, attempts: Math.min(20, Math.max(1, parseInt(e.target.value, 10) || 1)) })} />
          <span className="text-white/45">turns</span>
          <button type="button" onClick={() => setEdit(null)} className={BTN}>
            Cancel
          </button>
          <button type="button" disabled={!edit.text.trim()} onClick={start} className={BTN}>
            Start
          </button>
        </div>
        <div className="text-[11px] text-white/40">Each turn is billed like any other. Stop pauses the goal. {edit.check ? 'The check command runs on your computer, as you.' : 'With no check command, the agent says when it is done.'}</div>
      </div>
    );
  }
  if (!g) return null;
  const head = g.status === 'met' ? 'Goal met' : g.status === 'gaveUp' ? `Goal not met after ${g.tries} ${g.tries === 1 ? 'turn' : 'turns'}` : g.status === 'paused' ? 'Goal paused' : g.out && meta.wait ? 'Goal waits for a limit to reset' : g.team ? 'Goal waits for its teammates' : `Goal, turn ${g.tries} of ${g.attempts}`;
  return (
    <div className="mb-2 flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs text-white/75">
      <span className="min-w-0 flex-1 truncate" title={`${g.text}${g.check ? `\nCheck: ${g.check}` : ''}${g.note ? `\n${g.note}` : ''}`}>
        <b className={g.status === 'met' ? 'text-emerald-200' : g.status === 'gaveUp' ? 'text-amber-200' : 'text-white'}>{head}</b>: {g.text}
        {g.note && g.status !== 'met' ? <span className="text-white/45"> · {g.note}</span> : null}
      </span>
      {g.status === 'on' && (
        <button type="button" onClick={() => void window.krypt.goal.pause(meta.id)} className={BTN}>
          Pause
        </button>
      )}
      {(g.status === 'paused' || g.status === 'gaveUp') && (
        <button type="button" onClick={() => tell(window.krypt.goal.resume(meta.id))} className={BTN} title={g.status === 'gaveUp' ? `Another ${g.attempts} turns` : 'Carry on toward it'}>
          Carry on
        </button>
      )}
      <button type="button" onClick={() => void window.krypt.goal.clear(meta.id)} className={BTN}>
        {g.status === 'met' ? 'Dismiss' : 'Clear'}
      </button>
    </div>
  );
}

export function ThreadNotes(props: { meta: ThreadMeta; running: boolean }) {
  return (
    <>
      <GoalBar meta={props.meta} />
      <CheckBar meta={props.meta} />
      <OtherNotes {...props} />
    </>
  );
}

/**
 * The thread hit a limit and waits for it: when it carries on, and the AIs it could carry on with now. Main decides who
 * those are (runner.moveChoices). Once the person picked another model themselves, it only asks whether to go on.
 */
function WaitBar({ meta, now }: { meta: ThreadMeta; now: number }) {
  const w = meta.wait!;
  const providers = useApp((s) => s.providers);
  const limits = useApp((s) => s.limits);
  const toast = useApp((s) => s.toast);
  const simple = useSimple();
  const [choices, setChoices] = useState<MoveChoice[]>([]);
  const [always, setAlways] = useState(false);
  const [busy, setBusy] = useState(false);
  // Asked again when something else runs out or is turned on: a button must not lead to an AI that is out.
  useEffect(() => {
    if (w.moved) return setChoices([]);
    let live = true;
    void window.krypt.moveChoices(meta.id).then((c) => live && setChoices(c), () => undefined);
    return () => {
      live = false;
    };
  }, [meta.id, w.moved, w.until, limits, providers]);
  const act = (p: Promise<string | null>): void => {
    setBusy(true);
    void p
      .catch((e) => (e as Error).message)
      .then((err) => err && toast('warn', err))
      .finally(() => setBusy(false));
  };
  const moveOn = async (c: MoveChoice): Promise<string | null> => {
    const err = await window.krypt.moveOn(meta.id, c.key);
    if (err || !always) return err;
    // Read now: the list may have changed while it moved.
    const s = useApp.getState();
    if (!s.settings.failover.includes(c.key)) await s.saveSettings({ failover: [...s.settings.failover, c.key] });
    return null;
  };
  const on = threadPick(meta, providers);
  const BTN = 'shrink-0 rounded-lg border border-white/10 px-2.5 py-1 font-semibold text-white/80 hover:bg-white/[0.06] disabled:opacity-40';
  return (
    <div data-wait className="mb-2 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs text-white/75">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1" title={w.moved ? undefined : w.why}>
          {waitLine(w, autoLabel(w.key ?? on, providers), autoLabel(on, providers), now)}
        </span>
        {w.moved ? (
          <>
            <button type="button" disabled={busy} onClick={() => act(window.krypt.carryOnNow(meta.id))} className={BTN}>
              Carry on
            </button>
            {/* A goal or a job that waits for this thread has to hear that it does not go on. */}
            <button type="button" onClick={() => void window.krypt.cancelWait(meta.id)} className="shrink-0 text-white/45 hover:text-white/80" title="Leave the task where it stopped">
              Not now
            </button>
          </>
        ) : (
          <button type="button" onClick={() => void window.krypt.cancelWait(meta.id)} className={BTN}>
            Stop waiting
          </button>
        )}
      </div>
      {choices.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {choices.map((c) => (
            <button key={c.key} type="button" disabled={busy} onClick={() => act(moveOn(c))} className={cls(BTN, 'max-w-full truncate')}>
              {choiceText(c)}
            </button>
          ))}
          {/* Simple has no page to take a backup off again. */}
          {!simple && (
            <label className="flex items-center gap-1.5 text-[11px] text-white/45" title="Adds the AI you press to your backups. A thread that runs out then moves to it by itself. Change the list in Settings, General.">
              <input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} /> Do this from now on
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Above the message box: the thread is waiting for a usage limit to reset, or
 * its long conversation has left the prompt cache, so the next message sends
 * all of it again at full price.
 */
function OtherNotes({ meta, running }: { meta: ThreadMeta; running: boolean }) {
  const [now, setNow] = useState(Date.now());
  const [hidden, setHidden] = useState<string | null>(null);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (meta.wait) return <WaitBar key={meta.id} meta={meta} now={now} />;
  const c = meta.context;
  const key = `${meta.id}:${meta.updatedAt}`;
  const idle = now - meta.updatedAt;
  if (running || !c || !meta.cacheMs || c.used < COLD_MIN_TOKENS || idle < meta.cacheMs || hidden === key) return null;
  const canCompact = (meta.commands ?? []).some((x) => x.name === 'compact');
  return (
    <div className="mb-2 flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs text-white/75">
      <span className="min-w-0 flex-1">
        This conversation left the cache: the next message sends all {k(c.used)} tokens again at full price.{canCompact ? ' Compacting reads it all once too, but what follows is smaller: worth it if there is more to do here.' : ''}
      </span>
      {canCompact && (
        <button type="button" onClick={() => compact(meta.id)} className="shrink-0 rounded-lg border border-white/10 px-2.5 py-1 font-semibold text-white/80 hover:bg-white/[0.06]">
          Compact first
        </button>
      )}
      <button type="button" onClick={() => setHidden(key)} className="shrink-0 text-white/45 hover:text-white/80" title="Hide until the next turn">
        Hide
      </button>
    </div>
  );
}
