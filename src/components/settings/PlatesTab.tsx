import { useEffect, useMemo, useState } from 'react';
import type { Plate, PlateFile } from '@shared/types';
import { PLATE_LIMITS, PLATE_WARN_TOKENS, blanksOf, cleanPath, tokensOf, type ParsedPlate } from '@shared/plates';
import { useApp } from '../../state/store';
import { hold } from '../../lib/hold';
import { openPlate, setPlates, thousands, usePlates } from '../../lib/plates';
import { BTN, BTN_DANGER, BTN_PRIMARY, Card, Heading } from './parts';

// The Boilerplate page (the plate on the rail): the person's plates. A plate is what a job starts with: text for a
// new thread's message box and, when it has any, files for the project's folder. An agent is who does the work; a
// plate can name one. An imported plate is shown in full before it is added, and using one always shows what it
// would write first.

const SELECT = 'input py-1.5 text-xs';
const LABEL = 'mb-1 text-xs font-semibold text-white/80';
const BLANK: Plate = { id: '', name: '', body: '' };

/** What is typed and not saved, by plate ('' is the new one): folding the card or leaving the page must not throw it away. Gone when the app closes. */
const drafts = new Map<string, Plate>();
hold(() => drafts.size > 0);

function Editor({ p, onDone }: { p: Plate; onDone?: () => void }) {
  const templates = useApp((s) => s.settings.templates) ?? [];
  const toast = useApp((s) => s.toast);
  const [d, setD] = useState<Plate>(() => drafts.get(p.id) ?? p);
  const [open, setOpen] = useState<number | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  // By what it says, not which object it is: an open plate is fetched again whenever any plate is saved.
  const saved = useMemo(() => JSON.stringify(p), [p]);
  useEffect(() => setD(drafts.get(p.id) ?? p), [saved]);
  const dirty = JSON.stringify(d) !== saved;
  const set = (patch: Partial<Plate>): void => {
    // From the draft, not from `d`: files picked in a dialog arrive later, when `d` here is an old one.
    const next = { ...(drafts.get(p.id) ?? d), ...patch };
    // Typed back to what is saved: nothing to keep.
    if (JSON.stringify(next) === saved) drafts.delete(p.id);
    else drafts.set(p.id, next);
    setD(next);
  };
  const files = d.files ?? [];
  const setFile = (i: number, patch: Partial<PlateFile>): void => set({ files: files.map((f, j) => (j === i ? { ...f, ...patch } : f)) });
  const tokens = tokensOf(d.body);
  const blanks = blanksOf(d);
  const bad = files.map((f) => !cleanPath(f.path.replace(/\{\{[^}]*\}\}/g, 'x')));
  const save = async (): Promise<void> => {
    const r = await window.krypt.plates.save(d);
    // What was typed in a saved plate while this went through is still not saved.
    if (!r.error && (!p.id || drafts.get(p.id) === d)) drafts.delete(p.id);
    setPlates(r.list);
    if (r.error) return toast('warn', r.error);
    toast('ok', 'Saved.');
    onDone?.();
  };
  const add = (what: 'files' | 'folder'): void =>
    void window.krypt.plates.pick(what).then((r) => {
      if (!r) return;
      const have = new Set(files.map((f) => f.path.toLowerCase()));
      const fresh = r.files.filter((f) => !have.has(f.path.toLowerCase()));
      const room = Math.max(0, PLATE_LIMITS.files - files.length);
      set({ files: [...files, ...fresh.slice(0, room)] });
      setNotes([
        ...r.notes,
        ...(fresh.length < r.files.length ? [`${r.files.length - fresh.length} already in the plate under the same name: left as they were.`] : []),
        ...(fresh.length > room ? [`A plate holds ${PLATE_LIMITS.files} files: ${fresh.length - room} were not added.`] : []),
      ]);
    });
  const loadBody = (): void =>
    void window.krypt.plates.pick('files').then((r) => {
      if (!r) return;
      const text = r.files.map((f) => f.text.trim()).join('\n\n');
      if (text) set({ body: (d.body.trim() ? `${d.body.trim()}\n\n${text}` : text).slice(0, PLATE_LIMITS.body) });
      setNotes(r.notes.filter((n) => !/holds secrets/.test(n)));
    });
  return (
    <div className="space-y-3" data-plate-editor>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className={LABEL}>Name</div>
          <input className="input w-full py-1.5 text-xs" maxLength={PLATE_LIMITS.name} value={d.name} placeholder="Bug report triage" onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div>
          <div className={LABEL}>What it is for</div>
          <input className="input w-full py-1.5 text-xs" maxLength={PLATE_LIMITS.about} value={d.about ?? ''} placeholder="The brief I give every time I hand over a bug" onChange={(e) => set({ about: e.target.value || undefined })} />
        </div>
      </div>
      <div>
        <div className="mb-1 flex items-center gap-2">
          <div className="text-xs font-semibold text-white/80">Opening message</div>
          <button className={`${BTN} ml-auto`} onClick={loadBody} title="Pick one or more text files. Their text is added to the message below.">
            Load from a file
          </button>
        </div>
        <textarea
          className="input h-44 w-full resize-y py-2 font-mono text-[12px] leading-relaxed"
          maxLength={PLATE_LIMITS.body}
          value={d.body}
          placeholder={'What the thread should start from, in your own words. It lands in the message box, and nothing is sent until you send it.\n\nWrite {{name}} where something changes each time: you are asked for it when you use the plate.'}
          onChange={(e) => set({ body: e.target.value })}
        />
        <div className={tokens >= PLATE_WARN_TOKENS ? 'mt-1 text-[11px] text-amber-200/90' : 'mt-1 text-[11px] text-white/45'}>
          About {thousands(tokens)} tokens.{tokens >= PLATE_WARN_TOKENS ? ' That is a long opening message: a thread reads it again on every step. Text the agent only needs now and then is cheaper as a file it can open.' : ''}
          {blanks.length > 0 && <span className="text-white/55"> Blanks you will be asked for: {blanks.join(', ')}.</span>}
        </div>
      </div>
      <div>
        <div className={LABEL}>Start the thread as</div>
        <select className={SELECT} value={d.agent ?? ''} onChange={(e) => set({ agent: e.target.value || undefined })}>
          <option value="" className="bg-krypt-panel">No agent</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id} className="bg-krypt-panel">{t.name}</option>
          ))}
          {d.agent && !templates.some((t) => t.id === d.agent) && <option value={d.agent} className="bg-krypt-panel">An agent that is gone</option>}
        </select>
      </div>
      <div>
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <div className="text-xs font-semibold text-white/80">Files for the project folder</div>
          <span className="text-[11px] text-white/45">{files.length ? `${files.length} of ${PLATE_LIMITS.files}` : 'none'}</span>
          <span className="ml-auto flex gap-2">
            <button className={BTN} disabled={files.length >= PLATE_LIMITS.files} onClick={() => add('files')}>
              Add files
            </button>
            <button className={BTN} disabled={files.length >= PLATE_LIMITS.files} onClick={() => add('folder')} title="Takes the text files of a folder, each under its path inside it. Files that look like they hold secrets, and folders such as node_modules and .git, are left out.">
              Take a folder
            </button>
            <button
              className={BTN}
              disabled={files.length >= PLATE_LIMITS.files}
              onClick={() => {
                set({ files: [...files, { path: `file-${files.length + 1}.md`, text: '' }] });
                setOpen(files.length);
              }}
            >
              New file
            </button>
          </span>
        </div>
        {files.length > 0 && (
          <div className="space-y-1.5">
            {files.map((f, i) => (
              <div key={i} className="rounded-lg border border-white/[0.07] px-2.5 py-1.5" data-plate-file>
                <div className="flex items-center gap-2">
                  <input className="input min-w-0 flex-1 py-1 font-mono text-[11px]" maxLength={PLATE_LIMITS.path} value={f.path} aria-label="Path inside the folder" onChange={(e) => setFile(i, { path: e.target.value })} />
                  <span className="shrink-0 text-[11px] text-white/45">{thousands(f.text.length)} chars</span>
                  <button className={BTN} onClick={() => setOpen(open === i ? null : i)}>
                    {open === i ? 'Close' : 'Edit'}
                  </button>
                  <button
                    className={BTN}
                    onClick={() => {
                      set({ files: files.filter((_, j) => j !== i) });
                      setOpen(null);
                    }}
                  >
                    Take out
                  </button>
                </div>
                {bad[i] && <div className="mt-1 text-[11px] text-amber-200/90">Not a path inside the folder (no .., no drive, nothing under .git). It will be left out when you save.</div>}
                {open === i && <textarea className="input mt-1.5 h-40 w-full resize-y py-2 font-mono text-[11px] leading-relaxed" maxLength={PLATE_LIMITS.fileText} value={f.text} onChange={(e) => setFile(i, { text: e.target.value })} />}
              </div>
            ))}
          </div>
        )}
        {notes.map((n) => (
          <div key={n} className="mt-1 text-[11px] text-amber-200/85">{n}</div>
        ))}
        <div className="mt-1 text-[11px] text-white/45">Using the plate shows each file before anything is written. A file that is already in the folder is kept unless you tick it.</div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button disabled={!d.name.trim() || (!d.body.trim() && !files.length) || (!dirty && !!p.id)} onClick={() => void save()} className={BTN_PRIMARY}>
          {p.id ? 'Save' : 'Add plate'}
        </button>
        {p.id && (
          <>
            <button
              onClick={() =>
                void window.krypt.plates.exportFile(p.id).then((f) => {
                  if (f) toast('ok', `Saved to ${f}`);
                })
              }
              className={BTN}
              title="A file to hand to someone else. Anything in it that looks like a key is masked."
            >
              Export
            </button>
            <button
              onClick={() =>
                void window.krypt.plates.text(p.id).then((x) => {
                  if (x) void navigator.clipboard.writeText(x).then(() => toast('ok', 'Copied. Paste it to whoever should have it.'));
                })
              }
              className={BTN}
            >
              Copy as text
            </button>
            <button
              onClick={() =>
                void window.krypt.plates.remove(p.id).then((list) => {
                  drafts.delete(p.id);
                  setPlates(list);
                  toast('ok', `Removed "${p.name}".`, {
                    label: 'Undo',
                    run: () =>
                      void window.krypt.plates.save(p).then((r) => {
                        setPlates(r.list);
                        if (r.error) toast('warn', r.error);
                      }),
                  });
                })
              }
              className={`${BTN_DANGER} ml-auto`}
            >
              Remove
            </button>
          </>
        )}
        {dirty && p.id && (
          <>
            <button onClick={() => (drafts.delete(p.id), setD(p), setOpen(null), setNotes([]))} className={BTN}>
              Cancel
            </button>
            <span className="text-[11px] text-amber-200/80">Not saved</span>
          </>
        )}
      </div>
    </div>
  );
}

/** A saved plate's editor: its text is fetched when its card is opened. */
function Saved({ id }: { id: string }) {
  const [p, setP] = useState<Plate | null | undefined>(undefined);
  const list = usePlates();
  // Fetched again after a save, so the editor compares against what is kept.
  useEffect(() => {
    void window.krypt.plates.get(id).then(setP);
  }, [id, list]);
  if (p === undefined) return <div className="text-xs text-krypt-muted">Opening it</div>;
  if (!p) return <div className="text-xs text-krypt-muted">That plate is gone.</div>;
  return <Editor p={p} />;
}

function Import() {
  const toast = useApp((s) => s.toast);
  const [text, setText] = useState('');
  const [got, setGot] = useState<ParsedPlate | null>(null);
  const show = (r: ParsedPlate | null): void => {
    if (!r) return;
    if (r.error) return void toast('warn', r.error);
    setGot(r);
  };
  const p = got?.plate;
  return (
    <div className="space-y-2">
      {!p ? (
        <>
          <textarea className="input h-20 w-full resize-y py-1.5 font-mono text-[11px]" placeholder="Paste a plate someone sent you" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex gap-2">
            <button disabled={!text.trim()} onClick={() => void window.krypt.plates.read(text).then(show)} className={BTN}>
              Read it
            </button>
            <button onClick={() => void window.krypt.plates.openFile().then(show)} className={BTN}>
              From a file…
            </button>
          </div>
        </>
      ) : (
        <div className="glass-card space-y-2 rounded-xl p-3.5" data-plate-import>
          <div className="text-sm font-semibold text-white">{p.name}</div>
          {p.about && <div className="text-xs text-krypt-muted">{p.about}</div>}
          <div className="text-xs text-white/70">Read it before adding it. Its message is sent as your own words, and its files go into your project. They are someone else&apos;s.</div>
          <pre className="max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-white/[0.06] bg-black/30 p-2.5 font-mono text-[11px] leading-relaxed text-white/85">{p.body || '(no opening message)'}</pre>
          {(p.files ?? []).map((f) => (
            <details key={f.path} className="rounded-lg border border-white/[0.06] px-2.5 py-1.5">
              <summary className="cursor-pointer font-mono text-[11px] text-white/85">
                {f.path} <span className="text-white/45">· {thousands(f.text.length)} chars</span>
              </summary>
              <pre className="mt-1.5 max-h-48 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-relaxed text-white/75">{f.text || '(empty)'}</pre>
            </details>
          ))}
          {got.notes.map((n) => (
            <div key={n} className="text-[11px] text-amber-200/85">{n}</div>
          ))}
          <div className="flex gap-2">
            <button
              onClick={() =>
                void window.krypt.plates.save({ ...p, id: '', from: 'Imported' }).then((r) => {
                  setPlates(r.list);
                  if (r.error) return toast('warn', r.error);
                  setGot(null);
                  setText('');
                  toast('ok', `Added "${p.name}".`);
                })
              }
              className={BTN_PRIMARY}
            >
              Add it
            </button>
            <button onClick={() => setGot(null)} className={BTN}>
              Don&apos;t add
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function PlatesTab() {
  const list = usePlates();
  const templates = useApp((s) => s.settings.templates) ?? [];
  const [adding, setAdding] = useState(() => drafts.has(''));
  return (
    <div data-plates>
      <Heading note="An agent is who does the work; a plate is what the job starts with, and it can name an agent. Using one puts its message in the message box. Nothing is sent until you send it, and no file is written before you have seen the list.">
        Your plates
      </Heading>
      <div className="space-y-2">
        {list.map((b) => (
          <Card
            key={b.id}
            title={b.name}
            sub={[b.about, b.files ? `${b.files} file${b.files > 1 ? 's' : ''}` : '', b.tokens ? `about ${thousands(b.tokens)} tokens` : '', b.agent ? `as ${templates.find((t) => t.id === b.agent)?.name ?? 'an agent that is gone'}` : '', b.from].filter(Boolean).join(' · ') || undefined}
            right={
              <button className={BTN_PRIMARY} data-plate-use={b.id} onClick={() => openPlate(b.id)}>
                Use
              </button>
            }
          >
            <Saved id={b.id} />
          </Card>
        ))}
        {!list.length && !adding && <div className="text-xs text-krypt-muted">None yet.</div>}
        {adding ? (
          <div className="glass-card rounded-xl p-3.5">
            <Editor p={BLANK} onDone={() => setAdding(false)} />
            <button onClick={() => (drafts.delete(''), setAdding(false))} className={`${BTN} mt-2`}>
              Cancel
            </button>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className={BTN} data-plate-new>
            New plate
          </button>
        )}
      </div>
      <Heading note="A shared plate is text only: its message and its files, with anything that looks like a key masked when it was exported. It is shown in full before it is added.">Import one</Heading>
      <Import />
    </div>
  );
}
