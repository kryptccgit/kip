import { useMemo, useState } from 'react';
import { ArrowRightLeft, Play, Square, Users } from 'lucide-react';
import type { CrewTask, ThreadMeta } from '@shared/types';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { dayTime, waitsUntil } from '../lib/waitText';

// A thread's team, above its transcript: the teammates it handed work to,
// each with its task's state and Stop, Resume and Reassign. A teammate's
// own thread shows who it works for instead.

const DOT: Record<CrewTask['status'], string> = { working: 'bg-krypt-purple animate-pulse', done: 'bg-emerald-400', failed: 'bg-rose-400', stopped: 'bg-white/30', reassigned: 'bg-white/20' };
const WORD: Record<CrewTask['status'], string> = { working: 'working', done: 'done', failed: 'failed', stopped: 'stopped', reassigned: 'moved on' };

export function TeamBar({ meta }: { meta: ThreadMeta }) {
  const threads = useApp((s) => s.threads);
  const members = useMemo(() => threads.filter((t) => t.crew?.lead === meta.id && t.crew.status !== 'reassigned'), [threads, meta.id]);
  const lead = meta.crew ? threads.find((t) => t.id === meta.crew!.lead) : undefined;
  const select = useApp((s) => s.selectThread);
  if (!members.length && !meta.crew) return null;
  return (
    <div className="mx-auto w-full max-w-[860px] px-8 pt-3">
      {meta.crew && (
        <div className="flex items-center gap-2 text-[11px] text-white/45">
          <Users className="h-3.5 w-3.5 shrink-0 text-krypt-purple" />
          <span className="min-w-0 truncate">
            Teammate of{' '}
            {lead ? (
              <button onClick={() => void select(lead.id)} className="font-semibold text-white/75 hover:text-white">
                {lead.title}
              </button>
            ) : (
              'a thread that was deleted'
            )}
            : its answer goes back there when it finishes.
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            <span className={cls('h-1.5 w-1.5 rounded-full', DOT[meta.crew.status])} /> {WORD[meta.crew.status]}
          </span>
        </div>
      )}
      {members.length > 0 && (
        <div className="glass-card rounded-xl px-3 py-2">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted">
            <Users className="h-3 w-3" /> Team
          </div>
          <div className="space-y-0.5">
            {members.map((t) => (
              <Member key={t.id} t={t} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Member({ t }: { t: ThreadMeta }) {
  const running = useApp((s) => !!s.running[t.id]);
  const all = useApp((s) => s.providers);
  const providers = useMemo(() => all.filter((p) => p.enabled), [all]);
  const select = useApp((s) => s.selectThread);
  const toast = useApp((s) => s.toast);
  const [busy, setBusy] = useState(false);
  const c = t.crew!;
  const until = waitsUntil(t.wait);
  const agent = providers.find((p) => p.id === (t.provider ?? 'claude'));
  const act = (fn: () => Promise<unknown>): void => {
    setBusy(true);
    void fn().finally(() => setBusy(false));
  };
  const btn = 'no-drag flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-white/50 hover:bg-white/10 hover:text-white disabled:opacity-40';
  return (
    <div className="group flex items-center gap-2 rounded-lg px-1 py-1 text-xs">
      <span className={cls('h-1.5 w-1.5 shrink-0 rounded-full', DOT[c.status])} title={WORD[c.status]} />
      <button onClick={() => void select(t.id)} className="min-w-0 flex-1 truncate text-left text-white/85 hover:text-white" title={c.task}>
        {t.title}
        <span className="ml-2 text-white/35">
          {agent?.kind === 'acp' ? agent.name : t.model.replace(/^claude-/, '')} · {running ? 'working' : until && until > Date.now() ? `waits until ${dayTime(until)}` : WORD[c.status]}
        </span>
      </button>
      {c.status === 'working' ? (
        <button disabled={busy} onClick={() => act(() => window.krypt.crew.stop(t.id))} className={btn} title="Stop this task. Its lead is told not to wait for it.">
          <Square className="h-3 w-3" /> Stop
        </button>
      ) : c.status !== 'done' ? (
        <button disabled={busy} onClick={() => act(() => window.krypt.crew.resume(t.id))} className={btn} title="Carry on with the task">
          <Play className="h-3 w-3" /> Resume
        </button>
      ) : null}
      <label className={cls(btn, 'relative cursor-pointer')} title="Move this task to a new thread on another agent">
        <ArrowRightLeft className="h-3 w-3" /> Reassign
        <select
          disabled={busy}
          value=""
          onChange={(e) => {
            const pid = e.target.value;
            if (!pid) return;
            act(async () => {
              const r = await window.krypt.crew.reassign(t.id, pid);
              if (r.error) toast('warn', r.error);
              else toast('ok', `Moved to ${providers.find((p) => p.id === pid)?.name ?? 'another agent'}.`);
            });
          }}
          className="absolute inset-0 cursor-pointer opacity-0"
        >
          <option value="">Reassign to…</option>
          {[...providers].sort((a, b) => a.name.localeCompare(b.name)).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
