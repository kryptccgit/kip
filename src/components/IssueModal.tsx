import { useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleDot, ExternalLink, Loader2, X } from 'lucide-react';
import { KIP, type IssuePreview, type ThreadMeta } from '@shared/types';
import { useApp } from '../state/store';
import { projectPicks } from '../lib/newThread';
import { GlassPanel } from './glass/GlassPanel';
import { GLASS_TINTS } from './glass/glassPresets';
import { BTN, BTN_PRIMARY } from './settings/parts';
import { useEscape } from './ui';

// "Thread from an issue" (the Issue threads plugin). The person types an issue's address; main reads it with their
// own token (electron/issues.ts) and answers with what it found, to look at before a thread is made. The issue's text
// never comes to the window: only its title, state and labels, shown as plain text.

const HOST: Record<IssuePreview['kind'], string> = { github: 'GitHub', gitlab: 'GitLab', linear: 'Linear' };

export function IssueModal() {
  const show = useApp((s) => s.showIssue);
  if (!show) return null;
  return createPortal(<Issue />, document.body);
}

function Issue() {
  const close = (): void => useApp.getState().setShowIssue(false);
  const projects = projectPicks(useApp((s) => s.projects), useApp((s) => s.threads));
  const first = useApp((s) => {
    const t = s.threads.find((x) => x.id === s.activeThreadId);
    return t && t.projectId !== KIP && s.projects.some((p) => p.id === t.projectId) ? t.projectId : (s.projects[0]?.id ?? '');
  });
  const [pid, setPid] = useState(first);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState<'read' | 'start' | null>(null);
  const [found, setFound] = useState<{ for: string; preview: IssuePreview } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEscape(close);

  const typed = input.trim();
  const key = `${pid}\n${typed}`;
  const preview = found && found.for === key ? found.preview : null;

  const read = async (): Promise<void> => {
    if (!typed || !pid || busy) return;
    setBusy('read');
    setError(null);
    const r = await window.krypt.issues.preview(pid, typed);
    setBusy(null);
    if (r.preview) setFound({ for: key, preview: r.preview });
    else setError(r.error ?? 'The issue could not be read.');
  };
  const start = async (): Promise<void> => {
    if (!preview || busy) return;
    setBusy('start');
    setError(null);
    const err = await useApp.getState().threadFromIssue(pid, typed);
    setBusy(null);
    if (err) setError(err);
    else close();
  };

  return (
    <div role="dialog" aria-modal="true" aria-label="Thread from an issue" data-issue-modal className="fixed inset-0 z-[90] flex animate-fade-in items-center justify-center bg-black/55 p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <GlassPanel preset="modal" tint={GLASS_TINTS.modal} className="w-full max-w-[560px] rounded-3xl">
        <div className="px-7 pb-6 pt-6">
          <div className="flex items-center gap-3">
            <CircleDot className="h-5 w-5 text-krypt-purple" />
            <h2 className="glass-title text-2xl font-bold tracking-tight">Thread from an issue</h2>
            <button onClick={close} aria-label="Close" className="ml-auto rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-1.5 text-xs text-krypt-muted">An issue&apos;s address from GitHub, GitLab or Linear, or its number (#12) for the project&apos;s own repository. It is read with your own token. Nothing goes to an agent until you send the first message.</div>

          <div className="mt-4 flex gap-2">
            <input
              autoFocus
              spellCheck={false}
              data-issue-input
              className="input flex-1 py-2 font-mono text-xs"
              placeholder="https://github.com/owner/name/issues/12"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (preview ? void start() : void read())}
            />
            <button disabled={!typed || !pid || !!busy} onClick={() => void read()} data-issue-read className={BTN}>
              {busy === 'read' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Read it'}
            </button>
          </div>
          <label className="mt-2 flex items-center gap-2 text-xs text-krypt-muted">
            <span className="shrink-0">Project</span>
            <select data-issue-project className="input min-w-0 flex-1 py-1.5 text-xs" value={pid} onChange={(e) => setPid(e.target.value)}>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>

          {error && (
            <div role="alert" data-issue-error className="mt-3 text-xs text-amber-200/85">
              {error}
            </div>
          )}
          {preview && (
            <div data-issue-preview className="glass-card mt-3 rounded-xl px-3.5 py-3 text-xs">
              <div className="flex items-baseline gap-2">
                <span className="shrink-0 font-mono text-white/45">{preview.ref}</span>
                <span className="min-w-0 font-semibold text-white">{preview.title}</span>
              </div>
              <div className="mt-1.5 text-krypt-muted">
                {[HOST[preview.kind], preview.state, preview.author && `by ${preview.author}`, preview.comments ? `${preview.comments} ${preview.comments === 1 ? 'comment' : 'comments'}` : '', ...preview.labels].filter(Boolean).join(' · ')}
              </div>
            </div>
          )}

          <div className="mt-4 flex items-center gap-2">
            <span className="min-w-0 flex-1 text-[11px] text-white/40">{preview ? 'The thread opens with a first message ready for you to change and send.' : ''}</span>
            <button onClick={close} className={BTN}>
              Cancel
            </button>
            <button disabled={!preview || !!busy} onClick={() => void start()} data-issue-start className={BTN_PRIMARY}>
              {busy === 'start' ? 'Starting' : 'Start thread'}
            </button>
          </div>
        </div>
      </GlassPanel>
    </div>
  );
}

/**
 * Above the message box of a thread that was started from an issue: which issue, a way to open it, and whether the
 * agent has it yet. The title was written on the issue's host by anyone: it is drawn as plain text.
 */
export function IssueLine({ meta }: { meta: ThreadMeta }) {
  const issue = meta.issue;
  if (!issue) return null;
  return (
    <div role="note" data-issue-line className="mb-2 flex items-center gap-2 px-1 text-[11px] text-white/45">
      <CircleDot className="h-3 w-3 shrink-0 text-emerald-300/80" />
      <button onClick={() => void window.krypt.issues.open(meta.id)} title={`Open the issue on ${HOST[issue.kind]}: ${issue.url}`} className="flex min-w-0 items-center gap-1.5 rounded-md px-1 py-0.5 hover:bg-white/10 hover:text-white">
        <span className="shrink-0 font-mono">{issue.kind === 'linear' ? issue.ref : `#${issue.number}`}</span>
        <span className="min-w-0 truncate">{issue.title}</span>
        <ExternalLink className="h-3 w-3 shrink-0" />
      </button>
      {!issue.told && (
        <span className="min-w-0 truncate text-white/35" title="Its text goes to the agent with your first message.">
          Its text goes to the agent with your first message.
        </span>
      )}
    </div>
  );
}
