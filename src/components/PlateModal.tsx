import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { KIP, type Plate, type PlateFilePreview, type PlateWhere, type PlateWritten } from '@shared/types';
import { PLATE_LIMITS, PLATE_WARN_TOKENS, blanksOf, fill, tokensOf } from '@shared/plates';
import { useApp } from '../state/store';
import { closePlate, thousands, usePlateInUse } from '../lib/plates';
import { GlassPanel } from './glass/GlassPanel';
import { GLASS_TINTS } from './glass/glassPresets';
import { PlateIcon } from './PlateIcon';
import { BTN, BTN_PRIMARY } from './settings/parts';
import { useEscape } from './ui';

// Using a plate. The person picks where, fills its blanks, and sees its opening message and what each file would do
// before anything happens. Its message goes into the message box (nothing is sent); a file that is already in the
// folder is kept unless ticked. Portaled to body: it is opened from pages that sit inside glass.

export function PlateModal() {
  const using = usePlateInUse();
  if (!using) return null;
  return createPortal(<Use key={`${using.id}:${using.tid ?? ''}`} id={using.id} tid={using.tid} />, document.body);
}

const STATE: Record<PlateFilePreview['state'], string> = { new: 'new', same: 'already there, the same', differs: 'already there, different', refused: 'left out' };

function summary(f: PlateWritten | undefined): string {
  if (!f) return '';
  const n = (k: number, one: string, many: string): string => (k ? `${k} ${k === 1 ? one : many}` : '');
  return [n(f.written.length, 'file written', 'files written'), n(f.replaced.length, 'replaced', 'replaced'), n(f.kept.length, 'kept as it was', 'kept as they were'), f.refused.length ? `${f.refused.length} not written (${f.refused[0].path}: ${f.refused[0].why})` : '']
    .filter(Boolean)
    .join(', ');
}

function Use({ id, tid }: { id: string; tid?: string }) {
  const projects = useApp((s) => s.projects).filter((p) => !p.scan && !p.scratch);
  const toast = useApp((s) => s.toast);
  const first = useApp((s) => {
    const t = s.threads.find((x) => x.id === s.activeThreadId);
    return t && t.projectId !== KIP && projects.some((p) => p.id === t.projectId) ? t.projectId : (projects[0]?.id ?? '');
  });
  const [plate, setPlate] = useState<Plate | null | undefined>(undefined);
  const [pid, setPid] = useState(first);
  const [values, setValues] = useState<Record<string, string>>({});
  const [files, setFiles] = useState<PlateFilePreview[]>([]);
  const [replace, setReplace] = useState<string[]>([]);
  const [write, setWrite] = useState(true);
  const [busy, setBusy] = useState(false);
  useEscape(closePlate);
  useEffect(() => {
    void window.krypt.plates.get(id).then(setPlate);
  }, [id]);
  useEffect(() => {
    if (!pid && first) setPid(first);
  }, [first, pid]);

  const blanks = useMemo(() => (plate ? blanksOf(plate) : []), [plate]);
  const body = plate ? fill(plate.body, values) : '';
  const hasFiles = !!plate?.files?.length;
  const where = (thread: boolean): PlateWhere | null => (tid ? { tid } : pid ? { pid, thread } : null);
  const stamp = JSON.stringify(values);
  // What each file would do here. Asked again a moment after the folder or a blank changes.
  useEffect(() => {
    const w = where(false);
    if (!plate || !hasFiles || !w) return setFiles([]);
    let live = true;
    const t = window.setTimeout(() => void window.krypt.plates.preview(id, w, values).then((r) => live && setFiles(r)), 200);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plate, pid, tid, stamp]);

  const run = async (thread: boolean): Promise<void> => {
    const w = where(thread);
    if (!plate || !w || busy) return;
    setBusy(true);
    const r = await window.krypt.plates.use(id, w, values, replace, write && hasFiles);
    setBusy(false);
    const s = useApp.getState();
    if (r.meta) {
      const meta = r.meta;
      useApp.setState((x) => ({ threads: [meta, ...x.threads.filter((t) => t.id !== meta.id)], views: { ...x.views, [meta.id]: { meta, items: [], running: false } } }));
      await s.selectThread(meta.id);
    }
    const into = r.meta?.id ?? tid;
    // An agent's own first message stands in when the plate has no message of its own.
    const starter = r.body || (r.meta?.template ? s.settings.templates?.find((t) => t.id === r.meta?.template?.id)?.starter : '') || '';
    // In a thread that is already open, what is in the box stays: the plate's message is added under it.
    if (into && starter) s.setDraft(into, starter, !r.meta);
    const wrote = summary(r.files);
    if (r.error) toast('warn', `${r.error}${wrote ? ` (${wrote})` : ''}`);
    else if (wrote) toast(r.files?.refused.length ? 'warn' : 'ok', `${wrote.charAt(0).toUpperCase()}${wrote.slice(1)}.`);
    if (!r.error || r.meta) closePlate();
  };

  const agent = useApp((x) => x.settings.templates?.find((t) => t.id === plate?.agent)?.name);
  const tokens = tokensOf(body);
  const none = !tid && !projects.length;
  return (
    <div role="dialog" aria-modal="true" aria-label="Use a plate" data-plate-modal className="fixed inset-0 z-[90] flex animate-fade-in items-center justify-center bg-black/55 p-6" onMouseDown={(e) => e.target === e.currentTarget && closePlate()}>
      <GlassPanel preset="modal" tint={GLASS_TINTS.modal} className="flex max-h-full w-full max-w-[640px] flex-col rounded-3xl">
        <div className="flex min-h-0 flex-col px-7 pb-6 pt-6">
          <div className="flex items-center gap-3">
            <PlateIcon className="h-5 w-5 text-krypt-purple" />
            <h2 className="glass-title min-w-0 truncate text-2xl font-bold tracking-tight">{plate?.name ?? 'Boilerplate'}</h2>
            <button onClick={closePlate} aria-label="Close" className="ml-auto rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          {plate === undefined ? (
            <div className="mt-4 text-sm text-krypt-muted">Opening it</div>
          ) : !plate ? (
            <div className="mt-4 text-sm text-krypt-muted">That plate is gone.</div>
          ) : (
            <div className="mt-4 min-h-0 space-y-4 overflow-y-auto pr-1 text-xs">
              {plate.about && <div className="text-krypt-muted">{plate.about}</div>}
              {agent && !tid && <div className="text-white/70">The thread starts as your {agent} agent.</div>}
              {!tid && (
                <div>
                  <div className="mb-1 font-semibold text-white/80">Project</div>
                  {none ? (
                    <div className="flex items-center gap-2 text-krypt-muted">
                      No project yet.
                      <button className={BTN} onClick={() => void useApp.getState().addProject()}>
                        Add a project folder
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <select className="input min-w-0 flex-1 py-1.5 text-xs" aria-label="Project" value={pid} onChange={(e) => (setPid(e.target.value), setReplace([]))}>
                        {projects.map((p) => (
                          <option key={p.id} value={p.id} className="bg-krypt-panel">{p.name}</option>
                        ))}
                      </select>
                      <button className={BTN} onClick={() => void useApp.getState().addProject()} title="Pick a folder, new or old, to make a project of">
                        Another folder
                      </button>
                    </div>
                  )}
                </div>
              )}
              {blanks.length > 0 && (
                <div data-plate-blanks>
                  <div className="mb-1 font-semibold text-white/80">Fill in</div>
                  <div className="space-y-1.5">
                    {blanks.map((b) => (
                      <label key={b} className="flex items-center gap-2">
                        <span className="w-[130px] shrink-0 truncate font-mono text-[11px] text-white/70" title={b}>{b}</span>
                        <input className="input min-w-0 flex-1 py-1.5 text-xs" maxLength={PLATE_LIMITS.blank} value={values[b] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [b]: e.target.value }))} />
                      </label>
                    ))}
                  </div>
                  <div className="mt-1 text-[11px] text-white/45">One left empty stays as it is written in the plate.</div>
                </div>
              )}
              {plate.body && (
                <div>
                  <div className="mb-1 flex items-baseline gap-2">
                    <span className="font-semibold text-white/80">Opening message</span>
                    <span className={tokens >= PLATE_WARN_TOKENS ? 'text-[11px] text-amber-200/90' : 'text-[11px] text-white/45'}>
                      about {thousands(tokens)} tokens{tokens >= PLATE_WARN_TOKENS ? ', read again on every step of the thread' : ''}
                    </span>
                  </div>
                  <pre data-plate-body className="max-h-40 overflow-auto whitespace-pre-wrap rounded-lg border border-white/[0.06] bg-black/30 p-2.5 font-mono text-[11px] leading-relaxed text-white/85">{body}</pre>
                  <div className="mt-1 text-[11px] text-white/45">It goes into the message box. Nothing is sent until you send it.</div>
                </div>
              )}
              {hasFiles && (
                <div data-plate-files>
                  <label className="mb-1 flex cursor-pointer items-center gap-2 font-semibold text-white/80">
                    <input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} />
                    Write its files into the folder
                  </label>
                  <div className={write ? 'space-y-1' : 'space-y-1 opacity-45'}>
                    {files.map((f) => (
                      <div key={f.path} className="flex items-baseline gap-2 rounded-lg border border-white/[0.06] px-2.5 py-1">
                        <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-white/85" title={f.path}>{f.path}</span>
                        {f.state === 'differs' && write ? (
                          <label className="flex shrink-0 cursor-pointer items-center gap-1.5 text-amber-200/90">
                            <input type="checkbox" checked={replace.includes(f.path)} onChange={(e) => setReplace((r) => (e.target.checked ? [...r, f.path] : r.filter((x) => x !== f.path)))} />
                            {replace.includes(f.path) ? 'replace what is there' : 'already there, different: kept'}
                          </label>
                        ) : (
                          <span className={f.state === 'refused' ? 'shrink-0 text-amber-200/90' : f.state === 'new' ? 'shrink-0 text-emerald-300/90' : 'shrink-0 text-white/45'} title={f.why}>
                            {f.state === 'refused' ? (f.why ?? STATE.refused) : STATE[f.state]}
                          </span>
                        )}
                      </div>
                    ))}
                    {!files.length && <div className="text-krypt-muted">{where(false) ? 'Looking at the folder' : 'Pick a project to see what would be written.'}</div>}
                  </div>
                </div>
              )}
            </div>
          )}
          {plate && (
            <div className="mt-5 flex items-center justify-end gap-2">
              <button onClick={closePlate} className={BTN}>
                Cancel
              </button>
              {!tid && hasFiles && (
                <button disabled={busy || none || !pid || !write} onClick={() => void run(false)} className={BTN} data-plate-files-only title="Writes the files into the project folder and starts no thread.">
                  Only write the files
                </button>
              )}
              <button disabled={busy || none || (!tid && !pid)} onClick={() => void run(true)} className={BTN_PRIMARY} data-plate-go>
                {busy ? 'Working' : tid ? 'Put it in this thread' : 'Start thread'}
              </button>
            </div>
          )}
        </div>
      </GlassPanel>
    </div>
  );
}
