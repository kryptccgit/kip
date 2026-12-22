import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Square, Workflow } from 'lucide-react';
import type { BackgroundTask, ThreadMeta } from '@shared/types';
import { cls } from '../lib/format';

// Claude Code's background work in this thread (shells started with run_in_background, monitors, subagents): what is
// alive now, the end of a shell's output, and a Stop for each. The list is Claude Code's own (meta.tasks). Another
// agent's commands are listed too: ACP can't stop one of them, so Stop there closes the agent (acp.stopCommands).

const KIND: Record<string, string> = { acp_command: 'Command', local_bash: 'Shell', local_agent: 'Agent', monitor: 'Monitor', local_workflow: 'Workflow', mcp_task: 'Tool task' };
const kindOf = (t: BackgroundTask): string => (t.type === 'local_agent' && t.agent ? `Agent · ${t.agent}` : KIND[t.type] ?? t.type.replace(/_/g, ' '));
/** Only shells and monitors have output Claude Code can hand back. */
const hasOutput = (t: BackgroundTask): boolean => !['local_agent', 'local_workflow', 'mcp_task'].includes(t.type);

function Job({ tid, t }: { tid: string; t: BackgroundTask }) {
  const [open, setOpen] = useState(false);
  const [out, setOut] = useState<{ output: string; truncated: boolean } | null | undefined>(undefined);
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!open) return;
    let live = true;
    const read = (): void =>
      void window.krypt.taskOutput(tid, t.id).then((r) => live && setOut(r)).catch(() => live && setOut(null));
    read();
    // While it runs, the tail moves: look again every two seconds while the row is open.
    const timer = setInterval(read, 2000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [open, tid, t.id]);
  return (
    <div className="rounded-lg px-1.5 py-1 hover:bg-white/[0.03]">
      <div className="flex items-center gap-2 text-xs">
        {hasOutput(t) ? (
          <button onClick={() => setOpen(!open)} className="shrink-0 text-white/40 hover:text-white" title={open ? 'Hide output' : 'Show output'}>
            {open ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
        ) : (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-krypt-purple" />
        )}
        <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-white/55">{kindOf(t)}</span>
        <span className="min-w-0 flex-1 truncate text-white/80" title={t.description}>
          {t.description || t.id}
        </span>
        <button
          disabled={stopping}
          onClick={() => {
            setStopping(true);
            void window.krypt.stopTask(tid, t.id).then((ok) => !ok && setStopping(false)).catch(() => setStopping(false));
          }}
          className="flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-white/45 hover:bg-white/10 hover:text-rose-200 disabled:opacity-40"
          title={t.type === 'acp_command' ? 'Closes the agent and everything it has running. Your conversation is kept.' : 'Stop this one'}
        >
          <Square className="h-3 w-3" /> {stopping ? 'Stopping' : 'Stop'}
        </button>
      </div>
      {open && (
        <pre className="mt-1 max-h-[200px] overflow-auto whitespace-pre-wrap break-words rounded-md border border-white/10 bg-black/40 p-2 font-mono text-[11px] leading-relaxed text-white/70">
          {out === undefined ? 'Reading…' : out === null ? 'There is no output to show for this one.' : (out.truncated ? '… (the last 8 KB)\n' : '') + (out.output.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').replace(/^\s+/, '') || 'Nothing written yet.')}
        </pre>
      )}
    </div>
  );
}

export function BackgroundJobs({ meta }: { meta: ThreadMeta }) {
  const tasks = meta.tasks ?? [];
  const [open, setOpen] = useState(false);
  if (!tasks.length) return null;
  return (
    <div className="glass-card mb-2 rounded-xl p-1.5">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-1.5 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted hover:text-white">
        <Workflow className="h-3 w-3" /> In the background · {tasks.length}
        <span className="ml-auto normal-case tracking-normal text-white/35">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && <div className={cls('mt-1 space-y-0.5')}>{tasks.map((t) => <Job key={t.id} tid={meta.id} t={t} />)}</div>}
    </div>
  );
}
