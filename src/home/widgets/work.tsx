import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Brain, ChevronRight, Folder, FolderPlus, History, MessageSquare, Pin, Plus, Zap } from 'lucide-react';
import { type Automation, type ThreadMeta } from '@shared/types';
import { useBrain } from '../../lib/brainView';
import { PickUp } from '../../components/HomeStart';
import { cls, timeAgo } from '../../lib/format';
import { tidy } from '../../lib/screen';
import { useApp } from '../../state/store';
import { Blank, FOCUS, Label, num, oneOf, ROW, str, useNow, useOnce, useSize, type BodyProps } from './kit';
import { pickThreads, whenNext, WHICH, type Which } from './pure';

// Your work: threads, projects, what is going on, automations and the Brain.

const ago = (at: number): string => timeAgo(new Date(at).toISOString());

/** The classic home's own list, without the line and the space that part it from the card above. */
export function Pick({ w }: BodyProps) {
  return (
    <div className="h-full overflow-y-auto">
      <div className={cls('peer [&>div]:mt-0 [&>div]:border-0 [&>div]:pt-1', w.title && '[&>div>div:first-child]:hidden')}><PickUp /></div>
      <div className="hidden h-full peer-empty:block">
        <Blank icon={History} note="Threads that wait on you, that work, and your latest ones show here.">Nothing to pick up yet</Blank>
      </div>
    </div>
  );
}

function ThreadRow({ t, project }: { t: ThreadMeta; project?: string }) {
  const works = useApp((s) => !!s.running[t.id]);
  const needs = useApp((s) => !!s.needs[t.id]);
  const says = needs ? 'Needs you' : works ? 'Working' : '';
  return (
    <button onClick={() => void useApp.getState().selectThread(t.id)} className={cls(ROW, 'gap-2.5 px-2 py-1.5')} title={t.title || 'New thread'}>
      <span className={cls('h-1.5 w-1.5 shrink-0 rounded-full', needs ? 'bg-amber-400' : works ? 'animate-pulse bg-krypt-purple' : t.unread ? 'bg-white' : 'bg-white/20')} />
      <span className="min-w-0 flex-1">
        <span className={cls('block truncate text-[13px] leading-snug', needs || t.unread ? 'font-semibold text-white' : 'text-white/85')}>{t.title || 'New thread'}</span>
        {project && <span className="block truncate text-[11px] leading-snug text-white/40">{project}</span>}
      </span>
      {t.pinned && <Pin className="h-3 w-3 shrink-0 text-white/30" aria-label="Pinned" />}
      <span className={cls('shrink-0 text-[11px] tabular-nums', needs ? 'text-amber-300' : 'text-white/40')}>{says || ago(t.updatedAt)}</span>
    </button>
  );
}

export const WHICH_NAME: Record<Which, string> = { recent: 'Recent', pinned: 'Pinned', unread: 'Unread', working: 'Working', project: 'One project' };
const NONE: Record<Which, [string, string]> = {
  recent: ['No threads yet', 'The ones you start show here, the latest on top.'],
  pinned: ['Nothing pinned', 'Pin a thread from its menu in the sidebar.'],
  unread: ['Nothing unread', 'Threads that finished while you were elsewhere show here.'],
  working: ['Nothing is working', 'Threads show here while their agent works.'],
  project: ['No threads in this project', 'Start one and it shows here.'],
};
export function Threads({ w }: BodyProps) {
  const threads = useApp((s) => s.threads);
  const projects = useApp((s) => s.projects);
  const running = useApp((s) => s.running);
  const now = useNow('minute');
  const which = oneOf(w.opts.which, WHICH);
  const project = str(w.opts.project);
  const count = num(w.opts.count, 8, 1, 50);
  const list = useMemo(() => pickThreads(threads, which, { running, project, count, now }), [threads, which, running, project, count, now]);
  const name = (id: string): string | undefined => projects.find((p) => p.id === id)?.name;
  const gone = which === 'project' && !name(project);
  // As high as whole rows are: a line of words cut through the middle reads as broken.
  const [room, { h }] = useSize<HTMLDivElement>();
  const rows = useRef<HTMLDivElement>(null);
  const [row, setRow] = useState(0);
  useLayoutEffect(() => setRow((rows.current?.firstElementChild as HTMLElement | null)?.offsetHeight ?? 0));
  const whole = row && h > row && list.length * row > h ? Math.floor(h / row) * row : undefined;
  return (
    <div className="flex h-full flex-col">
      <Label w={w}>{which === 'project' ? (name(project) ?? 'Threads') : which === 'recent' ? 'Recent threads' : WHICH_NAME[which]}</Label>
      <div ref={room} className="min-h-0 flex-1">
        <div ref={rows} className="h-full overflow-y-auto" style={{ maxHeight: whole }}>
          {gone ? (
            <Blank icon={Folder} note="Choose it in this widget's options.">{project ? 'That project is gone' : 'No project picked'}</Blank>
          ) : list.length ? (
            list.map((t) => <ThreadRow key={t.id} t={t} project={which === 'project' ? undefined : name(t.projectId)} />)
          ) : (
            <Blank icon={MessageSquare} note={NONE[which][1]}>{NONE[which][0]}</Blank>
          )}
        </div>
      </div>
    </div>
  );
}

export function Projects({ w }: BodyProps) {
  const projects = useApp((s) => s.projects);
  const threads = useApp((s) => s.threads);
  const running = useApp((s) => s.running);
  const needs = useApp((s) => s.needs);
  const [busy, go] = useOnce();
  // For the "5m ago" lines.
  useNow('minute');
  const count = num(w.opts.count, 8, 1, 50);
  const tiles = useMemo(
    () =>
      projects
        .filter((p) => !p.scratch && !p.scan)
        .map((p) => {
          const mine = threads.filter((t) => t.projectId === p.id && !t.side && !t.settledAt && !t.scan).sort((a, b) => b.updatedAt - a.updatedAt);
          return { p, last: mine[0], at: mine[0]?.updatedAt ?? p.createdAt, works: mine.filter((t) => running[t.id]).length, needs: mine.filter((t) => needs[t.id]).length };
        })
        .sort((a, b) => b.at - a.at)
        .slice(0, count),
    [projects, threads, running, needs, count],
  );
  const s = useApp.getState();
  const add = (): void => go(() => s.addProject());
  if (!tiles.length) return <Blank icon={FolderPlus} note="Every folder you open gets a tile here." action={{ label: 'Open a folder', run: add, off: busy }}>No projects yet</Blank>;
  return (
    <div className="flex h-full flex-col">
      <Label
        w={w}
        right={
          <button onClick={add} disabled={busy} title="Open a folder" aria-label="Open a folder" className={cls('rounded-md p-1 text-white/45 hover:bg-white/10 hover:text-white', FOCUS)}>
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
        }
      >
        Projects
      </Label>
      <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(min(148px,100%),1fr))] gap-2 overflow-y-auto p-0.5">
        {tiles.map(({ p, last, works, needs: waits }) => (
          <div key={p.id} className="group flex items-stretch rounded-xl border border-white/[0.07] bg-white/[0.03] transition focus-within:border-white/25 hover:border-white/20 hover:bg-white/[0.06]">
            <button disabled={busy} onClick={() => go(() => s.newThread(p.id))} title={`Start a new thread in ${p.name}\n${tidy(p.path)}`} aria-label={`Start a new thread in ${p.name}`} className={cls('relative min-w-0 flex-1 rounded-xl px-3 py-2 text-left disabled:opacity-60', FOCUS)}>
              <span className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-white/90">{p.name}</span>
                <Plus className="h-3.5 w-3.5 shrink-0 text-white/0 transition group-focus-within:text-white/60 group-hover:text-white/60" />
              </span>
              <span className={cls('block truncate text-[11px]', waits ? 'text-amber-300' : 'text-white/40')}>{waits ? `${waits} need${waits > 1 ? '' : 's'} you` : works ? `${works} working` : last ? ago(last.updatedAt) : 'No threads yet'}</span>
            </button>
            {last && (
              <button onClick={() => void s.selectThread(last.id)} title={`Open the latest thread: ${last.title || 'New thread'}`} aria-label={`Open the latest thread in ${p.name}`} className={cls('flex w-8 shrink-0 items-center justify-center rounded-r-xl border-l border-white/[0.06] text-white/35 transition hover:bg-white/[0.07] hover:text-white', FOCUS)}>
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Threads that finished since midnight, as the Board counts them. Read again when a turn ends or the window comes back. */
function useDone(): number | null {
  const [n, setN] = useState<number | null>(null);
  const running = useApp((s) => s.running);
  const needs = useApp((s) => s.needs);
  const today = new Date(useNow('minute')).setHours(0, 0, 0, 0);
  useEffect(() => {
    let live = true;
    const read = (): void => void window.krypt.board(1).then((l) => live && setN(l.filter((t) => t.status === 'done' && t.at >= today).length), () => undefined);
    const t = setTimeout(read, 600);
    window.addEventListener('focus', read);
    return () => {
      live = false;
      clearTimeout(t);
      window.removeEventListener('focus', read);
    };
  }, [running, needs, today]);
  return n;
}
export function Status() {
  const working = useApp((s) => Object.keys(s.running).filter((id) => s.running[id] && !s.needs[id]).length);
  const waits = useApp((s) => Object.keys(s.needs).length);
  const done = useDone();
  const [box, { w: wide, h }] = useSize<HTMLButtonElement>();
  // Tall and narrow: under each other.
  const column = wide < 190 && h > 120;
  const cell = (n: number | null, says: string, dot: string) => (
    <span className={cls('flex min-w-0 flex-1', column ? 'items-center gap-2.5' : 'flex-col items-center justify-center')}>
      <span className={cls('font-bold leading-none tabular-nums', column && 'min-w-[1.6em] text-right', n ? 'text-white' : 'text-white/35')} style={{ fontSize: column ? 'min(26px, 17cqh)' : 'clamp(20px, min(13cqw, 42cqh), 64px)' }}>{n ?? '·'}</span>
      <span className={cls('flex max-w-full items-center gap-1.5 text-[11px] text-white/50', !column && 'mt-1.5')}>
        {(column || wide > 200) && <span className={cls('h-1.5 w-1.5 shrink-0 rounded-full', n ? dot : 'bg-white/15')} />}
        <span className="truncate">{says}</span>
      </span>
    </span>
  );
  return (
    <button ref={box} onClick={() => useApp.getState().setShowBoard(true)} title="Open the Board" aria-label={`${waits} need you, ${working} working${done === null ? '' : `, ${done} done today`}. Open the Board`} className={cls('flex h-full w-full rounded-xl px-1 transition hover:bg-white/[0.04]', column ? 'flex-col py-1' : 'items-center', FOCUS)}>
      {cell(waits, 'Need you', 'bg-amber-400')}
      {cell(working, 'Working', 'animate-pulse-slow bg-krypt-purple')}
      {cell(done, wide < 220 && !column ? 'Done' : 'Done today', 'bg-emerald-400')}
    </button>
  );
}

export function Automations({ w }: BodyProps) {
  const list = useApp((s) => s.automations);
  const now = useNow('minute');
  const count = num(w.opts.count, 5, 1, 50);
  const rows = useMemo(() => {
    const st = (a: Automation): 0 | 1 | 2 => (a.runs.some((r) => r.status === 'waiting') ? 0 : a.runs.some((r) => r.status === 'running') ? 1 : 2);
    return list
      .map((a) => ({ a, st: st(a), next: a.enabled ? a.nextRun : undefined }))
      .filter((x) => x.st < 2 || x.a.enabled)
      .sort((x, y) => x.st - y.st || (x.next ?? Infinity) - (y.next ?? Infinity) || x.a.name.localeCompare(y.a.name))
      .slice(0, count);
  }, [list, count]);
  const open = (a?: Automation): void => {
    const s = useApp.getState();
    s.setAutomationsTab(a && (a.flow || a.steps?.length) ? 'workflows' : 'all');
    s.setShowAutomations(true);
  };
  if (!rows.length)
    return list.length ? (
      <Blank icon={Zap} note="Turn one on and its next run shows here." action={{ label: 'See them', run: () => open() }}>Every automation is off</Blank>
    ) : (
      <Blank icon={Zap} note="Work that starts by itself: on a schedule, or when something happens." action={{ label: 'Make one', run: () => open() }}>No automations yet</Blank>
    );
  return (
    <div className="flex h-full flex-col">
      <Label w={w}>Automations</Label>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.map(({ a, st, next }) => (
          <button key={a.id} onClick={() => open(a)} title={`${a.name}\nOpen Automations`} className={cls(ROW, 'gap-2.5 px-2 py-1.5')}>
            <span className={cls('h-1.5 w-1.5 shrink-0 rounded-full', st === 0 ? 'bg-amber-400' : st === 1 ? 'animate-pulse-slow bg-emerald-400' : 'bg-white/20')} />
            <span className="min-w-0 flex-1 truncate text-[13px] text-white/85">{a.name}</span>
            <span className={cls('shrink-0 text-[11px] tabular-nums', st === 0 ? 'text-amber-300' : st === 1 ? 'text-emerald-300' : 'text-white/45')}>
              {st === 0 ? 'Waits for you' : st === 1 ? 'Running' : next ? whenNext(next, now) : 'On demand'}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

export function BrainBody() {
  const { view } = useBrain();
  const asks = view?.asks.length ?? 0;
  const notes = view?.notes.length ?? 0;
  if (!view) return null;
  return (
    <button onClick={() => useApp.getState().setShowBrain(true)} title="Open the Brain" className={cls('flex h-full w-full items-center gap-3 overflow-hidden rounded-xl px-2 text-left transition hover:bg-white/[0.04]', FOCUS)}>
      <span className="relative flex shrink-0 items-center justify-center rounded-2xl bg-white/[0.06]" style={{ width: 'clamp(34px, min(24cqw, 58cqh), 84px)', height: 'clamp(34px, min(24cqw, 58cqh), 84px)' }}>
        <Brain className="h-1/2 w-1/2 text-white/75" />
        {asks > 0 && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-amber-400" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-bold leading-tight text-white" style={{ fontSize: 'clamp(14px, min(8.5cqw, 24cqh), 30px)' }}>{asks ? `${asks} to look at` : notes ? 'All read' : 'Empty'}</span>
        <span className="mt-0.5 block truncate text-[11px] text-white/50">
          {asks ? `suggested ${asks === 1 ? 'note' : 'notes'}` : notes ? `${notes} ${notes === 1 ? 'note' : 'notes'} kept` : view.on ? 'Notes you and your agents keep' : 'The Brain is off'}
        </span>
      </span>
    </button>
  );
}
