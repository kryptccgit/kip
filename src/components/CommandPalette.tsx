import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Brain, Radio, Activity, CheckCheck, Gauge, Play, Compass, NotebookPen, Archive, ArchiveRestore, Code2, Columns2, Columns3, FileDown, FolderOpen, FolderPlus, GitBranchPlus, GitCompareArrows, GitFork, History, MessageSquare, MessageSquarePlus, MessagesSquare, MonitorPlay, Pin, Search, Server, Target, Settings, SquareTerminal, Zap, Puzzle, CircleDot, Home, LayoutDashboard, Moon, Palette as PaletteIcon, Sun, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { cleanHomes, profilesOf } from '@shared/profile';
import { KIP } from '@shared/types';
import { useShallow } from 'zustand/react/shallow';
import { useApp, type SettingsTab } from '../state/store';
import { openPlate, usePlates } from '../lib/plates';
import { PlateIcon } from './PlateIcon';
import { RefreshCcwDot } from 'lucide-react';
import { cls, timeAgo } from '../lib/format';
import { useLookNow } from '../lib/look';
import { setLook } from './settings/customize/live';
import { keyLabel, type KeyActionId } from '../lib/keys';
import { closeLooks } from '../lib/front';
import { nextProfile, showHome, useCustomKeys, wearProfile } from '../lib/customKeys';
import { newThreadProject } from '../lib/newThread';
import { openGoalEditor } from './ContextMeter';
import { openLogs } from './settings/LogsSection';
import { GlassPanel } from './glass/GlassPanel';
import { GLASS_TINTS } from './glass/glassPresets';

// Ctrl+K: jump to any thread (by title, project or anything said in it) or run
// an action, from the keyboard.

interface Row {
  id: string;
  group: 'Actions' | 'Threads' | 'In messages';
  icon: ReactNode;
  label: string;
  detail?: string;
  hint?: string;
  run(): void;
}

const ICON = 'h-4 w-4 shrink-0 text-krypt-muted';

export function CommandPalette() {
  useCustomKeys();
  const show = useApp((s) => s.showPalette);
  if (!show) return null;
  return createPortal(<Palette />, document.body);
}

function Palette() {
  // Re-render for what the palette lists, not for every streamed token in some thread.
  useApp(useShallow((st) => [st.threads, st.projects, st.activeThreadId, st.showChanges, st.showTerminal, st.automations]));
  const s = useApp.getState();
  const plates = usePlates();
  const close = (): void => s.setShowPalette(false);
  // What had the cursor before the search box took it: closing without a pick gives it back.
  const [before] = useState(() => document.activeElement);
  const leave = (): void => {
    close();
    setTimeout(() => before instanceof HTMLElement && before.isConnected && before.focus(), 0);
  };
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const [hits, setHits] = useState<Array<{ tid: string; snippet: string }>>([]);
  const [editors, setEditors] = useState<Array<{ id: string; name: string }>>([]);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => void window.krypt.editors().then(setEditors), []);
  useEffect(() => window.krypt.searchReady(), []);
  // Messages: searched away from the window, a moment after typing stops.
  useEffect(() => {
    if (q.trim().length < 2) return setHits([]);
    // An answer that comes after the words changed is not shown under the new ones.
    let live = true;
    const t = setTimeout(() => void window.krypt.searchThreads(q).then((r) => live && setHits(r)), 160);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);

  const active = s.threads.find((t) => t.id === s.activeThreadId);
  const pid = newThreadProject(s);
  const projectName = (id: string): string => s.projects.find((p) => p.id === id)?.name ?? '';
  // Shortcuts as they are bound now (Settings, Keys).
  const keys = useApp((st) => st.settings.keys);
  const key = (a: KeyActionId): string => keyLabel(a, keys, window.krypt.platform === 'darwin');
  // The profiles and home screens are read from settings: again when those change, not on every keystroke.
  const [mine, using, homes] = useApp(useShallow((st) => [st.settings.profiles, st.settings.profileId, st.settings.homes]));

  const rows: Row[] = useMemo(() => {
    // With it goes the dialog it was opened over (Activity, the Board), or what was picked would open behind that.
    const go = (fn: () => void) => () => (closeLooks(), fn());
    // Parts of the thread's own page. With Settings or another page in its place, that page closes and the part opens
    // (`on`): switching it there would happen out of sight. A moment later, once the thread is drawn again.
    const inThread = (toggle: () => void, on = toggle) =>
      go(() => {
        const n = useApp.getState();
        if (!n.showSettings && !n.showPlugins && !n.showAutomations && !n.showBrain) return toggle();
        useApp.setState({ showSettings: false, showPlugins: false, showAutomations: false, showBrain: false });
        setTimeout(on, 60);
      });
    const actions: Row[] = [];
    actions.push({ id: 'new', group: 'Actions', icon: <MessageSquarePlus className={ICON} />, label: 'New thread', hint: key('newThread'), run: go(() => void (pid ? s.newThread(pid) : s.newScratch())) });
    if (pid) {
      for (const t of s.settings.templates ?? []) actions.push({ id: `tpl-${t.id}`, group: 'Actions', icon: <MessageSquarePlus className={ICON} />, label: `New thread as ${t.name}`, detail: t.about ?? 'One of your agents', run: go(() => void s.newThread(pid, t.id)) });
      actions.push({ id: 'wt', group: 'Actions', icon: <GitBranchPlus className={ICON} />, label: 'New thread in its own worktree', detail: 'A new branch in a separate folder', run: go(() => void s.newWorktreeThread(pid)) });
    }
    if (active) {
      const other = s.threads.filter((t) => t.id !== active.id && !t.side && !t.settledAt).sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (other) actions.push({ id: 'beside', group: 'Actions', icon: <Columns2 className={ICON} />, label: s.besideTid ? 'Close the thread beside' : 'Show another thread beside this one', detail: s.besideTid ? undefined : `Starts with "${other.title}"; pick another in the pane`, run: inThread(() => void s.openBeside(s.besideTid ? null : other.id)) });
      actions.push({ id: 'fork', group: 'Actions', icon: <GitFork className={ICON} />, label: 'Fork this thread', run: go(() => void s.forkThread(active.id)) });
      actions.push({ id: 'pin', group: 'Actions', icon: <Pin className={ICON} />, label: active.pinned ? 'Unpin this thread' : 'Pin this thread', run: go(() => void s.pinThread(active.id, !active.pinned)) });
      if (active.projectId !== KIP && !active.side) {
        actions.push({ id: 'side', group: 'Actions', icon: <MessagesSquare className={ICON} />, label: 'Side chat', detail: 'Ask about this thread without stopping it (/btw)', run: inThread(() => void s.openSide(active.id)) });
        actions.push(
          active.settledAt
            ? { id: 'unsettle', group: 'Actions', icon: <ArchiveRestore className={ICON} />, label: 'Bring this thread back', run: go(() => void s.unsettleThread(active.id)) }
            : { id: 'settle', group: 'Actions', icon: <Archive className={ICON} />, label: 'Archive this thread', detail: 'Done with it: out of the list, its worktree cleaned up (was called Settle)', run: go(() => void s.settleThread(active.id)) },
        );
      }
      if (s.views[active.id]?.items.length) actions.push({ id: 'find', group: 'Actions', icon: <Search className={ICON} />, label: 'Find in this thread', detail: 'Search your messages and the agent’s text', hint: key('find'), run: inThread(() => s.openFind()) });
      actions.push({ id: 'changes', group: 'Actions', icon: <GitCompareArrows className={ICON} />, label: 'Changes, commit and push', hint: key('changes'), run: inThread(() => s.setShowChanges(!s.showChanges), () => s.setShowChanges(true)) });
      actions.push({ id: 'term', group: 'Actions', icon: <SquareTerminal className={ICON} />, label: 'Terminal', hint: key('terminal'), run: inThread(() => s.setShowTerminal(!s.showTerminal), () => s.setShowTerminal(true)) });
      actions.push({ id: 'live', group: 'Actions', icon: <Radio className={ICON} />, label: 'Live: watch what it does', detail: 'The file, terminal or window it works in, beside the chat', hint: key('live'), run: inThread(() => s.setShowLive(!s.showLive), () => s.setShowLive(true)) });
      actions.push({ id: 'live-window', group: 'Actions', icon: <Radio className={ICON} />, label: 'Live window', detail: 'Every AI that is working, in a window of its own', run: go(() => void window.krypt.live.show()) });
      if (active.projectId !== KIP || active.preview) actions.push({ id: 'preview', group: 'Actions', icon: <MonitorPlay className={ICON} />, label: 'Preview the app', detail: 'Its dev server or an HTML file, beside the chat', hint: key('preview'), run: inThread(() => s.setShowPreview(!s.showPreview), () => s.setShowPreview(true)) });
      for (const e of editors) actions.push({ id: `ed:${e.id}`, group: 'Actions', icon: <Code2 className={ICON} />, label: `Open in ${e.name}`, run: go(() => void window.krypt.openInEditor(e.id, active.id)) });
      if (active.projectId !== KIP && !active.side) actions.push({ id: 'checks', group: 'Actions', icon: <CheckCheck className={ICON} />, label: 'Checked work in this project', detail: 'Run its tests when the agent says it is done, and send failures back', run: go(() => useApp.setState({ showChecks: { pid: active.projectId } })) });
      if (active.projectId !== KIP && !active.side) actions.push({ id: 'goal', group: 'Actions', icon: <Target className={ICON} />, label: active.goal ? 'Change this thread’s goal' : 'Set a goal for this thread', detail: 'The agent keeps taking turns until it is done (/goal)', run: inThread(() => openGoalEditor(active.id)) });
      if (s.views[active.id]?.items.length) {
        actions.push({ id: 'export', group: 'Actions', icon: <FileDown className={ICON} />, label: 'Export this thread as Markdown', detail: 'Your messages and the answers; keys and tokens hidden', run: go(() => void window.krypt.exportThread(active.id, 'md')) });
        actions.push({ id: 'export-tools', group: 'Actions', icon: <FileDown className={ICON} />, label: 'Export this thread with commands and output', detail: 'Markdown, every tool call included', run: go(() => void window.krypt.exportThread(active.id, 'md-tools')) });
        actions.push({ id: 'export-json', group: 'Actions', icon: <FileDown className={ICON} />, label: 'Export this thread as JSON', run: go(() => void window.krypt.exportThread(active.id, 'json')) });
      }
      actions.push({ id: 'reveal', group: 'Actions', icon: <FolderOpen className={ICON} />, label: 'Open the folder', run: go(() => void window.krypt.revealThread(active.id)) });
    }
    actions.push({ id: 'brain', group: 'Actions', icon: <Brain className={ICON} />, label: 'Brain', detail: 'The notes you and your agents keep', run: go(() => s.setShowBrain(true)) });
    if (active && !active.side && s.settings.brain !== false)
      actions.push({ id: 'brain-learned', group: 'Actions', icon: <Brain className={ICON} />, label: 'Save what this thread learned', detail: 'Asks it to suggest notes for the Brain. One message to its model', run: go(() => void window.krypt.send(active.id, 'Suggest notes for the Brain with brain_note: what this thread learned that the next one would otherwise have to find out again. Look with the brain tool first, and update a note rather than repeat it. One to three, or none if there is nothing worth keeping.')) });
    actions.push({ id: 'servers', group: 'Actions', icon: <Server className={ICON} />, label: 'Running servers', detail: 'Dev servers your threads started, by port', run: go(() => s.setShowServers(true)) });
    actions.push({ id: 'add', group: 'Actions', icon: <FolderPlus className={ICON} />, label: 'Open a project folder', run: go(() => void s.addProject()) });
    actions.push({ id: 'scratch', group: 'Actions', icon: <NotebookPen className={ICON} />, label: 'New scratch chat', detail: 'No project: an empty folder of its own, kept as a project only if you want', run: go(() => void s.newScratch()) });
    if (active && s.projects.find((p) => p.id === active.projectId)?.scratch)
      actions.push({ id: 'keep-scratch', group: 'Actions', icon: <FolderPlus className={ICON} />, label: 'Make this scratch chat a project', detail: 'Same folder, same conversation', run: go(() => void s.keepScratch(active.projectId)) });
    actions.push({ id: 'export-logs', group: 'Actions', icon: <FileDown className={ICON} />, label: 'Report a bug or export logs', detail: 'See the logs, or save them as a zip to send', run: go(openLogs) });
    actions.push({ id: 'import', group: 'Actions', icon: <History className={ICON} />, label: 'Bring in earlier sessions', detail: 'From Codex, Cursor, Claude Code, OpenCode, Gemini CLI and your other agents', run: go(() => s.setShowImport(true)) });
    actions.push({ id: 'share', group: 'Actions', icon: <Radio className={ICON} />, label: s.settings.screenShare ? 'Turn off streamer mode' : 'Streamer mode', detail: 'Screen sharing, recording: hides your name, mail, addresses and keys', hint: key('streamer'), run: go(() => void s.saveSettings({ screenShare: !s.settings.screenShare })) });
    actions.push({ id: 'board', group: 'Actions', icon: <Columns3 className={ICON} />, label: 'Board', detail: 'Every thread by state: working, needs you, done, failed', hint: key('board'), run: go(() => s.setShowBoard(true)) });
    {
      const simple = s.settings.experience === 'simple';
      actions.push({ id: 'experience', group: 'Actions', icon: <Compass className={ICON} />, label: simple ? 'Switch to Advanced' : 'Switch to Simple', detail: simple ? 'Every setting and control' : 'The choices most people need, explained', run: go(() => void s.saveSettings({ experience: simple ? 'advanced' : 'simple' })) });
    }
    actions.push({ id: 'customize', group: 'Actions', icon: <PaletteIcon className={ICON} />, label: 'Customize', detail: 'Profiles, backdrops, colours, layout, home screens, text', run: go(() => s.openSettings('appearance')) });
    actions.push({ id: 'edit-home', group: 'Actions', icon: <LayoutDashboard className={ICON} />, label: 'Edit home screen', detail: 'Move, size, add and remove widgets', hint: key('editHome'), run: go(() => s.setEditHome(true)) });
    if (cleanHomes(homes).list.length > 1) actions.push({ id: 'next-home', group: 'Actions', icon: <Home className={ICON} />, label: 'Next home screen', run: go(() => void showHome('next')) });
    const profiles = profilesOf({ profiles: mine, profileId: using });
    if (profiles.list.length > 1) actions.push({ id: 'next-profile', group: 'Actions', icon: <UserRound className={ICON} />, label: 'Next profile', hint: key('nextProfile'), run: go(() => void nextProfile()) });
    const light = useLookNow.getState().light;
    actions.push({ id: 'mode', group: 'Actions', icon: light ? <Moon className={ICON} /> : <Sun className={ICON} />, label: light ? 'Dark mode' : 'Light mode', detail: 'The whole app, in your own colours', run: go(() => setLook({ mode: light ? 'dark' : 'light' })) });
    if (profiles.list.length > 1) for (const p of profiles.list) actions.push({ id: `profile:${p.id}`, group: 'Actions', icon: <UserRound className={ICON} />, label: `Profile: ${p.name}`, detail: p.id === profiles.at ? 'In use' : 'Swaps the look, home screens and layout', run: go(() => void wearProfile(p.id)) });
    actions.push({ id: 'tune', group: 'Actions', icon: <Gauge className={ICON} />, label: 'Tune my setup', detail: 'Find the cheapest settings that still work on your model', run: go(() => useApp.setState({ showTune: {} })) });
    actions.push({ id: 'how', group: 'Actions', icon: <Play className={ICON} />, label: 'See how it works', detail: 'Short animations: tuning, and free models taking turns', run: go(() => useApp.setState({ showHow: true })) });
    actions.push({ id: 'activity', group: 'Actions', icon: <Activity className={ICON} />, label: 'Activity and usage', detail: 'What agents did, and what it cost', run: go(() => s.setShowActivity(true)) });
    actions.push({ id: 'auto', group: 'Actions', icon: <Zap className={ICON} />, label: 'Automations', detail: 'Prompts that run on a schedule or from a URL', run: go(() => (s.setAutomationsTab('all'), s.setShowAutomations(true))) });
    actions.push({ id: 'workflows', group: 'Actions', icon: <Zap className={ICON} />, label: 'Workflows', detail: 'Automations with steps: tell the agent, run a check, wait for you', run: go(() => (s.setAutomationsTab('workflows'), s.setShowAutomations(true))) });
    if (s.settings.issueThreads && s.projects.length) actions.push({ id: 'issue', group: 'Actions', icon: <CircleDot className={ICON} />, label: 'Thread from an issue', detail: 'GitHub, GitLab or Linear: paste its address', run: go(() => s.setShowIssue(true)) });
    for (const p of plates) actions.push({ id: `plate-${p.id}`, group: 'Actions', icon: <PlateIcon className={ICON} />, label: `Use plate: ${p.name}`, detail: p.about ?? 'Starts a thread from it', run: go(() => openPlate(p.id)) });
    actions.push({ id: 'repings', group: 'Actions', icon: <RefreshCcwDot className={ICON} />, label: 'Repings', detail: 'A driver sends workers round after round until the job is done', run: go(() => s.openSettings('repings')) });
    actions.push({ id: 'plates', group: 'Actions', icon: <PlateIcon className={ICON} />, label: 'Boilerplate', detail: 'Text and files a thread or a project starts from', run: go(() => s.openSettings('plates')) });
    actions.push({ id: 'plugins', group: 'Actions', icon: <Puzzle className={ICON} />, label: 'Plugins', detail: 'Emulators, Desktop control, linked computers and other parts that need setting up', run: go(() => s.openPlugins()) });
    for (const a of s.automations) actions.push({ id: `run:${a.id}`, group: 'Actions', icon: <Zap className={ICON} />, label: `Run ${a.name} now`, run: go(() => void window.krypt.runAutomation(a.id).then((e) => s.toast(e ? 'warn' : 'ok', e ?? `Started ${a.name}.`))) });
    for (const [tab, label] of [['overview', 'Settings'], ['general', 'Settings: general'], ['models', 'Settings: models'], ['agents', 'Settings: agents'], ['connectors', 'Settings: connectors'], ['kip', 'Settings: Kip, memory and morning brief'], ['rules', 'Settings: approval rules and limits'], ['phone', 'Settings: phone and Telegram'], ['keys', 'Settings: keyboard shortcuts'], ['env', 'Settings: env variables for every project']] as Array<[SettingsTab, string]>) {
      actions.push({ id: `set:${tab}`, group: 'Actions', icon: <Settings className={ICON} />, label, hint: tab === 'overview' ? key('settings') : undefined, run: go(() => s.openSettings(tab)) });
    }

    const needle = q.trim().toLowerCase();
    const match = (t: string): boolean => !needle || t.toLowerCase().includes(needle);
    const threads: Row[] = [...s.threads]
      .filter((t) => !t.side)
      .sort((a, b) => Number(!!a.settledAt) - Number(!!b.settledAt) || b.updatedAt - a.updatedAt)
      .filter((t) => match(t.title) || match(projectName(t.projectId)))
      .slice(0, needle ? 30 : 8)
      .map((t) => ({
        id: `t:${t.id}`,
        group: 'Threads',
        icon: <MessageSquare className={ICON} />,
        label: t.title,
        detail: `${projectName(t.projectId)}${t.worktree ? ` · ${t.worktree.branch}` : ''}`,
        hint: timeAgo(new Date(t.updatedAt).toISOString()),
        run: go(() => void s.selectThread(t.id)),
      }));
    const shown = new Set(threads.map((r) => r.id));
    const said: Row[] = hits
      .filter((h) => h.snippet && !shown.has(`t:${h.tid}`))
      .map((h) => {
        const t = s.threads.find((x) => x.id === h.tid);
        return { id: `m:${h.tid}`, group: 'In messages' as const, icon: <Search className={ICON} />, label: t?.title ?? 'Thread', detail: h.snippet, run: go(() => void s.selectThread(h.tid)) };
      });
    // By name first, then those whose second line has the words ("linked" finds Plugins).
    return [...actions.filter((a) => match(a.label)), ...actions.filter((a) => !match(a.label) && match(a.detail ?? '')), ...threads, ...said];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, hits, editors, s.threads, s.projects, s.activeThreadId, s.showChanges, s.showTerminal, keys, plates, mine, using, homes]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    list.current?.querySelector(`[data-row="${sel}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel]);

  let lastGroup = '';
  return (
    <div role="dialog" aria-modal="true" data-look className="fixed inset-0 z-[95] flex animate-fade-in items-start justify-center bg-black/60 p-6 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && leave()}>
      <GlassPanel preset="modal" tint={GLASS_TINTS.modal} className="w-full max-w-[620px] rounded-2xl">
        <div className="flex max-h-[64vh] flex-col">
          <div className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-3">
            <Search className="h-4 w-4 text-krypt-muted" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  // Closes the palette only: the thread behind keeps running.
                  e.preventDefault();
                  e.stopPropagation();
                  leave();
                } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  if (rows.length) setSel((i) => (i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length);
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  rows[sel]?.run();
                }
              }}
              placeholder="Search threads and messages, or run an action"
              className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35"
            />
            <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-white/50">Esc</kbd>
          </div>
          <div ref={list} className="min-h-0 flex-1 overflow-y-auto p-1.5">
            {rows.length === 0 && <div className="px-3 py-6 text-center text-sm text-krypt-muted">Nothing matches.</div>}
            {rows.map((r, i) => {
              const head = r.group !== lastGroup ? r.group : null;
              lastGroup = r.group;
              return (
                <div key={r.id}>
                  {head && <div className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted">{head}</div>}
                  <button
                    data-row={i}
                    onClick={r.run}
                    onMouseMove={() => sel !== i && setSel(i)}
                    className={cls('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left', i === sel ? 'bg-krypt-purple/20 text-white' : 'text-white/80')}
                  >
                    {r.icon}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px]">{r.label}</span>
                      {r.detail && <span className="block truncate text-[11px] text-white/40">{r.detail}</span>}
                    </span>
                    {r.hint && <span className="shrink-0 font-mono text-[10px] text-white/35">{r.hint}</span>}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </GlassPanel>
    </div>
  );
}
