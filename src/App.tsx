import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { applyLook } from './lib/look';
import { ArchiveRestore, Code2, FolderOpen, FolderPlus, GitBranch, GitCompareArrows, Hand, LifeBuoy, ListChecks, Loader2, MessagesSquare, MonitorPlay, MoreHorizontal, Pencil, Plug, Radio, Settings2, ShieldCheck, ShieldQuestion, SquareTerminal } from 'lucide-react';
import type { ConnectorStatus, Decision, ThreadMeta, ThreadView, UpdateState } from '@shared/types';
import { KIP, MODES } from '@shared/types';
import { KipFace, WindowKip } from './kip/Kip';
import { TWO_PANELS, useApp } from './state/store';
import { cls, timeAgo } from './lib/format';
import { keyLabel, matchKey } from './lib/keys';
import { closeLooks, modalInFront } from './lib/front';
import { newThreadProject } from './lib/newThread';
import { useAppActive } from './lib/appActive';
import { goesAlong } from './lib/hold';
import { backTo, leave } from './lib/rest';
import { updateNews } from './lib/updates';
import { UPDATES_HEADING } from './components/settings/UpdatesSection';
import { CompareBar } from './components/CompareBar';
import { GlassBackdrop } from './components/glass/GlassBackdrop';
import { usePageIn } from './lib/enter';
import { GlassPanel } from './components/glass/GlassPanel';
import { GLASS_TINTS } from './components/glass/glassPresets';
import { kickGlassWatchdog, startGlassWatchdog } from './components/glass/glassQuality';
import { RailBar, Sidebar } from './components/Sidebar';
import { ClaudeNotReady, Transcript, type ThreadActions } from './components/Transcript';
import { SmallWindow } from './components/SmallWindow';
import { Composer } from './components/Composer';
import { useReview } from './state/review';
import { BoardModal } from './components/BoardModal';
import { ComputersModal } from './components/ComputersModal';
import { ImportModal } from './components/ImportModal';
import { Onboarding } from './components/Onboarding';
import { Tour } from './components/Tour';
import { NewModelNote } from './components/NewModel';
import { TasksPanel } from './kip/TasksPanel';
import { KipSettingsDrawer } from './kip/KipDesk';
import { CommandPalette } from './components/CommandPalette';
import { RecentSwitcher } from './components/RecentSwitcher';
import { SidePanel } from './components/SidePanel';
import { BesidePanel } from './components/BesidePanel';
import { DeskButton } from './components/DeskButton';
import { ServersModal } from './components/ServersModal';
import { IssueModal } from './components/IssueModal';
import { PlateModal } from './components/PlateModal';
import { TeamBar } from './components/TeamBar';
import { GettingStarted } from './components/SimpleStart';
import { PickUp, ThreadStarters } from './components/HomeStart';
import { ThreadSetup, canSetUp } from './components/ThreadSetup';
import { HomeTop, TopButtons } from './components/HomeTop';
import { ChecksDialog } from './components/Checks';
import { HowDialog } from './components/Loops';
import { TuneAuto } from './components/TuneAuto';
import { VoiceSetup } from './components/VoiceSetup';
import { ClaudeSignInDialog } from './components/ClaudeSignIn';
import { TuneButton, TuneSetup } from './components/TuneSetup';
import { HomeAsk } from './components/HomeAsk';
import { KIP_NAME, KIP_ROLE } from '@shared/kipsay';
import { autoLabel } from './lib/threadPick';
import { whenText } from './lib/waitText';
import { SIMPLE_MODES, useSimple } from './lib/simple';
import { MENU_ITEM, PopMenu } from './components/PopMenu';
import { Toasts } from './components/ui';
import { HomePage } from './home/HomePage';
import type { HeadPart } from '@shared/profile';
import { mainVars, notAt, setWindowVars, useShell } from './lib/shell';
import { headParts } from './lib/shellLayout';
import { later, useHere } from './lib/later';

// What is not on the first screen is loaded when it is opened, so the window starts sooner and holds less.
const AutomationsPage = later(() => import('./components/AutomationsPage').then((m) => m.AutomationsPage));
const BrainPage = later(() => import('./components/BrainPage').then((m) => m.BrainPage));
const HubPage = later(() => import('./components/HubPage').then((m) => m.HubPage));
const ActivityModal = later(() => import('./components/ActivityModal').then((m) => m.ActivityModal));
const ChangesPanel = later(() => import('./components/ChangesPanel').then((m) => m.ChangesPanel));
const LivePanel = later(() => import('./live/LivePanel').then((m) => m.LivePanel));
const PreviewPanel = later(() => import('./components/PreviewPanel').then((m) => m.PreviewPanel));
const TerminalPanel = later(() => import('./components/TerminalPanel').then((m) => m.TerminalPanel));
// The mouse is on a button of the bar: its page is there by the time it is pressed.
const HUB = ['settings', 'profiles', 'plugins', 'agents', 'repings', 'plates', 'models', 'connectors', 'overlays'];
document.addEventListener('pointerover', (e) => {
  const id = e.target instanceof Element && e.target.closest<HTMLElement>('[data-rail]')?.dataset.rail;
  const page = !id ? null : HUB.includes(id) ? HubPage : id === 'automations' || id === 'workflows' ? AutomationsPage : id === 'brain' ? BrainPage : id === 'activity' ? ActivityModal : null;
  page?.code.load().catch(() => undefined);
});

/** The versions the person was told of since the start. */
const told = goesAlong<true>('told');

function TitleEditor({ id, title, short }: { id: string; title: string; /** The header has no room left: the title gives way too. */ short?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(title);
  const rename = useApp((s) => s.renameThread);
  // The title the editor opened with: a new title arriving mid-edit (the AI name) leaves the typing alone.
  const from = useRef(title);
  useEffect(() => {
    if (!editing) setValue(title);
  }, [title, editing]);
  if (editing) {
    return (
      <input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onBlur={() => {
          setEditing(false);
          if (value.trim() && value !== from.current) void rename(id, value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            // Cancels the rename only: the running turn carries on.
            e.preventDefault();
            e.stopPropagation();
            setValue(title);
            setEditing(false);
          }
        }}
        className="no-drag input w-[360px] py-1 text-sm font-semibold"
      />
    );
  }
  return (
    <button onClick={() => ((from.current = title), setValue(title), setEditing(true))} className={cls('no-drag group flex max-w-[55%] items-center gap-2 text-left', short ? 'min-w-[2.5rem]' : 'min-w-[6rem]')} title="Rename">
      <span className="truncate text-sm font-semibold text-white">{title}</span>
      <Pencil className="h-3 w-3 shrink-0 text-white/30 opacity-0 transition group-hover:opacity-100" />
    </button>
  );
}

// The header's menus are PopMenus: hung from their button, a narrow thread column cut them off.
function ConnectorsButton({ tid }: { tid: string }) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const open = !!at;
  const [live, setLive] = useState<ConnectorStatus[] | null>(null);
  const connectors = useApp((s) => s.connectors);
  const mine = connectors.filter((c) => c.enabled);
  const openSettings = useApp((s) => s.openSettings);
  useEffect(() => {
    if (!open) return;
    // This thread's servers only: drop the last thread's list and any reply that lands late.
    let current = true;
    setLive(null);
    void window.krypt.mcpStatus(tid).then((r) => {
      if (current) setLive(r);
    });
    return () => {
      current = false;
    };
  }, [open, tid]);
  const tone = (st: string): string => (st === 'connected' ? 'bg-emerald-400' : st === 'failed' ? 'bg-rose-400' : st === 'needs-auth' ? 'bg-amber-400' : 'bg-white/30');
  return (
    <div className="no-drag">
      <button data-menu-anchor onClick={(e) => setAt(at ? null : e.currentTarget.getBoundingClientRect())} className={cls('glass-chip flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold', open ? 'text-white' : 'text-krypt-muted hover:text-white')} title="Connectors">
        <Plug className="h-3.5 w-3.5" /> {mine.length || ''}
      </button>
      {at && (
        <PopMenu anchor={at} onClose={() => setAt(null)} width={320}>
         <div className="p-1.5">
          <div className="mb-2 font-semibold uppercase tracking-[0.14em] text-krypt-muted">Connectors</div>
          {live ? (
            live.length ? (
              <div className="space-y-1.5">
                {live.map((x) => (
                  <div key={x.name} className="flex items-center gap-2" title={x.error}>
                    <span className={cls('h-1.5 w-1.5 shrink-0 rounded-full', tone(x.status))} />
                    <span className="min-w-0 flex-1 truncate text-white/85">{x.name}</span>
                    <span className="text-white/40">{x.status}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-white/45">No MCP servers in this session.</div>
            )
          ) : mine.length ? (
            <div className="space-y-1.5">
              {mine.map((c) => (
                <div key={c.id} className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-white/30" />
                  <span className="text-white/85">{c.name}</span>
                </div>
              ))}
              <div className="pt-1 text-white/40">They connect when the agent starts.</div>
            </div>
          ) : (
            <div className="text-white/45">None turned on. Settings, Connectors also lists the ones your other AI apps have, to bring in.</div>
          )}
          <button onClick={() => (setAt(null), openSettings('connectors'))} className="mt-3 text-krypt-purple hover:text-white">
            Manage connectors
          </button>
         </div>
        </PopMenu>
      )}
    </div>
  );
}

/** The header's last resort in a narrow window: the buttons that no longer fit, in one menu. */
function HeaderMore({ items }: { items: Array<{ label: string; icon: React.ReactNode; on: boolean; go: () => void }> }) {
  const [at, setAt] = useState<DOMRect | null>(null);
  if (!items.length) return null;
  return (
    <div className="no-drag">
      <button data-menu-anchor onClick={(e) => setAt(at ? null : e.currentTarget.getBoundingClientRect())} aria-haspopup="menu" aria-expanded={!!at} className={cls('glass-chip flex items-center rounded-lg px-2 py-1.5', at || items.some((i) => i.on) ? 'text-white' : 'text-krypt-muted hover:text-white')} title="More">
        <MoreHorizontal className="h-3.5 w-3.5" />
      </button>
      {at && (
        <PopMenu anchor={at} onClose={() => setAt(null)} width={240}>
          {items.map((i) => (
            <button key={i.label} role="menuitem" onClick={() => (setAt(null), i.go())} className={cls(MENU_ITEM, i.on && '!text-white')}>
              {i.icon} {i.label}
            </button>
          ))}
        </PopMenu>
      )}
    </div>
  );
}

/** Open the thread's folder in a code editor found on this machine, or in the file manager. */
function OpenInButton({ tid }: { tid: string }) {
  const [at, setAt] = useState<DOMRect | null>(null);
  const [editors, setEditors] = useState<Array<{ id: string; name: string }> | null>(null);
  useEffect(() => {
    if (at && !editors) void window.krypt.editors().then(setEditors);
  }, [at, editors]);
  return (
    <div className="no-drag">
      <button data-menu-anchor onClick={(e) => setAt(at ? null : e.currentTarget.getBoundingClientRect())} className={cls('glass-chip flex items-center rounded-lg px-2 py-1.5', at ? 'text-white' : 'text-krypt-muted hover:text-white')} title="Open in an editor">
        <Code2 className="h-3.5 w-3.5" />
      </button>
      {at && (
        <PopMenu anchor={at} onClose={() => setAt(null)} width={220}>
          {editors?.map((e) => (
            <button key={e.id} onClick={() => (setAt(null), void window.krypt.openInEditor(e.id, tid))} className={MENU_ITEM}>
              <Code2 className="h-3.5 w-3.5 text-krypt-muted" /> {e.name}
            </button>
          ))}
          {editors && !editors.length && <div className="px-2.5 py-1.5 text-white/40">No editor found on the PATH (code, cursor, zed…).</div>}
          <button onClick={() => (setAt(null), void window.krypt.revealThread(tid))} className={MENU_ITEM}>
            <FolderOpen className="h-3.5 w-3.5 text-krypt-muted" /> File explorer
          </button>
        </PopMenu>
      )}
    </div>
  );
}

/**
 * A key the thread's own shortcuts (Esc stops, Y/N answers) must leave alone: any modal or the
 * palette is open, or the key comes from inside a dialog, the side chat, the second thread's
 * pane (it answers for its own thread) or the terminal.
 */
function keyBelongsElsewhere(e: KeyboardEvent): boolean {
  const s = useApp.getState();
  if (s.showSettings || s.showPalette || s.showActivity || s.showBoard || s.showComputers || s.showAutomations || s.showBrain || s.showPlugins || s.showImport || s.showServers) return true;
  // Any modal dialog open (the plate, the issue, the guide...), even with focus on the page body.
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) return true;
  const inside = (n: EventTarget | Element | null): boolean => n instanceof Element && !!n.closest('[role="dialog"], [data-side-panel], [data-beside-panel], .xterm');
  return inside(e.target) || inside(document.activeElement);
}

/** Kip's page: whether he acts on other work without asking you (settings.kipAsk), one press either way. */
function KipPermitChip({ narrow }: { narrow?: boolean }) {
  const ask = useApp((s) => !!s.settings.kipAsk);
  const save = useApp((s) => s.saveSettings);
  return (
    <button
      onClick={() => void save({ kipAsk: !ask })}
      className={cls('no-drag glass-chip flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold', ask ? 'border-amber-400/40 bg-amber-500/10 text-amber-100' : 'border-emerald-400/30 bg-emerald-500/10 text-emerald-100')}
      title={ask ? 'Kip asks you before he starts, messages or stops a thread, runs an automation or starts a job. Press to let him act and tell you.' : 'Kip acts on your other work and tells you what he did. Press to make him ask first.'}
      aria-pressed={!ask}
    >
      {ask ? <ShieldQuestion className="h-3.5 w-3.5" /> : <ShieldCheck className="h-3.5 w-3.5" />} {narrow ? null : ask ? 'Asks before running threads' : 'Runs threads freely'}
    </button>
  );
}

/** On a backup: the model the thread left, when it resets if that is known, and a press to go back to it. */
function BackupChip({ tid, moved, bare, short }: { tid: string; moved: NonNullable<ThreadMeta['failedOver']>; /** The icon alone. */ bare: boolean; /** Without the time. */ short: boolean }) {
  const providers = useApp((s) => s.providers);
  const name = autoLabel(moved.from, providers);
  const resets = moved.until && moved.until > Date.now() ? `resets ${whenText(moved.until)}` : '';
  const back = async (): Promise<void> => {
    const err = await window.krypt.goBack(tid).catch((e) => (e as Error).message);
    if (err) useApp.getState().toast('warn', err);
  };
  return (
    <button
      data-backup
      onClick={() => void back()}
      aria-label={`Go back to ${name}`}
      className="no-drag flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-400/40 bg-amber-500/10 px-2 py-0.5 text-[11px] font-semibold text-amber-100 hover:bg-amber-500/20"
      title={`This thread moved off ${name} when it ran out (${new Date(moved.at).toLocaleString()}).${resets ? ` ${name} ${resets}.` : moved.until ? ' Its limit has reset.' : ''} Press to go back to it.`}
    >
      <LifeBuoy className="h-3 w-3" /> {!bare && <span className="max-w-[220px] truncate">Go back to {name}</span>}
      {!bare && !short && resets && <span className="font-normal text-amber-100/70">{resets}</span>}
    </button>
  );
}

function ThreadPane({ view }: { view: ThreadView }) {
  const running = useApp((s) => !!s.running[view.meta.id]);
  const isKip = view.meta.projectId === KIP;
  // Kip builds no app, so his thread has a preview only once a page he wrote was opened.
  const canPreview = !isKip || !!view.meta.preview;
  const project = useApp((s) => s.projects.find((p) => p.id === view.meta.projectId));
  const showChanges = useApp((s) => s.showChanges);
  const setShowChanges = useApp((s) => s.setShowChanges);
  const showTerminal = useApp((s) => s.showTerminal);
  const setShowTerminal = useApp((s) => s.setShowTerminal);
  const showPreview = useApp((s) => s.showPreview);
  const setShowPreview = useApp((s) => s.setShowPreview);
  const showLive = useApp((s) => s.showLive);
  const setShowLive = useApp((s) => s.setShowLive);
  // The window got narrower than two side panels need: the preview gives way to the changes.
  useEffect(() => {
    const fit = (): void => {
      const s = useApp.getState();
      if (s.showPreview && s.showChanges && window.innerWidth < TWO_PANELS) s.setShowPreview(false);
      if (s.showLive && s.showChanges && window.innerWidth < TWO_PANELS) s.setShowLive(false);
    };
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  const showSide = useApp((s) => s.showSide);
  const setShowSide = useApp((s) => s.setShowSide);
  const terminalHere = useHere(showTerminal ? TerminalPanel : null);
  const previewHere = useHere(showPreview && canPreview ? PreviewPanel : null);
  const liveHere = useHere(showLive ? LivePanel : null);
  const changesHere = useHere(showChanges ? ChangesPanel : null);
  const sideLoaded = useApp((s) => (view.meta.sideId ? !!s.views[view.meta.sideId] : true));
  const openTasks = useApp((s) => s.tasks.filter((t) => t.status !== 'done').length);
  const [showTasks, setShowTasks] = useState(true);
  const [kipSettings, setKipSettings] = useState(false);
  // The header's words go when its buttons would run under the window's own buttons (Windows draws those over the page,
  // so a press on what spilled under them minimizes or closes the window). Back once it is clearly wide enough again.
  // Step by step while it still spills: 1 the words go, 2 the agent and mode chips (the message box shows both),
  // 3 side chat, preview and terminal move into a More menu, 4 so do connectors, the folder and Kip's settings,
  // 5 what is left goes on a row of its own, under the window's buttons. Changes, Usage and Help always stay in sight.
  const [fit, setFit] = useState(0);
  const narrow = fit >= 1;
  const tight = fit >= 2;
  const tiny = fit >= 3;
  const least = fit >= 4;
  const under = fit >= 5;
  const level = useRef(0);
  const recheck = useRef<() => void>(() => {});
  const fitAt = useRef<number[]>([]);
  const watch = useRef<ResizeObserver | null>(null);
  const head = useCallback((el: HTMLDivElement | null) => {
    watch.current?.disconnect();
    watch.current = null;
    if (!el) return;
    const check = (): void => {
      // Spill into the padding doesn't show in scrollWidth: compare the last child's edge with where the padding starts.
      const end = el.lastElementChild?.getBoundingClientRect().right ?? 0;
      const limit = el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight || '0');
      const l = level.current;
      // On their own row the buttons may run past that padding.
      if (l < 5 && end > limit + 1) {
        fitAt.current[l] = el.clientWidth + 40;
        level.current = l + 1;
        setFit(l + 1);
      } else if (l > 0 && el.clientWidth > (fitAt.current[l - 1] ?? Infinity)) {
        level.current = l - 1;
        setFit(l - 1);
      }
    };
    recheck.current = check;
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (el.lastElementChild) ro.observe(el.lastElementChild);
    watch.current = ro;
  }, []);
  const [refreshKey, setRefreshKey] = useState(0);
  const tid = view.meta.id;
  const shell = useShell();
  // Another thread or arrangement has other buttons: try the words again; the check after it takes them away if they still don't fit.
  useLayoutEffect(() => {
    level.current = 0;
    fitAt.current = [];
    setFit(0);
  }, [tid, shell]);

  const decide = useCallback((itemId: string, d: Decision) => void window.krypt.decide(tid, itemId, d), [tid]);

  // The side chat panel follows the thread: load its transcript when it's shown.
  useEffect(() => {
    if (showSide && view.meta.sideId && !sideLoaded) void useApp.getState().loadView(view.meta.sideId);
  }, [showSide, view.meta.sideId, sideLoaded]);
  const sideOpen = showSide && !!view.meta.sideId && !view.meta.side;
  // A second thread beside this one. The side chat wins the slot when both are asked for.
  const besideTid = useApp((s) => s.besideTid);
  const besideOpen = !!besideTid && besideTid !== tid && !sideOpen && useApp.getState().threads.some((t) => t.id === besideTid);

  // A turn just ended: the changes list is stale.
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running) setRefreshKey((k) => k + 1);
    wasRunning.current = running;
  }, [running]);

  // Y / N answer the newest pending approval when no text field has focus; Esc stops the turn.
  // Neither fires when the key belongs to something else: a modal, the palette, the side
  // chat, the terminal, or a field that already used it (a rename, a menu, the mic).
  const latest = useRef({ items: view.items, running });
  latest.current = { items: view.items, running };
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || keyBelongsElsewhere(e)) return;
      const el = document.activeElement as HTMLElement | null;
      const typing = !!el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.isContentEditable);
      const keys = useApp.getState().settings.keys;
      if (matchKey(e, 'stop', keys)) {
        if (!latest.current.running) return;
        e.preventDefault();
        void window.krypt.interrupt(tid);
        return;
      }
      // A held key answers one card, not every card that comes up while it is down.
      if (typing || e.repeat) return;
      const pending = [...latest.current.items].reverse().find((i) => i.kind === 'approval' && i.status === 'pending');
      if (!pending) return;
      if (matchKey(e, 'allow', keys)) decide(pending.id, { kind: 'approval', allow: true });
      else if (matchKey(e, 'deny', keys)) decide(pending.id, { kind: 'approval', allow: false });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tid, decide]);

  const prov = useApp((s) => s.providers.find((p) => p.id === (view.meta.provider ?? 'claude')));
  const acp = prov?.kind === 'acp';
  // Tooltips print the shortcut as it is bound now (Settings, Keys).
  const keys = useApp((s) => s.settings.keys);
  const mac = window.krypt.platform === 'darwin';
  // Take the wheel: when this thread has been using the person's Chrome and nobody holds it yet.
  const chromeOn = useApp((s) => s.settings.browser && !!s.browser?.connected);
  const usedChrome = useMemo(() => view.items.some((i) => i.kind === 'tool' && i.name.startsWith('mcp__chrome__')), [view.items]);
  const holding = useMemo(() => view.items.some((i) => i.kind === 'handover' && i.status === 'pending'), [view.items]);
  const simple = useSimple();
  const canSide = !isKip && !view.meta.side && !simple;
  const mode = acp ? undefined : (simple && SIMPLE_MODES.find((m) => m.id === view.meta.mode)) || MODES.find((m) => m.id === view.meta.mode);
  const agentMode = acp ? view.meta.agent?.modes.find((m) => m.id === view.meta.agent?.mode) : undefined;
  // A step that takes away nothing this thread has (the chips of an empty one) changes no size, so the watcher is not
  // told and would stop there, with buttons still under the window's own: look again after every step and every change.
  const empty = view.items.length === 0;
  useLayoutEffect(() => recheck.current(), [fit, tid, shell, empty, simple, showChanges, showPreview, sideOpen, besideOpen, showTasks, showLive]);
  // The notices hang under the header (ui.tsx): lower while it has two rows.
  useLayoutEffect(() => {
    if (!under) return;
    const { style } = document.documentElement;
    style.setProperty('--head-more', '40px');
    return () => void style.removeProperty('--head-more');
  }, [under]);
  // Rewind and fork, for every agent. Not mid-turn.
  const actions: ThreadActions = useMemo(
    () =>
      running
        ? {}
        : {
            rewind: (itemId, what) => void useApp.getState().rewindTo(tid, itemId, what),
            fork: (resultId) => void useApp.getState().forkThread(tid, resultId),
          },
    [running, tid],
  );

  const left = shell.panels === 'left';
  const panelOpen = showLive || showChanges || sideOpen || besideOpen || (showPreview && canPreview) || (isKip && showTasks);
  // The header's buttons, in the person's order (settings.shell). One taken off it is still in the palette and on its key.
  const { on: order, foldAt } = headParts(shell.head);
  const shows = (id: HeadPart): boolean => order.includes(id);
  const compact = narrow || showLive || sideOpen || besideOpen || showPreview || showChanges;
  // Usage and Help are one control while they stand together.
  const pair = order[order.indexOf('usage') + 1] === 'help' && shows('usage');
  const part: Record<HeadPart, ReactNode> = {
    // The agent and the mode.
    chips: (
      <>
        {prov && prov.kind !== 'claude' && !tight && view.items.length > 0 && (
          <span className="whitespace-nowrap rounded-full border border-krypt-purple/40 bg-krypt-purple/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-violet-200" title={prov.blurb}>
            {acp ? view.meta.agent?.agentName || prov.name : prov.name}
            {agentMode && !simple ? ` · ${agentMode.name}` : ''}
          </span>
        )}
        {/* An empty thread's message box says both already. */}
        {mode && !simple && !tight && view.items.length > 0 && (
          <span
            className={cls(
              'whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
              view.meta.mode === 'bypassPermissions' ? 'border-rose-400/40 bg-rose-500/10 text-rose-200' : view.meta.mode === 'plan' ? 'border-sky-400/40 bg-sky-500/10 text-sky-200' : 'border-white/15 bg-white/5 text-white/60',
            )}
            title={mode.note}
          >
            {mode.label}
          </span>
        )}
      </>
    ),
    connectors: !simple && !least && <ConnectorsButton tid={tid} />,
    open: !least && <OpenInButton tid={tid} />,
    side: canSide && !tiny && (
      <button
        onClick={() => (sideOpen ? setShowSide(false) : void useApp.getState().openSide(tid))}
        className={cls('no-drag glass-chip flex items-center rounded-lg px-2 py-1.5', sideOpen ? 'border-krypt-purple/50 bg-krypt-purple/15 text-white' : 'text-krypt-muted hover:text-white')}
        title="Side chat: ask about this thread without stopping it (/btw)"
      >
        <MessagesSquare className="h-3.5 w-3.5" />
      </button>
    ),
    live: !tiny && (
      <button
        onClick={() => setShowLive(!showLive)}
        className={cls('no-drag glass-chip relative flex items-center rounded-lg px-2 py-1.5', showLive ? 'border-krypt-purple/50 bg-krypt-purple/15 text-white' : 'text-krypt-muted hover:text-white')}
        title={`Live: watch what it's doing (${keyLabel('live', keys, mac)})`}
        aria-label="Live"
      >
        <Radio className="h-3.5 w-3.5" />
        {running && !showLive && <span className="absolute right-1 top-1 h-1.5 w-1.5 animate-pulse rounded-full bg-krypt-purple" />}
      </button>
    ),
    preview: canPreview && !tiny && (
      <button
        onClick={() => setShowPreview(!showPreview)}
        className={cls('no-drag glass-chip flex items-center rounded-lg px-2 py-1.5', showPreview ? 'border-krypt-purple/50 bg-krypt-purple/15 text-white' : 'text-krypt-muted hover:text-white')}
        title={`Preview the app it's building (${keyLabel('preview', keys, mac)})`}
      >
        <MonitorPlay className="h-3.5 w-3.5" />
      </button>
    ),
    terminal: !simple && !tiny && (
      <button
        onClick={() => setShowTerminal(!showTerminal)}
        className={cls('no-drag glass-chip flex items-center rounded-lg px-2 py-1.5', showTerminal ? 'border-krypt-purple/50 bg-krypt-purple/15 text-white' : 'text-krypt-muted hover:text-white')}
        title={`Terminal (${keyLabel('terminal', keys, mac)})`}
      >
        <SquareTerminal className="h-3.5 w-3.5" />
      </button>
    ),
    changes: (
      <button
        onClick={() => setShowChanges(!showChanges)}
        className={cls('no-drag glass-chip flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold', showChanges ? 'border-krypt-purple/50 bg-krypt-purple/15 text-white' : 'text-krypt-muted hover:text-white')}
        title={`Changes (${keyLabel('changes', keys, mac)})`}
      >
        <GitCompareArrows className="h-3.5 w-3.5" /> {narrow || sideOpen || besideOpen || showPreview ? null : 'Changes'}
      </button>
    ),
    usage: <TopButtons thread={view.meta} compact={compact} only={pair ? undefined : 'usage'} />,
    help: pair ? null : <TopButtons thread={view.meta} compact={compact} only="help" />,
  };
  // Kip's own controls: with the chips, also when those are off.
  const kipTools = isKip && (
    <>
      {!least && <KipPermitChip narrow={narrow} />}
      {!least && (
        <button onClick={() => setKipSettings(true)} className="no-drag glass-chip flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-krypt-muted hover:text-white" title="Kip settings">
          <Settings2 className="h-3.5 w-3.5" /> {narrow ? null : 'Kip settings'}
        </button>
      )}
      {kipSettings && <KipSettingsDrawer close={() => setKipSettings(false)} />}
      <button
        onClick={() => {
          // The page he made stands where the list does: the button brings the list back.
          if (showPreview && canPreview) {
            setShowPreview(false);
            setShowTasks(true);
          } else setShowTasks(!showTasks);
        }}
        className={cls('no-drag glass-chip flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold', showTasks && !(showPreview && canPreview) ? 'border-krypt-purple/50 bg-krypt-purple/15 text-white' : 'text-krypt-muted hover:text-white')}
        title="Kip's list"
      >
        <ListChecks className="h-3.5 w-3.5" /> {openTasks || ''}
      </button>
    </>
  );
  const more = tiny && (
    <HeaderMore
      items={[
        ...(canSide && shows('side') ? [{ label: 'Side chat (/btw)', icon: <MessagesSquare className="h-3.5 w-3.5 text-krypt-muted" />, on: sideOpen, go: () => (sideOpen ? setShowSide(false) : void useApp.getState().openSide(tid)) }] : []),
        ...(shows('live') ? [{ label: `Live (${keyLabel('live', keys, mac)})`, icon: <Radio className="h-3.5 w-3.5 text-krypt-muted" />, on: showLive, go: () => setShowLive(!showLive) }] : []),
        ...(canPreview && shows('preview') ? [{ label: `Preview (${keyLabel('preview', keys, mac)})`, icon: <MonitorPlay className="h-3.5 w-3.5 text-krypt-muted" />, on: showPreview, go: () => setShowPreview(!showPreview) }] : []),
        ...(!simple && shows('terminal') ? [{ label: `Terminal (${keyLabel('terminal', keys, mac)})`, icon: <SquareTerminal className="h-3.5 w-3.5 text-krypt-muted" />, on: showTerminal, go: () => setShowTerminal(!showTerminal) }] : []),
        ...(least && !simple && shows('connectors') ? [{ label: 'Connectors', icon: <Plug className="h-3.5 w-3.5 text-krypt-muted" />, on: false, go: () => useApp.getState().openSettings('connectors') }] : []),
        ...(least && shows('open') ? [{ label: 'Open the folder', icon: <FolderOpen className="h-3.5 w-3.5 text-krypt-muted" />, on: false, go: () => void window.krypt.revealThread(tid) }] : []),
        // His own permissions are in there as well.
        ...(least && isKip ? [{ label: 'Kip settings', icon: <Settings2 className="h-3.5 w-3.5 text-krypt-muted" />, on: false, go: () => setKipSettings(true) }] : []),
      ]}
    />
  );
  const buttons = (
    <>
      {!shows('chips') && kipTools}
      {!foldAt && more}
      {order.map((id) => (
        <Fragment key={id}>
          {id === foldAt && more}
          {part[id]}
          {id === 'chips' && kipTools}
        </Fragment>
      ))}
    </>
  );

  return (
    // Panels on the left: the same page, mirrored.
    <div className={cls('flex h-full min-w-0 overflow-hidden', left && 'flex-row-reverse')}>
      <div className="flex min-w-[340px] flex-1 flex-col" style={notAt(left && panelOpen, !left && panelOpen)}>
        <div ref={head} className={cls('drag flex shrink-0 items-center gap-3 border-b border-white/[0.05] pl-[max(2rem,var(--win-l,0px))] pr-[max(1rem,var(--win-r,150px))]', under ? 'relative h-[92px] pb-10' : 'h-[52px]')}>
          {/* Kip is Kip: his name is not a title to edit. */}
          {isKip ? <span className={cls('text-sm font-semibold text-white', least ? 'min-w-0 truncate' : 'shrink-0')}>{KIP_NAME}</span> : <TitleEditor key={tid} id={tid} title={view.meta.title} short={least} />}
          {view.meta.worktree ? (
            <span className="flex min-w-0 shrink-[4] items-center gap-1 truncate font-mono text-[11px] text-violet-200/70" title={`Worktree: ${view.meta.worktree.path}`}>
              <GitBranch className="h-3 w-3 shrink-0" /> {view.meta.worktree.branch}
            </span>
          ) : (
            // The folder's own name: the whole path is on hover. A long path used to squeeze the title to a few letters.
            project && <span className="min-w-0 flex-1 basis-0 truncate font-mono text-[11px] text-white/35" title={project.path}>{project.scratch && project.name === 'Scratch' ? 'Scratch' : project.path.split(/[\\/]/).filter(Boolean).pop() ?? project.path}</span>
          )}
          {isKip && <span className="min-w-0 flex-1 basis-0 truncate text-[11px] text-white/35" title="Kip starts and watches your other threads">{KIP_ROLE}</span>}
          {view.meta.setup?.status === 'running' && (
            <span className="flex shrink-0 items-center gap-1 rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-100" title={view.meta.setup.command}>
              <Loader2 className="h-3 w-3 animate-spin" /> Setting up
            </span>
          )}
          {view.meta.port && !least && <span className="shrink-0 font-mono text-[10px] text-white/30" title="This thread's own port for dev servers (in $PORT)">:{view.meta.port}</span>}
          <div className={cls('flex shrink-0 items-center gap-2', under ? 'absolute bottom-2 left-8 right-4 h-8 justify-end' : 'ml-auto')}>
            {view.meta.failedOver && (
              <BackupChip tid={tid} moved={view.meta.failedOver} bare={least} short={compact} />
            )}
            {chromeOn && usedChrome && !holding && (
              <button
                onClick={() => void window.krypt.takeWheel(tid)}
                className="no-drag glass-chip flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-krypt-muted hover:text-white"
                title="Take the wheel: use Chrome yourself (a login, a code). The agent's browser steps wait until you hand it back."
              >
                <Hand className="h-3.5 w-3.5" /> {compact ? null : 'Take the wheel'}
              </button>
            )}
            {!isKip && !view.meta.side && !simple && <DeskButton tid={tid} acp={acp} compact={compact} />}
            {buttons}
          </div>
        </div>
        <CompareBar meta={view.meta} />
        {view.items.length === 0 && isKip ? (
          <div className="flex min-h-0 flex-1 overflow-y-auto px-8 py-4">
            <div className="m-auto flex max-w-lg flex-col items-center text-center">
              <WindowKip mood="idle" size={150} />
              <div className="glass-title mt-2 text-2xl font-bold tracking-tight">I'm {KIP_NAME}.</div>
              <div className="mt-2 text-sm text-krypt-muted">
                Your chief of staff. Tell me what to work on and in which project. I start threads with the right agent, keep an eye on them, run your automations and tell you what happened. I live at the top of your screen too.
              </div>
              <button data-kip-reach onClick={() => useApp.getState().openSettings('phone')} className="no-drag glass-chip mt-4 rounded-xl px-3.5 py-2 text-[13px] font-semibold text-white/85 hover:text-white">
                Reach me on Telegram, Discord or your phone
              </button>
            </div>
          </div>
        ) : view.items.length === 0 ? (
          <div className="flex min-h-0 flex-1 overflow-y-auto px-8 py-4">
            <div className={cls('m-auto text-center', simple ? 'max-w-xl' : 'max-w-2xl')}>
              {!isKip && <WindowKip mood="idle" size={84} className="mx-auto mb-1" />}
              <div className="glass-title text-2xl font-bold tracking-tight">What are we building?</div>
              <div className="mx-auto mt-2 max-w-md text-sm text-krypt-muted">
                {acp ? prov?.name : 'The agent'} works in <span className="font-mono text-white/70">{project?.name}</span>. It reads, edits and runs commands there. {acp && !view.meta.agent?.modes.length ? 'Pick the model below. How much it may do on its own can be changed there once it starts.' : 'Pick the model and how much it may do on its own below.'}
              </div>
              {!isKip && view.meta.provider === 'claude' && <ClaudeNotReady tid={tid} />}
              <SmallWindow tid={tid} />
              {canSetUp(view.meta) && <ThreadSetup meta={view.meta} />}
              {!isKip && <ThreadStarters tid={tid} count={simple ? 4 : 3} />}
            </div>
          </div>
        ) : (
          <>
            <TeamBar meta={view.meta} />
            <div className="px-9 empty:hidden">
              <SmallWindow tid={tid} />
            </div>
            {/* The terminal below gives way first, and the conversation once that is at its floor: else it would stand under the window's edge. */}
            <div className="flex min-h-0 shrink grow basis-[120px] flex-col">
              <Transcript key={tid} items={view.items} running={running} decide={decide} actions={actions} findable quoteTo={tid} outline />
            </div>
          </>
        )}
        {view.meta.settledAt && (
          <div className="mx-auto -mb-3 flex w-full max-w-[var(--k-read)] items-center gap-2 px-9 pt-1 text-[11px] text-white/40">
            <ArchiveRestore className="h-3 w-3" /> Archived {timeAgo(new Date(view.meta.settledAt).toISOString())}. A new message brings it back.
            <button onClick={() => void useApp.getState().unsettleThread(tid)} className="text-krypt-purple hover:text-white">
              Bring it back now
            </button>
          </div>
        )}
        <div className="shrink-0">
          <Composer meta={view.meta} running={running} />
        </div>
        {showTerminal && terminalHere && <TerminalPanel key={view.meta.projectId} tid={tid} onClose={() => setShowTerminal(false)} />}
      </div>
      {sideOpen && <SidePanel parent={view.meta} onClose={() => setShowSide(false)} />}
      {besideOpen && besideTid && <BesidePanel tid={besideTid} mainTid={tid} onClose={() => void useApp.getState().openBeside(null)} />}
      {showLive && liveHere && !sideOpen && !besideOpen && <LivePanel key={`live-${tid}`} meta={view.meta} items={view.items} running={running} onClose={() => setShowLive(false)} edge={!showChanges} />}
      {showPreview && canPreview && previewHere && !sideOpen && <PreviewPanel key={`preview-${view.meta.projectId}`} meta={view.meta} items={view.items} onClose={() => setShowPreview(false)} edge={!showChanges} />}
      {showChanges && changesHere && !sideOpen && <ChangesPanel key={`changes-${view.meta.projectId}`} tid={tid} refreshKey={refreshKey} onClose={() => setShowChanges(false)} />}
      {isKip && showTasks && !showLive && !showChanges && !(showPreview && canPreview) && <TasksPanel onClose={() => setShowTasks(false)} />}
    </div>
  );
}

function Welcome() {
  const simple = useSimple();
  const addProject = useApp((s) => s.addProject);
  const openKip = useApp((s) => s.openKip);
  const hasProjects = useApp((s) => s.projects.some((p) => !p.scratch && !p.scan));
  return (
    // Taller than the window, the card starts at the padding: clear of Usage and Help.
    <div className="drag relative flex h-full overflow-y-auto p-10 pt-14">
      <HomeTop />
      <GlassPanel preset="hero" tint={GLASS_TINTS.hero} className="on-back m-auto w-full max-w-[720px] shrink-0 rounded-3xl">
        <div className="p-8">
          <div className="flex items-center justify-between">
            <h1 className="glass-title text-3xl font-bold tracking-tight">{simple ? 'What do you want done?' : 'What are we building?'}</h1>
            <WindowKip mood="idle" size={92} className="-my-5 -mr-3" />
          </div>
          <HomeAsk />
          {/* Simple: the box and what was going on. The folder is picked in the box, Kip is in the sidebar. */}
          {!simple && <div className="no-drag mt-3 flex flex-wrap items-center gap-2">
            <button onClick={() => void addProject()} className="glass-chip flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 text-[13px] font-semibold text-white/85 hover:text-white">
              <FolderPlus className="h-4 w-4" /> {hasProjects ? 'Open another folder' : 'Open a project folder'}
            </button>
            <button onClick={() => void openKip()} className="glass-chip flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 text-[13px] font-semibold text-white/85 hover:text-white">
              <KipFace className="scale-75" /> Ask Kip
            </button>
            <TuneButton className="glass-chip flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3.5 text-[13px] font-semibold text-white/85 hover:text-white" />
          </div>}
          {!simple && <NewModelNote className="no-drag mt-6" />}
          {simple && <GettingStarted />}
          <PickUp />
        </div>
      </GlassPanel>
    </div>
  );
}

export default function App() {
  const ready = useApp((s) => s.ready);
  const boot = useApp((s) => s.boot);
  const apply = useApp((s) => s.apply);
  const active = useApp((s) => s.activeThreadId);
  const view = useApp((s) => (s.activeThreadId ? s.views[s.activeThreadId] : undefined));
  const known = useApp((s) => !!s.activeThreadId && s.threads.some((t) => t.id === s.activeThreadId));
  const toast = useApp((s) => s.toast);
  const claudeFound = useApp((s) => s.claudeFound);
  const claudePath = useApp((s) => s.settings.claudePath);

  useEffect(() => {
    const off = window.krypt.onThreadEvent(apply);
    const offProviders = window.krypt.onProviders(useApp.getState().setProviders);
    const offProject = window.krypt.onProject((p) => useApp.getState().knowProject(p));
    const offLimits = window.krypt.onLimits(useApp.getState().setLimits);
    const offNeeds = window.krypt.onNeedsYou(useApp.getState().setNeeds);
    void window.krypt.needsYou().then(useApp.getState().setNeeds);
    // A review ended: its findings become comments on that thread's diff, for the person to prune and send.
    const offReview = window.krypt.onReview(
      (parent, r) => {
        const have = useReview.getState().byThread[parent] ?? [];
        for (const f of r.findings) {
          const text = `[review, ${f.severity}] ${f.text}`;
          if (!have.some((c) => c.path === f.path && c.line === f.line && c.text === text))
            useReview.getState().add(parent, { path: f.path, side: 'new', line: f.line, code: f.code, text, ...(/^\s*security:/i.test(f.text) ? { security: true } : {}) });
        }
        useReview.getState().setTour(parent, r.tour ?? null);
        const s = useApp.getState();
        s.toast('ok', `Review: ${r.note}${r.findings.length ? ' They are in the Changes panel as comments: drop the ones you disagree with, then send.' : r.tour?.length ? ' Its tour of the change is in the Changes panel.' : ''}`);
        if ((r.findings.length || r.tour?.length) && s.activeThreadId === parent) s.setShowChanges(true);
      },
      (tids) => useApp.setState({ reviewing: tids }),
    );
    // A thread answered a request to prove security findings: mark each one proven or not.
    const offProof = window.krypt.onProof((tid, results, note) => {
      useReview.getState().proved(tid, results);
      const s = useApp.getState();
      s.toast(results.length ? 'ok' : 'warn', `Proof: ${note} Each finding is marked in the Changes panel's comments; drop the ones not proven before you send.`);
    });
    const offAutomations = window.krypt.onAutomations(useApp.getState().setAutomations);
    const offConnectors = window.krypt.onConnectors((connectors) => useApp.setState({ connectors }));
    const offSettings = window.krypt.onSettings((settings) => {
      applyLook(settings.look);
      // The app moved what new threads start on by itself (its AI was turned off, removed or signed out): say so. The guide asks for it anyway.
      const had = useApp.getState();
      if (had.ready && !had.showOnboarding && had.settings.defaultProvider !== settings.defaultProvider) {
        const now = had.providers.find((p) => p.id === settings.defaultProvider)?.name ?? settings.defaultProvider;
        had.toast('warn', `New threads start on ${now} now. You can pick another in Settings.`);
      }
      // Claude's sign-in here came or went: the menus move it with it.
      useApp.setState((s) => ({ settings, providers: s.providers.map((p) => (p.kind === 'claude' && !!p.signedOut !== !!settings.claudeOut ? { ...p, signedOut: !!settings.claudeOut } : p)) }));
    });
    const offKipLook = window.krypt.kipLook.onSaid((text, id) =>
      useApp.getState().toast('ok', text, { label: 'Undo', run: () => void window.krypt.kipLook.undo(id).then((r) => r.message && useApp.getState().toast(r.ok ? 'ok' : 'warn', r.message)) }),
    );
    const offBrowser = window.krypt.onBrowser(useApp.getState().setBrowser);
    const offVoice = window.krypt.onVoiceReady(useApp.getState().setVoiceKey);
    const offMemory = window.krypt.memory.onChange(useApp.getState().setMemory);
    const offPhone = window.krypt.phone.onChange(useApp.getState().setPhone);
    // A notification was clicked: show its thread.
    const offSelect = window.krypt.onSelect((tid) => (closeLooks(), void useApp.getState().selectThread(tid)));
    // Only then can it be told what to show (tellPage in main.ts).
    void boot()
      .then((at) => at && backTo(at))
      .finally(() => window.krypt.booted());
    const offRest = window.krypt.onRest(leave);
    return () => {
      off();
      offProviders();
      offLimits();
      offProject();
      offNeeds();
      offReview();
      offAutomations();
      offProof();
      offSettings();
      offConnectors();
      offKipLook();
      offBrowser();
      offVoice();
      offMemory();
      offPhone();
      offSelect();
      offRest();
    };
  }, [boot, apply]);

  useEffect(() => {
    if (ready && !claudeFound && !claudePath) toast('warn', 'The built-in engine is missing, so free, local and hosted models and Claude cannot run. Agents like Codex still can. Pick a build in Settings, General.', { label: 'Open', run: () => useApp.getState().openSettings('general') });
  }, [ready, claudeFound, claudePath, toast]);

  useEffect(() => startGlassWatchdog(), []);
  useEffect(() => kickGlassWatchdog(), [active]);

  const shell = useShell();
  useLayoutEffect(() => setWindowVars(shell), [shell]);

  // The app-wide shortcuts, as bound in Settings, Keys (defaults: Ctrl+N new thread in the current project,
  // Ctrl+D Changes, Ctrl+, Settings, Ctrl+K palette, Ctrl+` terminal, Ctrl+P preview, Ctrl+F find in thread).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      // The guide, the tour or a dialog with something to fill in: what a shortcut opens would come up behind it.
      if (modalInFront()) return;
      const s = useApp.getState();
      // The home screen is being arranged: its own keys move and copy widgets (src/home). Hiding names works everywhere.
      if (s.editHome && !matchKey(e, 'streamer', s.settings.keys)) return;
      const keys = s.settings.keys;
      // A page stands in the thread's place, or a dialog over it: a panel switched now would change out of sight.
      const paged = s.showSettings || s.showPlugins || s.showAutomations || s.showBrain || s.showActivity || s.showBoard || s.showServers;
      // A page's fields save when they lose focus, which a page taken away by a key never gives them (HubPage, close).
      if (paged && (matchKey(e, 'newThread', keys) || matchKey(e, 'settings', keys))) (document.activeElement as HTMLElement | null)?.blur();
      // A panel's key pressed in the palette: the palette closes, or the panel would switch behind it.
      if (s.showPalette && !paged && (matchKey(e, 'terminal', keys) || matchKey(e, 'changes', keys) || matchKey(e, 'preview', keys) || matchKey(e, 'live', keys))) closeLooks();
      if (matchKey(e, 'palette', keys)) {
        e.preventDefault();
        s.setShowPalette(!s.showPalette);
      } else if (matchKey(e, 'terminal', keys)) {
        e.preventDefault();
        if (s.activeThreadId && !paged) s.setShowTerminal(!s.showTerminal);
      } else if (matchKey(e, 'newThread', keys)) {
        e.preventDefault();
        closeLooks();
        const pid = newThreadProject(s);
        void (pid ? s.newThread(pid) : s.newScratch());
      } else if (matchKey(e, 'changes', keys)) {
        e.preventDefault();
        if (s.activeThreadId && !paged) s.setShowChanges(!s.showChanges);
      } else if (matchKey(e, 'live', keys)) {
        e.preventDefault();
        if (s.activeThreadId && !paged) s.setShowLive(!s.showLive);
      } else if (matchKey(e, 'preview', keys)) {
        e.preventDefault();
        // Not where no panel would show (Kip with no page): it would open by itself in the next thread.
        const m = s.threads.find((t) => t.id === s.activeThreadId);
        if (!paged && m && (m.projectId !== KIP || m.preview)) s.setShowPreview(!s.showPreview);
      } else if (matchKey(e, 'settings', keys)) {
        e.preventDefault();
        closeLooks();
        s.openSettings('overview');
      } else if (matchKey(e, 'streamer', keys)) {
        e.preventDefault();
        const on = !s.settings.screenShare;
        void s.saveSettings({ screenShare: on }).then(() => s.toast('ok', on ? 'Streamer mode is on. Your name, mail, addresses and keys are hidden.' : 'Streamer mode is off.'));
      } else if (matchKey(e, 'board', keys)) {
        e.preventDefault();
        closeLooks();
        s.setShowBoard(!s.showBoard);
      } else if (matchKey(e, 'find', keys)) {
        // Over the thread only: not while a modal or the palette is in front of it.
        if (!s.activeThreadId || !s.views[s.activeThreadId]?.items.length || s.showSettings || s.showPalette || s.showActivity || s.showBoard || s.showAutomations || s.showBrain || s.showPlugins || s.showImport || s.showServers) return;
        e.preventDefault();
        s.openFind();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Unread: main marks a thread when its turn ends, fails or waits on the person. The one on screen is
  // read as soon as someone is here to see it (the window focused and touched lately), and so is any
  // thread the moment it is opened.
  const here = useAppActive();
  const hub = useApp((s) => s.showPlugins || s.showSettings);
  const autos = useApp((s) => s.showAutomations);
  const brain = useApp((s) => s.showBrain);
  const activity = useApp((s) => s.showActivity);
  const activeUnread = useApp((s) => !!s.activeThreadId && !!s.threads.find((t) => t.id === s.activeThreadId)?.unread);
  useEffect(() => {
    if (active && activeUnread && here) void window.krypt.organise(active, { unread: false });
  }, [active, activeUnread, here]);

  // Arranging the home screen ends with the home screen: a thread or a page took its place.
  const editing = useApp((s) => s.editHome);
  useEffect(() => {
    if (editing && (active || hub || autos || brain)) useApp.getState().setEditHome(false);
  }, [editing, active, hub, autos, brain]);

  // An update that is ready (or, on Linux, out) is said once per version and start, when somebody is here to read it:
  // the download often ends while the window is in the tray. Installing stays in Settings, because it closes the app.
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const guide = useApp((s) => s.showOnboarding || s.showTour);
  useEffect(() => {
    void window.krypt.updates().then(setUpdate);
    return window.krypt.onUpdates(setUpdate);
  }, []);
  useEffect(() => {
    if (!update?.version || !ready || !here || guide || told.has(update.version)) return;
    const news = updateNews(update, window.krypt.platform);
    if (!news) return;
    told.set(update.version, true);
    toast('ok', news, {
      label: 'See it',
      run: () => {
        // Simple's own page has the version too.
        const s = useApp.getState();
        s.openSettings(s.settings.experience === 'simple' ? 'overview' : 'general');
        useApp.setState({ settingsFind: UPDATES_HEADING });
      },
    });
  }, [update, ready, here, guide, toast]);

  const mainBox = useRef<HTMLElement>(null);
  // Automations, the Brain, Settings and the add-ons: pages of their own in the thread's place. Picking a thread leaves them.
  const Page = autos ? AutomationsPage : brain ? BrainPage : hub ? HubPage : null;
  const pane = {
    name: autos ? 'autos' : brain ? 'brain' : hub ? 'hub' : view ? `thread:${active}` : active && known ? 'opening' : 'home',
    thread: view && !Page ? '' : undefined,
    body: !ready ? null : Page ? (
      <Page />
    ) : view ? (
      <ThreadPane view={view} />
    ) : active && known ? (
      // Its transcript is on the way: a quiet placeholder, not the welcome page.
      <div className="drag flex h-full items-center justify-center gap-2 text-sm text-krypt-muted">
        <Loader2 className="h-4 w-4 animate-spin" /> Opening the thread…
      </div>
    ) : (
      <HomePage classic={<Welcome />} />
    ),
  };
  // A page opened for the first time is loaded first. What was there stays for those few milliseconds, not an empty pane.
  const shown = useRef(pane);
  if (useHere(Page)) shown.current = pane;
  usePageIn(mainBox, shown.current.name);

  return (
    <div className="flex h-full flex-col">
      {/* Fixed z-0 and first, so the shell paints over it. */}
      <GlassBackdrop />
      <RailBar />
      {/* One structure for every arrangement, so moving a part never starts the page in the main pane again. */}
      <div className={cls('flex min-h-0 flex-1', shell.sidebar === 'right' && 'flex-row-reverse')}>
        <Sidebar />
        <main ref={mainBox} data-veil data-thread={shown.current.thread} className="k-veil relative z-10 flex min-w-0 flex-1 flex-col" style={mainVars(shell)}>
          {shown.current.body}
        </main>
      </div>
      {activity && <ActivityModal />}
      <BoardModal />
      <ComputersModal />
      <ImportModal />
      <Onboarding />
      <Tour />
      <TuneSetup />
      <HowDialog />
      <VoiceSetup />
      <ClaudeSignInDialog />
      <TuneAuto />
      <ChecksDialog />
      <ServersModal />
      <IssueModal />
      <PlateModal />
      <CommandPalette />
      <RecentSwitcher />
      <Toasts />
    </div>
  );
}
