import { PublishPlugin } from './GitHubCard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bot, ChevronRight, Copy, FileArchive, FolderOpen, Github, Plug, Search, Share2, Sparkles, Star, Trash2 } from 'lucide-react';
import { SHELVES, SORTS, TOPIC, type AddonSort, type Shelf, type Addon, type AddonChoice, type AddonFound, type AddonMade, type AddonPart, type AddonPreview } from '@shared/addons';
import { cls, timeAgo } from '../lib/format';
import { useStepScroll } from '../lib/stepScroll';
import { useApp } from '../state/store';
import { BTN, BTN_PRIMARY } from './settings/parts';
import { ConfirmDelete } from './ui';
import { Editor as SkillEditor } from './settings/SkillFiles';

// Community plugins: get one from GitHub or a file, read all of it, tick what you want, and share your own
// (electron/addons.ts). Opening the page asks GitHub for the list; a plugin itself is fetched when the person presses it.

type Pick = { at: 'pick'; key: string; source: string; choices: AddonChoice[] };
type Step = { at: 'home' } | Pick | { at: 'preview'; v: AddonPreview; /** The list it was picked from, for Back. */ from?: Pick } | { at: 'share' };
const KIND = {
  skill: { icon: Sparkles, one: 'skill', many: 'Skills', note: 'Instructions an agent reads when they fit the job.' },
  agent: { icon: Bot, one: 'agent', many: 'Agents', note: 'Go on your Agents page.' },
  connector: { icon: Plug, one: 'connector', many: 'Connectors', note: 'Added switched off. Turn one on under Connectors once you trust it.' },
} as const;
const count = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;
const short = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));

/** The last list shown, so the page has its full length at once when it is gone back to. */
let lastMine: Addon[] = [];
/** What was added from GitHub, a zip or a folder, on the first page of Plugins. Nothing added: nothing shown. */
export function AddedPlugins({ onLook }: { /** Get this one again, to see whether it changed. */ onLook: (link: string) => void }) {
  const [mine, setMine] = useState<Addon[]>(lastMine);
  const [error, setError] = useState('');
  const again = useCallback(() => void window.krypt.addons.list().then((l) => setMine((lastMine = l))), []);
  useEffect(again, [again]);
  if (!mine.length) return null;
  return (
    <>
      <Head name="Added by you" n={mine.length} />
      {error && <div role="alert" className="px-2.5 text-sm text-amber-200">{error}</div>}
      <div className="grid grid-cols-1 gap-x-6 gap-y-0.5 min-[1180px]:grid-cols-2">
        {mine.map((a) => (
          <div key={a.id} data-addon={a.name} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 hover:bg-white/[0.04]">
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-white">
                {a.title} {a.version && <span className="font-normal text-white/35">{a.version}</span>}
              </div>
              <div className="truncate text-xs text-krypt-muted" title={a.about}>
                {[a.skills.length && count(a.skills.length, 'skill'), a.agents.length && count(a.agents.length, 'agent'), a.connectors.length && count(a.connectors.length, 'connector')].filter(Boolean).join(', ')}, from {a.source}
              </div>
            </div>
            {a.url && (
              <button className={BTN} onClick={() => onLook(linkOf(a))}>
                Check for update
              </button>
            )}
            <ConfirmDelete
              question="Remove it?"
              title="Its skills go to the bin; its agents and connectors are removed"
              className="rounded-lg p-1.5 text-white/35 hover:text-rose-300"
              onConfirm={() => void window.krypt.addons.remove(a.id).then((r) => (r.ok ? again() : setError(r.error)))}
            >
              <Trash2 className="h-4 w-4" />
            </ConfirmDelete>
          </div>
        ))}
      </div>
    </>
  );
}

export function CommunityPlugins({ onBack, start, leave }: { /** Set while a step is open, so Esc goes back to the list first. */ onBack: (back: (() => void) | null) => void; /** What the first page was asked for: words to search, or one plugin to open. */ start: { words?: string; link?: string }; leave: () => void }) {
  const [step, setStep] = useState<Step>({ at: 'home' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  /** Which row of the list would not open: said under it, because the top of the page may be scrolled away. */
  const [failed, setFailed] = useState('');
  const [noSearch, setNoSearch] = useState('');
  const [link, setLink] = useState('');
  const [words, setWords] = useState(start.words ?? '');
  const [where, setWhere] = useState<Shelf>('krypt');
  const [by, setBy] = useState<AddonSort>('stars');
  const [me, setMe] = useState('');
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<{ total: number; list: AddonFound[]; where: Shelf; words: string } | null>(null);
  const home = useCallback(() => (setStep({ at: 'home' }), setError('')), []);
  const list = step.at === 'preview' ? step.from : undefined;
  const back = useCallback(() => (list ? (setStep(list), setError('')) : home()), [list, home]);
  useEffect(() => {
    onBack(step.at === 'home' ? leave : back);
    return () => onBack(null);
  }, [step, back, onBack, leave]);
  useStepScroll(step.at === 'preview' ? step.v.key : step.at === 'pick' ? step.key : step.at, step.at === 'home' || step.at === 'pick');

  const open = async (what: string, ask: ReturnType<typeof window.krypt.addons.file>): Promise<void> => {
    setBusy(what);
    setError('');
    setFailed('');
    const r = await ask;
    setBusy('');
    if (!r) return;
    if (!r.ok) return (setFailed(what), setError(r.error));
    const v = r.value;
    if ('preview' in v) setStep((s) => ({ at: 'preview', v: v.preview, from: s.at === 'pick' ? s : undefined }));
    else setStep({ at: 'pick', ...v });
  };
  const asked = useRef(0);
  const find = async (w = where, sort = by, first = false): Promise<void> => {
    const n = ++asked.current;
    setLooking(true);
    setNoSearch('');
    const r = await window.krypt.addons.search(words, w, sort);
    // A slower answer to an earlier press must not replace the list on screen.
    if (n !== asked.current) return;
    // Nobody has shared one for Kip yet: start on the shelf that has some.
    if (first && r.ok && !r.value.list.length) return (setWhere('skills'), find('skills', sort));
    setLooking(false);
    if (r.ok) setFound({ ...r.value, where: w, words: words.trim() });
    else setNoSearch(r.error);
  };
  useEffect(() => {
    void find('krypt', 'stars', true);
    if (start.link) void open('link', window.krypt.addons.link(start.link));
    void window.krypt.github.view().then((v) => setMe(v.login ?? ''));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const oops = error && (
    <div role="status" data-addon-error className="mt-3 text-sm text-amber-200">
      {error}
    </div>
  );

  if (step.at === 'preview')
    return (
      <Preview
        key={step.v.key}
        v={step.v}
        back={back}
        backTo={step.from?.source}
        done={leave}
      />
    );
  if (step.at === 'share') return <ShareMine back={home} />;
  if (step.at === 'pick')
    return (
      <>
        <Back go={home} />
        <h2 className="text-2xl font-bold tracking-tight text-white">{step.source}</h2>
        <div className="mt-1 text-sm text-krypt-muted">{busy ? 'Getting it. A large one can take a minute.' : `${count(step.choices.length, 'plugin')} in there. Pick one to see what is in it.`}</div>
        <div className="mt-5 grid grid-cols-1 gap-x-6 gap-y-0.5 min-[1180px]:grid-cols-2">
          {step.choices.map((c, i) => (
            <div key={`${c.name}${i}`} className="min-w-0">
            <button disabled={!!busy} onClick={() => void open(`pick:${i}`, window.krypt.addons.choice(step.key, i))} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-white/[0.04] disabled:opacity-50">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold text-white">{c.name || step.source.split('/').pop()}</span>
                <span className="block truncate text-xs text-krypt-muted">{busy === `pick:${i}` ? 'Getting it. A large one can take a minute.' : c.about || c.link || c.dir}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-white/30" />
            </button>
            {/* Under its own row: the top of a long list is scrolled away. */}
            {error && failed === `pick:${i}` && (
              <div role="status" data-addon-error className="px-2.5 pb-2 text-xs text-amber-200">
                {error}
              </div>
            )}
            </div>
          ))}
        </div>
      </>
    );

  return (
    <>
      <form
        className="mt-5 flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (link.trim()) void open('link', window.krypt.addons.link(link));
        }}
      >
        <label className="input flex min-w-0 flex-1 items-center gap-2 py-2">
          <Github className="h-4 w-4 shrink-0 text-krypt-muted" />
          <input aria-label="GitHub link" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35" placeholder="Paste a GitHub link" value={link} onChange={(e) => setLink(e.target.value)} />
        </label>
        <button className={cls(BTN_PRIMARY, 'shrink-0 py-2')} disabled={!link.trim() || !!busy}>
          {busy === 'link' ? 'Getting it' : 'Look inside'}
        </button>
        <button type="button" className={cls(BTN, 'shrink-0 py-2')} disabled={!!busy} onClick={() => void open('file', window.krypt.addons.file('zip'))}>
          <FileArchive className="mr-1 inline h-3.5 w-3.5" /> Zip
        </button>
        <button type="button" className={cls(BTN, 'shrink-0 py-2')} disabled={!!busy} onClick={() => void open('file', window.krypt.addons.file('folder'))}>
          <FolderOpen className="mr-1 inline h-3.5 w-3.5" /> Folder
        </button>
      </form>
      <div className="mt-2 px-1 text-xs text-white/45">Takes plugins and skills made for Claude Code, Codex, Gemini CLI and Cursor, and what you add works with every agent here. You see everything in one before anything is added, and nothing that runs by itself comes in.</div>
      {!found?.list.some((r) => r.repo === failed) && oops}

      <Head name="Browse">
        <button className={BTN_PRIMARY} data-addon-share onClick={() => setStep({ at: 'share' })}>
          <Share2 className="mr-1 inline h-3.5 w-3.5" /> Publish your own
        </button>
      </Head>
      <div className="mb-3 flex flex-wrap items-center gap-2 px-2.5">
        <div className="flex rounded-lg border border-white/10 bg-white/[0.03] p-0.5">
          {SHELVES.map(({ id: w, label }) => (
            <button key={w} aria-pressed={where === w} onClick={() => (setWhere(w), void find(w))} className={cls('rounded-md px-2.5 py-1 text-xs font-semibold', where === w ? 'bg-white/[0.12] text-white' : 'text-krypt-muted hover:text-white')}>
              {label}
            </button>
          ))}
        </div>
        <span className="flex-1" />
        <div role="group" aria-label="Order" className="flex rounded-lg border border-white/10 bg-white/[0.03] p-0.5">
          {SORTS.map((o) => (
            <button key={o.id} data-sort={o.id} aria-pressed={by === o.id} onClick={() => (setBy(o.id), void find(where, o.id))} className={cls('rounded-md px-2.5 py-1 text-xs font-semibold', by === o.id ? 'bg-white/[0.12] text-white' : 'text-krypt-muted hover:text-white')}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <form
        className="flex items-center gap-2 px-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void find();
        }}
      >
        <label className="input flex min-w-0 flex-1 items-center gap-2 py-2">
          <Search className="h-4 w-4 shrink-0 text-krypt-muted" />
          <input aria-label="Search GitHub" className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35" placeholder="Search: design, testing, databases" value={words} onChange={(e) => setWords(e.target.value)} />
        </label>
        <button className={cls(BTN, 'shrink-0 py-2')} disabled={looking}>
          {looking ? 'Looking' : 'Search'}
        </button>
      </form>
      {noSearch && (
        <div role="status" className="mt-3 px-2.5 text-sm text-amber-200">
          {noSearch}
        </div>
      )}
      {found && (
        <div className={cls('mt-3 px-2.5 transition-opacity', looking && 'opacity-50')} data-addon-found={found.list.length}>
          <div className="text-xs text-white/45">
            {found.list.length
              ? `${found.total.toLocaleString()} tagged on GitHub${found.total > found.list.length ? `, the ${found.list.length} ${by === 'stars' ? 'most starred' : 'latest'} here` : ''}. Anyone can tag theirs: nobody here checked them.`
              : found.where !== 'krypt'
                ? 'None match.'
                : found.words
                  ? 'None match. Try Any agent.'
                  : 'None yet. Publish yours and be the first.'}
          </div>
          <div className="-mx-2.5 mt-1.5 grid grid-cols-1 gap-x-6 gap-y-0.5 min-[1180px]:grid-cols-2">
            {found.list.map((r) => (
              <div key={r.repo} className="min-w-0">
              <button disabled={!!busy} onClick={() => void open(r.repo, window.krypt.addons.link(r.repo))} className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left hover:bg-white/[0.04] disabled:opacity-60">
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline gap-2">
                    <span className="truncate text-sm font-semibold text-white">{r.repo.split('/')[1]}</span>
                    <span className="truncate text-xs text-white/35">{me && r.repo.split('/')[0].toLowerCase() === me.toLowerCase() ? 'by you' : `by ${r.repo.split('/')[0]}`}</span>
                  </span>
                  <span className="block truncate text-xs text-krypt-muted">{busy === r.repo ? 'Getting it. A large one can take a minute.' : r.about}</span>
                </span>
                <span className="shrink-0 text-right text-[11px] text-white/45">
                  <span className="flex items-center justify-end gap-1">
                    <Star className="h-3 w-3" /> {short(r.stars)}
                  </span>
                  {r.pushed && timeAgo(r.pushed)}
                </span>
              </button>
              {error && failed === r.repo && (
                <div role="status" data-addon-error className="flex items-center gap-2 px-2.5 pb-2 text-xs text-amber-200">
                  <span className="min-w-0 flex-1">{error}</span>
                  <button className={cls(BTN, 'shrink-0')} onClick={() => void window.krypt.openExternal(`https://github.com/${r.repo}`)}>
                    Open on GitHub
                  </button>
                </div>
              )}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
/** The link that gets the same plugin again: a plugin in a folder of its repository keeps the folder. */
const linkOf = (a: Addon): string => {
  const [o, r, ...dir] = a.source.split('/');
  return `https://github.com/${o}/${r}${dir.length ? `/tree/HEAD/${dir.join('/')}` : ''}`;
};

const Back = ({ go, to }: { go: () => void; to?: string }) => (
  <button onClick={go} className="mb-4 mt-5 flex items-center gap-1.5 text-xs font-semibold text-krypt-muted hover:text-white">
    <ArrowLeft className="h-3.5 w-3.5" /> {to ?? 'Search plugins'}
  </button>
);
const Head = ({ name, n, children }: { name: string; n?: number; children?: React.ReactNode }) => (
  <div className="mb-3 mt-8 flex items-center gap-2 border-t border-white/[0.06] px-2.5 pt-6">
    <span className="text-sm font-semibold text-white">{name}</span>
    {!!n && <span className="text-xs text-white/35">{n}</span>}
    <span className="flex-1" />
    {children}
  </div>
);

function Preview({ v, back, backTo, done }: { v: AddonPreview; back: () => void; backTo?: string; done: () => void }) {
  const free = v.parts.filter((p) => !p.blocked);
  // An update starts from what is here now; a new one with everything it can add.
  const [on, setOn] = useState<Set<string>>(() => new Set(v.installed ? v.have : free.map((p) => p.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const carries = Math.round(free.filter((p) => on.has(p.id)).reduce((n, p) => n + (p.carries ?? 0), 0) / 4);
  const flip = (id: string): void =>
    setOn((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  const add = async (): Promise<void> => {
    setBusy(true);
    setError('');
    const r = await window.krypt.addons.install(v.key, [...on]);
    setBusy(false);
    if (!r.ok) return setError(r.error);
    useApp.getState().toast(r.value.notes.length ? 'warn' : 'ok', r.value.notes.length ? r.value.notes.join(' ') : `${v.title} added. New threads can use it.`);
    done();
  };
  return (
    <div data-addon-preview={v.name}>
      <Back go={back} to={backTo} />
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-2xl font-bold tracking-tight text-white">
            {v.title} {v.version && <span className="text-base font-normal text-white/35">{v.version}</span>}
          </h2>
          <div className="mt-1 text-sm text-krypt-muted">{v.about}</div>
          <div className="mt-1.5 text-xs text-white/45">
            {v.author && `By ${v.author}, from `}
            {v.url ? (
              <button className="underline decoration-white/25 underline-offset-2 hover:text-white" onClick={() => void window.krypt.openExternal(v.url!)}>
                {v.source}
              </button>
            ) : (
              v.source
            )}
            {v.commit && ` at ${v.commit.slice(0, 7)}`}
          </div>
        </div>
        <button className={cls(BTN_PRIMARY, 'shrink-0 px-5 py-2')} data-addon-add disabled={!on.size || busy} onClick={() => void add()}>
          {busy ? 'Adding' : v.installed ? 'Update' : `Add ${on.size === free.length ? 'all' : on.size}`}
        </button>
      </div>
      {v.installed?.same && <div className="mt-3 text-sm text-emerald-200">You have this version already.</div>}
      {v.installed && !v.installed.same && <div className="mt-3 text-sm text-krypt-muted">You have {v.installed.version || 'an earlier copy'}. Updating replaces its skills and agents; the old skills go to the bin.</div>}
      {error && (
        <div role="status" className="mt-3 text-sm text-amber-200">
          {error}
        </div>
      )}
      <div className="mt-4 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs leading-relaxed text-white/65">
        Somebody else wrote this and nobody here checked it. An agent follows a skill&apos;s words as instructions, so open the parts and read them.
        {carries > 0 && <span className="mt-1 block">{`What is ticked adds about ${carries.toLocaleString()} tokens to every request (an estimate from its length), in threads that load your skills.`}</span>}
        {v.left.length > 0 && <span className="mt-1 block text-amber-100/90">Left out: {v.left.join('. ')}.</span>}
      </div>
      {(['skill', 'agent', 'connector'] as const).map((k) => {
        const list = v.parts.filter((p) => p.kind === k);
        if (!list.length) return null;
        return (
          <div key={k} className="mt-6">
            <div className="mb-1 flex items-baseline gap-2">
              <span className="text-sm font-semibold text-white">{KIND[k].many}</span>
              <span className="text-xs text-white/35">{list.length}</span>
              <span className="ml-1 text-xs text-white/40">{KIND[k].note}</span>
            </div>
            {list.map((p) => (
              <Part key={p.id} p={p} on={on.has(p.id)} flip={() => flip(p.id)} />
            ))}
          </div>
        );
      })}
    </div>
  );
}

function Part({ p, on, flip }: { p: AddonPart; on: boolean; flip: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b border-white/[0.05] py-2" data-addon-part={p.id}>
      <div className="flex items-center gap-3">
        <input type="checkbox" aria-label={`Add ${p.name}`} checked={on && !p.blocked} disabled={!!p.blocked} onChange={flip} className="h-4 w-4 shrink-0 accent-violet-500" />
        <button onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <span className="min-w-0 flex-1">
            <span className={cls('block truncate text-sm font-semibold', p.blocked ? 'text-white/45' : 'text-white')}>{p.name}</span>
            <span className="block truncate text-xs text-krypt-muted">{p.about}</span>
          </span>
          <ChevronRight className={cls('h-4 w-4 shrink-0 text-white/30 transition-transform', open && 'rotate-90')} />
        </button>
      </div>
      {(p.blocked || p.notes.length > 0) && (
        <div className="ml-7 mt-1 space-y-0.5 text-xs text-amber-100/80">
          {p.blocked && <div>{p.blocked}</div>}
          {p.notes.map((n) => (
            <div key={n}>{n}</div>
          ))}
        </div>
      )}
      {open && (
        <div className="ml-7 mt-2">
          {p.about.length > 90 && <div className="mb-2 text-xs leading-relaxed text-white/70">{p.about}</div>}
          {p.text && <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/40 p-3 font-mono text-[11px] leading-relaxed text-white/75">{p.text}</pre>}
          {!!p.files?.length && <div className="mt-2 break-words text-xs text-white/45">Comes with {p.files.join(', ')}</div>}
        </div>
      )}
    </div>
  );
}

function ShareMine({ back }: { back: () => void }) {
  const [have, setHave] = useState<Awaited<ReturnType<typeof window.krypt.addons.shareable>> | null>(null);
  const [f, setF] = useState({ name: '', about: '', author: '', version: '1.0.0' });
  const [on, setOn] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [made, setMade] = useState<AddonMade | null>(null);
  const [writing, setWriting] = useState(false);
  useEffect(() => void window.krypt.addons.shareable().then(setHave), []);
  /** A skill written here is ticked, and names the plugin when it has no name yet. */
  const wrote = (name?: string): void => {
    setWriting(false);
    if (!name) return;
    void window.krypt.addons.shareable().then((h) => {
      setHave(h);
      const s = h.skills.find((x) => x.name === name);
      if (!s) return;
      setOn((x) => new Set(x).add(`skill:${name}`));
      setF((x) => ({ ...x, name: x.name || name, about: x.about || s.about }));
    });
  };
  const rows = useMemo(() => (have ? [...have.skills.map((s) => ({ kind: 'skill' as const, id: s.name, ...s })), ...have.agents.map((a) => ({ kind: 'agent' as const, ...a })), ...have.connectors.map((c) => ({ kind: 'connector' as const, ...c }))] : []), [have]);
  if (!have) return null;
  const picked = (k: string): string[] => rows.filter((r) => r.kind === k && on.has(`${k}:${r.id}`)).map((r) => r.id);
  const make = async (): Promise<void> => {
    setError('');
    const r = await window.krypt.addons.share({ ...f, skills: picked('skill'), agents: picked('agent'), connectors: picked('connector') });
    if (r.ok) setMade(r.value);
    else setError(r.error);
  };
  const copy = (t: string): void => {
    void navigator.clipboard.writeText(t);
    useApp.getState().toast('ok', 'Copied.');
  };
  if (made)
    return (
      <div data-addon-made={made.name}>
        <Back go={back} />
        <h2 className="text-2xl font-bold tracking-tight text-white">{made.name} is ready</h2>
        <p className="mt-1 max-w-xl text-sm text-krypt-muted">Publish it so anyone can find it under Search plugins, or send the zip to a friend. Nothing has left your computer yet.</p>
        {made.connectors.length > 0 && (
          <div data-addon-sends className="mt-4 max-w-xl rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-xs text-white/65">
            What its connectors say, as others will see it. A key with no name beside it can&apos;t be spotted, so read this first.
            {made.connectors.map((c) => (
              <div key={c.name} className="mt-2">
                <span className="font-semibold text-white/85">{c.name}</span>
                <span className="mt-0.5 block break-all font-mono text-[11px] text-white/75">{c.line}</span>
              </div>
            ))}
          </div>
        )}
        <PublishPlugin name={made.name} share={{ ...f, skills: picked('skill'), agents: picked('agent'), connectors: picked('connector') }} />
        <div className="mt-6 text-sm font-semibold text-white">Or do it by hand</div>
        <button className={cls(BTN, 'mt-2')} onClick={() => void window.krypt.addons.reveal(made.name)}>
          <FolderOpen className="mr-1 inline h-3.5 w-3.5" /> Open the folder
        </button>
        <ol className="mt-4 max-w-xl list-decimal space-y-4 pl-5 text-sm text-white/80">
          <li>
            Make a public repository.
            <button className={cls(BTN, 'ml-2')} onClick={() => void window.krypt.openExternal(`https://github.com/new?name=${encodeURIComponent(made.name)}&description=${encodeURIComponent(f.about.slice(0, 300))}&visibility=public`)}>
              Open GitHub
            </button>
          </li>
          <li>Upload what is inside the folder, with the hidden .claude-plugin folder.</li>
          <li>
            On the repository page, press the gear beside About and add this topic. That is what lists it here.
            <button className={cls(BTN, 'ml-2 font-mono')} onClick={() => copy(TOPIC)}>
              <Copy className="mr-1 inline h-3 w-3" /> {TOPIC}
            </button>
          </li>
        </ol>
      </div>
    );
  return (
    <div data-addon-sharing>
      <Back go={back} />
      <h2 className="text-2xl font-bold tracking-tight text-white">Publish your own</h2>
      <p className="mt-1 max-w-xl text-sm text-krypt-muted">Pack your skills, agents and connectors as one plugin. Here it works with every agent, and its skills are plain SKILL.md folders, which other agents' own apps can use too. The values of a connector&apos;s keys are left out, and you see what it says before you publish.</p>
      <div className="mt-5 grid max-w-2xl grid-cols-2 gap-3">
        <input className="input text-sm" placeholder="Name, like release-notes" aria-label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        <input className="input text-sm" placeholder="Made by" aria-label="Made by" value={f.author} onChange={(e) => setF({ ...f, author: e.target.value })} />
        <input className="input col-span-2 text-sm" placeholder="What it does, in a line" aria-label="What it does" value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} />
      </div>
      {writing ? (
        <div data-addon-writing className="glass-card mt-6 max-w-2xl rounded-xl p-3.5">
          <SkillEditor where="" onDone={wrote} />
        </div>
      ) : (
        <div className="mt-6 flex max-w-2xl items-center gap-3 text-sm text-krypt-muted">
          <button className={BTN} onClick={() => setWriting(true)}>
            Write a skill
          </button>
          {rows.length ? 'Plain instructions an agent follows. No code needed.' : 'Start here: plain instructions an agent follows. No code needed.'}
        </div>
      )}
      {(['skill', 'agent', 'connector'] as const).map((k) => {
        const list = rows.filter((r) => r.kind === k);
        const Icon = KIND[k].icon;
        if (!list.length) return null;
        return (
          <div key={k} className="mt-6 max-w-2xl">
            <div className="mb-1 text-sm font-semibold text-white">{KIND[k].many}</div>
            {list.map((r) => {
              const id = `${k}:${r.id}`;
              return (
                <label key={id} data-addon-mine={id} className="flex cursor-pointer items-center gap-3 border-b border-white/[0.05] py-2">
                  <input
                    type="checkbox"
                    checked={on.has(id)}
                    onChange={() =>
                      setOn((s) => {
                        const n = new Set(s);
                        if (!n.delete(id)) n.add(id);
                        return n;
                      })
                    }
                    className="h-4 w-4 shrink-0 accent-violet-500"
                  />
                  <Icon className="h-4 w-4 shrink-0 text-krypt-muted" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-white">{r.name}</span>
                    <span className="block truncate text-xs text-krypt-muted">{r.about}</span>
                  </span>
                </label>
              );
            })}
          </div>
        );
      })}
      {error && (
        <div role="status" data-addon-error className="mt-4 text-sm text-amber-200">
          {error}
        </div>
      )}
      <button className={cls(BTN_PRIMARY, 'mt-6 px-5 py-2')} disabled={!on.size || !f.name.trim()} onClick={() => void make()}>
        Make the plugin
      </button>
    </div>
  );
}
