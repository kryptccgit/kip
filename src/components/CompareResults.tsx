import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Play, RefreshCw, Square, Undo2, X } from 'lucide-react';
import type { CompareCheck, CompareFiles, ThreadMeta } from '@shared/types';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { BTN } from './settings/parts';
import { useEscape } from './ui';
import { compareLabel } from './CompareBar';

// Compare results: run one command in every copy, see every file any copy changed, and gather the version picked for
// each file into one copy (compareset.ts). The project folder is never written; the last gather can be put back.

type Run = { state: 'idle' } | { state: 'running' } | ({ state: 'done' } & CompareCheck);

const secs = (ms: number): string => (ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60_000)} min ${Math.floor((ms % 60_000) / 1000)} s`);

export function CompareResults({ setId, onClose }: { setId: string; onClose: () => void }) {
  const threads = useApp((s) => s.threads);
  const running = useApp((s) => s.running);
  const providers = useApp((s) => s.providers);
  const toast = useApp((s) => s.toast);
  const copies = useMemo(() => threads.filter((t) => t.compare?.id === setId && !t.side).sort((a, b) => a.compare!.n - b.compare!.n), [threads, setId]);
  const label = useCallback((tid: string) => {
    const t = copies.find((x) => x.id === tid);
    return t ? `${String.fromCharCode(64 + t.compare!.n)} · ${compareLabel(t, providers)}` : '?';
  }, [copies, providers]);
  const key = `krypt.compareCheck.${copies[0]?.projectId ?? ''}`;
  const [command, setCommand] = useState(() => localStorage.getItem(key) ?? '');
  const [runs, setRuns] = useState<Record<string, Run>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [files, setFiles] = useState<CompareFiles | null>(null);
  const [into, setInto] = useState<string>('');
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [shown, setShown] = useState<{ file: string; tid: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEscape(onClose);
  // Keys typed here belong to the dialog, not to the thread behind it.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => box.current?.focus(), []);

  const load = useCallback(async () => setFiles(await window.krypt.compareFiles(setId)), [setId]);
  useEffect(() => void load(), [load]);
  // Gather into the copy whose check passed first, else the first copy with a folder.
  useEffect(() => {
    if (into || !files) return;
    const ok = files.copies.filter((c) => c.ok).map((c) => c.tid);
    setInto(ok.find((t) => { const r = runs[t]; return r?.state === 'done' && r.ok; }) ?? ok[0] ?? '');
  }, [files, into, runs]);

  const anyRunning = copies.some((t) => running[t.id]);
  const checking = Object.values(runs).some((r) => r.state === 'running');

  const runAll = async (): Promise<void> => {
    const cmd = command.trim();
    if (!cmd) return;
    localStorage.setItem(key, cmd);
    const list = (files?.copies ?? []).filter((c) => c.ok).map((c) => c.tid);
    setRuns(Object.fromEntries(list.map((t) => [t, { state: 'idle' } as Run])));
    // One copy at a time: tests in two copies at once can fight over a port or a cache.
    for (const tid of list) {
      setRuns((r) => ({ ...r, [tid]: { state: 'running' } }));
      const res = await window.krypt.compareCheck(setId, tid, cmd);
      setRuns((r) => ({ ...r, [tid]: { state: 'done', ...res } }));
      if (res.stopped) break;
    }
  };

  const pickOf = (file: string): string => picks[file] ?? into;
  const changes = Object.entries(picks).filter(([f, t]) => t !== into && files?.files.some((x) => x.path === f && x.by[t]));
  const takeAll = (tid: string): void => {
    if (!files) return;
    setPicks(Object.fromEntries(files.files.filter((f) => f.by[tid]).map((f) => [f.path, tid])));
  };
  const show = async (file: string, tid: string): Promise<void> => {
    if (shown?.file === file && shown.tid === tid) return setShown(null);
    setShown({ file, tid, text: await window.krypt.compareDiff(setId, tid, file) });
  };
  const gather = async (): Promise<void> => {
    setBusy(true);
    const r = await window.krypt.compareGather(setId, into, Object.fromEntries(changes));
    setBusy(false);
    toast(r.ok ? 'ok' : 'error', r.ok ? `${r.message} into ${label(into)}. Its thread carries on from there.` : r.message);
    if (r.ok) {
      setPicks({});
      void load();
    }
  };
  const undo = async (): Promise<void> => {
    const r = await window.krypt.compareUndo(setId);
    toast(r.ok ? 'ok' : 'error', r.message);
    void load();
  };

  const cols = files?.copies ?? [];
  return createPortal(
    <div className="no-drag fixed inset-0 z-[80] flex items-center justify-center bg-black/70 p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label="Compare results">
      <div ref={box} tabIndex={-1} className="glass-card flex max-h-[90vh] w-full max-w-[980px] flex-col rounded-2xl outline-none">
        <div className="flex items-center gap-3 border-b border-white/[0.06] px-5 py-3">
          <div className="text-sm font-semibold text-white">Compare results</div>
          <div className="text-xs text-white/45">Test each copy, then keep the best version of each file in one of them.</div>
          <button className="ml-auto rounded-md p-1 text-white/50 hover:text-white" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {files?.note ? (
            <div className="rounded-xl border border-white/[0.06] p-4 text-sm text-white/60">{files.note}</div>
          ) : (
            <>
              <div className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Check each copy</div>
              <div className="mt-2 flex items-center gap-2">
                <input
                  className="input flex-1 font-mono text-xs"
                  placeholder="npm test"
                  value={command}
                  onChange={(e) => setCommand(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !checking && !anyRunning && void runAll()}
                  aria-label="Command to run in each copy"
                />
                {checking ? (
                  <button className={cls(BTN, 'flex items-center gap-1.5')} onClick={() => void window.krypt.compareStop(setId)}>
                    <Square className="h-3.5 w-3.5" /> Stop
                  </button>
                ) : (
                  <button className={cls(BTN, 'flex items-center gap-1.5')} disabled={!command.trim() || anyRunning} onClick={() => void runAll()} title={anyRunning ? 'Wait for every copy to finish its turn' : 'Runs in each copy\'s folder, one after another'}>
                    <Play className="h-3.5 w-3.5" /> Run in each
                  </button>
                )}
              </div>
              <div className="mt-2 space-y-1">
                {cols.filter((c) => c.ok).map((c) => {
                  const r = runs[c.tid];
                  return (
                    <div key={c.tid}>
                      <button className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-white/[0.04]" onClick={() => setOpen(open === c.tid ? null : c.tid)} disabled={r?.state !== 'done'}>
                        <span className="w-56 shrink-0 truncate font-semibold text-white/85">{label(c.tid)}</span>
                        <span className={cls('shrink-0', !r || r.state === 'idle' ? 'text-white/35' : r.state === 'running' ? 'text-krypt-purple' : r.ok ? 'text-emerald-300' : 'text-rose-300')}>
                          {!r || r.state === 'idle' ? 'not run' : r.state === 'running' ? 'running…' : r.stopped ? 'stopped' : r.ok ? 'passed' : 'failed'}
                        </span>
                        {r?.state === 'done' && <span className="shrink-0 text-white/35">{secs(r.ms)}</span>}
                        {r?.state === 'done' && <span className="ml-auto text-white/35">{open === c.tid ? 'Hide output' : 'Output'}</span>}
                      </button>
                      {open === c.tid && r?.state === 'done' && (
                        <pre className="mx-2 mb-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg bg-black/40 p-3 font-mono text-[11px] leading-relaxed text-white/70">{r.output || '(no output)'}</pre>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 flex items-center gap-3">
                <div className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Files</div>
                <div className="text-[11px] text-white/45">Click a copy's version to keep it. Unpicked files stay as the copy you gather into has them.</div>
                <button className="ml-auto rounded-md p-1 text-white/45 hover:text-white" onClick={() => void load()} title="Read the copies again" aria-label="Refresh">
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
              {!files ? null : files.files.length === 0 ? (
                <div className="mt-2 text-xs text-white/50">No copy has changed a file yet.</div>
              ) : (
                <table className="mt-2 w-full table-fixed text-xs">
                  <thead>
                    <tr className="text-left text-white/45">
                      <th className="w-[34%] py-1.5 font-normal">File</th>
                      {cols.map((c) => (
                        <th key={c.tid} className="py-1.5 font-normal">
                          <button className={cls('truncate text-left hover:text-white', c.tid === into && 'text-white')} onClick={() => takeAll(c.tid)} title={`Take every file ${label(c.tid)} changed`} disabled={!c.ok}>
                            {label(c.tid)}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {files.files.map((f) => (
                      <tr key={f.path}>
                        <td className="truncate py-1.5 pr-2 font-mono text-[11px] text-white/80" title={f.path}>
                          {f.path}
                        </td>
                        {cols.map((c) => {
                          const ch = f.by[c.tid];
                          const picked = pickOf(f.path) === c.tid;
                          if (!ch) return <td key={c.tid} className={cls('py-1.5 text-white/25', picked && 'text-white/50')}>{picked ? 'kept as it was' : 'unchanged'}</td>;
                          return (
                            <td key={c.tid} className="py-1">
                              <span className="flex items-center gap-1">
                                <button
                                  className={cls('flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px]', picked ? 'border-white/40 bg-white/[0.08] text-white' : 'border-white/10 text-white/60 hover:border-white/25 hover:text-white')}
                                  onClick={() => setPicks((p) => ({ ...p, [f.path]: c.tid }))}
                                  aria-pressed={picked}
                                >
                                  {picked && <Check className="h-3 w-3" />}
                                  {ch.status === 'D' ? 'deleted' : ch.status === 'A' ? `new +${ch.added}` : `+${ch.added} −${ch.removed}`}
                                </button>
                                <button className="text-[11px] text-white/35 hover:text-white" onClick={() => void show(f.path, c.tid)}>
                                  {shown?.file === f.path && shown.tid === c.tid ? 'hide' : 'diff'}
                                </button>
                              </span>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {shown && (
                <div className="mt-3">
                  <div className="mb-1 text-[11px] text-white/45">
                    {shown.file} in {label(shown.tid)}
                  </div>
                  <pre className="max-h-72 overflow-auto rounded-lg bg-black/40 p-3 font-mono text-[11px] leading-relaxed">
                    {(shown.text || '(no difference)').split('\n').map((l, i) => (
                      <div key={i} className={l.startsWith('+') && !l.startsWith('+++') ? 'text-emerald-300/90' : l.startsWith('-') && !l.startsWith('---') ? 'text-rose-300/90' : l.startsWith('@@') ? 'text-white/40' : 'text-white/65'}>
                        {l || ' '}
                      </div>
                    ))}
                  </pre>
                </div>
              )}
            </>
          )}
        </div>
        {!files?.note && (
          <div className="flex items-center gap-2 border-t border-white/[0.06] px-5 py-3 text-xs">
            <label htmlFor="gather-into" className="text-white/55">
              Gather into
            </label>
            <select id="gather-into" className="input w-[260px] py-1 text-xs" value={into} onChange={(e) => (setInto(e.target.value), setPicks({}))}>
              {cols.filter((c) => c.ok).map((c) => (
                <option key={c.tid} value={c.tid} className="bg-krypt-panel">
                  {label(c.tid)}
                </option>
              ))}
            </select>
            {files?.undo && (
              <button className={cls(BTN, 'flex items-center gap-1.5')} onClick={() => void undo()} title={`Put back the ${files.undo.count} file${files.undo.count === 1 ? '' : 's'} the last gather changed in ${label(files.undo.into)}`}>
                <Undo2 className="h-3.5 w-3.5" /> Undo last gather
              </button>
            )}
            <span className="ml-auto text-white/45">{anyRunning ? 'Wait for every copy to finish.' : changes.length ? `${changes.length} file${changes.length === 1 ? '' : 's'} from other copies` : 'Pick files from other copies'}</span>
            <button className={cls(BTN, 'font-semibold')} disabled={busy || anyRunning || !changes.length || !into} onClick={() => void gather()}>
              Gather
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** The compare bar's way in. */
export function CompareResultsButton({ meta }: { meta: ThreadMeta }) {
  const [open, setOpen] = useState(false);
  if (!meta.compare) return null;
  return (
    <>
      <button className="no-drag ml-auto shrink-0 rounded-lg px-2.5 py-1 text-xs font-semibold text-white/70 transition hover:bg-white/[0.06] hover:text-white" onClick={() => setOpen(true)} title="Test each copy and keep the best version of each file">
        Results
      </button>
      {open && <CompareResults setId={meta.compare.id} onClose={() => setOpen(false)} />}
    </>
  );
}
