import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ComponentType, type CSSProperties, type Dispatch, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { Brain, Activity, AlarmClock, AlarmClockOff, Archive, ArchiveRestore, Bot, Check, ChevronDown, ChevronRight, Columns2, Cpu, Folder, FolderOpen, FolderPlus, GitBranch, GitBranchPlus, Globe, History, Home, KanbanSquare, Layers, type LucideIcon, MessageSquarePlus, MoreHorizontal, NotebookPen, PanelLeft, PanelRight, PenLine, Pin, PinOff, Plug, Puzzle, Plus, Search, Settings, SlidersHorizontal, Trash2, Workflow, Zap } from 'lucide-react';
import { nameOf, pctOf, Ring, serviceOf, whenOf } from './LimitRing';
import { KIP_NAME, KIP_ROLE } from '@shared/kipsay';
import { KIP, type LimitInfo, type ThreadMeta, type ThreadOrganise } from '@shared/types';
import { KipFace } from '../kip/Kip';
import { useSimple } from '../lib/simple';
import { wearProfile } from '../lib/customKeys';
import { startFrom } from '@shared/profilePresets';
import { useApp } from '../state/store';
import { useBrain } from '../lib/brainView';
import { BarBackdrop } from './backdrops/BarBackdrop';
import { PlateIcon } from './PlateIcon';
import { MonitorSmartphone, RefreshCcwDot } from 'lucide-react';
import { RAIL_IDS, railSplit, railToggle, type RailId } from '../lib/rail';
import { repingDot, useRepings } from '../lib/repings';
import { notesOf, outTitle } from '../lib/waitText';
import { cls, timeAgo } from '../lib/format';
import { goesAlong } from '../lib/hold';
import { keyLabel } from '../lib/keys';
import { isSnoozed, snoozeChoices, wakesAt } from '../lib/snooze';
import { MENU_HEAD, MENU_ITEM, PopMenu } from './PopMenu';
import { GlassPanel } from './glass/GlassPanel';
import { GlassLens } from './glass/GlassSegmented';
import { GLASS_TINTS } from './glass/glassPresets';
import { useGlideLens } from './glass/useGlideLens';
import { ResizeHandle, usePanelSize } from './Resize';
import { ConfirmDelete } from './ui';
import { DISCORD, SITE } from '../lib/links';
import { badgeInk } from '../lib/badge';
import { profilesOf, type SidePart } from '@shared/profile';
import { useSideList, useShell } from '../lib/shell';
import { RAIL, listTop, railMenuAt, railPlace, sideChunks, listAway, underButtons, windowInsets, type RailPlace, type SideChunk } from '../lib/shellLayout';

/** Kip: the agent who starts and watches the other threads. His conversations sit here, not under a project. */

/**
 * A thread row as a keyboard stop: Tab reaches it, Enter or Space opens it, and the up and down arrows move between
 * rows. Only keys pressed on the row itself count, so its delete button and menus keep theirs.
 */
function rowKeys(open: () => void): { role: 'button'; tabIndex: number; 'data-thread-row': true; onKeyDown: (e: KeyboardEvent<HTMLElement>) => void } {
  return {
    role: 'button',
    tabIndex: 0,
    'data-thread-row': true,
    onKeyDown: (e) => {
      if (e.target !== e.currentTarget) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const rows = [...document.querySelectorAll<HTMLElement>('[data-thread-row]')];
        rows[rows.indexOf(e.currentTarget) + (e.key === 'ArrowDown' ? 1 : -1)]?.focus();
      }
    },
  };
}

/** Gone from a thread's row while it asks "Delete?": with them the answers ran past the sidebar's edge. */
const ASKING = 'group-has-[[data-asking]]/t:!hidden';

/** What was folded and opened in the list, for when it is drawn again: hidden, it is not in the page at all. */
const keptState = goesAlong<unknown>('sidebar');
function useKept<T>(name: string, first: () => T): [T, Dispatch<SetStateAction<T>>] {
  const [v, set] = useState<T>(() => (keptState.has(name) ? (keptState.get(name) as T) : first()));
  useEffect(() => void keptState.set(name, v), [name, v]);
  return [v, set];
}

function KipEntry() {
  const active = useApp((s) => s.activeThreadId);
  const threads = useApp((s) => s.threads);
  const running = useApp((s) => s.running);
  const openKip = useApp((s) => s.openKip);
  const select = useApp((s) => s.selectThread);
  const remove = useApp((s) => s.removeThread);
  const [more, setMore] = useKept('kip', () => false);
  const mine = threads.filter((t) => t.projectId === KIP && !t.side).sort((a, b) => b.updatedAt - a.updatedAt);
  const busy = mine.some((t) => running[t.id]);
  const on = mine.some((t) => t.id === active);
  const unread = mine.some((t) => t.unread && t.id !== active);
  return (
    <div className="px-3 pb-4">
      <div data-tour="kip" className={cls('group flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition', on ? 'bg-white/[0.07] text-white' : 'text-white/85 hover:bg-white/[0.045]')}>
        <button data-pick onClick={() => void openKip()} className="flex min-w-0 flex-1 items-center gap-2.5 text-left" title="Talk to Kip">
          <KipFace busy={busy} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5 text-[13px] font-semibold leading-tight">
              {KIP_NAME}
              {unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white" title="Something new since you last looked" />}
            </span>
            <span className="block truncate text-[11px] leading-tight text-krypt-muted">{busy ? 'Working…' : KIP_ROLE}</span>
          </span>
        </button>
        <button onClick={() => void openKip(true)} title="New conversation with Kip" className="rounded-md p-1 text-krypt-muted opacity-0 transition hover:bg-white/10 hover:text-white group-hover:opacity-100">
          <MessageSquarePlus className="h-3.5 w-3.5" />
        </button>
        {mine.length > 1 && (
          <button onClick={() => setMore((m) => !m)} title="Earlier conversations" className="rounded-md p-1 text-krypt-muted transition hover:bg-white/10 hover:text-white">
            {more ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>
      {more && (
        <div className="ml-[22px] mt-1 space-y-0.5 border-l border-white/10 pl-2">
          {mine.map((t) => (
            <div key={t.id} onClick={() => void select(t.id)}
              {...rowKeys(() => void select(t.id))} className={cls('group/t flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1 text-[12px] transition', t.id === active ? 'text-white' : 'text-krypt-muted hover:bg-white/[0.045] hover:text-white')}>
              {t.unread && t.id !== active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white" title="Unread" />}
              <span className="min-w-0 flex-1 truncate">{t.title}</span>
              <span className={cls('shrink-0 font-mono text-[10px] text-white/30 group-hover/t:hidden', ASKING)}>{timeAgo(new Date(t.updatedAt).toISOString())}</span>
              <ConfirmDelete stop onConfirm={() => void remove(t.id)} title="Delete" className="hidden shrink-0 rounded p-0.5 text-white/40 hover:text-rose-300 group-hover/t:block">
                <Trash2 className="h-3 w-3" />
              </ConfirmDelete>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function DiscordIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.3a18.4 18.4 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18.1a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.6-13.7ZM8.3 15.3c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm7.4 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z" />
    </svg>
  );
}

// Pinned first, then the most recently active.
const byPinThenRecent = (a: ThreadMeta, b: ThreadMeta): number => Number(!!b.pinned) - Number(!!a.pinned) || b.updatedAt - a.updatedAt;

/** Which folders are collapsed ("project id/folder name"), kept across restarts. */
const FOLDERS_KEY = 'agent.folders.collapsed';
function readCollapsedFolders(): Record<string, boolean> {
  try {
    const raw = JSON.parse(localStorage.getItem(FOLDERS_KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

/** Draws again when the next snooze runs out, so its thread comes back by itself. The count changes each time. */
function useSnoozeClock(threads: ThreadMeta[]): number {
  const [tick, bump] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const now = Date.now();
    let next = Infinity;
    for (const t of threads) if (t.snoozeUntil && t.snoozeUntil > now && t.snoozeUntil < next) next = t.snoozeUntil;
    if (next === Infinity) return;
    // setTimeout holds at most about 24 days: a longer snooze just checks again then.
    const id = setTimeout(bump, Math.min(next - now + 200, 2 ** 31 - 1));
    return () => clearTimeout(id);
  }, [threads, tick]);
  return tick;
}

/** A thread's own menu: move it to a folder of its project, mark it read or unread, snooze it, archive it. The two that take it out of sight are last, and a snooze is two presses: they were hit by accident. */
function ThreadMenu({ t, folders, onScreen, onClose }: { t: ThreadMeta; folders: string[]; /** It is the thread on screen: it can't be unread. */ onScreen: boolean; onClose: () => void }) {
  const [name, setName] = useState('');
  const [times, setTimes] = useState(false);
  // The menu may move up as the times open: a second click of a double click must not land on one, or on Archive.
  const openedAt = useRef(0);
  const settled = (): boolean => Date.now() - openedAt.current > 400;
  const organise = (patch: ThreadOrganise): void => {
    onClose();
    void window.krypt.organise(t.id, patch);
  };
  const snooze = (until: number): void => {
    onClose();
    const s = useApp.getState();
    void window.krypt.organise(t.id, { snoozeUntil: until }).then(() => {
      s.toast('ok', `Snoozed until ${wakesAt(until)}. It comes back sooner if it needs you or fails.`, { label: 'Undo', run: () => void window.krypt.organise(t.id, { snoozeUntil: null }) });
    });
    // Off the snoozed thread: the next one in its project, if any.
    if (s.activeThreadId === t.id) {
      const next = s.threads.filter((x) => x.projectId === t.projectId && x.id !== t.id && !x.settledAt && !x.side && !isSnoozed(x)).sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (next) void s.selectThread(next.id);
    }
  };
  const tick = <Check className="ml-auto h-3 w-3 shrink-0 text-white/60" />;
  const scratch = useApp((s) => s.projects.find((p) => p.id === t.projectId)?.scratch);
  return (
    <>
      {scratch && (
        <button onClick={() => (onClose(), void useApp.getState().keepScratch(t.projectId))} className={cls(MENU_ITEM, 'mb-1 border-b border-white/[0.06] pb-2')} title="It moves to the projects, in the same folder, and carries on as it is">
          <FolderPlus className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> Make it a project
        </button>
      )}
      {!onScreen && (
        <button onClick={() => (onClose(), void useApp.getState().openBeside(t.id))} className={MENU_ITEM}>
          <Columns2 className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> Open beside the thread on screen
        </button>
      )}
      <div className={cls(MENU_HEAD, !onScreen && 'mt-1 border-t border-white/[0.06] pt-2')}>Move to folder</div>
      <button onClick={() => organise({ folder: null })} className={MENU_ITEM}>
        <span className="h-3.5 w-3.5 shrink-0" /> No folder {!t.folder && tick}
      </button>
      {folders.map((f) => (
        <button key={f} onClick={() => organise({ folder: f })} className={MENU_ITEM}>
          <Folder className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> <span className="min-w-0 truncate">{f}</span> {t.folder === f && tick}
        </button>
      ))}
      <form
        className="flex gap-1.5 px-1 pb-1 pt-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) organise({ folder: name.trim() });
        }}
      >
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="New folder" className="input min-w-0 flex-1 rounded-lg px-2 py-1 text-xs" />
        <button type="submit" disabled={!name.trim()} className="krypt-btn-ghost shrink-0 rounded-lg border px-2 py-1 text-xs font-semibold text-white/90 disabled:opacity-40">
          Move
        </button>
      </form>
      {(t.unread || !onScreen) && (
        <div className="mt-1 border-t border-white/[0.06] pt-1">
          <button onClick={() => organise({ unread: !t.unread })} className={MENU_ITEM}>
            <span className={cls('ml-1 mr-1 h-1.5 w-1.5 shrink-0 rounded-full', t.unread ? 'border border-white/50' : 'bg-white')} /> {t.unread ? 'Mark as read' : 'Mark as unread'}
          </button>
        </div>
      )}
      <div className="mt-1 border-t border-white/[0.06] pt-1">
        {isSnoozed(t) && (
          <button onClick={() => organise({ snoozeUntil: null })} className={MENU_ITEM}>
            <AlarmClockOff className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> Wake it now
            <span className="ml-auto shrink-0 font-mono text-[10px] text-white/35">due {wakesAt(t.snoozeUntil!)}</span>
          </button>
        )}
        <button aria-expanded={times} onClick={() => settled() && ((openedAt.current = Date.now()), setTimes(!times))} className={MENU_ITEM}>
          <AlarmClock className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> Snooze
          {times ? <ChevronDown className="ml-auto h-3 w-3 shrink-0 text-white/45" /> : <ChevronRight className="ml-auto h-3 w-3 shrink-0 text-white/45" />}
        </button>
        {times &&
          snoozeChoices().map((c) => (
            <button key={c.id} onClick={() => settled() && snooze(c.until)} className={MENU_ITEM}>
              <span className="h-3.5 w-3.5 shrink-0" /> {c.label}
              <span className="ml-auto shrink-0 font-mono text-[10px] text-white/35">{wakesAt(c.until)}</span>
            </button>
          ))}
        <button onClick={() => settled() && (onClose(), void useApp.getState().settleThread(t.id))} className={MENU_ITEM} title="Done with it: out of the list, its worktree cleaned up. A new message brings it back.">
          <Archive className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> Archive
        </button>
      </div>
    </>
  );
}

type RowMenu = { tid: string; rect: DOMRect } | null;

/**
 * A thread's row. Memoized: a change in one thread draws that row alone. Its buttons show under the pointer only, so they
 * are made when it first comes by: three hundred threads would keep some six thousand elements nobody sees.
 */
const ThreadRow = memo(function ThreadRow({ t, on, busy, asks, when, menu, setMenu, scratch }: { t: ThreadMeta; on: boolean; busy: boolean; asks: boolean; when: string; menu: boolean; setMenu: Dispatch<SetStateAction<RowMenu>>; scratch: boolean }) {
  const [near, setNear] = useState(false);
  const unread = !!t.unread && !on;
  return (
    <div
      data-glass-key={t.id}
      onMouseEnter={() => setNear(true)}
      onClick={() => void useApp.getState().selectThread(t.id)}
      {...rowKeys(() => void useApp.getState().selectThread(t.id))}
      className={cls(
        'group/t relative z-[1] flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] transition',
        on ? 'text-white' : unread ? 'text-white/90 hover:bg-white/[0.045] hover:text-white' : 'text-krypt-muted hover:bg-white/[0.045] hover:text-white',
      )}
    >
      {asks ? (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" title="Needs you: an approval, a question or a plan is waiting" />
      ) : busy ? (
        <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-krypt-purple" title={unread ? 'Working. Something new since you last looked.' : 'Working'} />
      ) : unread ? (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white" title="Unread: it finished, failed or needs you since you last looked" />
      ) : (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/15" />
      )}
      <span className={cls('min-w-0 flex-1 truncate', unread && 'font-semibold')}>{t.title}</span>
      {t.worktree && <span className={ASKING} title={`Worktree: ${t.worktree.branch}`}><GitBranch className="h-3 w-3 shrink-0 text-violet-300/60" /></span>}
      {t.pinned && <Pin className={cls('h-3 w-3 shrink-0 text-white/35 group-hover/t:hidden', ASKING)} />}
      <span className={cls('shrink-0 font-mono text-[10px] text-white/30 group-hover/t:hidden', ASKING)}>{when}</span>
      {(near || menu) && (
        <>
          <button
            onClick={(e) => { e.stopPropagation(); void useApp.getState().pinThread(t.id, !t.pinned); }}
            title={t.pinned ? 'Unpin' : 'Pin to the top'}
            className={cls('hidden shrink-0 rounded p-0.5 text-white/40 hover:text-white group-hover/t:block', ASKING)}
          >
            {t.pinned ? <PinOff className="h-3 w-3" /> : <Pin className="h-3 w-3" />}
          </button>
          <button
            data-menu-anchor
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              setMenu((m) => (m?.tid === t.id ? null : { tid: t.id, rect }));
            }}
            title="Archive, snooze, move to a folder"
            className={cls('shrink-0 rounded p-0.5 text-white/40 hover:text-white group-hover/t:block', menu ? 'block text-white' : 'hidden', ASKING)}
          >
            <MoreHorizontal className="h-3 w-3" />
          </button>
          <ConfirmDelete stop onConfirm={() => void useApp.getState().removeThread(t.id)} title="Delete thread" question={scratch ? 'Delete with folder?' : undefined} className="hidden shrink-0 rounded p-0.5 text-white/40 hover:text-rose-300 group-hover/t:block">
            <Trash2 className="h-3 w-3" />
          </ConfirmDelete>
        </>
      )}
    </div>
  );
});

/** Threads a project, or Scratch, lists before "Show older": the newest, outside pins and folders. */
const RECENT = 12;

/** Usage at a glance: a ring per service (Claude's plan, then other agents' and services' own readings), then any service that is out, a free one resting, or the spending ceiling. */
function Limits({ list }: { list: LimitInfo[] }) {
  const setLimits = useApp((s) => s.setLimits);
  const [reading, setReading] = useState(false);
  const again = (): void => {
    if (reading) return;
    setReading(true);
    void window.krypt
      .refreshLimits()
      .then(setLimits)
      .finally(() => setReading(false));
  };
  const services = new Map<string, LimitInfo[]>();
  for (const l of list) {
    const id = serviceOf(l);
    if (id && (l.utilization != null || l.value || l.used || l.status !== 'allowed')) services.set(id, [...(services.get(id) ?? []), l]);
  }
  // Out of credit, a free service resting, the spending ceiling: said in words, with when it ends.
  const notes = notesOf(list);
  if (!services.size && !notes.length) return null;
  return (
    <div className="max-h-[38vh] overflow-y-auto px-1" data-limits>
      <svg width="0" height="0" className="absolute" aria-hidden>
        <defs>
          <linearGradient id="krypt-ring" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" style={{ stopColor: 'rgb(var(--k-ring))' }} />
            <stop offset="100%" style={{ stopColor: 'rgb(var(--k-a3))' }} />
          </linearGradient>
        </defs>
      </svg>
      {services.size > 0 && (
        <div data-tour="usage" className="flex flex-wrap gap-1">
          {[...services].sort(([a, x], [b, y]) => nameOf(a, x).localeCompare(nameOf(b, y))).map(([id, rows]) => (
            <Ring key={id} id={id} rows={rows} reading={reading} onRead={again} />
          ))}
        </div>
      )}
      {notes.map((l) => {
        const out = (l.type ?? '').startsWith('out:');
        const free = (l.type ?? '').startsWith('free:');
        const pct = pctOf(l);
        const reset = whenOf(l.resetsAt);
        const title = [
          out ? outTitle(l) : free ? `${l.name}: ${l.why}. The free router uses the next model until then.` : `${l.name}: ${l.why}. Set in Settings, Rules. Once reached, work that starts by itself waits; your own messages still go.`,
          reset ? `${out || free ? 'Until' : 'Resets'} ${l.guess ? 'about ' : ''}${reset}` : '',
        ]
          .filter(Boolean)
          .join('\n');
        return (
          <div key={l.type} title={title} data-limit={l.type} className="mt-1.5">
            <div className="flex justify-between gap-2 text-[10px] text-white/45">
              <span className="min-w-0 truncate">{l.name}</span>
              <span className="shrink-0 font-mono">{out ? 'out' : free ? 'resting' : l.status === 'rejected' ? 'reached' : pct != null ? `${pct}%` : 'near'}</span>
            </div>
            {reset && <div className="text-[10px] text-white/30">{out || free ? 'until' : 'resets'} {l.guess ? 'about ' : ''}{reset}</div>}
          </div>
        );
      })}
    </div>
  );
}

/**
 * The list while the sidebar is hidden: it slides over the page, beside the icons, when the pointer rests at the window's
 * left edge or the bar's Threads button is pressed, and goes when the pointer leaves it, on Esc, or once something in it
 * was opened. Portaled to body: behind the main pane in the page, the drag zones there would take its clicks.
 */
function SlideList({ place, width, children }: { place: RailPlace; width: number; children: ReactNode }) {
  const open = useSideList((s) => s.open);
  const show = useSideList((s) => s.show);
  const box = useRef<HTMLDivElement>(null);
  // In the page only while it shows, until it has slid away, and once the pointer is where it opens it (so it is there
  // when it slides in).
  const [ready, setReady] = useState(false);
  /** The bar's Threads button slides it in too. A sidebar with a side it puts back for good. */
  const slides = useShell().sidebar === 'hidden';
  // What was opened stands behind it now.
  const at = useApp((s) => `${s.activeThreadId} ${s.showSettings} ${s.showPlugins} ${s.showAutomations} ${s.showBrain} ${s.showBoard} ${s.showImport} ${s.editHome}`);
  useEffect(() => show(false), [at, show]);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const stop = (): void => {
      clearTimeout(t);
      t = undefined;
    };
    if (!open) {
      let gone: ReturnType<typeof setTimeout> | undefined;
      const get = (near: boolean): void => {
        if (near) {
          clearTimeout(gone);
          gone = undefined;
          setReady(true);
        } else gone ??= setTimeout(() => setReady(false), 200);
      };
      get(false);
      // A short rest at the edge, not a pointer on its way out of the window.
      const edge = (e: globalThis.MouseEvent): void => {
        get(e.clientX <= 3 || (slides && e.target instanceof Element && !!e.target.closest('[data-rail="list"]')));
        if (e.clientX > 3 || e.buttons || useApp.getState().editHome || document.querySelector('[role="dialog"][aria-modal="true"]')) return stop();
        t ??= setTimeout(() => show(true), 140);
      };
      window.addEventListener('mousemove', edge);
      document.documentElement.addEventListener('mouseleave', stop);
      return () => {
        stop();
        clearTimeout(gone);
        window.removeEventListener('mousemove', edge);
        document.documentElement.removeEventListener('mouseleave', stop);
      };
    }
    setReady(true);
    // Its own menus are portaled too, and count as part of it.
    const inside = (n: EventTarget | null): boolean => n instanceof Element && !!n.closest('[data-side-list], [data-rail-bar], [role="menu"]');
    // Opened from the keyboard, it does not go because the mouse was somewhere else.
    let been = false;
    const leave = (): void => {
      if (!been) return;
      t ??= setTimeout(() => {
        t = undefined;
        if (!document.querySelector('[role="menu"], [data-side-list]:hover, [data-rail-bar]:hover')) show(false);
      }, 280);
    };
    const move = (e: globalThis.MouseEvent): void => {
      if (e.buttons) return;
      if (inside(e.target)) {
        been = true;
        stop();
      } else leave();
    };
    const away = (e: Event): void => {
      if (e.target instanceof Element && !inside(e.target)) show(false);
    };
    const key = (e: globalThis.KeyboardEvent): void => {
      // A menu or a dialog in front of it goes first.
      if (e.key !== 'Escape' || document.querySelector('[role="menu"], [role="dialog"][aria-modal="true"]')) return;
      e.preventDefault();
      e.stopPropagation();
      if (box.current?.contains(document.activeElement)) document.querySelector<HTMLElement>('[data-rail="list"]')?.focus();
      show(false);
    };
    window.addEventListener('mousemove', move);
    document.documentElement.addEventListener('mouseleave', leave);
    window.addEventListener('mousedown', away, true);
    window.addEventListener('focusin', away);
    window.addEventListener('keydown', key, true);
    if (useSideList.getState().keys) box.current?.querySelector<HTMLElement>('button')?.focus();
    return () => {
      stop();
      window.removeEventListener('mousemove', move);
      document.documentElement.removeEventListener('mouseleave', leave);
      window.removeEventListener('mousedown', away, true);
      window.removeEventListener('focusin', away);
      window.removeEventListener('keydown', key, true);
    };
  }, [open, show, slides]);
  const picks = (n: EventTarget): boolean => n instanceof Element && !!n.closest('[data-thread-row], [data-pick]');
  const outer: CSSProperties = { left: place === 'left' ? RAIL : 0, top: place === 'top' ? RAIL : 0, bottom: place === 'bottom' ? RAIL : 0, width };
  return createPortal(
    <div
      ref={box}
      id="side-list"
      data-side-list
      // Out of sight it must not cut a hole in the page's drag zones either.
      style={{ ...outer, ...(!open && ({ WebkitAppRegion: 'none' } as CSSProperties)) }}
      onClick={(e) => picks(e.target) && show(false)}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.target as Element).matches('[data-thread-row]') && show(false)}
      className={cls('fixed z-[50] overflow-hidden', open ? 'visible' : 'invisible [transition:visibility_0s_160ms]')}
    >
      <GlassPanel preset="chrome" tint={GLASS_TINTS.chrome} style={{ width }} className={cls('relative isolate h-full border-r border-white/[0.06] transition-transform duration-150 ease-out', !open && '-translate-x-full')}>
        <BarBackdrop />
        {(open || ready) && children}
      </GlassPanel>
    </div>,
    document.body,
  );
}

/** All of the sidebar but the icons: the person's threads, with the parts over and under them. */
function SideContent() {
  const simple = useSimple();
  const shell = useShell();
  const { above, below, first } = sideChunks(shell.side);
  const everyProject = useApp((s) => s.projects);
  // Scratch chats are listed on their own, above the projects, until the person keeps one.
  const projects = everyProject.filter((p) => !p.scratch);
  const scratchIds = new Set(everyProject.filter((p) => p.scratch).map((p) => p.id));
  const threads = useApp((s) => s.threads);
  const active = useApp((s) => s.activeThreadId);
  const running = useApp((s) => s.running);
  const select = useApp((s) => s.selectThread);
  const newThread = useApp((s) => s.newThread);
  const addProject = useApp((s) => s.addProject);
  const removeProject = useApp((s) => s.removeProject);
  const removeThread = useApp((s) => s.removeThread);
  const newWorktreeThread = useApp((s) => s.newWorktreeThread);
  const limits = useApp((s) => s.limits);
  const version = useApp((s) => s.version);
  const [collapsed, setCollapsed] = useKept<Record<string, boolean>>('collapsed', () => ({}));
  const [showSettled, setShowSettled] = useKept<Record<string, boolean>>('settled', () => ({}));
  const unsettleThread = useApp((s) => s.unsettleThread);
  const [menu, setMenu] = useState<string | null>(null);
  /** The project whose Remove is asking for a yes. */
  const [removing, setRemoving] = useState<string | null>(null);
  const automations = useApp((s) => s.automations);
  const autoCount = (pid: string): number => automations.filter((a) => a.projectId === pid).length;
  const keys = useApp((s) => s.settings.keys);
  const mac = window.krypt.platform === 'darwin';
  /** Folders folded shut, by "project id/folder name". */
  const [foldedFolders, setFoldedFolders] = useState<Record<string, boolean>>(readCollapsedFolders);
  const foldFolder = (key: string): void =>
    setFoldedFolders((c) => {
      const next = { ...c };
      if (next[key]) delete next[key];
      else next[key] = true;
      try {
        localStorage.setItem(FOLDERS_KEY, JSON.stringify(next));
      } catch {
        // It just doesn't persist.
      }
      return next;
    });
  const [showSnoozed, setShowSnoozed] = useKept<Record<string, boolean>>('snoozed', () => ({}));
  // A long project list draws its newest threads only: hundreds of rows cost the window memory and every update.
  const [showOlder, setShowOlder] = useKept<Record<string, boolean>>('older', () => ({}));
  /** The thread whose menu is open, and where its button is. */
  const [threadMenu, setThreadMenu] = useState<RowMenu>(null);
  const snoozeTick = useSnoozeClock(threads);
  const now = Date.now();

  const navRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const nav = navRef.current!;
    nav.scrollTop = (keptState.get('scroll') as number | undefined) ?? 0;
    return () => void keptState.set('scroll', nav.scrollTop);
  }, []);
  const pillRef = useRef<HTMLDivElement | null>(null);
  // Threads re-sort as they get activity: the lens follows the active row when the order changes.
  // A folder or a snooze moves a row too.
  const order = [...threads].sort(byPinThenRecent).map((t) => `${t.id}${t.settledAt ? 's' : ''}${isSnoozed(t, now) ? 'z' : ''}${t.folder ? `/${t.folder}` : ''}`).join(',');
  // Anything that opens or closes above the active row moves it: the project menu, its
  // Remove question, a "Settled" list, a folder, the "Snoozed" list.
  useGlideLens(navRef, pillRef, active ?? '', 'y', [order, threads.find((t) => t.id === active)?.projectId, projects.length, JSON.stringify(collapsed), JSON.stringify(showSettled), menu, removing, JSON.stringify(foldedFolders), JSON.stringify(showSnoozed), JSON.stringify(showOlder), snoozeTick]);

  const menuThread = threadMenu ? threads.find((t) => t.id === threadMenu.tid) : undefined;
  /** A thread's row in a project's list: loose, or inside a folder. */
  const threadRow = (t: ThreadMeta): JSX.Element => (
    <ThreadRow
      key={t.id}
      t={t}
      on={t.id === active}
      busy={!!running[t.id]}
      asks={!!needs[t.id]}
      when={timeAgo(new Date(t.updatedAt).toISOString())}
      menu={threadMenu?.tid === t.id}
      setMenu={setThreadMenu}
      scratch={scratchIds.has(t.projectId)}
    />
  );

  /** The newest threads of a list, and any older one that is working or open, in their places. The rest wait behind a button, which older unread ones mark. */
  const newest = (key: string, rest: ThreadMeta[]): ReactNode => {
    if (rest.length <= RECENT + 3) return rest.map(threadRow);
    const all = !!showOlder[key];
    const shown = all ? rest : rest.filter((t, i) => i < RECENT || running[t.id] || t.id === active);
    const hiddenUnread = !all && rest.some((t) => t.unread && !shown.includes(t));
    return (
      <>
        {shown.map(threadRow)}
        <button onClick={() => setShowOlder((v) => ({ ...v, [key]: !all }))} className="flex w-full items-center gap-1.5 px-2.5 py-1 text-left text-[11px] text-white/35 hover:text-white/70">
          {all ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />} {all ? 'Show fewer' : `Show ${rest.length - shown.length} older`}
          {hiddenUnread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/70" title="Unread threads among them" />}
        </button>
      </>
    );
  };

  const activePid = threads.find((t) => t.id === active)?.projectId;
  const activeProject = activePid && activePid !== KIP ? activePid : projects[0]?.id;
  const needs = useApp((s) => s.needs);
  const { busyCount, needCount } = useWork();

  // Slid over the page the list moves no window: a drag zone takes the pointer away, and it would close under it.
  const drag = !listAway(shell) && 'drag';
  // The sidebar's parts, in the person's order (settings.shell). The list of projects is the one that grows.
  const parts: Record<Exclude<SidePart, 'projects'>, ReactNode> = {
    brand: (
      <div className={cls(drag, 'flex items-center gap-3 px-4', first !== 'brand' ? 'pb-4 pt-1' : underButtons(shell, mac) ? 'pb-5 pt-2' : 'pb-5 pt-6')}>
        {/* The Home button is the rail's first icon; the name stays here and goes home too. */}
        <button data-pick className="no-drag flex h-9 items-center rounded-lg text-left" title="Home" onClick={() => void useApp.getState().selectThread(null)}>
          <div>
            <div className="text-lg font-bold leading-none text-krypt-brand">Kip</div>
            <div className="mt-1 text-[11px] uppercase tracking-[0.2em] text-krypt-muted">Agent</div>
          </div>
        </button>
      </div>
    ),
    new: (
      <div className="flex gap-2 px-3 pb-4">
        <button
          data-tour="new-thread"
          onClick={() => void (activeProject ? newThread(activeProject) : useApp.getState().newScratch())}
          className="krypt-btn-primary flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold text-white transition active:scale-[0.98] disabled:opacity-40"
          title={activeProject ? `New thread (${keyLabel('newThread', keys, mac)})` : 'No project yet: starts a scratch chat in an empty folder of its own'}
        >
          <MessageSquarePlus className="h-4 w-4" /> New thread
        </button>
        <button onClick={() => void addProject()} title="Open a project folder" className="glass-chip flex items-center justify-center rounded-xl px-3 text-krypt-muted hover:text-white">
          <FolderPlus className="h-4 w-4" />
        </button>
      </div>
    ),
    kip: <KipEntry />,
    limits: <Limits list={limits} />,
    // Pages live on the rail. This line shows only while something works or waits, and opens the board.
    status: !simple && (needCount > 0 || busyCount > 0) && (
      <button onClick={() => useApp.getState().setShowBoard(true)} title="Board: every thread by what it is doing" className="glass-chip flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs hover:border-krypt-purple/40">
        <span className={cls('h-2 w-2 shrink-0 rounded-full', needCount ? 'bg-amber-400' : 'animate-pulse-slow bg-emerald-400')} />
        <span className="min-w-0 flex-1 truncate text-left text-white/80">
          {needCount ? `${needCount} need${needCount > 1 ? '' : 's'} you` : `${busyCount} agent${busyCount > 1 ? 's' : ''} working`}
          {needCount > 0 && busyCount > needCount ? <span className="text-white/40"> · {busyCount - needCount} working</span> : null}
        </span>
        <span className="shrink-0 text-[10px] text-white/35">Board</span>
      </button>
    ),
    version: (
      <div className="px-1 text-[10px] text-white/35">
        Free · no telemetry <span className="font-mono">v{version}</span>
      </div>
    ),
  };
  const chunk = (c: SideChunk, i: number, under: boolean): JSX.Element => {
    const inner = c.ids.map((id) => <Fragment key={id}>{parts[id as Exclude<SidePart, 'projects'>]}</Fragment>);
    // The readouts under the projects have a line over them; over the projects they have it below.
    if (c.foot) return <div key={c.ids[0]} className={cls('space-y-3 px-4 empty:hidden', under ? cls('pb-4', i === 0 && 'border-t border-white/[0.05] pt-3') : 'mb-4 border-b border-white/[0.05] pb-3')}>{inner}</div>;
    return under && i === 0 ? <div key={c.ids[0]} className="border-t border-white/[0.05] pt-3">{inner}</div> : <Fragment key={c.ids[0]}>{inner}</Fragment>;
  };
  const top = listTop(shell, mac, first);
  return (
      <aside className="flex h-full min-w-0 flex-1 flex-col">
        {top > 0 && <div className={cls(drag, 'shrink-0')} style={{ height: top }} />}
        {above.map((c, i) => chunk(c, i, false))}
        <div className="flex items-center px-5 pb-2">
          <span data-tour="projects" className="text-[11px] font-semibold uppercase tracking-[0.18em] text-krypt-muted">Projects</span>
          <button onClick={() => void useApp.getState().newScratch()} title="New scratch chat: no project, an empty folder of its own" aria-label="New scratch chat" className="ml-auto rounded-md p-0.5 text-krypt-muted hover:bg-white/10 hover:text-white">
            <NotebookPen className="h-3.5 w-3.5" />
          </button>
          <button onClick={() => useApp.getState().setShowImport(true)} title="Bring in earlier sessions from Codex, Cursor, Claude Code and your other agents" className="rounded-md p-0.5 text-krypt-muted hover:bg-white/10 hover:text-white">
            <History className="h-3.5 w-3.5" />
          </button>
        </div>
        <nav ref={navRef} className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 pb-3">
          {(() => {
            const scratch = threads.filter((t) => scratchIds.has(t.projectId) && !t.side && !t.settledAt).sort(byPinThenRecent);
            if (!scratch.length) return null;
            return (
              <div className="mb-2">
                <div className="flex items-center gap-1.5 px-1 py-1 text-[13px] font-semibold text-white/85" title="Chats with no project: each has an empty folder of its own. Keep one as a project from its menu.">
                  <NotebookPen className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> Scratch
                </div>
                <div className="space-y-0.5">
                  {scratch.filter((t) => t.pinned).map(threadRow)}
                  {newest('scratch', scratch.filter((t) => !t.pinned))}
                </div>
              </div>
            );
          })()}
          {projects.length === 0 && !threads.some((t) => scratchIds.has(t.projectId) && !t.side && !t.settledAt) && (
            <div className="px-2 py-3 text-xs text-krypt-muted">
              No projects yet. Open a folder to start, or{' '}
              <button onClick={() => void useApp.getState().newScratch()} className="text-white/75 underline decoration-white/25 underline-offset-2 hover:text-white">
                start a scratch chat
              </button>
              .
            </div>
          )}
          {projects.map((p) => {
            const all = threads.filter((t) => t.projectId === p.id && !t.side);
            const live = all.filter((t) => !t.settledAt);
            const list = live.filter((t) => !isSnoozed(t, now)).sort(byPinThenRecent);
            const snoozed = live.filter((t) => isSnoozed(t, now)).sort((a, b) => (a.snoozeUntil ?? 0) - (b.snoozeUntil ?? 0));
            const settled = all.filter((t) => t.settledAt).sort((a, b) => (b.settledAt ?? 0) - (a.settledAt ?? 0));
            // Folders hold what is in the list now: one whose threads are all snoozed, settled or gone isn't drawn.
            const loose = list.filter((t) => !t.folder);
            const folders = [...new Set(list.filter((t) => t.folder).map((t) => t.folder!))]
              .map((name) => ({ name, key: `${p.id}/${name}`, threads: list.filter((t) => t.folder === name) }))
              .sort((a, b) => Math.max(...b.threads.map((t) => t.updatedAt)) - Math.max(...a.threads.map((t) => t.updatedAt)));
            const isCollapsed = collapsed[p.id];
            return (
              <div key={p.id} className="mb-2">
                <div className="group flex items-center gap-1 rounded-lg px-1 py-1">
                  <button onClick={() => setCollapsed((c) => ({ ...c, [p.id]: !c[p.id] }))} className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[13px] font-semibold text-white/85 hover:text-white" title={p.path}>
                    {isCollapsed ? <ChevronRight className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> : <ChevronDown className="h-3.5 w-3.5 shrink-0 text-krypt-muted" />}
                    <span className="truncate">{p.name}</span>
                  </button>
                  <button onClick={() => void newThread(p.id)} title="New thread here" className="rounded-md p-1 text-krypt-muted opacity-0 transition hover:bg-white/10 hover:text-white group-hover:opacity-100">
                    <MessageSquarePlus className="h-3.5 w-3.5" />
                  </button>
                  <button onClick={() => (setMenu(menu === p.id ? null : p.id), setRemoving(null))} title="More" className="rounded-md p-1 text-krypt-muted opacity-0 transition hover:bg-white/10 hover:text-white group-hover:opacity-100">
                    <MoreHorizontal className="h-3.5 w-3.5" />
                  </button>
                </div>
                {menu === p.id && removing === p.id ? (
                  <div className="mx-2 mb-1 rounded-lg border border-rose-400/30 bg-rose-950/40 p-2 text-xs">
                    <div className="text-white/85">
                      Remove {p.name}? Its {all.length} thread{all.length === 1 ? '' : 's'}
                      {autoCount(p.id) ? ` and ${autoCount(p.id)} automation${autoCount(p.id) === 1 ? '' : 's'}` : ''} {all.length === 1 && !autoCount(p.id) ? 'goes' : 'go'} too. The folder on disk stays.
                    </div>
                    <div className="mt-1.5 flex gap-1">
                      <button onClick={() => { setMenu(null); setRemoving(null); void removeProject(p.id); }} className="flex-1 rounded-md px-2 py-1 font-semibold text-rose-200 hover:bg-rose-500/20">
                        Remove
                      </button>
                      <button onClick={() => setRemoving(null)} className="flex-1 rounded-md px-2 py-1 text-white/70 hover:bg-white/10 hover:text-white">
                        Keep it
                      </button>
                    </div>
                  </div>
                ) : menu === p.id && (
                  <div className="mx-2 mb-1 flex flex-wrap gap-1 rounded-lg border border-white/10 bg-black/30 p-1 text-xs">
                    <button onClick={() => { setMenu(null); void newWorktreeThread(p.id); }} title="A thread on a new branch, in its own folder" className="flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-white/80 hover:bg-white/10">
                      <GitBranchPlus className="h-3.5 w-3.5" /> Worktree
                    </button>
                    <button onClick={() => { setMenu(null); void window.krypt.revealProject(p.id); }} className="flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-white/80 hover:bg-white/10">
                      <FolderOpen className="h-3.5 w-3.5" /> Folder
                    </button>
                    <button onClick={() => setRemoving(p.id)} className="flex flex-1 items-center justify-center gap-1 rounded-md px-2 py-1 text-rose-300 hover:bg-rose-500/15">
                      <Trash2 className="h-3.5 w-3.5" /> Remove
                    </button>
                  </div>
                )}
                {!isCollapsed && (
                  <div className="ml-[13px] space-y-0.5 border-l border-white/10 pl-2">
                    {list.length === 0 && <div className="px-2 py-1 text-xs text-krypt-muted">{snoozed.length ? 'Every thread here is snoozed.' : 'No threads.'}</div>}
                    {/* Pinned threads stay on top, then the folders, then the rest. */}
                    {loose.filter((t) => t.pinned).map(threadRow)}
                    {folders.map((f) => {
                      const folded = !!foldedFolders[f.key];
                      const busy = f.threads.some((t) => running[t.id]);
                      const unread = f.threads.some((t) => t.unread && t.id !== active);
                      return (
                        <div key={f.key}>
                          <button
                            onClick={() => foldFolder(f.key)}
                            title={f.name}
                            className="flex w-full items-center gap-1.5 rounded-lg px-2 py-1 text-left text-[12px] font-semibold text-white/60 hover:bg-white/[0.045] hover:text-white"
                          >
                            {folded ? <ChevronRight className="h-3 w-3 shrink-0 text-krypt-muted" /> : <ChevronDown className="h-3 w-3 shrink-0 text-krypt-muted" />}
                            <Folder className="h-3 w-3 shrink-0 text-krypt-muted" />
                            <span className="min-w-0 flex-1 truncate">{f.name}</span>
                            {folded && busy && <span className="h-1.5 w-1.5 shrink-0 animate-pulse rounded-full bg-krypt-purple" title="A thread in it is working" />}
                            {folded && unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white" title="Unread threads in it" />}
                            <span className="shrink-0 font-mono text-[10px] text-white/30">{f.threads.length}</span>
                          </button>
                          {!folded && <div className="ml-[9px] space-y-0.5 border-l border-white/10 pl-1">{f.threads.map(threadRow)}</div>}
                        </div>
                      );
                    })}
                    {newest(p.id, loose.filter((t) => !t.pinned))}
                    {snoozed.length > 0 && (
                      <button onClick={() => setShowSnoozed((v) => ({ ...v, [p.id]: !v[p.id] }))} className="flex w-full items-center gap-1.5 px-2.5 py-1 text-left text-[11px] text-white/35 hover:text-white/70">
                        {showSnoozed[p.id] ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />} Snoozed ({snoozed.length})
                        {!showSnoozed[p.id] && snoozed.some((t) => t.unread && t.id !== active) && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/70" title="Unread threads in it" />}
                      </button>
                    )}
                    {showSnoozed[p.id] &&
                      snoozed.map((t) => (
                        <div
                          key={t.id}
                          onClick={() => void select(t.id)}
                          {...rowKeys(() => void select(t.id))}
                          title={t.folder ? `In ${t.folder}` : undefined}
                          className={cls('group/t flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1 text-[12px] transition', t.id === active ? 'text-white/80' : 'text-white/35 hover:bg-white/[0.045] hover:text-white/80')}
                        >
                          {t.unread && t.id !== active && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white/70" title="Unread" />}
                          <span className="min-w-0 flex-1 truncate">{t.title}</span>
                          <span className="shrink-0 font-mono text-[10px] text-white/25 group-hover/t:hidden">{wakesAt(t.snoozeUntil!)}</span>
                          <button onClick={(e) => { e.stopPropagation(); void window.krypt.organise(t.id, { snoozeUntil: null }); }} title="Wake it now" className="hidden shrink-0 rounded p-0.5 text-white/40 hover:text-white group-hover/t:block">
                            <AlarmClockOff className="h-3 w-3" />
                          </button>
                          <ConfirmDelete stop onConfirm={() => void removeThread(t.id)} title="Delete thread" className="hidden shrink-0 rounded p-0.5 text-white/40 hover:text-rose-300 group-hover/t:block">
                            <Trash2 className="h-3 w-3" />
                          </ConfirmDelete>
                        </div>
                      ))}
                    {settled.length > 0 && (
                      <button onClick={() => setShowSettled((v) => ({ ...v, [p.id]: !v[p.id] }))} className="flex w-full items-center gap-1.5 px-2.5 py-1 text-left text-[11px] text-white/35 hover:text-white/70">
                        {showSettled[p.id] ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />} Archived · {settled.length}
                      </button>
                    )}
                    {showSettled[p.id] &&
                      settled.map((t) => (
                        <div
                          key={t.id}
                          onClick={() => void select(t.id)}
                          {...rowKeys(() => void select(t.id))}
                          className={cls('group/t flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1 text-[12px] transition', t.id === active ? 'text-white/80' : 'text-white/35 hover:bg-white/[0.045] hover:text-white/80')}
                        >
                          <span className="min-w-0 flex-1 truncate">{t.title}</span>
                          <span className="shrink-0 font-mono text-[10px] text-white/25 group-hover/t:hidden">{timeAgo(new Date(t.settledAt!).toISOString())}</span>
                          <button onClick={(e) => { e.stopPropagation(); void unsettleThread(t.id); }} title="Bring it back" className="hidden shrink-0 rounded p-0.5 text-white/40 hover:text-white group-hover/t:block">
                            <ArchiveRestore className="h-3 w-3" />
                          </button>
                          <ConfirmDelete stop onConfirm={() => void removeThread(t.id)} title="Delete thread" className="hidden shrink-0 rounded p-0.5 text-white/40 hover:text-rose-300 group-hover/t:block">
                            <Trash2 className="h-3 w-3" />
                          </ConfirmDelete>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            );
          })}
          <GlassLens lensRef={pillRef} radius={10} />
        </nav>
        {/* Portaled to body: this panel would trap and clip a fixed menu. */}
        {threadMenu && menuThread && (
          <PopMenu anchor={threadMenu.rect} onClose={() => setThreadMenu(null)}>
            <ThreadMenu
              t={menuThread}
              onScreen={menuThread.id === active}
              folders={[...new Set(threads.filter((x) => x.projectId === menuThread.projectId && !x.side && x.folder).map((x) => x.folder!))].sort((a, b) => a.localeCompare(b))}
              onClose={() => setThreadMenu(null)}
            />
          </PopMenu>
        )}

        {below.map((c, i) => chunk(c, i, true))}
      </aside>
  );
}

export function Sidebar() {
  const shell = useShell();
  const place = railPlace(shell);
  const beside = shell.rail === 'side' ? RAIL : 0;
  const [width, setWidth, resetWidth] = usePanelSize('sidebar', 268);
  const right = shell.sidebar === 'right';
  // What stands over the whole window at the top right (Toasts) keeps clear of a sidebar there.
  const atRight = right ? width + beside : 0;
  useLayoutEffect(() => document.documentElement.style.setProperty('--side-r', `${atRight}px`), [atRight]);
  const handle = <ResizeHandle side={right ? 'left' : 'right'} size={width} set={setWidth} reset={resetWidth} min={220} max={() => Math.min(460, window.innerWidth - 700 - beside)} label="Sidebar" />;

  // Live glass: a backdrop-filter makes this the containing block for fixed children. No overlays in here.
  if (listAway(shell))
    return (
      <>
        {beside > 0 && (
          <GlassPanel preset="chrome" tint={GLASS_TINTS.chrome} style={{ width: RAIL }} className={cls('relative z-10 h-full shrink-0 overflow-hidden border-white/[0.06]', right ? 'border-l' : 'border-r')}>
            <BarBackdrop />
            <Rail place={place} />
          </GlassPanel>
        )}
        {/* It slides in from the left. One that belongs on the right only comes back with its button. */}
        {!right && (
          <SlideList place={place} width={width}>
            {handle}
            <SideContent />
          </SlideList>
        )}
      </>
    );
  return (
    <GlassPanel preset="chrome" tint={GLASS_TINTS.chrome} style={{ width: width + beside }} className={cls('relative z-10 h-full shrink-0 border-white/[0.06]', right ? 'border-l' : 'border-r')}>
      <BarBackdrop />
      {handle}
      <div className={cls('flex h-full w-full', right && 'flex-row-reverse')}>
      {beside > 0 && <Rail place={place} />}
      <SideContent />
      </div>
    </GlassPanel>
  );
}

/** The rail as a bar across the window (settings.shell.rail). Frost: the sidebar is the live glass beside it. */
export function RailBar() {
  const shell = useShell();
  const place = railPlace(shell);
  if (place !== 'top' && place !== 'bottom') return null;
  return (
    // First in the page wherever it is drawn: what the main pane lays over the window comes after it.
    <GlassPanel live={false} preset="chrome" tint={GLASS_TINTS.chrome} style={{ height: RAIL }} className={cls('relative z-10 w-full shrink-0 border-white/[0.06]', place === 'top' ? 'border-b' : 'order-last border-t')}>
      <BarBackdrop />
      <Rail place={place} />
    </GlassPanel>
  );
}

/** How many threads work and how many wait on the person. */
function useWork(): { busyCount: number; needCount: number } {
  const busyCount = useApp((s) => Object.values(s.running).filter(Boolean).length);
  const needCount = useApp((s) => Object.keys(s.needs).length);
  return { busyCount, needCount };
}

/** The accent bar beside the open page's icon: on the edge the rail stands on. */
const MARK: Record<RailPlace, string> = { left: '-left-1.5 h-4 w-[3px]', right: '-right-1.5 h-4 w-[3px]', top: '-top-1.5 h-[3px] w-4', bottom: '-bottom-1.5 h-[3px] w-4' };

function RailBtn({ id, place = 'left', icon: Icon, label, name, on, dot, onClick, onMenu, children, ...rest }: { id: string; /** Written beside the icon. */ name?: string | false; place?: RailPlace; icon?: LucideIcon; label: string; on?: boolean; dot?: string | null; onClick: (e: MouseEvent<HTMLButtonElement>) => void; onMenu?: (r: DOMRect) => void; children?: React.ReactNode; 'data-menu-anchor'?: boolean; 'aria-haspopup'?: 'menu'; 'aria-expanded'?: boolean; 'aria-controls'?: string; 'data-tour'?: string }) {
  return (
    <button
      {...rest}
      data-rail={id}
      onClick={onClick}
      onContextMenu={
        onMenu &&
        ((e) => {
          e.preventDefault();
          onMenu(e.currentTarget.getBoundingClientRect());
        })
      }
      title={label}
      aria-label={label}
      aria-current={on ? 'page' : undefined}
      className={cls('no-drag relative flex h-9 shrink-0 items-center justify-center rounded-lg transition', name ? 'gap-2 whitespace-nowrap px-2.5 text-[13px] font-semibold' : 'w-9', on ? 'bg-white/[0.09] text-white' : 'text-krypt-muted hover:bg-white/[0.06] hover:text-white')}
    >
      {on && <span className={cls('absolute rounded-full bg-krypt-gradient', MARK[place])} />}
      {Icon ? <Icon className={name ? 'h-4 w-4' : 'h-[18px] w-[18px]'} /> : children}
      {name}
      {dot && <span className={cls('absolute right-1 top-1 h-2 w-2 rounded-full', dot)} />}
    </button>
  );
}

interface RailItem {
  name: string;
  /** On a bar with names, when the full one is long. */
  short?: string;
  /** The tooltip, when it says more than the name. */
  label?: string;
  icon: ComponentType<{ className?: string }>;
  on?: boolean;
  dot?: string | null;
  /** For what opens and closes instead of being a page. */
  open?: boolean;
  /** `keyboard`: pressed with a key. */
  go: (keyboard: boolean) => void;
}
const WAITS = 'bg-amber-400';
const WORKS = 'animate-pulse-slow bg-emerald-400';

/** A profile's badge: its two colours and its first letter. */
function Badge({ name, colors }: { name: string; colors: [string, string] }) {
  return (
    <span aria-hidden style={{ background: `linear-gradient(135deg, ${colors[0]}, ${colors[1]})`, color: badgeInk(colors) }} className="flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md text-[10px] font-bold leading-none">
      {[...name][0]?.toUpperCase()}
    </span>
  );
}

/** A long list opens on the one in use. */
const showChecked = (el: HTMLElement | null): void => {
  const on = el?.querySelector<HTMLElement>('[aria-checked="true"]');
  if (el && on) el.scrollTop = on.offsetTop - (el.clientHeight - on.offsetHeight) / 2;
};

/** The profile in use, on the rail: a menu to change to another, make one, or change this one. */
function Profiles({ place }: { place: RailPlace }) {
  const profiles = useApp((s) => s.settings.profiles);
  const profileId = useApp((s) => s.settings.profileId);
  const { list, at } = useMemo(() => profilesOf({ profiles, profileId }), [profiles, profileId]);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const now = list.find((p) => p.id === at)!;
  const s = useApp.getState;
  const row = (icon: ReactNode, label: string, go: () => void) => (
    <button role="menuitem" onClick={() => (setMenu(null), go())} className={MENU_ITEM}>
      {icon} {label}
    </button>
  );
  const ICON = 'h-3.5 w-3.5 shrink-0 text-krypt-muted';
  return (
    <>
      <RailBtn id="profiles" place={place} data-tour="profiles" data-menu-anchor aria-haspopup="menu" aria-expanded={!!menu} label={`Profile: ${now.name}. Change it, or how the app looks`} onClick={(e) => setMenu(menu ? null : hang(place, e.currentTarget.getBoundingClientRect(), 220))}>
        <Badge name={now.name} colors={now.badge} />
      </RailBtn>
      {menu && (
        <PopMenu anchor={menu} onClose={() => setMenu(null)} width={220}>
          <div className={MENU_HEAD}>Profiles</div>
          <div ref={showChecked} className="relative max-h-[45vh] overflow-y-auto">
            {list.map((p) => (
              <button key={p.id} role="menuitemradio" aria-checked={p.id === at} onClick={() => (setMenu(null), p.id !== at && void wearProfile(p.id))} className={MENU_ITEM}>
                <Badge name={p.name} colors={p.badge} />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
                {p.id === at && <Check className="h-3 w-3 shrink-0 text-white/60" />}
              </button>
            ))}
          </div>
          <div className="mt-1 border-t border-white/[0.06] pt-1">
            {row(<SlidersHorizontal className={ICON} />, 'Customize', () => s().openSettings('appearance'))}
            {row(<PenLine className={ICON} />, 'Edit home screen', () => s().setEditHome(true))}
            {row(<Plus className={ICON} />, 'New profile', () => void s().doProfile({ op: 'add', name: 'New profile', from: startFrom(null, s().settings) }).then((ok) => ok && s().toast('ok', 'New profile. It starts as the app ships; what you change now stays in it.')))}
          </div>
        </PopMenu>
      )}
    </>
  );
}

/** Where a menu of the rail hangs, for PopMenu. */
const hang = (place: RailPlace, r: DOMRect, width: number): DOMRect => {
  const p = railMenuAt(place, r, width);
  return new DOMRect(p.x, p.y, 0, 0);
};

/**
 * How much of the names fits on the bar. 0: icon and name. 1: the names alone. 2: the icons, and the open page's name.
 * It goes back up once there is room.
 * `key`: whatever changes how much room they need.
 */
function useNamesFit(on: boolean, key: string): { bar: RefObject<HTMLDivElement>; pins: RefObject<HTMLDivElement>; step: 0 | 1 | 2 } {
  const bar = useRef<HTMLDivElement>(null);
  const pins = useRef<HTMLDivElement>(null);
  /** The bar's width from which steps 0 and 1 fit. 0: not known to be short of room. */
  const [need, setNeed] = useState<[number, number]>([0, 0]);
  const [wide, setWide] = useState(0);
  const step = wide >= need[0] ? 0 : wide >= need[1] ? 1 : 2;
  useLayoutEffect(() => setNeed([0, 0]), [on, key]);
  useLayoutEffect(() => {
    const el = bar.current;
    const list = pins.current;
    if (!on || !el || !list) return;
    const look = (): void => {
      setWide(el.clientWidth);
      const over = list.scrollWidth - list.clientWidth;
      if (step < 2 && over > 1) setNeed((n) => (step ? [n[0], el.clientWidth + over] : [el.clientWidth + over, n[1]]));
    };
    look();
    const ro = new ResizeObserver(look);
    ro.observe(el);
    ro.observe(list);
    return () => ro.disconnect();
  }, [on, key, step]);
  return { bar, pins, step };
}

/**
 * The icon rail down the sidebar's outer edge, or across the window's top or bottom (settings.shell): Home, the icons the person
 * pinned, three dots for the rest; at the far end the profile in use, Krypt's links and Settings.
 * The dots' menu lists every page by name, with a pin on each; a right click on an icon unpins it. The dots carry
 * the mark and the dot of what is behind them, so nothing that waits on the person is hidden. src/lib/rail.ts says
 * which are pinned at first and what Simple leaves out.
 */
function Rail({ place }: { place: RailPlace }) {
  const simple = useSimple();
  const shell = useShell();
  const { busyCount, needCount } = useWork();
  const across = place === 'top' || place === 'bottom';
  const listOpen = useSideList((s) => s.open);
  const active = useApp((s) => s.activeThreadId);
  const showSettings = useApp((s) => s.showSettings);
  const showPlugins = useApp((s) => s.showPlugins);
  const showAutomations = useApp((s) => s.showAutomations);
  const tab = useApp((s) => s.settingsTab);
  const list = useApp((s) => s.automations);
  const keys = useApp((s) => s.settings.keys);
  const saved = useApp((s) => s.settings.railPins);
  const seen = useApp((s) => s.settings.railSeen);
  const linked = useApp((s) => !!s.settings.link);
  const far = useApp((s) => s.far);
  const showComputers = useApp((s) => s.showComputers);
  const farHas = (st: string): boolean => !!far?.list.some((c) => c.online && c.threads.some((t) => t.yours && t.status === st));
  const showBrain = useApp((s) => s.showBrain);
  const brainAsks = useBrain().view?.asks.length ?? 0;
  const mac = window.krypt.platform === 'darwin';
  const s = useApp.getState;
  const autoTab = useApp((s) => s.automationsTab);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [one, setOne] = useState<{ id: RailId; at: DOMRect } | null>(null);
  // A workflow is an automation with steps: its runs light the Workflows icon, the rest the Automations one.
  const isFlow = (a: (typeof list)[number]): boolean => !!a.flow || !!a.steps?.length;
  const dotOf = (flows: boolean): { waiting: boolean; running: boolean } => {
    const mine = list.filter((a) => isFlow(a) === flows);
    return { waiting: mine.some((a) => a.runs.some((r) => r.status === 'waiting')), running: mine.some((a) => a.runs.some((r) => r.status === 'running')) };
  };
  const plain = dotOf(false);
  const flow = dotOf(true);
  const says = (d: { waiting: boolean; running: boolean }): string => (d.waiting ? ': a run is waiting for you' : d.running ? ': a run is working' : '');
  const lit = (d: { waiting: boolean; running: boolean }): string | null => (d.waiting ? WAITS : d.running ? WORKS : null);
  const openAutos = (t: 'all' | 'workflows'): void => {
    s().setAutomationsTab(t);
    s().setShowAutomations(true);
  };
  const page = (t: string): boolean => showSettings && tab === t;
  const own = ['templates', 'repings', 'plates', 'models', 'connectors', 'overlays'];
  const repings = useRepings();
  const work = needCount ? `${needCount} need${needCount > 1 ? '' : 's'} you` : busyCount ? `${busyCount} working` : 'idle';
  // A hidden list slides over the page and goes again; one with a side is put away and brought back, and the profile remembers it.
  const slides = shell.sidebar === 'hidden';
  const shown = slides ? listOpen : !shell.closed;
  const threads = (keyboard: boolean): void => {
    if (slides) return useSideList.getState().show(!listOpen, keyboard);
    useSideList.getState().show(false);
    void s().saveSettings({ shell: { ...shell, closed: shell.closed ? undefined : true } });
  };
  const items: Record<RailId, RailItem> = {
    list: { name: 'Threads', label: `${shown ? 'Hide' : 'Show'} threads and projects`, icon: shell.sidebar === 'right' ? PanelRight : PanelLeft, open: shown, go: threads },
    search: { name: 'Search and actions', short: 'Search', label: `Search and actions (${keyLabel('palette', keys, mac)})`, icon: Search, go: () => s().setShowPalette(true) },
    brain: { name: 'Brain', label: brainAsks ? `Brain: ${brainAsks} suggested ${brainAsks === 1 ? 'note' : 'notes'} to look at` : 'Brain: the notes you and your agents keep', icon: Brain, on: showBrain, dot: brainAsks ? WAITS : null, go: () => s().setShowBrain(true) },
    automations: { name: 'Automations', label: `Automations${says(plain)}`, icon: Zap, on: showAutomations && autoTab === 'all', dot: lit(plain), go: () => openAutos('all') },
    workflows: { name: 'Workflows', label: `Workflows${says(flow)}`, icon: Workflow, on: showAutomations && autoTab === 'workflows', dot: lit(flow), go: () => openAutos('workflows') },
    activity: { name: 'Activity and usage', short: 'Activity', icon: Activity, go: () => s().setShowActivity(true) },
    board: { name: 'Board', label: `Board: every thread by what it is doing (${work})`, icon: KanbanSquare, dot: needCount ? WAITS : busyCount ? WORKS : null, go: () => s().setShowBoard(true) },
    plugins: { name: 'Plugins', icon: Puzzle, on: showPlugins, go: () => s().openPlugins() },
    agents: { name: 'Agents', label: 'Agents: your own, to start a thread as', icon: Bot, on: page('templates'), go: () => s().openSettings('templates') },
    repings: { name: 'Repings', label: 'Repings: a driver model sends workers round after round until the job is done', icon: RefreshCcwDot, on: page('repings'), dot: repingDot(repings), go: () => s().openSettings('repings') },
    plates: { name: 'Boilerplate', label: 'Boilerplate: text and files a thread or a project starts from', icon: PlateIcon, on: page('plates'), go: () => s().openSettings('plates') },
    models: { name: 'Models', icon: Cpu, on: page('models'), go: () => s().openSettings('models') },
    connectors: { name: 'Connectors', icon: Plug, on: page('connectors'), go: () => s().openSettings('connectors') },
    overlays: { name: 'Overlays', label: "Overlays: Kip's island, floating Kip, the thread dock, the command center", icon: Layers, on: page('overlays'), go: () => s().openSettings('overlays') },
    computers: { name: 'Computers', label: farHas('needs') ? 'Computers: one of them needs you' : farHas('working') ? 'Computers: working on something you sent' : 'Computers: your other computers, and what they work on', icon: MonitorSmartphone, on: showComputers, dot: farHas('needs') ? WAITS : farHas('working') ? WORKS : null, go: () => s().setShowComputers(true) },
  };
  // Always there, at the bottom, until the person takes them off: not icons to pin.
  const named = across && shell.names;
  // With the list out of sight a bar with names is all there is to go by: it says what app this is, and starts a thread.
  const whole = named && listAway(shell);
  const startNew = (): void => {
    const st = s();
    const pid = st.threads.find((t) => t.id === st.activeThreadId)?.projectId;
    const to = pid && pid !== KIP ? pid : st.projects.find((p) => !p.scratch)?.id;
    void (to ? st.newThread(to) : st.newScratch());
  };
  const links = !shell.links ? [] : [
    { id: 'site', label: 'krypt.cc', icon: Globe, url: SITE },
    { id: 'discord', label: 'Krypt Discord', icon: DiscordIcon, url: DISCORD },
  ];
  const { pinned, rest } = railSplit(saved, simple, seen, linked);
  const { bar, pins, step } = useNamesFit(named, `${pinned.join()} ${whole} ${links.length}`);
  const say = (name: string, isOn?: boolean): string | false => named && (step < 2 || !!isOn) && name;
  const atHome = !active && !showSettings && !showPlugins && !showAutomations && !showBrain;
  const pin = (id: RailId): void => void s().saveSettings({ railPins: railToggle(saved, id, seen, simple, linked), railSeen: RAIL_IDS.filter((x) => x !== 'computers' || linked || seen?.includes(x)) });
  const hidden = rest.map((id) => items[id]);
  const restDot = hidden.some((x) => x.dot?.includes('amber')) ? WAITS : hidden.find((x) => x.dot)?.dot ?? null;
  // A bar along the top runs under the window's own buttons at one end.
  const clear = place === 'top' ? windowInsets(mac) : { l: 0, r: 0 };
  const row = (id: RailId, isPinned: boolean) => {
    const it = items[id];
    const Icon = it.icon;
    return (
      <div key={id} className="group flex items-center rounded-lg hover:bg-white/[0.07]">
        <button
          role="menuitem"
          data-rail-item={id}
          title={it.label ?? it.name}
          onClick={(e) => {
            setMenu(null);
            it.go(e.detail === 0);
          }}
          className="flex min-w-0 flex-1 items-center gap-2.5 px-2.5 py-2 text-left text-[13px] text-white/85 group-hover:text-white"
        >
          <Icon className="h-4 w-4 shrink-0 text-krypt-muted" />
          <span className="truncate">{it.name}</span>
          {it.dot && <span className={cls('h-2 w-2 shrink-0 rounded-full', it.dot)} />}
        </button>
        <button
          data-rail-pin={id}
          onClick={() => pin(id)}
          title={isPinned ? 'Unpin from the bar' : 'Pin to the bar'}
          aria-label={`${isPinned ? 'Unpin' : 'Pin'} ${it.name}`}
          className="mr-1 shrink-0 rounded-md p-1.5 text-white/50 hover:bg-white/10 hover:text-white"
        >
          {isPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
        </button>
      </div>
    );
  };
  return (
    <div
      ref={bar}
      data-rail-bar
      className={cls(across ? 'drag flex h-full w-full items-center bg-black/20' : 'flex h-full shrink-0 flex-col items-center border-white/[0.05] bg-black/20', !across && (place === 'right' ? 'border-l' : 'border-r'))}
      style={across ? { paddingLeft: clear.l || 6, paddingRight: clear.r || 6 } : { width: RAIL }}
    >
      <div className={across ? 'flex shrink-0 items-center gap-1 pr-2' : cls('drag flex w-full flex-col items-center gap-1 pb-3 [@media(max-height:660px)]:pb-1', underButtons(shell, mac) ? 'pt-12' : 'pt-6')}>
        {whole && (
          <button className="no-drag mr-1 h-9 shrink-0 rounded-lg px-2.5 text-lg font-bold leading-none text-krypt-brand" title="Home" onClick={() => void s().selectThread(null)}>
            Kip
          </button>
        )}
        <RailBtn id="home" place={place} icon={named && step === 1 ? undefined : Home} label="Home" name={say('Home', atHome)} on={atHome} onClick={() => void s().selectThread(null)} />
      </div>
      <div
        ref={pins}
        // A bar has no room to scroll down in: the wheel moves it along.
        onWheel={across ? (e) => void (e.currentTarget.scrollLeft += e.deltaY) : undefined}
        className={cls('flex items-center gap-1 [scrollbar-width:none]', across ? 'min-w-0 overflow-x-auto overflow-y-hidden py-1.5' : 'min-h-0 flex-col overflow-y-auto overflow-x-hidden px-1.5')}
      >
        {pinned.map((id) => {
          const Icon = items[id].icon;
          return (
            <RailBtn key={id} id={id} place={place} label={items[id].label ?? items[id].name} name={say(items[id].short ?? items[id].name, items[id].on)} on={items[id].on} dot={items[id].dot} aria-expanded={items[id].open} onClick={(e) => items[id].go(e.detail === 0)} onMenu={(r) => setOne({ id, at: hang(place, r, 200) })}>
              {!(named && step === 1) && <Icon className={say('x', items[id].on) ? 'h-4 w-4' : 'h-[18px] w-[18px]'} />}
            </RailBtn>
          );
        })}
      </div>
      <div className={cls('shrink-0', across ? 'ml-1' : 'mt-1 [@media(max-height:660px)]:mt-0')}>
        <RailBtn
          id="more"
          place={place}
          icon={MoreHorizontal}
          label="More, and what is pinned here"
          // Models is in Settings' list too, and without a pin the Settings icon is the one lit for it.
          on={rest.some((id) => id !== 'models' && items[id].on)}
          dot={restDot}
          data-menu-anchor
          aria-haspopup="menu"
          aria-expanded={!!menu}
          onClick={(e) => setMenu(menu ? null : hang(place, e.currentTarget.getBoundingClientRect(), 248))}
        />
      </div>
      {/* In a short window the far end closes up, so the pinned icons above keep their room. */}
      <div className={cls('flex shrink-0 items-center gap-1', across ? 'ml-auto pl-6' : 'mt-auto flex-col pb-4 pt-1 [@media(max-height:660px)]:gap-0 [@media(max-height:660px)]:pb-1 [@media(max-height:660px)]:pt-0')}>
        {whole && (
          <button onClick={startNew} title={`New thread (${keyLabel('newThread', keys, mac)})`} className="no-drag krypt-btn-primary mr-1.5 flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-[13px] font-semibold text-white transition active:scale-[0.98]">
            <MessageSquarePlus className="h-3.5 w-3.5" /> New thread
          </button>
        )}
        <Profiles place={place} />
        {links.map((l) => (
          <RailBtn key={l.id} id={l.id} label={l.label} onClick={() => void window.krypt.openExternal(l.url)}>
            <l.icon className="h-[18px] w-[18px]" />
          </RailBtn>
        ))}
        <RailBtn id="settings" place={place} icon={Settings} label="Settings" on={showSettings && (!own.includes(tab) || (tab === 'models' && !pinned.includes('models')))} onClick={() => s().openSettings('overview')} />
      </div>
      {menu && (
        <PopMenu anchor={menu} onClose={() => setMenu(null)} width={248}>
          {rest.length > 0 && <div className={MENU_HEAD}>More</div>}
          {rest.map((id) => row(id, false))}
          {pinned.length > 0 && <div className={cls(MENU_HEAD, rest.length > 0 && 'mt-1 border-t border-white/[0.07] pt-2.5')}>On the bar</div>}
          {pinned.map((id) => row(id, true))}
          {saved && (
            <button role="menuitem" onClick={() => void s().saveSettings({ railPins: undefined })} className={cls(MENU_ITEM, 'mt-1')}>
              Put the bar back as it was
            </button>
          )}
        </PopMenu>
      )}
      {one && (
        <PopMenu anchor={one.at} onClose={() => setOne(null)} width={200}>
          <button
            role="menuitem"
            onClick={() => {
              pin(one.id);
              setOne(null);
            }}
            className={MENU_ITEM}
          >
            <PinOff className="h-3.5 w-3.5" /> Unpin {items[one.id].name}
          </button>
        </PopMenu>
      )}
    </div>
  );
}

/** Plugins: parts of the app that need something installed first. How many are on comes from their own settings. */
