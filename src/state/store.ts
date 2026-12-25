import { create } from 'zustand';
import * as rate from '../lib/rate';
import { applyLook } from '../lib/look';
import { dropDrafts, keepDraft } from '../lib/drafts';
import { dropAlong } from '../lib/hold';
import { withoutEmptyScratch } from '../lib/newThread';
import type { FarView } from '@shared/linked';
import type { PluginDef } from '@shared/plugins';
import type { Automation, Connector, Item, LeftOff, LimitInfo, MemoryFact, PhoneState, Project, ProviderView, Settings, Task, ThreadEvent, ThreadMeta, ThreadView, BrowserState } from '@shared/types';
import type { ProfileOp } from '@shared/profile';
import { DEFAULT_SETTINGS } from '@shared/types';

export type SettingsTab = 'overview' | 'general' | 'auto' | 'tokens' | 'models' | 'agents' | 'templates' | 'connectors' | 'kip' | 'rules' | 'phone' | 'keys' | 'appearance' | 'env' | 'overlays' | 'plates' | 'repings';
/** The Automations page's two tabs: every automation as a list, or the workflow builder. */
export type AutomationsTab = 'all' | 'workflows';

export interface Toast {
  id: number;
  kind: 'ok' | 'warn' | 'error';
  text: string;
  /** A button on the toast (Undo). */
  action?: { label: string; run: () => void };
}

interface AppState {
  ready: boolean;
  version: string;
  claudeFound: boolean;
  guideNow: boolean;
  voiceKey: boolean;
  setVoiceKey(v: boolean): void;
  /** Linux with no keyring: saved keys are not encrypted (lib/kept.ts has the words). */
  keysPlain: boolean;
  /** Goes up when a rewind put files back, so the Changes panel reads them again. */
  filesRev: number;
  /** The person's home folder (streamer mode writes it as ~). */
  home: string;
  projects: Project[];
  threads: ThreadMeta[];
  settings: Settings;
  providers: ProviderView[];
  connectors: Connector[];
  /** Connectors signed in through the browser. */
  signedIn: string[];
  setSignedIn(ids: string[]): void;
  /** The connector whose browser sign-in is open, if any. */
  signingIn: string | null;
  setSigningIn(id: string | null): void;
  automations: Automation[];
  hookBase: string | null;
  browser: BrowserState | null;
  setBrowser(b: BrowserState): void;
  facts: MemoryFact[];
  tasks: Task[];
  setMemory(v: { facts: MemoryFact[]; tasks: Task[] }): void;
  phone: PhoneState | null;
  setPhone(p: PhoneState): void;
  showActivity: boolean;
  setShowActivity(v: boolean): void;
  showBoard: boolean;
  setShowBoard(v: boolean): void;
  /** The linked computers: the window, and what the last look at them said. */
  showComputers: boolean;
  setShowComputers(v: boolean): void;
  far: FarView | null;
  /** Threads whose changes are being reviewed right now. */
  reviewing: string[];
  showImport: boolean;
  /** The first-run guide, opened again from Settings. */
  showOnboarding: boolean;
  setShowOnboarding(v: boolean): void;
  /** The quick tour (Tour.tsx): after the setup guide, and from Settings, General. */
  showTour: boolean;
  setShowTour(v: boolean): void;
  setShowImport(v: boolean): void;
  showPreview: boolean;
  showLive: boolean;
  setShowPreview(v: boolean): void;
  setShowLive(v: boolean): void;
  showServers: boolean;
  setShowServers(v: boolean): void;
  /** The "Thread from an issue" dialog. */
  showIssue: boolean;
  setShowIssue(v: boolean): void;
  /** A new thread from an issue, opened with a first message ready to send. An error comes back as text. */
  threadFromIssue(projectId: string, input: string): Promise<string | null>;
  /** The side chat panel is open for the active thread. */
  showSide: boolean;
  /** A second thread shown beside the one on screen. */
  besideTid: string | null;
  openBeside(tid: string | null): Promise<void>;
  setShowSide(v: boolean): void;
  /** Open (or start) the thread's side chat, and send it a first question. */
  openSide(tid: string, question?: string, fresh?: boolean): Promise<void>;
  /** Load a thread's transcript without switching to it (side chats). */
  loadView(tid: string): Promise<void>;
  settleThread(tid: string): Promise<void>;
  unsettleThread(tid: string): Promise<void>;
  /** Put text in a thread's composer. */
  /** Hands text to a thread's message box. append: after what is already typed there, instead of in its place. */
  setDraft(tid: string, text: string, append?: boolean): void;
  /** Open a thread brought in from elsewhere (an import): its project may be new too. */
  adopt(meta: ThreadMeta, project: Project | null): Promise<void>;
  setAutomations(v: { list: Automation[]; hookBase: string | null }): void;
  showAutomations: boolean;
  /** Kip Brain, a page in the main pane. */
  showBrain: boolean;
  /** The home screen is being arranged: widgets can be moved, sized, added and removed (src/home). */
  editHome: boolean;
  setEditHome(v: boolean): void;
  /** A profile operation, done by main. Says why when it could not. */
  doProfile(op: ProfileOp): Promise<boolean>;
  setShowBrain(v: boolean): void;
  /** The note the Brain page opens on, once. */
  brainAt: string | null;
  openBrain(id: string): void;
  setShowAutomations(v: boolean): void;
  automationsTab: AutomationsTab;
  setAutomationsTab(v: AutomationsTab): void;
  /** The Plugins page, shown in the main pane in a thread's place (Settings, Plugins). Picking a thread leaves it. */
  showPlugins: boolean;
  setShowPlugins(v: boolean): void;
  /** Open it from anywhere, closing Settings if that is what is in front. With an id: on that plugin. */
  openPlugins(id?: PluginDef['id']): void;
  /** The plugin the page opens on, once. */
  pluginAt: PluginDef['id'] | null;
  settingsTab: SettingsTab;
  /** Words on a settings page to scroll to once it is shown (a search result, an Overview line). */
  settingsFind: string | null;
  /** What the usage scan starts on (`provider::model` keys, and tune or compare), set by a new-model note and taken by the scan when it opens. */
  /** Tune my setup is open, on this model when one is named (`provider::model`). */
  showTune: { key?: string; /** Straight to a new run, past the last result. */ again?: boolean } | null;
  /** Tune Auto is open: which connected models should do quick, everyday and hard work. */
  showTuneAuto: boolean;
  /** The editor for a project's checks. */
  showChecks: { pid?: string } | null;
  /** Help, See how it works. */
  showHow: boolean;
  /** The microphone's setup: Parakeet's download. */
  showVoice: boolean;
  /** Claude's sign-in, opened by /login in a message box. */
  showClaudeSignIn: boolean;
  scanPick: { mode: 'tune' | 'find'; keys: string[] } | null;
  activeThreadId: string | null;
  views: Record<string, ThreadView>;
  running: Record<string, boolean>;
  /** The last exact output speed per thread (tokens a second) and when it came. */
  speed: Record<string, { tps: number; at: number }>;
  /** What each thread's model is at while nothing shows (Working line). */
  doing: Record<string, { what: 'thinking' | 'writing'; chars: number; model?: string; at: number }>;
  showChanges: boolean;
  showSettings: boolean;
  showPalette: boolean;
  /** Find in thread: 0 while closed; each Ctrl+F raises it, so the bar opens or takes the focus again. */
  find: number;
  openFind(): void;
  closeFind(): void;
  showTerminal: boolean;
  /** The person opened the terminal just now, so it takes the keys. Not when it comes back with the window (boot) or for another project. */
  termOpened: boolean;
  /** Typed into the thread's terminal when it opens (Freebuff). */
  termCommand: string | null;
  setTermCommand(v: string | null): void;
  toasts: Toast[];
  limits: LimitInfo[];
  /** Text to put back in a thread's composer (after a rewind). */
  draft: { tid: string; text: string; n: number; append?: boolean } | null;

  /** Returns where the reader was, when this window goes on where an earlier one was. */
  boot(): Promise<LeftOff['at']>;
  apply(ev: ThreadEvent): void;
  selectThread(tid: string | null): Promise<void>;
  newThread(projectId: string, templateId?: string): Promise<void>;
  /** Fresh thread offer: a new thread like this one, with a note of where this one stands in its message box. */
  freshThread(tid: string): Promise<void>;
  /** Show Kip's conversation (a new one with fresh). */
  openKip(fresh?: boolean): Promise<void>;
  addProject(): Promise<void>;
  /** A project that was just opened or made: listed, nothing started in it. */
  knowProject(p: Project): void;
  /** A chat with no project: an empty folder of its own, listed under Scratch. */
  newScratch(): Promise<void>;
  /** Make a scratch chat an ordinary project, in the same folder. */
  keepScratch(pid: string): Promise<void>;
  removeProject(pid: string): Promise<void>;
  removeThread(tid: string): Promise<void>;
  renameThread(tid: string, title: string): Promise<void>;
  pinThread(tid: string, pinned: boolean): Promise<void>;
  forkThread(tid: string, resultItemId?: string): Promise<void>;
  /** Threads opened in this window, the newest first (Ctrl+Tab: RecentSwitcher.tsx). Not kept across starts. */
  recent: string[];
  rewindTo(tid: string, itemId: string, what: 'both' | 'chat' | 'files'): Promise<void>;
  setLimits(list: LimitInfo[]): void;
  /** Threads waiting on the person (an approval, a question, a plan), from main. */
  needs: Record<string, true>;
  setNeeds(tids: string[]): void;
  saveSettings(patch: Partial<Settings>): Promise<void>;
  setShowChanges(v: boolean): void;
  setShowSettings(v: boolean): void;
  setShowPalette(v: boolean): void;
  setShowTerminal(v: boolean): void;
  newWorktreeThread(projectId: string): Promise<void>;
  openSettings(tab: SettingsTab): void;
  setSettingsTab(tab: SettingsTab): void;
  setProviders(list: ProviderView[]): void;
  saveConnectors(list: Connector[]): Promise<void>;
  toast(kind: Toast['kind'], text: string, action?: Toast['action']): void;
  dismiss(id: number): void;
}

let toastSeq = 1;
/** Counts the threads picked, so one still being read gives way to the next. */
let picked = 0;
/** Threads whose side chat is being opened right now. */
const sideOpening = new Set<string>();

function patchMeta(list: ThreadMeta[], meta: ThreadMeta): ThreadMeta[] {
  const i = list.findIndex((t) => t.id === meta.id);
  if (i < 0) return [meta, ...list];
  const next = list.slice();
  next[i] = meta;
  return next;
}

function upsert(items: Item[], item: Item): Item[] {
  const i = items.findIndex((x) => x.id === item.id);
  if (i < 0) return [...items, item];
  const next = items.slice();
  next[i] = item;
  return next;
}

/**
 * Streamed text waits here for a moment, by thread and item, and goes in as one change: a quick model sends hundreds of
 * pieces a second, and each change draws the thread again. Anything that replaces items puts it in first (`flush`).
 */
const FLUSH_MS = 30;
const streamed = new Map<string, Map<string, string>>();
let flushing: ReturnType<typeof setTimeout> | undefined;

function flush(): void {
  clearTimeout(flushing);
  flushing = undefined;
  if (!streamed.size) return;
  const got = [...streamed];
  streamed.clear();
  useApp.setState((s) => {
    const views = { ...s.views };
    for (const [tid, texts] of got) {
      const v = views[tid];
      if (v) views[tid] = { ...v, items: v.items.map((it) => (texts.has(it.id) && (it.kind === 'text' || it.kind === 'thinking') ? { ...it, text: it.text + texts.get(it.id) } : it)) };
    }
    return { views };
  });
}

/** How many threads that are not on screen keep their transcript in the window. An older one is read again when it is opened. */
const KEEP_VIEWS = 6;
function keptViews(s: AppState): Record<string, ThreadView> {
  const shown = [s.activeThreadId, s.besideTid];
  const side = s.threads.filter((t) => shown.includes(t.id)).map((t) => t.sideId);
  const keep = new Set([...shown, ...side, ...s.recent.slice(0, KEEP_VIEWS + 1)]);
  return Object.fromEntries(Object.entries(s.views).filter(([tid]) => keep.has(tid) || s.running[tid]));
}

/** The window width (px) from which the Preview and Changes panels fit beside the thread together. */
export const TWO_PANELS = 1480;

export const useApp = create<AppState>((set, get) => ({
  ready: false,
  version: '',
  claudeFound: true,
  guideNow: false,
  voiceKey: false,
  setVoiceKey: (v) => set({ voiceKey: v }),
  keysPlain: false,
  filesRev: 0,
  home: '',
  projects: [],
  threads: [],
  settings: DEFAULT_SETTINGS,
  providers: [],
  connectors: [],
  signedIn: [],
  setSignedIn: (ids) => set({ signedIn: ids }),
  signingIn: null,
  setSigningIn: (id) => set({ signingIn: id }),
  automations: [],
  hookBase: null,
  browser: null,
  setBrowser: (browser) => set({ browser }),
  facts: [],
  tasks: [],
  setMemory: (v) => set({ facts: v.facts, tasks: v.tasks }),
  phone: null,
  setPhone: (phone) => set({ phone }),
  recent: [],
  showActivity: false,
  setShowActivity: (v) => set({ showActivity: v }),
  showBoard: false,
  setShowBoard: (v) => set({ showBoard: v }),
  showComputers: false,
  setShowComputers: (v) => set({ showComputers: v }),
  far: null,
  reviewing: [],
  showImport: false,
  showOnboarding: false,
  setShowOnboarding: (v) => set({ showOnboarding: v }),
  showTour: false,
  setShowTour: (v) => set({ showTour: v }),
  setShowImport: (v) => set({ showImport: v }),
  showPreview: false,
  showLive: false,
  // It takes the place of the preview and the side chat; Changes stays where two panels fit.
  setShowLive: (v) => set(v ? { showLive: true, showPreview: false, showSide: false, besideTid: null, ...(window.innerWidth < TWO_PANELS ? { showChanges: false } : {}) } : { showLive: false }),
  // Preview and Changes side by side need a wide window. On a narrower one, opening one closes the other.
  setShowPreview: (v) => set(v ? { showPreview: true, showLive: false, showSide: false, besideTid: null, ...(window.innerWidth < TWO_PANELS ? { showChanges: false } : {}) } : { showPreview: false }),
  showServers: false,
  setShowServers: (v) => set({ showServers: v }),
  showIssue: false,
  setShowIssue: (v) => set({ showIssue: v }),
  showSide: false,
  besideTid: null,
  async openBeside(tid) {
    if (!tid || tid === get().activeThreadId) return set({ besideTid: null });
    // Beside takes the place of the side chat, the preview and the changes panel.
    set({ besideTid: tid, showSide: false, showLive: false, showPreview: false, showChanges: false });
    if (!get().views[tid]) await get().loadView(tid);
    if (get().threads.find((t) => t.id === tid)?.unread) void window.krypt.organise(tid, { unread: false });
  },
  setShowSide: (v) => set(v ? { showSide: true, showLive: false } : { showSide: false }),
  async loadView(tid) {
    const view = await window.krypt.loadThread(tid);
    // What came in before the answer is in the answer already.
    flush();
    if (view) set((s) => ({ views: { ...s.views, [tid]: view }, running: { ...s.running, [tid]: view.running } }));
  },
  async openSide(tid, question, fresh) {
    // A double click would fork twice: one side chat at a time per thread.
    if (sideOpening.has(tid)) return;
    sideOpening.add(tid);
    try {
      const parent = get().threads.find((t) => t.id === tid);
      let sid = fresh ? undefined : parent?.sideId;
      if (!sid || !get().threads.some((t) => t.id === sid)) {
        const r = await window.krypt.side(tid);
        if (!r.meta) return get().toast('warn', r.error ?? 'Could not start a side chat.');
        const meta = r.meta;
        sid = meta.id;
        set((s) => ({ threads: [...s.threads.filter((t) => t.id !== meta.id), meta] }));
      }
      await get().loadView(sid);
      set({ showSide: true, showLive: false });
      if (question?.trim()) await window.krypt.send(sid, question.trim());
    } finally {
      sideOpening.delete(tid);
    }
  },
  async settleThread(tid) {
    const r = await window.krypt.settle(tid);
    if (!r.ok) return get().toast('warn', r.message);
    const s = get();
    // Off the settled thread: the next one in its project, if any.
    if (s.activeThreadId === tid) {
      const pid = s.threads.find((t) => t.id === tid)?.projectId;
      const next = s.threads.filter((t) => t.projectId === pid && t.id !== tid && !t.settledAt && !t.side).sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (next) await s.selectThread(next.id);
    }
    get().toast('ok', r.message, { label: 'Undo', run: () => void get().unsettleThread(tid) });
  },
  async unsettleThread(tid) {
    const msg = await window.krypt.unsettle(tid);
    if (msg && msg !== 'Back.') get().toast('ok', msg);
  },
  setDraft: (tid, text, append) => set((s) => ({ draft: { tid, text, n: (s.draft?.n ?? 0) + 1, ...(append ? { append } : {}) } })),
  async adopt(meta, project) {
    set((s) => ({
      projects: project && !s.projects.some((p) => p.id === project.id) ? [...s.projects, project] : s.projects,
      threads: [meta, ...s.threads.filter((t) => t.id !== meta.id)],
    }));
    await get().selectThread(meta.id);
  },
  setAutomations: (v) => set({ automations: v.list, hookBase: v.hookBase }),
  showAutomations: false,
  showBrain: false,
  editHome: false,
  setEditHome: (v) => {
    // Arranging happens on the home screen itself: whatever stood in its place goes.
    if (v) void get().selectThread(null);
    set(v ? { editHome: true, showSettings: false, showPlugins: false, showAutomations: false, showBrain: false } : { editHome: false });
  },
  async doProfile(op) {
    // A note still being typed saves when it loses focus: into its own profile, not the next one.
    (document.activeElement as HTMLElement | null)?.blur();
    const r = await window.krypt.myProfiles.do(op);
    if (r.error) get().toast('warn', r.error);
    applyLook(r.settings.look);
    set({ settings: r.settings });
    return !r.error;
  },
  brainAt: null,
  openBrain: (id) => {
    set({ brainAt: id });
    useApp.getState().setShowBrain(true);
  },
  setShowBrain: (v) => set(v ? { showBrain: true, showSettings: false, showPlugins: false, showAutomations: false } : { showBrain: false }),
  // A page in the main pane, like the settings pages: one of them at a time.
  setShowAutomations: (v) => set(v ? { showAutomations: true, showBrain: false, showSettings: false, showPlugins: false } : { showAutomations: false, showBrain: false }),
  automationsTab: 'all',
  setAutomationsTab: (v) => set({ automationsTab: v }),
  showPlugins: false,
  // Settings and Plugins are sections of one set of pages (HubPage): opening one leaves the other.
  setShowPlugins: (v) => set(v ? { showPlugins: true, showSettings: false, showAutomations: false, showBrain: false } : { showPlugins: false }),
  pluginAt: null,
  openPlugins: (id) => set({ pluginAt: id ?? null, showSettings: false, showPlugins: true, showAutomations: false, showBrain: false }),
  settingsTab: 'overview',
  settingsFind: null,
  scanPick: null,
  showTune: null,
  showTuneAuto: false,
  showHow: false,
  showVoice: false,
  showClaudeSignIn: false,
  showChecks: null,
  activeThreadId: null,
  views: {},
  running: {},
  speed: {},
  doing: {},
  showChanges: false,
  showSettings: false,
  showPalette: false,
  find: 0,
  openFind: () => set((s) => ({ find: s.find + 1 })),
  closeFind: () => set({ find: 0 }),
  showTerminal: false,
  termOpened: false,
  termCommand: null,
  toasts: [],
  limits: [],
  draft: null,

  async boot() {
    const b = await window.krypt.boot();
    // Unloaded in the tray meanwhile (lib/rest.ts): its threads come along, so it opens on them and not on the home screen.
    const was = b.left?.state;
    if (!was) dropAlong();
    const views: Record<string, ThreadView> = Object.fromEntries((b.leftViews ?? []).map((v) => [v.meta.id, v]));
    const there = (tid: string | null): string | null => (tid && views[tid] ? tid : null);
    set({ ...(was ? { ...was, activeThreadId: there(was.activeThreadId), besideTid: there(was.besideTid), views } : {}), ready: true, home: b.home, version: b.version, claudeFound: b.claudeFound, guideNow: b.guideNow, voiceKey: b.voiceKey, projects: b.projects, threads: b.threads, settings: b.settings, providers: b.providers, connectors: b.connectors, limits: b.limits, signedIn: b.signedIn, automations: b.automations, hookBase: b.hookBase, browser: b.browser, facts: b.memory, tasks: b.tasks, phone: b.phone, running: Object.fromEntries(b.running.map((id) => [id, true])), keysPlain: b.keysPlain });
    document.documentElement.classList.toggle('perf-flat', b.settings.flatVisuals);
    applyLook(b.settings.look);
    dropDrafts(b.threads);
    // The app opens on the home screen; the last thread is one click away in the sidebar.
    return b.left?.at;
  },

  apply(ev) {
    if (ev.type === 'delta') {
      if (!get().views[ev.threadId]) return;
      // Counted for the live speed as it arrives.
      rate.feed(ev.threadId, ev.text.length);
      const texts = streamed.get(ev.threadId) ?? new Map<string, string>();
      streamed.set(ev.threadId, texts.set(ev.itemId, (texts.get(ev.itemId) ?? '') + ev.text));
      flushing ??= setTimeout(flush, FLUSH_MS);
      return;
    }
    if (ev.type !== 'doing' && ev.type !== 'speed') flush();
    set((s) => {
      if (ev.type === 'running') {
        // A new turn starts without the last one's speed.
        const speed = ev.running && s.speed[ev.threadId] ? Object.fromEntries(Object.entries(s.speed).filter(([k]) => k !== ev.threadId)) : s.speed;
        return { running: { ...s.running, [ev.threadId]: ev.running }, speed };
      }
      if (ev.type === 'doing') return { doing: { ...s.doing, [ev.threadId]: { what: ev.what, chars: ev.chars, model: ev.model, at: Date.now() } } };
      if (ev.type === 'speed') return { speed: { ...s.speed, [ev.threadId]: { tps: ev.tps, at: Date.now() } } };
      if (ev.type === 'meta') {
        const v = s.views[ev.threadId];
        return {
          threads: patchMeta(s.threads, ev.meta),
          views: v ? { ...s.views, [ev.threadId]: { ...v, meta: ev.meta } } : s.views,
        };
      }
      const v = s.views[ev.threadId];
      if (!v) return {};
      if (ev.type === 'reset') return { views: { ...s.views, [ev.threadId]: { ...v, items: ev.items } } };
      return { views: { ...s.views, [ev.threadId]: { ...v, items: upsert(v.items, ev.item) } } };
    });
  },

  async selectThread(tid) {
    const mine = ++picked;
    const was = get();
    const load = tid ? window.krypt.loadThread(tid) : null;
    // A thread not read before: the page on screen stays until its conversation is here, so nothing blank is drawn in
    // between. A slow one (a huge thread, a sleeping disk) shows the placeholder in App.tsx after a moment.
    const early = load && !was.views[tid!] ? await Promise.race([load.catch(() => null), new Promise<null>((r) => setTimeout(r, 200, null))]) : null;
    // Another thread, or Home, was picked meanwhile.
    if (mine !== picked) return;
    // Boxes save when they lose focus, and one taken away by a key (Ctrl+Tab) or a notification never does. Not on the
    // thread already on screen: that would take the cursor out of its message box.
    const at = get();
    if (tid !== at.activeThreadId || at.showSettings || at.showPlugins || at.showAutomations || at.showBrain) (document.activeElement as HTMLElement | null)?.blur();
    // Find belongs to the thread it was opened on.
    // A page opened meanwhile stays in front of it.
    set((s) => ({ activeThreadId: tid, recent: tid ? [tid, ...s.recent.filter((x) => x !== tid)].slice(0, 30) : s.recent, find: 0, showPlugins: s.showPlugins && !was.showPlugins, showSettings: s.showSettings && !was.showSettings, showAutomations: s.showAutomations && !was.showAutomations, showBrain: s.showBrain && !was.showBrain, ...(s.besideTid === tid ? { besideTid: null } : {}), ...(early ? { views: { ...keptViews(s), [tid!]: early }, running: { ...s.running, [tid!]: early.running } } : {}) }));
    if (!load || !tid) return;
    localStorage.setItem('agent.lastThread', tid);
    if (early) return;
    const view = await load;
    flush();
    if (!view) {
      // Gone (deleted elsewhere): don't leave the window waiting on it.
      if (get().activeThreadId === tid && !get().views[tid]) {
        set({ activeThreadId: null });
        get().toast('warn', 'Could not open that thread.');
      }
      return;
    }
    set((s) => ({ views: { ...keptViews(s), [tid]: view }, running: { ...s.running, [tid]: view.running } }));
  },

  async openKip(fresh) {
    const meta = await window.krypt.kipThread(fresh);
    if (!get().threads.some((t) => t.id === meta.id)) set((s) => ({ threads: [meta, ...s.threads] }));
    await get().selectThread(meta.id);
  },
  async threadFromIssue(projectId, input) {
    const r = await window.krypt.issues.start(projectId, input);
    const meta = r.meta;
    if (!meta) return r.error ?? 'The thread could not be started.';
    set((s) => ({ threads: [meta, ...s.threads.filter((t) => t.id !== meta.id)], views: { ...s.views, [meta.id]: { meta, items: [], running: false } } }));
    await get().selectThread(meta.id);
    // The person's own words, theirs to change: the issue's text is added in main when it is sent.
    get().setDraft(meta.id, 'Work on this issue. Find the cause first, then fix it and say how you checked.');
    return null;
  },
  async newThread(projectId, templateId) {
    const meta = await window.krypt.createThread(projectId, templateId);
    // Main may have sent this thread's meta already (a template, a worktree's setup): list it once.
    set((s) => ({ threads: [meta, ...s.threads.filter((t) => t.id !== meta.id)], views: { ...s.views, [meta.id]: { meta, items: [], running: false } } }));
    await get().selectThread(meta.id);
    const starter = templateId ? get().settings.templates?.find((t) => t.id === templateId)?.starter : undefined;
    if (starter) get().setDraft(meta.id, starter);
  },

  async freshThread(tid) {
    const r = await window.krypt.freshThread(tid);
    if (!r) {
      get().toast('error', 'A new thread could not be started from this one.');
      return;
    }
    set((s) => ({ threads: [r.meta, ...s.threads.filter((t) => t.id !== r.meta.id)], views: { ...s.views, [r.meta.id]: { meta: r.meta, items: [], running: false } } }));
    await get().selectThread(r.meta.id);
    const head = `Carrying on from "${r.from}".`;
    get().setDraft(r.meta.id, r.note ? `${head} Where it stood${r.byModel ? '' : ' (the end of its last reply)'}:\n\n${r.note}\n\nNext: ` : `${head}\n\nNext: `);
  },

  knowProject(p) {
    // One it has may come again changed: a scratch folder made a project from the terminal.
    set((s) => ({ projects: s.projects.some((x) => x.id === p.id) ? s.projects.map((x) => (x.id === p.id ? p : x)) : [...s.projects, p] }));
  },

  async addProject() {
    const p = await window.krypt.addProject();
    if (!p) return;
    set((s) => ({ projects: s.projects.some((x) => x.id === p.id) ? s.projects : [...s.projects, p] }));
    const existing = get().threads.find((t) => t.projectId === p.id);
    if (existing) await get().selectThread(existing.id);
    else await get().newThread(p.id);
  },

  async newScratch() {
    const p = await window.krypt.newScratch();
    set((s) => ({ projects: [...s.projects, p] }));
    await get().newThread(p.id);
  },

  async keepScratch(pid) {
    const p = await window.krypt.keepScratch(pid);
    if (!p) return;
    set((s) => ({ projects: s.projects.map((x) => (x.id === p.id ? p : x)) }));
    get().toast('ok', `Kept as the project "${p.name}", in the same folder. Open the folder from the project's menu.`);
  },

  async removeProject(pid) {
    await window.krypt.removeProject(pid);
    const was = get().activeThreadId;
    set((s) => {
      const threads = s.threads.filter((t) => t.projectId !== pid);
      // Nothing open stays nothing open; a thread that went with the project gives way to the next one, as in removeThread.
      const active = s.activeThreadId && !threads.some((t) => t.id === s.activeThreadId) ? threads.find((t) => !t.side && !t.settledAt)?.id ?? null : s.activeThreadId;
      return { projects: s.projects.filter((p) => p.id !== pid), threads, activeThreadId: active };
    });
    // Only when the thread on screen went with it: selecting leaves Settings, Plugins and Automations.
    const a = get().activeThreadId;
    if (a && a !== was) await get().selectThread(a);
  },

  async removeThread(tid) {
    const note = await window.krypt.removeThread(tid);
    if (note) get().toast('warn', note);
    keepDraft(tid, '');
    const was = get().activeThreadId;
    set((s) => {
      const gone = s.threads.find((t) => t.id === tid);
      const threads = s.threads.filter((t) => t.id !== tid && t.id !== gone?.sideId);
      const views = { ...s.views };
      delete views[tid];
      return { threads, views, projects: withoutEmptyScratch(s.projects, gone?.projectId, threads), activeThreadId: s.activeThreadId === tid ? threads.find((t) => !t.side && !t.settledAt)?.id ?? null : s.activeThreadId };
    });
    const a = get().activeThreadId;
    if (a && a !== was) await get().selectThread(a);
  },

  async renameThread(tid, title) {
    const meta = await window.krypt.renameThread(tid, title);
    if (meta) get().apply({ type: 'meta', threadId: tid, meta });
  },

  async pinThread(tid, pinned) {
    const meta = await window.krypt.pinThread(tid, pinned);
    if (meta) get().apply({ type: 'meta', threadId: tid, meta });
  },

  async forkThread(tid, resultItemId) {
    const r = await window.krypt.fork(tid, resultItemId);
    if (!r.meta) return get().toast('warn', r.error ?? 'Could not fork.');
    const meta = r.meta;
    set((s) => ({ threads: [meta, ...s.threads.filter((t) => t.id !== meta.id)] }));
    await get().selectThread(meta.id);
    get().toast('ok', 'Forked. The new thread carries on from there; the old one is unchanged.');
  },

  async rewindTo(tid, itemId, what) {
    const before = get().views[tid]?.items.find((i) => i.id === itemId);
    const r = await window.krypt.rewind(tid, itemId, what);
    if (!r.ok) return get().toast('warn', r.message);
    if (what !== 'files' && before?.kind === 'user') set((s) => ({ draft: { tid, text: before.text, n: (s.draft?.n ?? 0) + 1 } }));
    if (what !== 'chat') set((s) => ({ filesRev: s.filesRev + 1 }));
    get().toast('ok', r.message);
  },

  setLimits: (list) => set({ limits: list }),
  needs: {},
  setNeeds: (tids) => set({ needs: Object.fromEntries(tids.map((t) => [t, true as const])) }),

  async saveSettings(patch) {
    const settings = await window.krypt.saveSettings(patch);
    document.documentElement.classList.toggle('perf-flat', settings.flatVisuals);
    applyLook(settings.look);
    set({ settings });
  },

  setShowChanges: (v) => set(v ? { showChanges: true, showSide: false, besideTid: null, ...(window.innerWidth < TWO_PANELS ? { showPreview: false, showLive: false } : {}) } : { showChanges: false }),
  setShowSettings: (v) => set(v ? { showSettings: true, showPlugins: false, showAutomations: false, showBrain: false } : { showSettings: false }),
  setShowPalette: (v) => set({ showPalette: v }),
  setShowTerminal: (v) => set({ showTerminal: v, termOpened: v }),
  setTermCommand: (v) => set({ termCommand: v }),
  async newWorktreeThread(projectId) {
    const r = await window.krypt.createWorktreeThread(projectId);
    if (!r.meta) return get().toast('warn', r.error ?? 'Could not make a worktree.');
    const meta = r.meta;
    set((s) => ({ threads: [meta, ...s.threads.filter((t) => t.id !== meta.id)], views: { ...s.views, [meta.id]: { meta, items: [], running: false } } }));
    await get().selectThread(meta.id);
    get().toast('ok', `New branch ${meta.worktree?.branch} in its own folder, from your last commit. Uncommitted changes in the project are not in it.`);
  },
  // A note's button can ask for it over Activity, the Board or Running servers: those close, or it would open behind them.
  openSettings: (tab) => set({ showSettings: true, showPlugins: false, showAutomations: false, showBrain: false, showActivity: false, showBoard: false, showServers: false, settingsTab: tab, settingsFind: null }),
  setSettingsTab: (tab) => set({ settingsTab: tab }),
  setProviders: (list) => set({ providers: list }),
  async saveConnectors(list) {
    set({ connectors: list });
    set({ connectors: await window.krypt.saveConnectors(list) });
  },

  toast(kind, text, action) {
    const id = toastSeq++;
    set((s) => ({ toasts: [...s.toasts, { id, kind, text, action }] }));
    // A long one (what git needs before it can commit) stays long enough to be read, one with a button (Undo) to be pressed.
    setTimeout(() => get().dismiss(id), Math.min(30_000, Math.max(action ? 15_000 : 6000, text.length * 80)));
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));
