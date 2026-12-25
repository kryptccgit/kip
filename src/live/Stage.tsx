import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Brain, Check, ChevronsRight, Circle, CircleDot, FileCode2, MessageSquare, SquareTerminal } from 'lucide-react';
import type { Item } from '@shared/types';
import { draftScene, nowOf, ROWS, sceneOf, stepsOf, waitsOn, type LiveFiles, type LiveFrame, type Row, type Scene, type Step } from '@shared/live';
import { unmark } from '@shared/unmark';
import { lookFor, shortPath } from '../components/tools';
import { highlight, knows } from '../lib/highlight';
import { cls } from '../lib/format';
import type { Extras } from './useLive';

// What one AI is doing, drawn as the thing itself: the file while it is written, the terminal with what it printed, the
// window it presses in. Only what really came from the agent is shown: nothing here is acted out.

const langOf = (file: string): string => {
  const name = (file.split(/[\\/]/).pop() ?? '').toLowerCase();
  const ext = name.includes('.') ? name.split('.').pop()! : name;
  return knows(ext) ? ext : '';
};

/** `plain`: a new file, where every line is new: no marks, it reads as the file. */
const Line = memo(function Line({ r, lang, wide, plain, delay }: { r: Row; lang: string; wide: boolean; plain: boolean; delay?: number }) {
  if (r.t === 'gap') return <div className="select-none px-3 py-0.5 text-white/25">⋯</div>;
  const html = r.text.length < 400 ? highlight(r.text, lang, false) : null;
  return (
    <div
      className={cls('flex pr-3', r.t === 'add' ? !plain && 'bg-emerald-500/[0.09]' : r.t === 'del' && 'bg-rose-500/[0.09] opacity-70', delay !== undefined && 'live-row')}
      style={delay ? { animationDelay: `${delay}ms` } : undefined}
    >
      <span className={cls('shrink-0 select-none pr-3 text-right tabular-nums text-white/25', wide ? 'w-12' : 'w-6')}>{wide ? (r.n ?? '') : ''}</span>
      <span className={cls('w-4 shrink-0 select-none', r.t === 'add' ? 'text-emerald-400/80' : 'text-rose-400/80')}>{r.t === 'add' && !plain ? '+' : r.t === 'del' ? '-' : ''}</span>
      {html === null ? <span className="min-w-0 whitespace-pre-wrap break-words text-white/85">{r.text || ' '}</span> : <span className="min-w-0 whitespace-pre-wrap break-words text-white/85" dangerouslySetInnerHTML={{ __html: html || ' ' }} />}
    </div>
  );
});

/** A box that follows its end while something is added to it, until the person scrolls up. */
function Follow({ follow, first, dep, children, className }: { follow: boolean; /** Else: what to bring into view, by selector. */ first?: string; dep: unknown; children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const loose = useRef(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (follow) {
      if (!loose.current) el.scrollTop = el.scrollHeight;
    } else {
      const at = first ? el.querySelector<HTMLElement>(first) : null;
      el.scrollTop = at ? Math.max(0, at.offsetTop - 48) : 0;
    }
  }, [follow, first, dep]);
  return (
    <div
      ref={box}
      onWheel={(e) => {
        const el = e.currentTarget;
        loose.current = e.deltaY < 0 || el.scrollHeight - el.scrollTop - el.clientHeight > 60;
      }}
      className={cls('relative min-h-0 flex-1 overflow-auto', className)}
    >
      {children}
    </div>
  );
}

const Bar = ({ icon, name, note }: { icon: ReactNode; name: string; note?: ReactNode }) => (
  <div className="flex h-8 shrink-0 items-center gap-2 border-b border-white/[0.07] bg-white/[0.03] px-3 text-[11px]">
    <span className="shrink-0 text-krypt-purple">{icon}</span>
    <span className="min-w-0 truncate font-mono text-white/75" title={name}>
      {name}
    </span>
    {note && <span className="ml-auto flex shrink-0 gap-2 tabular-nums">{note}</span>}
  </div>
);
const MONO = 'py-2 font-mono text-[12px] leading-[1.65]';
const Caret = () => <span className="live-caret" />;

/** A path as seen from the thread's folder. */
function inside(file: string, cwd?: string): string {
  const flat = (p: string): string => p.replace(/\\/g, '/').replace(/\/$/, '');
  const [f, c] = [flat(file), cwd ? `${flat(cwd)}/` : ''];
  return c && f.toLowerCase().startsWith(c.toLowerCase()) ? f.slice(c.length) : shortPath(file);
}
function Code({ s, play, id, cwd }: { s: Extract<Scene, { kind: 'code' | 'read' }>; play: boolean; id: string; cwd?: string }) {
  const lang = langOf(s.file);
  const writing = s.kind === 'code' && !!s.writing;
  const over = s.rows.length - ROWS;
  const rows = over > 0 ? (writing ? s.rows.slice(-ROWS) : s.rows.slice(0, ROWS)) : s.rows;
  const wide = rows.some((r) => r.n !== undefined);
  const added = s.rows.filter((r) => r.t === 'add').length;
  const gone = s.rows.filter((r) => r.t === 'del').length;
  const from = over > 0 && writing ? over : 0;
  return (
    <>
      <Bar
        icon={<FileCode2 className="h-3.5 w-3.5" />}
        name={inside(s.file, cwd)}
        note={
          s.kind === 'code' && (
            <>
              {s.fresh && <span className="text-white/40">whole file</span>}
              {added > 0 && <span className="text-emerald-300/90">+{added}</span>}
              {gone > 0 && <span className="text-rose-300/90">-{gone}</span>}
            </>
          )
        }
      />
      <Follow follow={writing} first=".live-first" dep={writing ? s.rows.length + (rows[rows.length - 1]?.text.length ?? 0) : id} className={cls('md-code', MONO)}>
        {from > 0 && <div className="px-3 text-white/25">{from} lines above</div>}
        {rows.map((r, i) => (
          <div key={from + i} className={!s.rows.slice(0, i).some((x) => x.t !== 'same' && x.t !== 'gap') && r.t !== 'same' && r.t !== 'gap' ? 'live-first' : undefined}>
            <Line r={r} lang={lang} wide={wide} plain={s.kind === 'code' && s.fresh} delay={play && !writing ? Math.min(i * 16, 480) : undefined} />
          </div>
        ))}
        {writing && (
          <div className={wide ? 'pl-16' : 'pl-10'}>
            <Caret />
          </div>
        )}
        {over > 0 && !writing && <div className="px-3 text-white/25">{over} more lines</div>}
        {s.kind === 'read' && !rows.length && <div className="px-3 text-white/35">Reading it</div>}
      </Follow>
    </>
  );
}

const WHAT = { new: ['new', 'text-emerald-400/80'], changed: ['changed', 'text-amber-300/80'], gone: ['deleted', 'text-rose-400/80'] } as const;
/** The files that changed while a command ran. */
function Files({ f }: { f: LiveFiles }) {
  const n = f.files.length + f.more;
  return (
    <div data-live-files className="max-h-[40%] shrink-0 overflow-auto border-t border-white/[0.07] px-3 py-2 text-[11px]">
      <div className="text-white/45">
        {n > 0 ? `${n} ${n === 1 ? 'file' : 'files'} changed while it ran` : 'Changed while it ran'}
        {f.ignored > 0 && `${n > 0 ? ', and ' : ': '}${f.ignored} that git ignores`}
      </div>
      {f.files.map((x) => (
        <div key={x.path} className="flex gap-3 font-mono leading-[1.7]">
          <span className={cls('w-14 shrink-0', WHAT[x.what][1])}>{WHAT[x.what][0]}</span>
          <span className="min-w-0 truncate text-white/75" title={x.path}>
            {x.path}
          </span>
        </div>
      ))}
      {f.more > 0 && <div className="text-white/35">{f.more} more</div>}
    </div>
  );
}

function Term({ s, running, failed, files }: { s: Extract<Scene, { kind: 'term' }>; running: boolean; failed: boolean; files?: LiveFiles }) {
  const out = s.out.length > 40_000 ? s.out.slice(-40_000) : s.out;
  return (
    <>
      <Bar icon={<SquareTerminal className="h-3.5 w-3.5" />} name="Terminal" note={failed ? <span className="text-rose-300/90">failed</span> : undefined} />
      <Follow follow dep={s.command.length + s.out.length} className={cls('px-3', MONO)}>
        <div className="whitespace-pre-wrap break-words text-white">
          <span className="select-none text-krypt-purple">❯ </span>
          {s.command}
          {s.writing && <Caret />}
        </div>
        {/* eslint-disable-next-line no-control-regex */}
        {out && <div className="mt-1 whitespace-pre-wrap break-words text-white/65">{out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '')}</div>}
        {running && !s.writing && <Caret />}
      </Follow>
      {files && <Files f={files} />}
    </>
  );
}

/** The newest picture of its hands' work up to this step: its own, else the one before, so the view never goes blank. */
function pictureAt(steps: readonly Step[], id: string, frames: ReadonlyMap<string, LiveFrame>): { src: string; frame?: LiveFrame; old: boolean } | null {
  const at = steps.findIndex((s) => s.id === id);
  for (let i = at; i >= 0; i--) {
    const s = steps[i];
    if (s.kind !== 'tool') continue;
    const f = frames.get(s.id);
    if (f) return { src: f.img, frame: f, old: i !== at };
    const p = s.pictures?.[s.pictures.length - 1];
    if (p?.url) return { src: p.url, old: i !== at };
  }
  return null;
}
const WHERE = { computer: 'On your computer', browser: 'In your browser', preview: 'On its preview page', phone: 'On the phone' };
const pct = (n: number): string => `${Math.min(100, Math.max(0, n * 100))}%`;
function Screen({ s, pic }: { s: Extract<Scene, { kind: 'screen' }>; pic: ReturnType<typeof pictureAt> }) {
  if (!pic)
    return (
      <Follow follow={false} dep={s.text} className="p-3 text-xs leading-relaxed text-white/60">
        <div className="whitespace-pre-wrap break-words">{s.text.slice(0, 6000) || WHERE[s.where]}</div>
      </Follow>
    );
  const m = pic.frame?.mark;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative min-h-0 flex-1 p-2">
        <div className="flex h-full items-center justify-center">
          <div className="relative flex max-h-full max-w-full">
            <img src={pic.src} alt="" className="max-h-full max-w-full rounded-md object-contain" />
            {m && !pic.old && (
              <>
                {m.w > 0 && <span className="live-box" style={{ left: pct(m.x), top: pct(m.y), width: pct(m.w), height: pct(m.h) }} />}
                {/* Over a part it knows, only the ring: a dot would hide what the button says. */}
                <span className={cls('live-hand', m.w > 0 && 'live-ring')} style={{ left: pct(m.x + m.w / 2), top: pct(m.y + m.h / 2) }} />
              </>
            )}
          </div>
        </div>
      </div>
      {/* Always there, so the picture does not jump when the words come. */}
      <div className="h-7 shrink-0 truncate border-t border-white/[0.07] px-3 py-1.5 text-[11px] text-white/60">{pic.old ? '' : pic.frame?.label}</div>
    </div>
  );
}

function Body({ s, id, play, running, failed, pic, files, cwd }: { cwd?: string; files?: LiveFiles; s: Scene; id: string; play: boolean; running: boolean; failed: boolean; pic: ReturnType<typeof pictureAt> }) {
  switch (s.kind) {
    case 'code':
    case 'read':
      return <Code s={s} play={play} id={id} cwd={cwd} />;
    case 'term':
      return <Term s={s} running={running} failed={failed} files={files} />;
    case 'screen':
      return <Screen s={s} pic={pic} />;
    case 'find':
      return (
        <Follow follow={false} dep={id} className={cls('px-3', MONO)}>
          <div className="text-white">{s.what}</div>
          {s.hits.map((h, i) => (
            <div key={i} className={cls('truncate text-white/60', play && 'live-row')} style={play ? { animationDelay: `${Math.min(i * 16, 480)}ms` } : undefined}>
              {h}
            </div>
          ))}
        </Follow>
      );
    case 'web':
      return (
        <Follow follow={false} dep={id} className="px-3 py-2 text-xs leading-relaxed">
          <div className="break-all font-mono text-white">{s.at}</div>
          <div className="mt-2 whitespace-pre-wrap break-words text-white/60">{unmark(s.text.slice(0, 8000))}</div>
        </Follow>
      );
    case 'list':
      return (
        <Follow follow={false} dep={id} className="space-y-1.5 p-3 text-xs">
          {s.rows.map((r, i) => (
            <div key={i} className={cls('flex items-start gap-2', r.state === 'completed' ? 'text-white/40' : r.state === 'in_progress' ? 'text-white' : 'text-white/65')}>
              <span className="mt-0.5 shrink-0">{r.state === 'completed' ? <Check className="h-3 w-3 text-emerald-400" /> : r.state === 'in_progress' ? <CircleDot className="h-3 w-3 text-krypt-purple" /> : <Circle className="h-3 w-3" />}</span>
              {r.text}
            </div>
          ))}
        </Follow>
      );
    case 'say':
    case 'think':
      return (
        <Follow follow={running} dep={s.text.length} className={cls('p-4 text-[13px] leading-relaxed', s.kind === 'think' ? 'italic text-white/50' : 'text-white/85')}>
          <div className="whitespace-pre-wrap break-words">
            {unmark(s.text)}
            {running && <Caret />}
          </div>
        </Follow>
      );
    case 'tool':
      return (
        <Follow follow={false} dep={id + s.text.length} className="space-y-1.5 p-3 text-xs leading-relaxed">
          {s.fields.map(([k, v]) => (
            <div key={k} className="flex gap-3">
              <span className="w-24 shrink-0 text-white/40">{k}</span>
              <span className="min-w-0 whitespace-pre-wrap break-words text-white/85">{v.slice(0, 2000)}</span>
            </div>
          ))}
          {s.text && <div className="whitespace-pre-wrap break-words border-t border-white/[0.07] pt-2 text-white/60">{s.text.slice(0, 6000)}</div>}
        </Follow>
      );
  }
}

const I = 'h-3 w-3';
function nameOf(s: Step, now = true): { icon: ReactNode; verb: string; detail: string } {
  if (s.kind === 'text') return { icon: <MessageSquare className={I} />, verb: now ? 'Writing' : 'Said', detail: '' };
  if (s.kind === 'thinking') return { icon: <Brain className={I} />, verb: now ? 'Thinking' : 'Thought', detail: '' };
  const l = lookFor(s.name, s.input, s.title, s.toolKind);
  // The file's name: where it is stands over its lines.
  return { icon: l.icon, verb: l.verb, detail: l.file ? (l.file.split(/[\\/]/).pop() ?? '') : l.detail.split('\n')[0] };
}

export function Stage({ items, running, extras, cwd, onAnswer }: { items: readonly Item[]; running: boolean; extras: Extras; cwd?: string; /** The window's way to the chat, where what it asks is answered. */ onAnswer?: () => void }) {
  const steps = useMemo(() => stepsOf(items), [items]);
  /** A step the person went back to. None: it follows. */
  const [picked, setPicked] = useState<string | null>(null);
  const draft = extras.draft && draftScene(extras.draft, cwd) ? extras.draft : null;
  const back = picked ? steps.find((s) => s.id === picked) : undefined;
  const now = back ?? (draft ? undefined : nowOf(steps));
  /** What a command that still runs has printed, where its engine says so only when asked. */
  const printed = now ? extras.outs.get(now.id) : undefined;
  const scene = useMemo<Scene | null>(() => {
    if (now) return now.kind === 'tool' ? sceneOf(now.status === 'running' && !now.result && printed ? { ...now, result: printed } : now, cwd) : { kind: now.kind === 'text' ? 'say' : 'think', text: now.text };
    return draft ? draftScene(draft, cwd) : null;
  }, [now, draft, cwd, printed]);
  const id = now?.id ?? draft?.id ?? '';

  // What was there when the view opened, and what was watched while it was written, does not come in again.
  const old = useRef<Set<string> | null>(null);
  old.current ??= new Set(steps.map((s) => s.id));
  useEffect(() => {
    if (draft) old.current!.add(draft.id);
  }, [draft]);
  const play = !back && !old.current.has(id);

  // Counted from when this view saw it begin. One that ran already has no time: it would be made up.
  const began = useRef<{ id: string; at: number } | null>(null);
  const busy = now?.kind === 'tool' && now.status === 'running';
  if (busy && !old.current.has(id) && began.current?.id !== id) began.current = { id, at: Date.now() };
  const [, tick] = useState(0);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [busy, id]);
  const secs = busy && began.current?.id === id ? Math.floor((Date.now() - began.current.at) / 1000) : 0;

  const strip = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!picked && strip.current) strip.current.scrollLeft = strip.current.scrollWidth;
  }, [steps.length, picked]);

  const others = steps.filter((s) => s.kind === 'tool' && s.status === 'running' && s.id !== id).length;
  const wait = waitsOn(items);
  const head = now ? nameOf(now, running && !back) : draft ? nameOf({ kind: 'tool', id: draft.id, name: draft.name, input: draft.input, status: 'running' }) : null;
  // A command that only writes a file is called what it does.
  if (head && scene?.kind === 'code' && now?.kind === 'tool' && (head.verb === 'Run' || !head.detail)) Object.assign(head, { verb: 'Write', detail: scene.file.split(/[\\/]/).pop() ?? '' });
  const go = (by: number): void => {
    const at = steps.findIndex((s) => s.id === id);
    const next = (at < 0 ? steps.length : at) + by;
    setPicked(next >= steps.length - 1 && running ? null : (steps[Math.max(0, Math.min(steps.length - 1, next))]?.id ?? null));
  };

  return (
    <div
      data-live-stage
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        go(e.key === 'ArrowLeft' ? -1 : 1);
      }}
      className="flex min-h-0 flex-1 flex-col gap-2 p-3 outline-none"
    >
      <div className="flex h-5 shrink-0 items-center gap-2 text-xs">
        <span className={cls('h-1.5 w-1.5 shrink-0 rounded-full', wait ? 'bg-amber-400' : running ? 'animate-pulse bg-krypt-purple' : 'bg-white/25')} />
        {head ? (
          <>
            <span className="shrink-0 font-semibold text-white">{head.verb}</span>
            <span className="min-w-0 truncate font-mono text-[11px] text-white/50">{head.detail}</span>
          </>
        ) : (
          <span className="text-white/50">{running ? 'Starting' : 'Nothing yet'}</span>
        )}
        <span className="ml-auto shrink-0 tabular-nums text-white/40">
          {back ? 'earlier' : [secs >= 2 && !wait && `${secs}s`, others > 0 && `${others} more at once`, !running && steps.length > 0 && 'finished'].filter(Boolean).join(' · ')}
        </span>
      </div>
      <div className="live-screen relative flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-white/10 bg-black/45">
        {scene ? (
          <div key={scene.kind === 'screen' ? 'screen' : id} className={cls('flex min-h-0 flex-1 flex-col', play && scene.kind !== 'screen' && 'live-in')}>
            <Body cwd={cwd} files={extras.files.get(id)} s={scene} id={id} play={play} running={!back && !wait && (busy || (running && now?.kind !== 'tool'))} failed={now?.kind === 'tool' && now.status === 'error'} pic={scene.kind === 'screen' ? pictureAt(steps, id, extras.frames) : null} />
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-center text-xs text-white/40">{running ? 'Waiting for its first step' : 'Send a message, and what it does shows here as it happens.'}</div>
        )}
        {wait && !back && (
          <div className="flex shrink-0 items-center gap-2 border-t border-amber-400/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
            It waits for your answer in the chat.
            {onAnswer && (
              <button onClick={onAnswer} className="ml-auto rounded-md border border-amber-300/40 px-2 py-0.5 font-semibold hover:bg-amber-400/15">
                Answer
              </button>
            )}
          </div>
        )}
      </div>
      {steps.length > 0 && (
        <div className="flex h-7 shrink-0 items-center gap-1.5">
          <div ref={strip} className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
            {steps.map((s) => {
              const here = s.id === id;
              const n = nameOf(s, running && here && !back);
              return (
                <button
                  key={s.id}
                  onClick={() => setPicked(here && back ? null : s.id)}
                  title={`${n.verb} ${n.detail}`.trim().slice(0, 200)}
                  aria-label={`${n.verb} ${n.detail}`.trim().slice(0, 200)}
                  className={cls(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-md border [&_svg]:h-3 [&_svg]:w-3',
                    here ? 'border-krypt-purple/60 bg-krypt-purple/20 text-white' : 'border-transparent text-white/40 hover:bg-white/10 hover:text-white',
                    s.kind === 'tool' && s.status === 'error' && 'text-rose-300',
                    s.kind === 'tool' && s.status === 'running' && 'animate-pulse',
                  )}
                >
                  {n.icon}
                </button>
              );
            })}
          </div>
          {back && (
            <button onClick={() => setPicked(null)} className="flex shrink-0 items-center gap-1 rounded-md border border-krypt-purple/50 bg-krypt-purple/15 px-2 py-0.5 text-[11px] font-semibold text-white">
              <ChevronsRight className="h-3 w-3" /> {running ? 'Back to live' : 'Newest'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
