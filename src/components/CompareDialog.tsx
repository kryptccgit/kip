import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Columns3, FolderGit2, Loader2, TriangleAlert, X } from 'lucide-react';
import { MODES, type OutgoingAttachment, type ThreadMeta } from '@shared/types';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { modelGroups, threadPick } from '../lib/models';
import { rememberSent } from '../lib/drafts';
import { useEscape } from './ui';

// Compare: the same prompt to 2 to 4 models, one new thread each. The picking
// happens here; main makes the threads (threads:compare), each in its own
// worktree when the project is a git repository.

export const COMPARE_MIN = 2;
export const COMPARE_MAX = 4;

export function CompareDialog({ meta, text, atts, onClose, onSent }: { meta: ThreadMeta; text: string; atts: OutgoingAttachment[]; onClose: () => void; /** The prompt went out: the composer can let go of it. */ onSent: () => void }) {
  const providers = useApp((s) => s.providers);
  const toast = useApp((s) => s.toast);
  // The list the model menu offers for a new thread: every enabled Claude model, model server and agent.
  const groups = useMemo(() => modelGroups(providers), [providers]);
  const offered = useMemo(() => new Set(groups.flatMap((g) => g.options.filter((o) => !o.disabled).map((o) => o.value))), [groups]);
  const [picks, setPicks] = useState<string[]>(() => {
    const mine = threadPick(meta, providers);
    return offered.has(mine) ? [mine] : [];
  });
  const [prompt, setPrompt] = useState(text);
  const [repo, setRepo] = useState<boolean | null>(null);
  /** Why the threads share the folder, when they do, and what to do about it. */
  const [shared, setShared] = useState({ why: '', fix: '' });
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEscape(() => !busy && onClose());

  useEffect(() => {
    let live = true;
    void window.krypt.gitStatus(meta.id).then((st) => {
      if (!live) return;
      setRepo(st.isRepo && !st.unborn);
      setShared(
        st.unborn
          ? { why: 'This project has no commits yet', fix: 'commit once in Changes first.' }
          : st.error
            ? { why: 'Git does not work in this folder', fix: `sort this out first: ${st.error}` }
            : { why: 'This folder is not a git repository', fix: 'start a git repository in Changes and commit once first.' },
      );
    });
    // Keys typed here belong to the dialog, not to the thread behind it.
    if (text.trim()) box.current?.focus();
    else field.current?.focus();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.id]);

  const toggle = (v: string): void => setPicks((p) => (p.includes(v) ? p.filter((x) => x !== v) : p.length >= COMPARE_MAX ? p : [...p, v]));
  const chosen = picks.filter((p) => offered.has(p));
  const body = prompt.trim();
  const ready = chosen.length >= COMPARE_MIN && chosen.length <= COMPARE_MAX && (!!body || atts.length > 0) && repo !== null && !busy;
  const mode = MODES.find((m) => m.id === meta.mode);

  const send = async (): Promise<void> => {
    if (!ready) return;
    setBusy(true);
    try {
      const r = await window.krypt.compare(meta.id, body, chosen, atts);
      if (!r.metas.length) return toast('warn', r.errors.join(' ') || 'Could not start the threads.');
      if (body) rememberSent(meta.id, body);
      onSent();
      onClose();
      await useApp.getState().selectThread(r.metas[0].id);
      if (r.errors.length) toast('warn', `Started ${r.metas.length} of ${chosen.length}. ${r.errors.join(' ')}`);
      else toast('ok', `Sent to ${r.metas.length} models. ${r.metas[0].worktree ? 'Each works in its own worktree.' : 'They share the project folder.'} The strip above the thread moves between them.`);
    } finally {
      setBusy(false);
    }
  };

  // Portaled to body: a fixed overlay must not sit inside a glass panel. Frost, not live glass.
  return createPortal(
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[90] flex animate-fade-in items-center justify-center bg-black/55 p-6" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div ref={box} tabIndex={-1} className="glass-card flex max-h-[86vh] w-full max-w-[560px] flex-col rounded-2xl outline-none">
        <div className="flex items-center gap-2.5 px-5 pb-3 pt-4">
          <Columns3 className="h-4 w-4 text-krypt-purple" />
          <h2 className="text-base font-bold tracking-tight text-white">Compare models</h2>
          <button onClick={onClose} disabled={busy} className="ml-auto rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white disabled:opacity-40">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-4">
          <p className="text-xs leading-relaxed text-krypt-muted">
            One prompt, {COMPARE_MIN} to {COMPARE_MAX} models. Each gets its own thread, in a sidebar folder named after the prompt, with Auto model off.
          </p>
          <div>
            <div className="label">Prompt</div>
            <textarea ref={field} value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={3} placeholder="What should each model do?" className="input max-h-[160px] resize-none text-sm" />
            {atts.length > 0 && (
              <div className="mt-1 text-[11px] text-white/40">
                With {atts.length} attached file{atts.length === 1 ? '' : 's'}: {atts.map((a) => a.name).join(', ')}
              </div>
            )}
          </div>
          <div>
            <div className="label flex items-center">
              Models
              <span className="ml-auto font-mono normal-case tracking-normal text-white/40">
                {chosen.length} of {COMPARE_MAX}
              </span>
            </div>
            <div className="max-h-[240px] space-y-2 overflow-y-auto rounded-xl border border-white/10 bg-black/20 p-1.5">
              {groups.map((g) => (
                <div key={g.label}>
                  <div className="px-2 pb-0.5 pt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted">{g.label}</div>
                  {g.options.map((o) => {
                    const on = chosen.includes(o.value);
                    const full = !on && chosen.length >= COMPARE_MAX;
                    return (
                      <button
                        key={o.value}
                        role="checkbox"
                        aria-checked={on}
                        disabled={o.disabled || full || busy}
                        onClick={() => toggle(o.value)}
                        className={cls('flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-xs transition disabled:opacity-35', on ? 'bg-white/[0.07] text-white' : 'text-white/75 hover:bg-white/[0.045] hover:text-white')}
                      >
                        <span className={cls('flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border', on ? 'border-krypt-purple bg-krypt-purple/80' : 'border-white/25')}>{on && <Check className="h-2.5 w-2.5 text-white" />}</span>
                        <span className="min-w-0 truncate">{o.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
              {groups.length === 0 && <div className="px-2 py-3 text-xs text-krypt-muted">No models are turned on. Add some in Settings, Models.</div>}
            </div>
          </div>
          {repo === null ? (
            <div className="flex items-center gap-2 text-xs text-krypt-muted">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking the folder…
            </div>
          ) : repo ? (
            <div className="flex items-start gap-2 text-xs leading-relaxed text-white/60">
              <FolderGit2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-krypt-muted" />
              <span>Each thread works in its own git worktree, on a new branch off the project&apos;s current commit, so their edits don&apos;t collide. Uncommitted changes in the project folder are not carried over.</span>
            </div>
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-100">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
              <span>{shared.why}, so the threads share the project folder. If they edit files, they will write over each other. Fine for questions and plans; for edits, {shared.fix}</span>
            </div>
          )}
          <div className="text-xs leading-relaxed text-white/60">
            Each model is billed separately: {chosen.length >= COMPARE_MIN ? `${chosen.length} models, ${chosen.length} times the usage` : 'every model you pick runs the whole prompt on its own'}.
            {mode ? ` They run in ${mode.label} mode, like this thread.` : ''}
          </div>
        </div>
        <div className="flex items-center gap-2 border-t border-white/[0.06] px-5 py-3">
          <span className="min-w-0 flex-1 truncate text-[11px] text-white/35">{chosen.length < COMPARE_MIN ? `Pick at least ${COMPARE_MIN} models.` : !body && !atts.length ? 'Write the prompt.' : ''}</span>
          <button onClick={onClose} disabled={busy} className="krypt-btn-ghost rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/80 disabled:opacity-40">
            Cancel
          </button>
          <button onClick={() => void send()} disabled={!ready} className="krypt-btn-primary flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
            {busy && <Loader2 className="h-3 w-3 animate-spin" />}
            {busy ? 'Starting…' : chosen.length >= COMPARE_MIN ? `Send to ${chosen.length} models` : 'Send'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
