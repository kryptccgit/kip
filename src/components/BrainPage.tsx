import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight, FileText, FolderOpen, GraduationCap, History, Link2, Network, Pencil, Plus, Search, Sparkles, Trash2, X } from 'lucide-react';
import { findNotes, linksIn, resolve, resolver, showLinks, YOU, type BrainAsk, type BrainNote, type BrainOpen, type BrainView } from '@shared/brain';
import { KIP } from '@shared/types';
import { cls, timeAgo } from '../lib/format';
import { useApp } from '../state/store';
import { BrainMap } from './BrainMap';
import { Lessons } from './BrainLessons';
import { TopButtons } from './HomeTop';
import { BrainLinks, Markdown } from './Markdown';
import { BTN, BTN_PRIMARY } from './settings/parts';
import { ConfirmDelete, useEscape } from './ui';

// Kip Brain: the notes the person and their agents keep, as a vault: folders, the note, what
// links to it, and a map of it all. The notes are Markdown files in the Kip Agent folder (electron/brain.ts).

/** A box that opens with words in it: the cursor goes behind them. */
const toEnd = (e: React.FocusEvent<HTMLTextAreaElement>): void => e.target.setSelectionRange(e.target.value.length, e.target.value.length);
const ago = (at: number): string => timeAgo(new Date(at).toISOString());
const FACTS = '\u0000facts';
const LESSONS = '\u0000lessons';

/** What waits in the Brain, for the dot on the bar's icon and for the page. */
export function useBrain(): { view: BrainView | null; again: () => void } {
  const [view, setView] = useState<BrainView | null>(null);
  const again = useCallback(() => void window.krypt.brain.view().then(setView), []);
  useEffect(() => {
    again();
    return window.krypt.brain.onChange(again);
  }, [again]);
  return { view, again };
}

const FILL =
  'Fill my Brain. Look over my projects, my recent threads here, and my past sessions with every coding agent on this computer (past_sessions with no words lists the newest of each). Then write up to eight notes: what would save the next thread the most digging. How each project is built and deployed, decisions and their reasons, traps and their fixes. One subject per note, short, linked to each other where it helps. Put them in without asking me, then tell me which you added and which agents they came from.';

/**
 * What is typed in a note (or a suggested one) and not saved, by id: a click in the sidebar takes this page away, and the
 * words must outlive that. `at` is the file's time when the writing began, so a save still notices a change made since.
 */
const unsent = new Map<string, { text: string; at: number }>();
const KEPT = 'Your changes to this note are kept until you close Kip. Open the Brain again to save them.';

export function BrainPage() {
  const { view, again } = useBrain();
  const s = useApp.getState();
  const allProjects = useApp((x) => x.projects);
  const facts = useApp((x) => x.facts);
  // Opened from a thread, on the note named there; else on the one that was being written.
  const [open, setOpen] = useState<string | null>(() => s.brainAt ?? [...unsent.keys()][0] ?? null);
  const [picked, setMode] = useState<'notes' | 'map' | null>(open ? 'notes' : null);
  useEffect(() => useApp.setState({ brainAt: null }), []);
  // Said when the page itself goes, and taken back when it is here again: the notice lies over Save.
  useEffect(() => {
    useApp.setState((x) => ({ toasts: x.toasts.filter((t) => t.text !== KEPT) }));
    return () => {
      if (unsent.size) useApp.getState().toast('warn', KEPT);
    };
  }, []);
  /** A note just made with nothing in it: it opens for writing. */
  const [fresh, setFresh] = useState<string | null>(null);
  const [wide, setWide] = useState(false);
  const [q, setQ] = useState('');
  /** `lost`: made of what was typed in a note that is gone. */
  const [making, setMaking] = useState<{ title: string; where: string; lost?: string } | null>(null);
  const [error, setError] = useState('');
  // Words not saved yet in the editor: leaving the note asks first.
  const dirty = useRef(false);
  const blocked = useApp((x) => x.showPalette || x.showActivity || x.showBoard || x.showImport || x.showServers || x.showComputers);
  const go = (id: string | null): void => {
    if (dirty.current) return s.toast('warn', 'Save or cancel your changes to this note first.');
    setError('');
    setMaking(null);
    setOpen(id);
    setFresh(null);
    setWide(false);
    if (id) setMode('notes');
  };
  useEscape(() => (wide ? setWide(false) : making ? setMaking(null) : dirty.current ? s.toast('warn', 'Save or cancel your changes to this note first.') : s.setShowBrain(false)), !blocked);

  const notes = useMemo(() => view?.notes ?? [], [view]);
  // The map first, once there is something on it.
  const mode = picked ?? (notes.length ? 'map' : 'notes');
  const projects = useMemo(() => allProjects.filter((p) => !p.scratch), [allProjects]);
  const hubs = useMemo(() => projects.map((p) => view?.projects[p.id] ?? p.name), [projects, view?.projects]);
  // At once from the opening lines the page has, then from the whole notes, which only the main process reads.
  const [whole, setWhole] = useState<{ q: string; ids: string[] } | null>(null);
  useEffect(() => {
    if (!q.trim()) return;
    let live = true;
    const t = setTimeout(() => void window.krypt.brain.search(q).then((ids) => live && setWhole({ q, ids })), 150);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q, notes]);
  const searched = whole?.q === q;
  const found = useMemo(() => {
    if (!q.trim()) return null;
    const by = new Map(notes.map((n) => [n.id, n]));
    return (whole?.q === q ? whole.ids : findNotes(notes.map((n) => ({ id: n.id, title: n.title, body: n.excerpt })), q)).flatMap((id) => by.get(id) ?? []);
  }, [notes, q, whole]);
  const matched = useMemo(() => (found ? new Set(found.map((n) => n.id)) : null), [found]);
  if (!view) return null;

  const folders = [...new Set([YOU, ...notes.map((n) => n.folder)])].sort((a, b) => Number(b === YOU) - Number(a === YOU) || a.localeCompare(b));
  const list = found ?? notes;
  const make = async (title: string, where: string, from?: string): Promise<void> => {
    const r = await window.krypt.brain.create(title, where.startsWith('p:') ? { project: where.slice(2) } : { folder: where }, from ? unsent.get(from)?.text : '');
    if (!r.ok) return setError(r.error);
    if (from) unsent.delete(from);
    setMaking(null);
    again();
    go(r.value);
    if (!from) setFresh(r.value);
  };
  /** A [[link]] in a note: opens it, or starts the note it names. */
  const follow = (target: string, from?: BrainNote): void => {
    const to = resolve(target, notes, from?.folder);
    if (to) return go(to.id);
    if (dirty.current) return s.toast('warn', 'Save or cancel your changes to this note first.');
    setMaking({ title: target.split('/').pop()!, where: from?.folder ?? YOU });
  };
  const askKip = async (): Promise<void> => {
    await s.openKip();
    const kip = useApp.getState().threads.find((t) => t.id === useApp.getState().activeThreadId && t.projectId === KIP);
    // A draft: it goes, and uses his model, when the person sends it.
    if (kip) useApp.getState().setDraft(kip.id, FILL);
  };
  const keepAll = async (): Promise<void> => {
    // A suggestion reworded here and not kept yet goes in as it was reworded.
    for (const a of view.asks) {
      const text = unsent.get(a.id)?.text;
      if (!text?.trim()) continue;
      const r = await window.krypt.brain.decide(a.id, true, text);
      if (!r.ok) return s.toast('warn', r.error);
      unsent.delete(a.id);
    }
    const r = await window.krypt.brain.keepAll();
    if (!r.ok) return s.toast('warn', r.error);
    for (const a of view.asks) unsent.delete(a.id);
    again();
    go(null);
  };
  const note = notes.find((n) => n.id === open);
  const empty = !notes.length && !view.asks.length;

  return (
    <div className="relative flex h-full flex-col">
      <div className="drag h-10 shrink-0" />
      <TopButtons className={cls('absolute top-1.5 z-20', window.krypt.platform === 'darwin' ? 'right-4' : 'right-[150px]')} />
      <div className="flex shrink-0 flex-wrap items-center gap-3 px-6 pb-4">
        <h1 className="glass-title mr-1 text-2xl font-bold tracking-tight">Brain</h1>
        <div className="flex rounded-lg border border-white/10 bg-white/[0.03] p-0.5" role="tablist">
          {(['notes', 'map'] as const).map((m) => (
            <button key={m} role="tab" aria-selected={mode === m} data-brain-tab={m} onClick={() => (dirty.current ? go(null) : (setMaking(null), setMode(m)))} className={cls('flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-semibold', mode === m ? 'bg-white/[0.12] text-white' : 'text-krypt-muted hover:text-white')}>
              {m === 'notes' ? <FileText className="h-3.5 w-3.5" /> : <Network className="h-3.5 w-3.5" />}
              {m === 'notes' ? 'Notes' : 'Map'}
            </button>
          ))}
        </div>
        <label className="input flex min-w-[180px] max-w-sm flex-1 items-center gap-2 py-1.5">
          <Search className="h-3.5 w-3.5 shrink-0 text-krypt-muted" />
          <input className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35" placeholder="Search your notes" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <button className={BTN_PRIMARY} data-brain-new onClick={() => (dirty.current ? go(null) : (setError(''), setMaking({ title: '', where: note?.folder ?? YOU })))}>
          <Plus className="mr-1 inline h-3.5 w-3.5" /> New note
        </button>
        <button className={BTN} title={view.root} onClick={() => void window.krypt.brain.reveal()}>
          <FolderOpen className="mr-1 inline h-3.5 w-3.5" /> Open folder
        </button>
      </div>
      {!view.on && (
        <div className="mx-6 mb-3 flex items-center gap-3 rounded-xl border border-amber-300/25 bg-amber-300/[0.06] px-4 py-2.5 text-sm text-amber-100">
          <span className="flex-1">Agents can&apos;t read or add notes: the Brain is off for them.</span>
          <button className={BTN} onClick={() => void s.saveSettings({ brain: true }).then(again)}>
            Turn on
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 border-t border-white/[0.06]">
        <aside className="flex w-60 shrink-0 flex-col overflow-y-auto border-r border-white/[0.06] px-3 py-3" data-brain-list>
          {view.asks.length > 0 && (
            <div className="mb-3 rounded-xl border border-krypt-purple/30 bg-krypt-purple/[0.08] p-1.5">
              <div className="flex items-center px-1.5 pb-1 pt-0.5 text-[11px] font-semibold text-violet-200/80">
                <span className="flex-1">Suggested, {view.asks.length} to look at</span>
                <button data-brain-keepall className="hover:text-white" onClick={() => void keepAll()}>
                  Keep all
                </button>
              </div>
              {view.asks.map((a) => (
                <Entry key={a.id} icon={Sparkles} on={open === a.id} label={a.title} onClick={() => go(a.id)} />
              ))}
            </div>
          )}
          <Entry icon={Check} on={open === FACTS} label="Short facts" count={facts.filter((f) => !f.proposed).length} onClick={() => go(FACTS)} />
          <Entry icon={GraduationCap} on={open === LESSONS} label="What it learned" count={notes.filter((n) => n.lesson).length} onClick={() => go(LESSONS)} />
          {folders.map((f) => {
            const mine = list.filter((n) => n.folder === f);
            if (found && !mine.length) return null;
            return <Folder key={f} name={f || 'Loose notes'} notes={mine} open={open} onOpen={go} />;
          })}
          {found && !found.length && searched && <div className="px-2 py-4 text-xs text-krypt-muted">No note matches.</div>}
        </aside>
        <div className="min-w-0 flex-1">
          {making ? (
            <form
              className="mx-auto max-w-md space-y-3 p-8"
              onSubmit={(e) => {
                e.preventDefault();
                void make(making.title, making.where, making.lost);
              }}
            >
              <div className="text-lg font-bold text-white">New note</div>
              <input autoFocus className="input w-full" placeholder="How we deploy" aria-label="Name of the note" value={making.title} onChange={(e) => setMaking({ ...making, title: e.target.value })} />
              <label className="block text-xs text-krypt-muted">
                About
                <select className="input mt-1 w-full text-sm" value={making.where} onChange={(e) => setMaking({ ...making, where: e.target.value })}>
                  {folders.map((f) => (
                    <option key={f} value={f} className="bg-krypt-panel">
                      {f === YOU ? 'You, for every project' : f || 'Loose notes'}
                    </option>
                  ))}
                  {projects
                    .filter((p) => !folders.includes(view.projects[p.id] ?? '\u0000'))
                    .map((p) => (
                      <option key={p.id} value={`p:${p.id}`} className="bg-krypt-panel">
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              {error && <div role="status" className="text-xs text-amber-200">{error}</div>}
              <div className="flex gap-2">
                <button className={BTN_PRIMARY} disabled={!making.title.trim()}>
                  Create
                </button>
                <button type="button" className={BTN} onClick={() => setMaking(null)}>
                  Cancel
                </button>
              </div>
            </form>
          ) : mode === 'map' ? (
            // Over the whole window, for looking at it (and filming it): out of the page, so nothing of the page is on it.
            wide ? (
              createPortal(
                <div className="fixed inset-0 z-[60] bg-[#050509]" data-brain-wide>
                  <div className="drag absolute inset-x-0 top-0 z-[5] h-9" />
                  <BrainMap key="wide" wide notes={notes} projects={hubs} selected={open} onOpen={go} match={matched} onWide={setWide} />
                </div>,
                document.body,
              )
            ) : (
              <BrainMap key="page" notes={notes} projects={hubs} selected={open} onOpen={go} match={matched} onWide={setWide} />
            )
          ) : open === FACTS ? (
            <Facts />
          ) : open === LESSONS ? (
            <Lessons go={go} notes={notes} />
          ) : view.asks.some((a) => a.id === open) ? (
            <Suggested key={open} a={view.asks.find((a) => a.id === open)!} done={(id) => (again(), go(id))} follow={follow} />
          ) : note ? (
            <Note key={note.id} n={note} fresh={fresh === note.id} notes={notes} dirty={dirty} go={go} moved={(from, to) => setOpen((o) => (o === from ? to : o))} follow={follow} again={again} />
          ) : open && unsent.has(open) ? (
            // Removed or renamed by somebody else, or answered on the phone, while it was being written.
            <div className="h-full overflow-y-auto px-8 py-6" data-brain-lost>
              <h2 className="text-2xl font-bold tracking-tight text-white">This note is not here any more</h2>
              <p className="mt-1 max-w-xl text-sm text-krypt-muted">It was renamed, removed or answered somewhere else while you were writing. This is what you typed.</p>
              <textarea readOnly aria-label="What you typed" className="input mt-5 min-h-[260px] w-full resize-y font-mono text-[13px] leading-relaxed" value={unsent.get(open)!.text} />
              <div className="mt-4 flex gap-2">
                <button
                  className={BTN_PRIMARY}
                  onClick={() => {
                    const at = open.lastIndexOf('/');
                    const folder = open.slice(0, Math.max(at, 0));
                    setError('');
                    setMaking({ title: at < 0 ? '' : open.slice(at + 1), where: at >= 0 && folders.includes(folder) ? folder : YOU, lost: open });
                  }}
                >
                  Make a note of it
                </button>
                <button className={BTN} onClick={() => (unsent.delete(open), go(null))}>
                  Throw it away
                </button>
              </div>
            </div>
          ) : (
            <div className="flex h-full flex-col items-center overflow-y-auto px-8 pb-14 text-center">
              {/* The picture gets what the words leave: with large text in a small window they were printed over it. */}
              <div className="relative -mx-8 min-h-0 flex-1 self-stretch overflow-hidden opacity-80">
                <div className="absolute inset-0">
                  <BrainMap quiet notes={notes} projects={hubs} selected={null} onOpen={go} match={null} />
                </div>
              </div>
              <div className="shrink-0 text-xl font-bold text-white">{empty ? 'Nothing in here yet' : 'Pick a note'}</div>
              <p className="mt-2 max-w-md shrink-0 text-sm leading-relaxed text-krypt-muted">
                {empty
                  ? 'Notes your agents can look things up in, so each new thread stops finding out the same things again. Agents add them as they work, and you take out what you don\'t want.'
                  : `${notes.length} ${notes.length === 1 ? 'note' : 'notes'}, each a file of yours. Agents read the ones about the project they are in, and the ones about you.`}
              </p>
              <div className="mt-5 flex shrink-0 flex-wrap justify-center gap-2">
                <button className={empty ? BTN_PRIMARY : BTN} onClick={() => void askKip()}>
                  Ask Kip to fill it
                </button>
                <button className={empty ? BTN : BTN_PRIMARY} onClick={() => (empty ? setMaking({ title: '', where: YOU }) : setMode('map'))}>
                  {empty ? 'Write one yourself' : 'See the map'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Entry({ icon: Icon, on, label, count, onClick }: { icon: typeof FileText; on: boolean; label: string; count?: number; onClick: () => void }) {
  return (
    <button onClick={onClick} title={label} className={cls('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px]', on ? 'bg-white/[0.1] text-white' : 'text-white/75 hover:bg-white/[0.05] hover:text-white')}>
      <Icon className="h-3.5 w-3.5 shrink-0 text-krypt-muted" />
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && <span className="text-[11px] text-white/35">{count}</span>}
    </button>
  );
}

function Folder({ name, notes, open, onOpen }: { name: string; notes: BrainNote[]; open: string | null; onOpen: (id: string) => void }) {
  const [shut, setShut] = useState(false);
  return (
    <div className="mt-2">
      <button onClick={() => setShut(!shut)} aria-expanded={!shut} className="flex w-full items-center gap-1 rounded-md px-1 py-1 text-left text-xs font-semibold text-white/60 hover:text-white">
        <ChevronRight className={cls('h-3 w-3 shrink-0 transition-transform', !shut && 'rotate-90')} />
        <span className="min-w-0 flex-1 truncate">{name}</span>
        <span className="pr-1 font-normal text-white/35">{notes.length}</span>
      </button>
      {!shut && [...notes].sort((a, b) => a.title.localeCompare(b.title)).map((n) => <Entry key={n.id} icon={n.lesson ? GraduationCap : FileText} on={open === n.id} label={n.title} onClick={() => onOpen(n.id)} />)}
    </div>
  );
}

function Note({ n, fresh, notes, dirty, go, moved, follow, again }: { n: BrainNote; fresh: boolean; notes: BrainNote[]; dirty: React.MutableRefObject<boolean>; go: (id: string | null) => void; moved: (from: string, to: string) => void; follow: (t: string, from?: BrainNote) => void; again: () => void }) {
  const [doc, setDoc] = useState<BrainOpen | null>(null);
  const [text, setText] = useState<string | null>(() => unsent.get(n.id)?.text ?? null);
  const [name, setName] = useState<string | null>(null);
  const [old, setOld] = useState<{ at: number; body: string } | null>(null);
  const [past, setPast] = useState(false);
  const [error, setError] = useState('');
  const threads = useApp((s) => s.threads);
  // Once: after Save or Cancel an empty note is read like any other.
  const begin = useRef(fresh);
  // Read again when the file changed, but never under what is being written.
  useEffect(() => {
    if (text !== null && doc) return;
    let live = true;
    void window.krypt.brain.open(n.id).then((r) => {
      if (!live) return;
      if (!r.ok) return setError(r.error);
      setDoc(r.value);
      if (begin.current && !r.value.body.trim()) setText(r.value.body);
      begin.current = false;
    });
    return () => {
      live = false;
    };
    // `notes` is new each time something changed: a thread read it, say. Not `doc`: every read makes a new one.
  }, [n.id, n.at, text, notes]);
  useEffect(() => {
    dirty.current = !!doc && text !== null && text !== doc.body;
    return () => {
      dirty.current = false;
    };
  }, [text, doc, dirty]);
  const write = (t: string): void => {
    setText(t);
    const at = unsent.get(n.id)?.at ?? doc!.at;
    if (t === doc!.body && at === doc!.at) unsent.delete(n.id);
    else unsent.set(n.id, { text: t, at });
  };

  const find = useMemo(() => resolver(notes), [notes]);
  const back = useMemo(() => notes.filter((x) => x !== n && x.links.some((l) => find(l, x.folder) === n)), [notes, n, find]);
  const out = linksIn(text ?? doc?.body ?? '');
  const stale = text === null && !old ? doc?.gone ?? [] : [];
  const from = n.tid ? threads.find((t) => t.id === n.tid) : undefined;
  const save = async (): Promise<void> => {
    if (!doc || text === null) return;
    const r = await window.krypt.brain.save(n.id, text, unsent.get(n.id)?.at ?? doc.at);
    if (!r.ok) return setError(r.error);
    unsent.delete(n.id);
    dirty.current = false;
    setDoc(r.value);
    setText(null);
    setError('');
    again();
  };
  const rename = async (): Promise<void> => {
    const t = name?.trim();
    setName(null);
    if (!t || t === n.title) return;
    const r = await window.krypt.brain.rename(n.id, t);
    if (!r.ok) return setError(r.error);
    // Edit pressed while the new name was being saved: what is typed goes along.
    const words = unsent.get(n.id);
    if (words) unsent.set(r.value, words);
    unsent.delete(n.id);
    again();
    // Not go(): the click that ended the typing may have opened another note or the New note form by now.
    moved(n.id, r.value);
  };
  if (!doc) return error ? <div className="p-8 text-sm text-amber-200">{error}</div> : null;
  return (
    // Narrow, or zoomed in: what is beside the note goes under it, and the two scroll as one.
    <div className="flex h-full flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      <div className="flex min-w-0 shrink-0 flex-col px-8 py-6 lg:flex-1 lg:shrink lg:overflow-y-auto" data-brain-note={n.id}>
        <div className="flex items-start gap-2">
          {name === null ? (
            <h2 className="min-w-0 flex-1 break-words text-2xl font-bold tracking-tight text-white">
              <button className="text-left hover:text-white/80" title="Rename: links to it follow" onClick={() => text === null && setName(n.title)}>
                {n.title}
              </button>
            </h2>
          ) : (
            <input
              autoFocus
              aria-label="Name of the note"
              className="input min-w-0 flex-1 text-xl font-bold"
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void rename()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  setName(null);
                }
              }}
            />
          )}
          {text === null ? (
            <button className={BTN} onClick={() => (setOld(null), setText(doc.body))}>
              <Pencil className="mr-1 inline h-3 w-3" /> Edit
            </button>
          ) : (
            <>
              <button className={BTN_PRIMARY} onClick={() => void save()}>
                Save
              </button>
              <button className={BTN} onClick={() => (unsent.delete(n.id), setText(null), setError(''))}>
                Cancel
              </button>
            </>
          )}
        </div>
        <div className="mt-1 text-xs text-krypt-muted">
          Changed {ago(n.at)}
          {n.by ? `. ${n.by} wrote it` : ''}
          {n.thread && (
            <>
              {' '}
              in{' '}
              {from ? (
                <button className="underline decoration-white/25 underline-offset-2 hover:text-white" onClick={() => void useApp.getState().selectThread(from.id)}>
                  {n.thread}
                </button>
              ) : (
                n.thread
              )}
            </>
          )}
        </div>
        {n.lesson && (
          <div className="mt-0.5 text-xs text-krypt-muted">
            A lesson, for when a thread is about {n.when}.{' '}
            <button className="underline decoration-white/25 underline-offset-2 hover:text-white" onClick={() => go(LESSONS)}>
              Is it helping?
            </button>
          </div>
        )}
        <div className="mt-0.5 text-xs text-krypt-muted" data-brain-use>
          {doc.threads ? `Read by ${doc.threads} ${doc.threads === 1 ? 'thread' : 'threads'}, last ${ago(doc.readAt!)}` : 'No thread has read it yet'}
        </div>
        {error && <div role="status" className="mt-3 text-xs text-amber-200">{error}</div>}
        {stale.length > 0 && (
          <div data-brain-stale className="mt-4 rounded-xl border border-amber-300/25 bg-amber-300/[0.06] px-3 py-2 text-xs text-amber-100">
            May be out of date. No longer in the project: <span className="font-mono">{stale.join(', ')}</span>. Agents that read this note are told.
          </div>
        )}
        {old && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-white/75">
            <span className="flex-1">This is how it was {ago(old.at)}.</span>
            <button className={BTN_PRIMARY} onClick={() => void window.krypt.brain.restore(n.id, old.at).then((r) => (r.ok ? (setDoc(r.value), setOld(null), again()) : setError(r.error)))}>
              Put this back
            </button>
            <button className={BTN} onClick={() => setOld(null)}>
              Close
            </button>
          </div>
        )}
        <div className="mt-5 flex min-h-0 flex-1 flex-col">
          {text === null ? (
            <Body text={old?.body ?? doc.body} from={n} follow={follow} />
          ) : (
            <textarea
              autoFocus
              onFocus={toEnd}
              aria-label="The note, in Markdown"
              className="input min-h-[320px] w-full flex-1 resize-none font-mono text-[13px] leading-relaxed"
              placeholder="Markdown. [[Another note]] makes a link."
              value={text}
              onChange={(e) => write(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'Enter')) {
                  e.preventDefault();
                  void save();
                }
              }}
            />
          )}
        </div>
      </div>
      <aside className="w-full shrink-0 border-t border-white/[0.06] px-8 py-6 lg:w-56 lg:overflow-y-auto lg:border-l lg:border-t-0 lg:px-4">
        <Side title="Linked from">
          {back.map((x) => (
            <Entry key={x.id} icon={Link2} on={false} label={x.title} onClick={() => go(x.id)} />
          ))}
          {!back.length && <div className="text-xs text-white/35">No note links here yet.</div>}
        </Side>
        {out.length > 0 && (
          <Side title="Links to">
            {out.map((t) => {
              const to = find(t, n.folder);
              return <Entry key={t} icon={to ? Link2 : Plus} on={false} label={to?.title ?? `${t} (not written yet)`} onClick={() => follow(t, n)} />;
            })}
          </Side>
        )}
        {doc.versions.length > 0 && (
          <Side title="Earlier versions">
            {(past ? doc.versions : doc.versions.slice(0, 3)).map((v) => (
              <Entry key={v} icon={History} on={old?.at === v} label={ago(v)} onClick={() => text === null && void window.krypt.brain.version(n.id, v).then((r) => (r.ok ? setOld({ at: v, body: r.value }) : setError(r.error)))} />
            ))}
            {!past && doc.versions.length > 3 && (
              <button className="px-2 text-xs text-krypt-muted hover:text-white" onClick={() => setPast(true)}>
                {doc.versions.length - 3} more
              </button>
            )}
          </Side>
        )}
        <div className="mt-6 space-y-1 border-t border-white/[0.06] pt-4">
          <Entry icon={FolderOpen} on={false} label="Show the file" onClick={() => void window.krypt.brain.reveal(n.id)} />
          <ConfirmDelete
            question="Remove it?"
            title="Goes to the .trash folder inside the Brain folder"
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-white/75 hover:bg-white/[0.05] hover:text-rose-300"
            onConfirm={() => void window.krypt.brain.remove(n.id).then((r) => (r.ok ? (unsent.delete(n.id), (dirty.current = false), again(), go(null)) : setError(r.error)))}
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" /> Remove
          </ConfirmDelete>
        </div>
      </aside>
    </div>
  );
}

const Side = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="mb-5">
    <div className="mb-1.5 text-xs font-semibold text-white/55">{title}</div>
    {children}
  </div>
);

function Body({ text, from, follow }: { text: string; from?: BrainNote; follow: (t: string, from?: BrainNote) => void }) {
  const show = useMemo(() => showLinks(text), [text]);
  const on = useCallback((t: string) => follow(t, from), [follow, from]);
  if (!text.trim()) return <div className="text-sm text-white/35">Empty. Press Edit to write.</div>;
  return (
    <BrainLinks.Provider value={on}>
      <Markdown source={show} />
    </BrainLinks.Provider>
  );
}

/** What an agent would like kept. A change to a note shows what it says now beside it. */
function Suggested({ a, done, follow }: { a: BrainAsk; done: (id: string | null) => void; follow: (t: string) => void }) {
  const [was, setWas] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(() => unsent.get(a.id)?.text ?? null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (a.replaces) void window.krypt.brain.open(a.replaces).then((r) => r.ok && setWas(r.value.body));
  }, [a.replaces]);
  const answer = async (keep: boolean): Promise<void> => {
    const r = await window.krypt.brain.decide(a.id, keep, text ?? undefined);
    if (!r.ok) return setError(r.error);
    unsent.delete(a.id);
    done(keep ? `${a.folder}/${a.title}` : null);
  };
  return (
    <div className="h-full overflow-y-auto px-8 py-6" data-brain-ask={a.id}>
      <div className="text-xs font-semibold text-violet-200/80">
        {a.by ?? 'An agent'} suggests {a.replaces ? 'a change to this note' : `a note about ${a.folder === YOU ? 'you' : a.folder}`}
        {a.thread ? `, from "${a.thread}"` : ''}
      </div>
      <h2 className="mt-1 break-words text-2xl font-bold tracking-tight text-white">{a.title}</h2>
      <div className={cls('mt-5 gap-6', was !== null && 'grid grid-cols-2')}>
        {was !== null && (
          <div className="min-w-0 opacity-60">
            <div className="mb-2 text-xs font-semibold text-white/60">Now</div>
            <Body text={was} follow={follow} />
          </div>
        )}
        <div className="min-w-0">
          {was !== null && <div className="mb-2 text-xs font-semibold text-white/60">Would become</div>}
          {text === null ? <Body text={a.body} follow={follow} /> : <textarea autoFocus onFocus={toEnd} aria-label="The note, in Markdown" className="input min-h-[260px] w-full resize-y font-mono text-[13px] leading-relaxed" value={text} onChange={(e) => (setText(e.target.value), unsent.set(a.id, { text: e.target.value, at: a.at }))} />}
        </div>
      </div>
      {error && <div role="status" className="mt-3 text-xs text-amber-200">{error}</div>}
      <div className="mt-6 flex gap-2">
        <button className={BTN_PRIMARY} disabled={text !== null && !text.trim()} onClick={() => void answer(true)}>
          Keep
        </button>
        {text === null && (
          <button className={BTN} onClick={() => setText(a.body)}>
            Edit
          </button>
        )}
        <button className={BTN} onClick={() => void answer(false)}>
          Drop
        </button>
      </div>
    </div>
  );
}

const FULL = 'Added. The list was full (200), so the oldest fact was removed.';
/** The one-line facts every thread is told (electron/memory.ts), beside the notes they are looked up from. */
function Facts() {
  const facts = useApp((s) => s.facts).filter((f) => !f.proposed);
  const [draft, setDraft] = useState('');
  const add = async (): Promise<void> => {
    if (!draft.trim()) return;
    const r = await window.krypt.memory.add(draft);
    if (r.dropped) useApp.getState().toast('warn', FULL);
    setDraft('');
  };
  return (
    <div className="h-full overflow-y-auto px-8 py-6">
      <h2 className="text-2xl font-bold tracking-tight text-white">Short facts</h2>
      <p className="mt-1 max-w-xl text-sm text-krypt-muted">Every thread is told these from the start, so keep them to one line. Anything longer is cheaper as a note, which agents read only when they need it.</p>
      {facts.length > 80 && <p className="mt-2 max-w-xl text-sm text-amber-200">You have {facts.length}. Threads are told only the newest 80. Remove some, or move older ones to a note.</p>}
      <form
        className="mt-5 flex max-w-xl gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <input className="input flex-1 py-1.5 text-sm" placeholder="Uses pnpm, not npm" aria-label="A fact" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button className={BTN_PRIMARY} disabled={!draft.trim()}>
          Add
        </button>
      </form>
      <div className="mt-3 max-w-xl">
        {[...facts].reverse().map((f) => (
          <div key={f.id} className="group flex items-start gap-2 border-b border-white/[0.05] py-2 text-sm text-white/85">
            <span className="min-w-0 flex-1">{f.text}</span>
            <button title="Forget" aria-label={`Forget: ${f.text}`} onClick={() => void window.krypt.memory.remove(f.id)} className="rounded p-1 text-white/35 hover:text-rose-300">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      <button className="mt-4 text-xs text-krypt-muted underline underline-offset-2 hover:text-white" onClick={() => useApp.getState().openSettings('kip')}>
        Edit them and set who is told, in Kip&apos;s settings
      </button>
    </div>
  );
}
