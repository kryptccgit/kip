import type { LiveDraft, LiveFiles, LiveOut, LiveFrame, LiveState } from '../shared/live';
import type { GitHubCode, GitHubRepo, GitHubVia, GitHubView } from '../shared/github';
import type { FarView } from '../shared/linked';
import type { Addon, AddonChoice, AddonFound, AddonPreview, AddonShare } from '../shared/addons';
import type { Look } from '../shared/look';
import type { ProfileOp } from '../shared/profile';
import type { BrainOpen, BrainView } from '../shared/brain';
import type { LearnView } from '../shared/learn';
import type { Route } from '../shared/routes';
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { ParsedTemplate } from '../shared/templates';
import type { ParsedPlate } from '../shared/plates';
import type { PluginStatus } from '../shared/plugins';
import type { PackId, PackState } from '../shared/pluginsetup';
import type { LimitSourceView, AgentProgramState, MoveChoice,
  LogLine, ReportFile, AutoSuggest, FindEstimate, ScanEstimate, ScanSize, ScanState, ScanTarget,
  KryptPayState, KryptBioState, GitlabState, IssuePreview, MarketoState, TrimState,
  BrowserProfile,
  AndroidState,
  DesktopState,
  AgentTemplate,
  SkillFile,
  RuleIdea,
  BoardThread,
  ProofResult, ReviewFinding,
  ReviewTourStep,
  ActivityEntry,
  ApprovalRule,
  CliState,
  ClaudeAccount,
  AiFound,
  KipJob,
  KipReport,
  FloatState,
  Sharing,
  IslandAsk,
  Receipt,
  CostGuess,
  ModelScore,
  ProjectChecks,
  WorkKind,
  EnvVarView,
  EnvSaveResult,
  UpdateState,
  PlanReport,
  RuleTest,
  Automation,
  MemoryFact,
  PastSession,
  PhoneState,
  Task,
  UsageReport,
  BrowserState,
  CutOff,
  Finding,
  JournalSummary,
  JournalTurn,
  CenterState, CenterStatus, CodeIndexState, InstrReport, SpeechModelState, SpeechTry, Plate, PlateBrief, PlateFile, PlateFilePreview, PlateUsed, PlateWhere, RepingStart, RepingView, DbConnection, DockState, DockThread, IslandState,
  Bootstrap,
  Connector,
  ConnectorStatus,
  Decision,
  DiffScope,
  Effort,
  PullRequestDetails,
  PullRequestWatch,
  ScopeState,
  OpenAgent,
  ServerInfo,
  ExternalConnector,
  GitState,
  LeftOff,
  LimitInfo,
  OutgoingAttachment,
  ProbeResult,
  Project,
  ProviderConfig,
  ProviderView,
  RegistryAgent,
  Settings,
  RouteChoice,
  ThreadEvent,
  ThreadMeta,
  ThreadView,
  ThreadOrganise,
  CompareResult, CompareCheck, CompareFiles, PromptCheck, ShareState, LinkState } from '../shared/types';
import type { FreeSourceSetting, FreeState } from '../shared/free';

type GitResult = { ok: boolean; message: string; url?: string };

type AddonOpened = { preview: AddonPreview } | { choices: AddonChoice[]; key: string; source: string };
type Said<T> = { ok: true; value: T } | { ok: false; error: string };
const api = {
  /** The page has everything it starts with. */
  booted: (): void => ipcRenderer.send('app:booted'),
  boot: (): Promise<Bootstrap> => ipcRenderer.invoke('boot'),
  /** Main asks whether the page can be unloaded: what to come back to, or null to stay. */
  onRest(leave: () => LeftOff | null): () => void {
    const fn = (): void => ipcRenderer.send('app:rest', leave());
    ipcRenderer.on('app:rest', fn);
    return () => ipcRenderer.removeListener('app:rest', fn);
  },

  /** A new folder with this name, in the Kip Agent folder. */
  /** A project Kip made or opened. */
  onProject: (cb: (p: Project) => void): (() => void) => {
    const fn = (_e: unknown, p: Project): void => cb(p);
    ipcRenderer.on('project:known', fn);
    return () => ipcRenderer.removeListener('project:known', fn);
  },
  makeProject: (name: string): Promise<{ project?: Project; error?: string }> => ipcRenderer.invoke('project:make', name),
  /** An empty thread works somewhere else. null: a scratch folder of its own. */
  placeThread: (tid: string, pid: string | null): Promise<{ meta?: ThreadMeta; project?: Project; error?: string }> => ipcRenderer.invoke('thread:place', tid, pid),
  addProject: (): Promise<Project | null> => ipcRenderer.invoke('project:add'),
  removeProject: (pid: string): Promise<void> => ipcRenderer.invoke('project:remove', pid),
  revealProject: (pid: string): Promise<void> => ipcRenderer.invoke('project:reveal', pid),

  createThread: (pid: string, templateId?: string): Promise<ThreadMeta> => ipcRenderer.invoke('thread:create', pid, templateId),
  templates: {
    save: (t: Partial<AgentTemplate>): Promise<{ list: AgentTemplate[]; error?: string }> => ipcRenderer.invoke('templates:save', t),
    remove: (id: string): Promise<AgentTemplate[]> => ipcRenderer.invoke('templates:remove', id),
    /** The text to hand to someone else. */
    text: (id: string): Promise<string | null> => ipcRenderer.invoke('templates:text', id),
    /** Read someone else's template: nothing is saved. */
    read: (text: string): Promise<ParsedTemplate> => ipcRenderer.invoke('templates:read', text),
    exportFile: (id: string): Promise<string | null> => ipcRenderer.invoke('templates:export', id),
    openFile: (): Promise<ParsedTemplate | null> => ipcRenderer.invoke('templates:open'),
    /** Start an empty thread from a template, or take it off again. Returns a note or null. */
    apply: (tid: string, id: string | null): Promise<string | null> => ipcRenderer.invoke('thread:template', tid, id),
  },
  /** A Token use preset for one thread, before its first message (null: follow the app's). Returns why not, or null. */
  setThreadPreset: (tid: string, id: string | null): Promise<string | null> => ipcRenderer.invoke('thread:preset', tid, id),
  removeThread: (tid: string): Promise<string | undefined> => ipcRenderer.invoke('thread:remove', tid),
  renameThread: (tid: string, title: string): Promise<ThreadMeta | undefined> => ipcRenderer.invoke('thread:rename', tid, title),
  loadThread: (tid: string): Promise<ThreadView | null> => ipcRenderer.invoke('thread:load', tid),
  /** The person types in this thread: its agent may open meanwhile. No answer, and nothing waits for it. */
  typing: (tid: string): void => ipcRenderer.send('thread:typing', tid),
  /** how: wait for the turn to end, or go into it now. Default: the setting. Sent at once when the agent is idle. */
  send: (tid: string, text: string, atts?: OutgoingAttachment[], how?: 'queue' | 'steer'): Promise<void> => ipcRenderer.invoke('thread:send', tid, text, atts, how),
  queue: {
    /** False: it was no longer waiting. */
    update: (tid: string, id: string, text: string): Promise<boolean> => ipcRenderer.invoke('queue:update', tid, id, text),
    /** Its editor opened (null: closed): a message being rewritten is not sent meanwhile. */
    editing: (tid: string, id: string | null): Promise<void> => ipcRenderer.invoke('queue:editing', tid, id),
    remove: (tid: string, id: string): Promise<void> => ipcRenderer.invoke('queue:remove', tid, id),
    steer: (tid: string, id: string): Promise<void> => ipcRenderer.invoke('queue:steer', tid, id),
    resume: (tid: string): Promise<void> => ipcRenderer.invoke('queue:resume', tid),
  },
  side: (tid: string): Promise<{ meta: ThreadMeta | null; error: string | null }> => ipcRenderer.invoke('thread:side', tid),
  dropSide: (sid: string): Promise<void> => ipcRenderer.invoke('thread:sideDrop', sid),
  settle: (tid: string): Promise<{ ok: boolean; message: string }> => ipcRenderer.invoke('thread:settle', tid),
  unsettle: (tid: string): Promise<string> => ipcRenderer.invoke('thread:unsettle', tid),
  prWatch: (tid: string, on: boolean): Promise<{ pr: PullRequestWatch | null; error: string | null }> => ipcRenderer.invoke('pr:watch', tid, on),
  prCheck: (tid: string): Promise<{ pr: PullRequestWatch | null; error: string | null }> => ipcRenderer.invoke('pr:check', tid),
  /** The pull request as GitHub has it now: checks, reviews, comments. */
  prDetails: (tid: string): Promise<{ details: PullRequestDetails | null; error: string | null }> => ipcRenderer.invoke('pr:details', tid),
  /** Send reviews or comments (by id) to the thread's agent. Main reads their text from GitHub and fences it. */
  prAsk: (tid: string, noteIds: string[]): Promise<{ asked: number; left: number; error: string | null }> => ipcRenderer.invoke('pr:ask', tid, noteIds),
  servers: (): Promise<ServerInfo[]> => ipcRenderer.invoke('servers:list'),
  stopServer: (pid: number): Promise<boolean> => ipcRenderer.invoke('servers:stop', pid),
  agentsOpen: (): Promise<OpenAgent[]> => ipcRenderer.invoke('agents:open'),
  closeIdleAgents: (): Promise<number> => ipcRenderer.invoke('agents:closeIdle'),
  closeAgent: (tid: string): Promise<boolean> => ipcRenderer.invoke('agents:close', tid),
  agentsLowMem: (): Promise<{ at: number; free: number; n: number } | null> => ipcRenderer.invoke('agents:lowMem'),
  pinThread: (tid: string, pinned: boolean): Promise<ThreadMeta | undefined> => ipcRenderer.invoke('thread:pin', tid, pinned),
  /** Put a thread in a sidebar folder, snooze it, or mark it read or unread. Only those fields; null clears one. */
  organise: (tid: string, patch: ThreadOrganise): Promise<ThreadMeta | undefined> => ipcRenderer.invoke('thread:organise', tid, patch),
  /** The same prompt to 2 to 4 models ("provider::model"), one new thread each. */
  compare: (tid: string, text: string, picks: string[], atts?: OutgoingAttachment[]): Promise<CompareResult> => ipcRenderer.invoke('threads:compare', tid, text, picks, atts),
  newScratch: (): Promise<Project> => ipcRenderer.invoke('scratch:new'),
  keepScratch: (pid: string): Promise<Project | null> => ipcRenderer.invoke('scratch:keep', pid),
  checkPrompt: (tid: string, text: string): Promise<PromptCheck> => ipcRenderer.invoke('prompt:check', tid, text),
  suggestNext: (tid: string, resultId: string): Promise<string> => ipcRenderer.invoke('prompt:next', tid, resultId),
  stopTask: (tid: string, taskId: string): Promise<boolean> => ipcRenderer.invoke('thread:taskStop', tid, taskId),
  taskOutput: (tid: string, taskId: string): Promise<{ output: string; truncated: boolean } | null> => ipcRenderer.invoke('thread:taskOutput', tid, taskId),
  compareFiles: (setId: string): Promise<CompareFiles> => ipcRenderer.invoke('compare:files', setId),
  compareDiff: (setId: string, tid: string, file: string): Promise<string> => ipcRenderer.invoke('compare:diff', setId, tid, file),
  compareCheck: (setId: string, tid: string, command: string): Promise<CompareCheck> => ipcRenderer.invoke('compare:check', setId, tid, command),
  compareStop: (setId: string): Promise<void> => ipcRenderer.invoke('compare:stop', setId),
  compareGather: (setId: string, into: string, picks: Record<string, string>): Promise<{ ok: boolean; message: string; count?: number }> => ipcRenderer.invoke('compare:gather', setId, into, picks),
  compareUndo: (setId: string): Promise<{ ok: boolean; message: string }> => ipcRenderer.invoke('compare:undo', setId),
  rewind: (tid: string, itemId: string, what: 'both' | 'chat' | 'files'): Promise<{ ok: boolean; message: string }> => ipcRenderer.invoke('thread:rewind', tid, itemId, what),
  fork: (tid: string, resultItemId?: string): Promise<{ meta: ThreadMeta | null; error: string | null }> => ipcRenderer.invoke('thread:fork', tid, resultItemId),
  listFiles: (tid: string): Promise<string[]> => ipcRenderer.invoke('thread:files', tid),
  pickAttachments: (): Promise<OutgoingAttachment[]> => ipcRenderer.invoke('attach:pick'),
  /** The disk path of a file dropped on the window. */
  pathForFile: (f: File): string => webUtils.getPathForFile(f),
  interrupt: (tid: string): Promise<void> => ipcRenderer.invoke('thread:interrupt', tid),
  /** Call off a thread's wait for a usage limit to reset. */
  cancelWait: (tid: string): Promise<void> => ipcRenderer.invoke('thread:cancelWait', tid),
  /** The AIs a waiting thread could carry on with now. The four below answer null when done, else why not. */
  shareChoices: (): Promise<Array<{ id: string; name: string; kind: MoveChoice['kind'] }>> => ipcRenderer.invoke('share:choices'),
  moveChoices: (tid: string): Promise<MoveChoice[]> => ipcRenderer.invoke('thread:moveChoices', tid),
  moveOn: (tid: string, key: string): Promise<string | null> => ipcRenderer.invoke('thread:moveOn', tid, key),
  carryOnNow: (tid: string): Promise<string | null> => ipcRenderer.invoke('thread:carryOn', tid),
  /** Back to the model a failover left. */
  goBack: (tid: string): Promise<string | null> => ipcRenderer.invoke('thread:goBack', tid),
  /** One step up for Auto, because the person asked. */
  biggerModel: (tid: string): Promise<string | null> => ipcRenderer.invoke('thread:bigger', tid),
  decide: (tid: string, itemId: string, d: Decision): Promise<void> => ipcRenderer.invoke('thread:decide', tid, itemId, d),
  setMode: (tid: string, mode: string): Promise<void> => ipcRenderer.invoke('thread:mode', tid, mode),
  setOption: (tid: string, configId: string, value: string): Promise<void> => ipcRenderer.invoke('thread:option', tid, configId, value),
  /** Ask again about what the project's own settings start by themselves (the notice's button). */
  projectRuns: (tid: string): Promise<void> => ipcRenderer.invoke('project:runs', tid),
  /** Resolves to an error message, or null when it switched. */
  setProvider: (tid: string, pid: string, model: string): Promise<string | null> => ipcRenderer.invoke('thread:provider', tid, pid, model),
  mcpStatus: (tid: string): Promise<ConnectorStatus[] | null> => ipcRenderer.invoke('thread:mcp', tid),
  setModel: (tid: string, model: string): Promise<void> => ipcRenderer.invoke('thread:model', tid, model),
  setEffort: (tid: string, effort: Effort): Promise<void> => ipcRenderer.invoke('thread:effort', tid, effort),
  /** Ultracode on or off for a thread. Resolves to why not, or null. */
  setUltra: (tid: string, on: boolean): Promise<string | null> => ipcRenderer.invoke('thread:ultra', tid, on),
  /** Auto model on or off for a thread. */
  setAuto: (tid: string, on: boolean): Promise<void> => ipcRenderer.invoke('thread:auto', tid, on),
  /** Where Auto would send this message now (Settings, Auto model). */
  routePreview: (text: string): Promise<RouteChoice | null> => ipcRenderer.invoke('route:preview', text),
  skillFiles: {
    list: (): Promise<SkillFile[]> => ipcRenderer.invoke('skills:files'),
    read: (where: string, name: string): Promise<{ description: string; body: string } | null> => ipcRenderer.invoke('skills:read', where, name),
    /** Returns why not, or null. */
    save: (s: { where: string; name: string; description: string; body: string; fresh?: boolean }): Promise<string | null> => ipcRenderer.invoke('skills:save', s),
    remove: (where: string, name: string): Promise<string | null> => ipcRenderer.invoke('skills:remove', where, name),
    reveal: (where: string, name: string): Promise<void> => ipcRenderer.invoke('skills:reveal', where, name),
    importFolder: (where: string): Promise<{ name?: string; error?: string } | null> => ipcRenderer.invoke('skills:import', where),
  },
  listSkills: (fresh?: boolean): Promise<{ name: string; description: string; builtin: boolean }[]> => ipcRenderer.invoke('skills:list', fresh),
  gitBash: (): Promise<string | null> => ipcRenderer.invoke('shell:gitBash'),

  createWorktreeThread: (pid: string): Promise<{ meta: ThreadMeta | null; error: string | null }> => ipcRenderer.invoke('thread:createWorktree', pid),
  /** The search box opened: get ready while the words are typed. */
  searchReady: (): void => ipcRenderer.send('threads:searchReady'),
  searchThreads: (q: string): Promise<Array<{ tid: string; snippet: string }>> => ipcRenderer.invoke('threads:search', q),
  revealThread: (tid: string): Promise<void> => ipcRenderer.invoke('thread:reveal', tid),
  review: (tid: string, scope: DiffScope): Promise<{ ok: boolean; message: string; reviewer?: string }> => ipcRenderer.invoke('review:start', tid, scope),
  onProof(fn: (tid: string, results: ProofResult[], note: string) => void): () => void {
    const h = (_e: IpcRendererEvent, tid: string, results: ProofResult[], note: string): void => fn(tid, results, note);
    ipcRenderer.on('review:proof', h);
    return () => ipcRenderer.removeListener('review:proof', h);
  },
  onReview(done: (parent: string, r: { reviewer: string; findings: ReviewFinding[]; note: string; tour?: ReviewTourStep[] }) => void, live: (tids: string[]) => void): () => void {
    const a = (_e: IpcRendererEvent, parent: string, r: { reviewer: string; findings: ReviewFinding[]; note: string; tour?: ReviewTourStep[] }): void => done(parent, r);
    const b = (_e: IpcRendererEvent, tids: string[]): void => live(tids);
    ipcRenderer.on('review:done', a);
    ipcRenderer.on('review:live', b);
    return () => {
      ipcRenderer.removeListener('review:done', a);
      ipcRenderer.removeListener('review:live', b);
    };
  },
  board: (days: number): Promise<BoardThread[]> => ipcRenderer.invoke('board:get', days),
  /** A project's own checks, run when a turn that changed files ends (electron/verify.ts). */
  checks: {
    get: (pid: string): Promise<{ now: ProjectChecks | null; found: string[] }> => ipcRenderer.invoke('checks:get', pid),
    set: (pid: string, c: ProjectChecks): Promise<Settings> => ipcRenderer.invoke('checks:set', pid, c),
    stop: (tid: string): Promise<void> => ipcRenderer.invoke('checks:stop', tid),
  },
  workScores: (o: { project?: string; kind?: WorkKind }): Promise<ModelScore[]> => ipcRenderer.invoke('work:scores', o),
  workGuess: (tid: string, text: string): Promise<CostGuess | null> => ipcRenderer.invoke('work:guess', tid, text),
  goal: {
    set: (tid: string, g: { text: string; check?: string; attempts?: number }): Promise<string | null> => ipcRenderer.invoke('goal:set', tid, g),
    pause: (tid: string): Promise<void> => ipcRenderer.invoke('goal:pause', tid),
    resume: (tid: string): Promise<string | null> => ipcRenderer.invoke('goal:resume', tid),
    clear: (tid: string): Promise<void> => ipcRenderer.invoke('goal:clear', tid),
  },
  projectActions: (tid: string): Promise<Array<{ name: string; command: string }>> => ipcRenderer.invoke('project:actions', tid),
  projectAction: (tid: string, name: string): Promise<{ ok: boolean; message: string; command?: string }> => ipcRenderer.invoke('project:action', tid, name),
  exportThread: (tid: string, format: 'md' | 'md-tools' | 'json'): Promise<string | null> => ipcRenderer.invoke('thread:export', tid, format),
  home: (): Promise<{ path: string; kip: string }> => ipcRenderer.invoke('home:get'),
  pickHome: (): Promise<{ path: string; kip: string }> => ipcRenderer.invoke('home:pick'),
  openHome: (): Promise<void> => ipcRenderer.invoke('home:open'),
  exportLogs: (note?: string, files?: ReportFile[]): Promise<string | null> => ipcRenderer.invoke('logs:export', note, files),
  recentLogs: (problems: boolean): Promise<LogLine[]> => ipcRenderer.invoke('logs:recent', problems),
  showExportedLogs: (): Promise<void> => ipcRenderer.invoke('logs:show'),
  secretsHidden: (): Promise<number> => ipcRenderer.invoke('secrets:hidden'),
  copyImage: (dataUrl: string): Promise<boolean> => ipcRenderer.invoke('image:copy', dataUrl),
  saveImage: (dataUrl: string, name: string): Promise<string | null> => ipcRenderer.invoke('image:save', dataUrl, name),
  openLogs: (): Promise<void> => ipcRenderer.invoke('logs:open'),

  gitStatus: (tid: string): Promise<GitState> => ipcRenderer.invoke('git:status', tid),
  gitScope: (tid: string, scope: DiffScope): Promise<ScopeState> => ipcRenderer.invoke('git:scope', tid, scope),
  gitScopeDiff: (tid: string, scope: DiffScope, file: string, status: string): Promise<string> => ipcRenderer.invoke('git:scopeDiff', tid, scope, file, status),
  gitBranches: (tid: string): Promise<{ current: string; list: string[] }> => ipcRenderer.invoke('git:branches', tid),
  gitCheckout: (tid: string, branch: string, create: boolean): Promise<GitResult> => ipcRenderer.invoke('git:checkout', tid, branch, create),
  /** With `files` (names as the Changes panel lists them), only those go in the commit. */
  gitCommit: (tid: string, message: string, files?: string[]): Promise<GitResult> => ipcRenderer.invoke('git:commit', tid, message, files),
  /** Put one file back: to the last commit ('uncommitted') or the start of the last turn ('turn'). A new file goes to the recycle bin. Refused while the agent runs. */
  gitDiscard: (tid: string, scope: DiffScope, file: string): Promise<GitResult> => ipcRenderer.invoke('git:discard', tid, scope, file),
  /** `git init` in the thread's folder. */
  gitInit: (tid: string): Promise<GitResult> => ipcRenderer.invoke('git:init', tid),
  gitPush: (tid: string): Promise<GitResult> => ipcRenderer.invoke('git:push', tid),
  gitPullRequest: (tid: string): Promise<GitResult> => ipcRenderer.invoke('git:pr', tid),
  gitShip: (tid: string, message: string, draft: boolean, files?: string[]): Promise<GitResult> => ipcRenderer.invoke('git:ship', tid, message, draft, files),
  gitMessage: (tid: string, files?: string[]): Promise<GitResult> => ipcRenderer.invoke('git:message', tid, files),

  editors: (): Promise<Array<{ id: string; name: string }>> => ipcRenderer.invoke('editor:list'),
  openInEditor: (id: string, tid: string): Promise<boolean> => ipcRenderer.invoke('editor:open', id, tid),
  /** For each file reference (`src/a.ts`, `a.ts:12`, an absolute path): whether it is a file inside the thread's folder. At most 300 a call. */
  filesKnown: (tid: string, refs: string[]): Promise<boolean[]> => ipcRenderer.invoke('file:known', tid, refs),
  /** Open a file reference from the thread's folder in the editor last picked under Open in (else the first one found), at its line. No editor: shown in its folder. */
  openFileRef: (tid: string, ref: string): Promise<{ ok: boolean; message: string; /** An editor took it: nothing worth a notice. */ quiet?: boolean }> => ipcRenderer.invoke('file:open', tid, ref),

  termOpen: (tid: string, cols: number, rows: number): Promise<{ key: string; backlog: string } | null> => ipcRenderer.invoke('term:open', tid, cols, rows),
  termWrite: (key: string, data: string): void => ipcRenderer.send('term:write', key, data),
  termResize: (key: string, cols: number, rows: number): void => ipcRenderer.send('term:resize', key, cols, rows),
  onTermData(cb: (key: string, data: string) => void): () => void {
    const fn = (_e: IpcRendererEvent, key: string, data: string): void => cb(key, data);
    ipcRenderer.on('term:data', fn);
    return () => ipcRenderer.removeListener('term:data', fn);
  },
  onTermExit(cb: (key: string, code: number) => void): () => void {
    const fn = (_e: IpcRendererEvent, key: string, code: number): void => cb(key, code);
    ipcRenderer.on('term:exit', fn);
    return () => ipcRenderer.removeListener('term:exit', fn);
  },

  saveSettings: (patch: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke('settings:save', patch),
  saveProvider: (p: ProviderConfig): Promise<ProviderView[]> => ipcRenderer.invoke('providers:save', p),
  removeProvider: (pid: string): Promise<ProviderView[]> => ipcRenderer.invoke('providers:remove', pid),
  /** Another account of a service, with a folder and sign-in of its own (electron/accounts.ts). `error`: why not, or what is left to do. */
  accounts: {
    add: (service: string, label: string): Promise<{ error: string | null; id: string | null; providers: ProviderView[] }> => ipcRenderer.invoke('accounts:add', service, label),
    rename: (pid: string, label: string): Promise<{ error: string | null; providers: ProviderView[] }> => ipcRenderer.invoke('accounts:rename', pid, label),
    remove: (pid: string): Promise<{ error: string | null; providers: ProviderView[] }> => ipcRenderer.invoke('accounts:remove', pid),
  },
  setProviderKey: (pid: string, key: string | null): Promise<ProviderView[]> => ipcRenderer.invoke('providers:setKey', pid, key),
  /** A newer model on an agent or server (electron/newmodels.ts): switch to it, close its note, or read every list now. */
  switchModel: (pid: string, id: string): Promise<Settings> => ipcRenderer.invoke('models:switch', pid, id),
  dismissModel: (pid: string, id: string): Promise<Settings> => ipcRenderer.invoke('models:dismiss', pid, id),
  checkModels: (): Promise<Settings> => ipcRenderer.invoke('models:check'),
  /** Env variables for every project: names only come back, never values. */
  envList: (): Promise<EnvVarView[]> => ipcRenderer.invoke('env:list'),
  /** 1Password references: on, off, or 'again' to read them once more. */
  envRefs: (v: boolean | 'again'): Promise<{ on: boolean; vars: EnvVarView[] }> => ipcRenderer.invoke('env:refs', v),
  envSave: (text: string): Promise<EnvSaveResult> => ipcRenderer.invoke('env:save', text),
  envRemove: (name: string): Promise<EnvVarView[]> => ipcRenderer.invoke('env:remove', name),
  modelWindow: (pid: string, model: string, load: boolean): Promise<ProviderView[]> => ipcRenderer.invoke('providers:window', pid, model, load),
  /** A copy of an Ollama model with a bigger window. Answers with the copy's name. */
  roomierModel: (pid: string, model: string, tokens: number): Promise<string> => ipcRenderer.invoke('providers:roomier', pid, model, tokens),
  probeProvider: (pid: string): Promise<{ result: ProbeResult; providers: ProviderView[] }> => ipcRenderer.invoke('providers:probe', pid),
  /** Look again for model servers on this computer; what it finds comes as `providers:changed`. */
  lookLocal: (): Promise<void> => ipcRenderer.invoke('providers:look'),
  testAgent: (pid: string): Promise<{ ok: boolean; message: string }> => ipcRenderer.invoke('providers:test', pid),
  /** Copilot's own sign-in, in a terminal window. Null when it opened, else what went wrong. */
  agentLogin: (pid: string): Promise<string | null> => ipcRenderer.invoke('providers:login', pid),
  agentRegistry: (): Promise<RegistryAgent[]> => ipcRenderer.invoke('providers:registry'),
  saveConnectors: (list: Connector[]): Promise<Connector[]> => ipcRenderer.invoke('connectors:save', list),
  externalConnectors: (projectId?: string): Promise<ExternalConnector[]> => ipcRenderer.invoke('connectors:external', projectId),
  pickClaude: (): Promise<string | null> => ipcRenderer.invoke('settings:pickClaude'),
  clearClaude: (): Promise<Settings> => ipcRenderer.invoke('settings:clearClaude'),
  takeConnector: (id: string, projectId?: string): Promise<{ list: Connector[] | null; error: string | null }> => ipcRenderer.invoke('connectors:take', id, projectId),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('open:external', url),
  setVoiceKey: (key: string | null): Promise<boolean> => ipcRenderer.invoke('voice:setKey', key),
  transcribe: (pcm: Uint8Array): Promise<{ ok: true; text: string } | { ok: false; message: string }> => ipcRenderer.invoke('voice:transcribe', pcm),
  voiceState: (): Promise<{ ready: boolean; key: boolean; local: boolean; engine: 'parakeet' | 'whisper'; runtime: boolean }> => ipcRenderer.invoke('voice:state'),
  /** Show the window with the microphone's setup (the island's microphone). */
  voiceSetup: (): Promise<void> => ipcRenderer.invoke('voice:setup'),
  onVoiceSetup(cb: () => void): () => void {
    const fn = (): void => cb();
    ipcRenderer.on('voice:setup', fn);
    return () => ipcRenderer.removeListener('voice:setup', fn);
  },
  micAccess: (): Promise<boolean> => ipcRenderer.invoke('voice:mic'),

  signInConnector: (cid: string): Promise<{ ok: boolean; message: string; signedIn: string[] }> => ipcRenderer.invoke('connectors:signIn', cid),
  cancelSignIn: (): Promise<void> => ipcRenderer.invoke('connectors:cancelSignIn'),
  signOutConnector: (cid: string): Promise<string[]> => ipcRenderer.invoke('connectors:signOut', cid),

  dock: {
    get: (): Promise<DockState> => ipcRenderer.invoke('dock:get'),
    rect: (r: { x: number; y: number; w: number; h: number }): void => ipcRenderer.send('dock:rect', r),
    /** Open a thread in the app, or just the app. */
    open: (tid?: string): Promise<void> => ipcRenderer.invoke('dock:open', tid),
    hide: (): Promise<void> => ipcRenderer.invoke('dock:hide'),
    /** Tucked: only a small arrow at the edge, which a click turns back. */
    tuck: (on: boolean): Promise<void> => ipcRenderer.invoke('dock:tuck', on),
    onState(cb: (s: DockState) => void): () => void {
      const fn = (_e: IpcRendererEvent, s: DockState): void => cb(s);
      ipcRenderer.on('dock:state', fn);
      return () => ipcRenderer.removeListener('dock:state', fn);
    },
    onHover(cb: (over: boolean) => void): () => void {
      const fn = (_e: IpcRendererEvent, over: boolean): void => cb(over);
      ipcRenderer.on('dock:hover', fn);
      return () => ipcRenderer.removeListener('dock:hover', fn);
    },
  },
  /** Live: what the AIs are doing, drawn as it happens (electron/live.ts). */
  live: {
    /** The threads this page shows now: only for these are calls sent while they are written, and pictures taken. */
    watch: (tids: string[]): void => ipcRenderer.send('live:watch', tids),
    get: (): Promise<LiveState> => ipcRenderer.invoke('live:get'),
    /** Open its own window. */
    show: (): Promise<void> => ipcRenderer.invoke('live:show'),
    pin: (on: boolean): Promise<void> => ipcRenderer.invoke('live:pin', on),
    /** Open a thread in the app. */
    thread: (tid: string): Promise<void> => ipcRenderer.invoke('live:thread', tid),
    onState: (cb: (s: LiveState) => void): (() => void) => {
      const fn = (_e: IpcRendererEvent, s: LiveState): void => cb(s);
      ipcRenderer.on('live:state', fn);
      return () => ipcRenderer.removeListener('live:state', fn);
    },
    onDraft: (cb: (d: LiveDraft) => void): (() => void) => {
      const fn = (_e: IpcRendererEvent, d: LiveDraft): void => cb(d);
      ipcRenderer.on('live:draft', fn);
      return () => ipcRenderer.removeListener('live:draft', fn);
    },
    onFrame: (cb: (f: LiveFrame) => void): (() => void) => {
      const fn = (_e: IpcRendererEvent, f: LiveFrame): void => cb(f);
      ipcRenderer.on('live:frame', fn);
      return () => ipcRenderer.removeListener('live:frame', fn);
    },
    /** What a command printed so far, and the files that changed while it ran. */
    onOut: (cb: (o: LiveOut) => void): (() => void) => {
      const fn = (_e: IpcRendererEvent, o: LiveOut): void => cb(o);
      ipcRenderer.on('live:out', fn);
      return () => ipcRenderer.removeListener('live:out', fn);
    },
    onFiles: (cb: (f: LiveFiles) => void): (() => void) => {
      const fn = (_e: IpcRendererEvent, f: LiveFiles): void => cb(f);
      ipcRenderer.on('live:files', fn);
      return () => ipcRenderer.removeListener('live:files', fn);
    },
  },
  center: {
    get: (): Promise<CenterState> => ipcRenderer.invoke('center:get'),
    status: (): Promise<CenterStatus> => ipcRenderer.invoke('center:status'),
    /** Threads by name, for the box: any thread, not only the ones at work. */
    find: (q: string): Promise<DockThread[]> => ipcRenderer.invoke('center:find', q),
    close: (): Promise<void> => ipcRenderer.invoke('center:close'),
    show: (): Promise<void> => ipcRenderer.invoke('center:show'),
    /** Open a thread (or just the app) and put the center away. */
    open: (tid?: string): Promise<void> => ipcRenderer.invoke('center:open', tid),
    onState: (cb: (s: CenterState) => void): (() => void) => {
      const fn = (_e: IpcRendererEvent, s: CenterState): void => cb(s);
      ipcRenderer.on('center:state', fn);
      return () => ipcRenderer.removeListener('center:state', fn);
    },
    /** The shortcut brought it up: clear the box and take the keyboard. */
    onShown: (cb: () => void): (() => void) => {
      const fn = (): void => cb();
      ipcRenderer.on('center:shown', fn);
      return () => ipcRenderer.removeListener('center:shown', fn);
    },
  },
  /** Can the island, floating Kip and the dock be drawn on this screen? Not under Wayland on Linux. */
  overlaysWork: (): Promise<boolean> => ipcRenderer.invoke('overlays:work'),
  island: {
    get: (): Promise<IslandState> => ipcRenderer.invoke('island:get'),
    rect: (r: { x: number; y: number; w: number; h: number }): void => ipcRenderer.send('island:rect', r),
    typing: (on: boolean): void => ipcRenderer.send('island:typing', on),
    open: (tid?: string): Promise<void> => ipcRenderer.invoke('island:open', tid),
    /** Off the screen until Ctrl+Alt+K, the tray or Settings brings it back. */
    hide: (): Promise<void> => ipcRenderer.invoke('island:hide'),
    /** Tucked: only a small arrow at the top edge, which a click turns back. */
    tuck: (on: boolean): Promise<void> => ipcRenderer.invoke('island:tuck', on),
    onState(cb: (s: IslandState) => void): () => void {
      const fn = (_e: IpcRendererEvent, s: IslandState): void => cb(s);
      ipcRenderer.on('island:state', fn);
      return () => ipcRenderer.removeListener('island:state', fn);
    },
    onHover(cb: (over: boolean) => void): () => void {
      const fn = (_e: IpcRendererEvent, over: boolean): void => cb(over);
      ipcRenderer.on('island:hover', fn);
      return () => ipcRenderer.removeListener('island:hover', fn);
    },
    onTyping(cb: (on: boolean) => void): () => void {
      const fn = (_e: IpcRendererEvent, on: boolean): void => cb(on);
      ipcRenderer.on('island:typing', fn);
      return () => ipcRenderer.removeListener('island:typing', fn);
    },
    onSummon(cb: () => void): () => void {
      const fn = (): void => cb();
      ipcRenderer.on('island:summon', fn);
      return () => ipcRenderer.removeListener('island:summon', fn);
    },
  },
  float: {
    get: (): Promise<FloatState> => ipcRenderer.invoke('float:get'),
    boxes: (r: Array<{ x: number; y: number; w: number; h: number }>): void => ipcRenderer.send('float:boxes', r),
    focus: (): void => ipcRenderer.send('float:focus'),
    grab: (): void => ipcRenderer.send('float:grab'),
    /** True when he was moved; false was a click. */
    drop: (): Promise<boolean> => ipcRenderer.invoke('float:drop'),
    menu: (): void => ipcRenderer.send('float:menu'),
    onState(cb: (s: FloatState) => void): () => void {
      const fn = (_e: IpcRendererEvent, s: FloatState): void => cb(s);
      ipcRenderer.on('float:state', fn);
      return () => ipcRenderer.removeListener('float:state', fn);
    },
    onSummon(cb: () => void): () => void {
      const fn = (): void => cb();
      ipcRenderer.on('float:summon', fn);
      return () => ipcRenderer.removeListener('float:summon', fn);
    },
  },
  revealExtension: (): Promise<string> => ipcRenderer.invoke('browser:reveal'),
  /** The execution journal: turns, newest first. */
  journalTurns: (o: { tid?: string; project?: string; before?: number; limit?: number } = {}): Promise<JournalTurn[]> => ipcRenderer.invoke('journal:turns', o),
  journalSummary: (since: number): Promise<JournalSummary> => ipcRenderer.invoke('journal:summary', since),
  /** Shared findings: every project's, or one's. */
  findings: (project?: string): Promise<Finding[]> => ipcRenderer.invoke('findings:list', project),
  removeFinding: (id: number): Promise<void> => ipcRenderer.invoke('findings:remove', id),
  clearFindings: (project: string): Promise<void> => ipcRenderer.invoke('findings:clear', project),
  /** Put this window's localStorage on disk now: Chromium takes its time, and a crash would lose it. */
  flushStorage: (): Promise<void> => ipcRenderer.invoke('window:flush'),
  /** Threads whose turn the app's last close cut off. */
  cutOff: (): Promise<CutOff[]> => ipcRenderer.invoke('journal:cutOff'),
  carryOn: (tid: string): Promise<void> => ipcRenderer.invoke('journal:carryOn', tid),
  dismissCutOff: (tid: string): Promise<void> => ipcRenderer.invoke('journal:dismiss', tid),
  onCutOff(cb: (list: CutOff[]) => void): () => void {
    const fn = (_e: IpcRendererEvent, list: CutOff[]): void => cb(list);
    ipcRenderer.on('journal:cutOff', fn);
    return () => ipcRenderer.removeListener('journal:cutOff', fn);
  },
  /** The code that pairs the Chrome extension with this app (pasted into the extension once). */
  browserPairCode: (): Promise<string> => ipcRenderer.invoke('browser:pairCode'),
  /** A new pairing code: the connected extension is dropped until it gets the new one. */
  browserNewPairCode: (): Promise<string> => ipcRenderer.invoke('browser:newPairCode'),
  onBrowser(cb: (s: BrowserState) => void): () => void {
    const fn = (_e: IpcRendererEvent, s: BrowserState): void => cb(s);
    ipcRenderer.on('browser:status', fn);
    return () => ipcRenderer.removeListener('browser:status', fn);
  },
  /** Ask Kip: into his current conversation, or a new one. Returns the thread id. */
  askKip: (text: string, fresh?: boolean): Promise<string> => ipcRenderer.invoke('kip:ask', text, fresh),
  kipThread: (fresh?: boolean): Promise<ThreadMeta> => ipcRenderer.invoke('kip:thread', fresh),
  /** Kip's desk: reports threads sent him, and his jobs. */
  kipWork: (): Promise<{ reports: KipReport[]; jobs: KipJob[] }> => ipcRenderer.invoke('kip:work'),
  kipClearReports: (): Promise<{ reports: KipReport[]; jobs: KipJob[] }> => ipcRenderer.invoke('kip:clearReports'),
  kipStopJob: (id: string): Promise<{ reports: KipReport[]; jobs: KipJob[] }> => ipcRenderer.invoke('kip:stopJob', id),
  onKipWork: (cb: (w: { reports: KipReport[]; jobs: KipJob[] }) => void): (() => void) => {
    const h = (_e: unknown, w: { reports: KipReport[]; jobs: KipJob[] }): void => cb(w);
    ipcRenderer.on('kip:work', h);
    return () => ipcRenderer.removeListener('kip:work', h);
  },
  /** Everything waiting on the person across threads, for Kip's page. Answered through decide, as in the thread. */
  asksAll: (): Promise<IslandAsk[]> => ipcRenderer.invoke('asks:all'),

  /** Kip Brain: notes as Markdown files in the Kip Agent folder. */
  addons: {
    list: (): Promise<Addon[]> => ipcRenderer.invoke('addons:list'),
    link: (text: string): Promise<Said<AddonOpened>> => ipcRenderer.invoke('addons:link', text),
    choice: (key: string, i: number): Promise<Said<AddonOpened>> => ipcRenderer.invoke('addons:choice', key, i),
    file: (kind: 'zip' | 'folder'): Promise<Said<AddonOpened> | null> => ipcRenderer.invoke('addons:file', kind),
    search: (words: string, where: import('../shared/addons').Shelf, by?: import('../shared/addons').AddonSort): Promise<Said<{ total: number; list: AddonFound[] }>> => ipcRenderer.invoke('addons:search', words, where, by),
    install: (key: string, ids: string[]): Promise<Said<{ addon: Addon; notes: string[] }>> => ipcRenderer.invoke('addons:install', key, ids),
    remove: (id: string): Promise<Said<void>> => ipcRenderer.invoke('addons:remove', id),
    shareable: (): Promise<{ skills: Array<{ name: string; about: string }>; agents: Array<{ id: string; name: string; about: string }>; connectors: Array<{ id: string; name: string; about: string }> }> => ipcRenderer.invoke('addons:shareable'),
    share: (s: AddonShare): Promise<Said<import('../shared/addons').AddonMade>> => ipcRenderer.invoke('addons:share', s),
    reveal: (name: string): Promise<void> => ipcRenderer.invoke('addons:reveal', name),
    publish: (s: AddonShare): Promise<Said<{ url: string; updated: boolean }>> => ipcRenderer.invoke('addons:publish', s),
  },
  /** The person's GitHub, linked once. A token never comes here. */
  github: {
    view: (): Promise<GitHubView> => ipcRenderer.invoke('github:view'),
    connect: (via: GitHubVia, arg?: string): Promise<Said<GitHubView>> => ipcRenderer.invoke('github:connect', via, arg),
    signIn: (): Promise<Said<GitHubCode>> => ipcRenderer.invoke('github:signIn'),
    onSignedIn: (cb: (r: { ok: boolean; error?: string }) => void): (() => void) => {
      const h = (_e: unknown, r: { ok: boolean; error?: string }): void => cb(r);
      ipcRenderer.on('github:signedIn', h);
      return () => void ipcRenderer.removeListener('github:signedIn', h);
    },
    cancel: (): Promise<void> => ipcRenderer.invoke('github:cancel'),
    unlink: (): Promise<GitHubView> => ipcRenderer.invoke('github:unlink'),
    agents: (on: boolean): Promise<Said<GitHubView>> => ipcRenderer.invoke('github:agents', on),
    repos: (): Promise<Said<GitHubRepo[]>> => ipcRenderer.invoke('github:repos'),
    open: (name: string): Promise<Said<Project>> => ipcRenderer.invoke('github:open', name),
  },
  learn: {
    view: (): Promise<LearnView> => ipcRenderer.invoke('learn:view'),
    /** The quickest way that worked in the person's apps, by task. */
    routes: (): Promise<Route[]> => ipcRenderer.invoke('learn:routes'),
    forgetRoute: (id: string): Promise<Route[]> => ipcRenderer.invoke('learn:forgetRoute', id),
    /** Look back over a thread now. Answers with what came of it. */
    now: (tid: string): Promise<string> => ipcRenderer.invoke('learn:now', tid),
    set: (lesson: string, to: 'always' | 'off' | null): Promise<LearnView> => ipcRenderer.invoke('learn:set', lesson, to),
    teach: (o: { title: string; when: string; body: string }): Promise<Said<LearnView>> => ipcRenderer.invoke('learn:teach', o),
    skill: (lesson: string): Promise<Said<string>> => ipcRenderer.invoke('learn:skill', lesson),
  },
  brain: {
    view: (): Promise<BrainView> => ipcRenderer.invoke('brain:view'),
    /** The ids of the notes that match, read whole. */
    search: (q: string): Promise<string[]> => ipcRenderer.invoke('brain:search', q),
    open: (id: string): Promise<Said<BrainOpen>> => ipcRenderer.invoke('brain:open', id),
    save: (id: string, body: string, at: number): Promise<Said<BrainOpen>> => ipcRenderer.invoke('brain:save', id, body, at),
    create: (title: string, where: { project?: string; folder?: string }, body?: string): Promise<Said<string>> => ipcRenderer.invoke('brain:create', title, where, body),
    rename: (id: string, title: string): Promise<Said<string>> => ipcRenderer.invoke('brain:rename', id, title),
    remove: (id: string): Promise<Said<void>> => ipcRenderer.invoke('brain:remove', id),
    version: (id: string, at: number): Promise<Said<string>> => ipcRenderer.invoke('brain:version', id, at),
    restore: (id: string, at: number): Promise<Said<BrainOpen>> => ipcRenderer.invoke('brain:restore', id, at),
    keepAll: (): Promise<Said<number>> => ipcRenderer.invoke('brain:keepAll'),
    undo: (tid: string, item: string): Promise<Said<void>> => ipcRenderer.invoke('brain:undo', tid, item),
    decide: (id: string, save: boolean, body?: string): Promise<Said<void>> => ipcRenderer.invoke('brain:decide', id, save, body),
    reveal: (id?: string): Promise<Said<void>> => ipcRenderer.invoke('brain:reveal', id),
    onChange(cb: () => void): () => void {
      const fn = (): void => cb();
      ipcRenderer.on('brain:changed', fn);
      return () => ipcRenderer.removeListener('brain:changed', fn);
    },
  },
  memory: {
    /** `dropped`: how many of the oldest facts went, because the list was full. */
    add: (text: string): Promise<MemoryFact & { dropped?: number }> => ipcRenderer.invoke('memory:add', text),
    update: (id: string, text: string): Promise<MemoryFact | null> => ipcRenderer.invoke('memory:update', id, text),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('memory:remove', id),
    /** Keep (maybe reworded) or drop what an agent proposed. */
    decide: (id: string, save: boolean, text?: string): Promise<MemoryFact | null> => ipcRenderer.invoke('memory:decide', id, save, text),
    addTask: (title: string): Promise<Task> => ipcRenderer.invoke('tasks:add', title),
    updateTask: (id: string, patch: Partial<Task>): Promise<Task | null> => ipcRenderer.invoke('tasks:update', id, patch),
    removeTask: (id: string): Promise<void> => ipcRenderer.invoke('tasks:remove', id),
    onChange(cb: (v: { facts: MemoryFact[]; tasks: Task[] }) => void): () => void {
      const fn = (_e: IpcRendererEvent, v: { facts: MemoryFact[]; tasks: Task[] }): void => cb(v);
      ipcRenderer.on('memory:changed', fn);
      return () => ipcRenderer.removeListener('memory:changed', fn);
    },
  },
  /** Turn on Kip's morning brief or his check-ins (an automation in his project). */
  setUpChief: (kind: 'brief' | 'checkin'): Promise<Automation> => ipcRenderer.invoke('chief:setup', kind),
  usageReport: (days: number): Promise<UsageReport> => ipcRenderer.invoke('usage:report', days),
  scanState: (): Promise<ScanState> => ipcRenderer.invoke('scan:state'),
  scanEstimate: (targets: ScanTarget[]): Promise<ScanEstimate> => ipcRenderer.invoke('scan:estimate', targets),
  scanStart: (o: { targets: ScanTarget[]; size: ScanSize; apply: boolean }): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('scan:start', o),
  scanStop: (): Promise<ScanState> => ipcRenderer.invoke('scan:stop'),
  /** By `provider::model`: put back what its result changed, use it, or go back to the app-wide preset. */
  scanUndo: (key: string): Promise<ScanState> => ipcRenderer.invoke('scan:undo', key),
  scanApply: (key: string): Promise<ScanState> => ipcRenderer.invoke('scan:apply', key),
  scanClear: (key: string): Promise<ScanState> => ipcRenderer.invoke('scan:clear', key),
  /** The cheapest model that works: several models on the same tasks. */
  autoSuggest: (): Promise<AutoSuggest> => ipcRenderer.invoke('scan:suggest'),
  findEstimate: (keys: string[]): Promise<FindEstimate> => ipcRenderer.invoke('scan:findEstimate', keys),
  findStart: (keys: string[]): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('scan:findStart', keys),
  findApply: (): Promise<ScanState> => ipcRenderer.invoke('scan:findApply'),
  findUndo: (): Promise<ScanState> => ipcRenderer.invoke('scan:findUndo'),
  onScan: (fn: (s: ScanState) => void): (() => void) => {
    const h = (_e: unknown, s: ScanState): void => fn(s);
    ipcRenderer.on('scan:changed', h);
    return () => ipcRenderer.removeListener('scan:changed', h);
  },
  usagePlan: (): Promise<PlanReport> => ipcRenderer.invoke('usage:plan'),
  updates: (): Promise<UpdateState> => ipcRenderer.invoke('updates:state'),
  checkUpdates: (): Promise<UpdateState> => ipcRenderer.invoke('updates:check'),
  downloadUpdate: (): Promise<UpdateState> => ipcRenderer.invoke('updates:download'),
  installUpdate: (): Promise<void> => ipcRenderer.invoke('updates:install'),
  onUpdates: (cb: (s: UpdateState) => void): (() => void) => {
    const h = (_e: unknown, s: UpdateState): void => cb(s);
    ipcRenderer.on('updates:state', h);
    return () => ipcRenderer.removeListener('updates:state', h);
  },
  /** Repings: a driver model briefs and judges worker models, a round at a time. Started from the window only. */
  repings: {
    list: (): Promise<RepingView[]> => ipcRenderer.invoke('repings:list'),
    start: (r: RepingStart): Promise<{ id?: string; error?: string }> => ipcRenderer.invoke('repings:start', r),
    pause: (id: string): Promise<void> => ipcRenderer.invoke('repings:pause', id),
    resume: (id: string): Promise<string | null> => ipcRenderer.invoke('repings:resume', id),
    remove: (id: string): Promise<RepingView[]> => ipcRenderer.invoke('repings:remove', id),
    on: (fn: (list: RepingView[]) => void): (() => void) => {
      const h = (_e: unknown, list: RepingView[]): void => fn(list);
      ipcRenderer.on('repings:changed', h);
      return () => ipcRenderer.removeListener('repings:changed', h);
    },
  },
  /** Boilerplate: the person's plates. Saved, imported and used from the window only. */
  plates: {
    list: (): Promise<PlateBrief[]> => ipcRenderer.invoke('plates:list'),
    get: (id: string): Promise<Plate | null> => ipcRenderer.invoke('plates:get', id),
    save: (p: Partial<Plate>): Promise<{ list: PlateBrief[]; id: string; error?: string }> => ipcRenderer.invoke('plates:save', p),
    remove: (id: string): Promise<PlateBrief[]> => ipcRenderer.invoke('plates:remove', id),
    /** Text from the person's own files, picked in a file dialog. */
    pick: (what: 'files' | 'folder'): Promise<{ files: PlateFile[]; notes: string[] } | null> => ipcRenderer.invoke('plates:pick', what),
    text: (id: string): Promise<string | null> => ipcRenderer.invoke('plates:text', id),
    read: (text: string): Promise<ParsedPlate> => ipcRenderer.invoke('plates:read', text),
    exportFile: (id: string): Promise<string | null> => ipcRenderer.invoke('plates:export', id),
    openFile: (): Promise<ParsedPlate | null> => ipcRenderer.invoke('plates:open'),
    preview: (id: string, where: PlateWhere, values: Record<string, string>): Promise<PlateFilePreview[]> => ipcRenderer.invoke('plates:preview', id, where, values),
    use: (id: string, where: PlateWhere, values: Record<string, string>, replace: string[], writeFiles: boolean): Promise<PlateUsed> => ipcRenderer.invoke('plates:use', id, where, values, replace, writeFiles),
  },
  /** Offline dictation's speech model (Parakeet): fetched, tried and removed from the Plugins page's buttons. */
  speech: {
    state: (): Promise<SpeechModelState> => ipcRenderer.invoke('speech:state'),
    get: (): Promise<SpeechModelState> => ipcRenderer.invoke('speech:get'),
    cancel: (): Promise<SpeechModelState> => ipcRenderer.invoke('speech:cancel'),
    remove: (): Promise<SpeechModelState> => ipcRenderer.invoke('speech:remove'),
    try: (): Promise<SpeechTry> => ipcRenderer.invoke('speech:try'),
    on: (cb: (s: SpeechModelState) => void): (() => void) => {
      const h = (_e: unknown, s: SpeechModelState): void => cb(s);
      ipcRenderer.on('speech:state', h);
      return () => ipcRenderer.removeListener('speech:state', h);
    },
  },
  /** An agent's program the app can fetch itself (OpenCode). Looking and fetching start here, from a button. */
  agentProgram: {
    state: (pid: string): Promise<AgentProgramState> => ipcRenderer.invoke('agentprogram:state', pid),
    check: (pid: string): Promise<AgentProgramState> => ipcRenderer.invoke('agentprogram:check', pid),
    get: (pid: string): Promise<AgentProgramState> => ipcRenderer.invoke('agentprogram:get', pid),
    cancel: (pid: string): Promise<AgentProgramState> => ipcRenderer.invoke('agentprogram:cancel', pid),
    remove: (pid: string): Promise<AgentProgramState> => ipcRenderer.invoke('agentprogram:remove', pid),
    on: (cb: (pid: string, s: AgentProgramState) => void): (() => void) => {
      const h = (_e: unknown, pid: string, s: AgentProgramState): void => cb(pid, s);
      ipcRenderer.on('agentprogram:state', h);
      return () => ipcRenderer.removeListener('agentprogram:state', h);
    },
  },
  /** Whether Claude Code is found and signed in (no email, no key). */
  claudeAccount: (): Promise<ClaudeAccount> => ipcRenderer.invoke('claude:account'),
  /** The first-run scan: what this computer already has that can answer. Looks only. */
  aiScan: (): Promise<AiFound[]> => ipcRenderer.invoke('ai:scan'),
  aiAdd: (ids: string[]): Promise<ProviderView[]> => ipcRenderer.invoke('ai:add', ids),
  /** What a turn (`rid`: the id of its result line) or a whole thread used and saved, from the usage records. No model is called. Null when nothing was recorded for it. */
  usageReceipt: (tid: string, rid?: string): Promise<Receipt | null> => ipcRenderer.invoke('usage:receipt', tid, rid),
  /** Start Claude Code's own sign-in in a terminal: its output arrives on `onTermData` under the returned key, typing goes through `termWrite`, and `onTermExit` says when it ended. 'console' signs in with an Anthropic Console account. */
  claudeSignIn: (cols: number, rows: number, how?: 'console'): Promise<{ key: string | null; message: string }> => ipcRenderer.invoke('claude:signIn', cols, rows, how),
  /** Type the clipboard into that sign-in (the code the browser shows). Main reads the clipboard; this window never does. */
  claudeSignInPaste: (key: string): void => ipcRenderer.send('claude:signInPaste', key),
  /** Stop that sign-in if it still runs, and read the account again. `finished`: its program ended by itself with no error. */
  claudeSignInEnd: (key: string, finished?: boolean): Promise<ClaudeAccount> => ipcRenderer.invoke('claude:signInEnd', key, finished),
  /** A dry run of rules: against recent tool calls, or against one made-up call. */
  ruleIdeas: (): Promise<RuleIdea[]> => ipcRenderer.invoke('rules:ideas'),
  testRules: (rules: ApprovalRule[], call?: { tool: string; text: string }): Promise<{ report?: RuleTest; hit?: ApprovalRule | null }> => ipcRenderer.invoke('rules:test', rules, call),
  crew: {
    stop: (tid: string): Promise<void> => ipcRenderer.invoke('crew:stop', tid),
    resume: (tid: string): Promise<void> => ipcRenderer.invoke('crew:resume', tid),
    /** Move a teammate's task to a new thread on another agent (a provider id). */
    reassign: (tid: string, agent: string): Promise<{ meta: ThreadMeta | null; error: string | null }> => ipcRenderer.invoke('crew:reassign', tid, agent),
  },
  /** Take the browser from a thread: its Chrome calls wait until you hand it back. */
  takeWheel: (tid: string): Promise<void> => ipcRenderer.invoke('browser:takeWheel', tid),
  cli: {
    state: (): Promise<CliState> => ipcRenderer.invoke('cli:state'),
    addToPath: (): Promise<CliState> => ipcRenderer.invoke('cli:addPath'),
  },
  /** Save as CSV. Resolves to the file, or null when cancelled. */
  exportUsage: (days: number): Promise<string | null> => ipcRenderer.invoke('usage:export', days),
  activity: (o: { tid?: string; q?: string; limit?: number }): Promise<ActivityEntry[]> => ipcRenderer.invoke('activity:list', o),
  onActivity(cb: (e: ActivityEntry) => void): () => void {
    const fn = (_e: IpcRendererEvent, e: ActivityEntry): void => cb(e);
    ipcRenderer.on('activity:new', fn);
    return () => ipcRenderer.removeListener('activity:new', fn);
  },
  pastSessions: (): Promise<PastSession[]> => ipcRenderer.invoke('sessions:list'),
  importSession: (id: string, pid?: string): Promise<{ meta: ThreadMeta | null; project: Project | null; error: string | null }> => ipcRenderer.invoke('sessions:import', id, pid),
  free: {
    state: (): Promise<FreeState> => ipcRenderer.invoke('free:state'),
    /** `lookOnly`: read the list again without turning the service on. */
    check: (id: string, lookOnly = false): Promise<{ ok: boolean; message: string; state: FreeState }> => ipcRenderer.invoke('free:check', id, lookOnly),
    save: (id: string, s: FreeSourceSetting): Promise<FreeState> => ipcRenderer.invoke('free:save', id, s),
    order: (ids: string[]): Promise<FreeState> => ipcRenderer.invoke('free:order', ids),
    retry: (): Promise<FreeState> => ipcRenderer.invoke('free:retry'),
    refresh: (): Promise<FreeState> => ipcRenderer.invoke('free:refresh'),
    addCustom: (input: { name: string; baseUrl: string; docs?: string }): Promise<{ ok: boolean; message: string; id?: string; state: FreeState }> => ipcRenderer.invoke('free:addCustom', input),
    removeCustom: (id: string): Promise<FreeState> => ipcRenderer.invoke('free:removeCustom', id),
    customOpen: (id: string, open: boolean): Promise<FreeState> => ipcRenderer.invoke('free:customOpen', id, open),
    find: (): Promise<FreeState> => ipcRenderer.invoke('free:find'),
    dismissProposal: (id: string): Promise<FreeState> => ipcRenderer.invoke('free:dismissProposal', id),
    setKey: (id: string, key: string | null): Promise<{ ok: boolean; message: string; state: FreeState }> => ipcRenderer.invoke('free:setKey', id, key),
    onChange(cb: (s: FreeState) => void): () => void {
      const fn = (_e: IpcRendererEvent, s: FreeState): void => cb(s);
      ipcRenderer.on('free:changed', fn);
      return () => ipcRenderer.removeListener('free:changed', fn);
    },
  },
  /** The person's other computers running Kip Agent, linked over Tailscale. Made and ended from the window only. */
  link: {
    state: (): Promise<LinkState> => ipcRenderer.invoke('link:state'),
    code: (): Promise<{ address: string; code: string; until: number } | string> => ipcRenderer.invoke('link:code'),
    pair: (address: string, code: string, mutual: boolean, brain = false): Promise<string | null> => ipcRenderer.invoke('link:pair', address, code, mutual, brain),
    /** Share Kip's Brain with a linked computer from this side, or stop. */
    brain: (id: string, on: boolean): Promise<void> => ipcRenderer.invoke('link:brain', id, on),
    syncBrain: (id: string): Promise<void> => ipcRenderer.invoke('link:syncBrain', id),
    remove: (id: string): Promise<void> => ipcRenderer.invoke('link:remove', id),
    ping: (id: string): Promise<string> => ipcRenderer.invoke('link:ping', id),
    /** The linked computers as last seen, looked at again when that is a few seconds old. */
    far: (): Promise<FarView> => ipcRenderer.invoke('link:far'),
    read: (id: string, tid: string): Promise<string> => ipcRenderer.invoke('link:read', id, tid),
    start: (id: string, project: string, prompt: string): Promise<void> => ipcRenderer.invoke('link:start', id, project, prompt),
    send: (id: string, tid: string, text: string): Promise<void> => ipcRenderer.invoke('link:send', id, tid, text),
    stop: (id: string, tid: string): Promise<void> => ipcRenderer.invoke('link:stop', id, tid),
    onLooked: (cb: (v: FarView) => void): (() => void) => {
      const fn = (_e: unknown, v: FarView): void => cb(v);
      ipcRenderer.on('link:looked', fn);
      return () => ipcRenderer.removeListener('link:looked', fn);
    },
    /** A thread started from here ended or waits, on another computer, while this window is in front. */
    onNews: (cb: (n: { title: string; body: string; what: string }) => void): (() => void) => {
      const fn = (_e: unknown, n: { title: string; body: string; what: string }): void => cb(n);
      ipcRenderer.on('link:news', fn);
      return () => ipcRenderer.removeListener('link:news', fn);
    },
    /** Its notification was clicked. */
    onOpen: (cb: () => void): (() => void) => {
      const fn = (): void => cb();
      ipcRenderer.on('link:open', fn);
      return () => ipcRenderer.removeListener('link:open', fn);
    },
    onChange: (cb: (s: LinkState) => void): (() => void) => {
      const fn = (_e: unknown, s: LinkState): void => cb(s);
      ipcRenderer.on('link:changed', fn);
      return () => ipcRenderer.removeListener('link:changed', fn);
    },
  },
  /** Offline dictation: pick the whisper-cli program or the speech model in a file dialog. Returns the new settings, a refusal, or nothing. */
  dictationPick: (what: 'program' | 'model' | 'clear-program'): Promise<Settings | string | null> => ipcRenderer.invoke('dictation:pick', what),
  onVoiceReady: (cb: (ready: boolean) => void): (() => void) => {
    const fn = (_e: unknown, ready: boolean): void => cb(ready);
    ipcRenderer.on('voice:ready', fn);
    return () => ipcRenderer.removeListener('voice:ready', fn);
  },
  /** A temporary public link to a thread's local site. Started by the person only. */
  share: {
    start: (tid: string, url: string): Promise<ShareState | string> => ipcRenderer.invoke('share:start', tid, url),
    stop: (tid: string): Promise<void> => ipcRenderer.invoke('share:stop', tid),
    state: (tid: string): Promise<ShareState | null> => ipcRenderer.invoke('share:state', tid),
    onChange: (cb: (tid: string, s: ShareState | null) => void): (() => void) => {
      const fn = (_e: unknown, tid: string, s: ShareState | null): void => cb(tid, s);
      ipcRenderer.on('share:changed', fn);
      return () => ipcRenderer.removeListener('share:changed', fn);
    },
  },
  /** The image models the person's ComfyUI server has. */
  imageModels: (): Promise<string[]> => ipcRenderer.invoke('images:models'),
  /** What each plugin still needs on this computer. Looks only. */
  pluginStatus: (): Promise<PluginStatus[]> => ipcRenderer.invoke('plugins:status'),
  packs: {
    state: (): Promise<PackState[]> => ipcRenderer.invoke('packs:state'),
    get: (id: PackId): Promise<PackState[]> => ipcRenderer.invoke('packs:get', id),
    open: (id: PackId): Promise<string | null> => ipcRenderer.invoke('packs:open', id),
    on: (cb: (s: PackState[]) => void): (() => void) => {
      const h = (_e: unknown, s: PackState[]): void => cb(s);
      ipcRenderer.on('packs:state', h);
      return () => ipcRenderer.removeListener('packs:state', h);
    },
  },
  kryptPay: {
    state: (): Promise<KryptPayState> => ipcRenderer.invoke('kryptpay:state'),
    /** Save the shop's secret key (null takes it away). The answer never holds the key. */
    setKey: (key: string | null): Promise<KryptPayState> => ipcRenderer.invoke('kryptpay:setKey', key),
  },
  /** Answer an agent's request for a secret: the value to save, or null for no. Resolves to why it was not saved. */
  secretAnswer: (itemId: string, value: string | null): Promise<{ error: string | null }> => ipcRenderer.invoke('secret:answer', itemId, value),
  issues: {
    /** Whether a pull request from this thread closes its issue on merge: true, false, or null when the person has not said and the thread is not on Auto. */
    closing: (tid: string): Promise<boolean | null> => ipcRenderer.invoke('issue:closing', tid),
    setClose: (tid: string, close: boolean | null): Promise<boolean | null> => ipcRenderer.invoke('issue:setClose', tid, close),
    /** Read an issue (an address, owner/name#12, or #12 for the project's own repository) to look at before starting. */
    preview: (pid: string, input: string): Promise<{ preview: IssuePreview | null; error: string | null }> => ipcRenderer.invoke('issue:preview', pid, input),
    /** A new thread in the project with the issue on it. Nothing is sent to the agent. */
    start: (pid: string, input: string): Promise<{ meta: ThreadMeta | null; error: string | null }> => ipcRenderer.invoke('issue:start', pid, input),
    /** Open the thread's issue in the browser. */
    open: (tid: string): Promise<void> => ipcRenderer.invoke('issue:open', tid),
    linear: (): Promise<{ hasKey: boolean }> => ipcRenderer.invoke('linear:state'),
    /** Save the Linear key (null takes it away). The answer never holds the key. */
    setLinearKey: (v: string | null): Promise<{ hasKey: boolean }> => ipcRenderer.invoke('linear:setKey', v),
  },
  gitlab: {
    state: (): Promise<GitlabState> => ipcRenderer.invoke('gitlab:state'),
    /** Save a token (null takes it away) or the person's own GitLab. The answer never holds a token. */
    set: (v: { token?: string | null; host?: string | null; ownToken?: string | null }): Promise<GitlabState> => ipcRenderer.invoke('gitlab:set', v),
  },
  kryptBio: {
    state: (): Promise<KryptBioState> => ipcRenderer.invoke('kryptbio:state'),
    /** Save the Krypt Bio key (null takes it away). The answer never holds the key. */
    setKey: (key: string | null): Promise<KryptBioState> => ipcRenderer.invoke('kryptbio:setKey', key),
    /** Send a report now. */
    send: (): Promise<KryptBioState> => ipcRenderer.invoke('kryptbio:send'),
  },
  /** Instruction check: the files this thread's agent loads by itself, with rough sizes. */
  instrCheck: (tid: string): Promise<InstrReport | null> => ipcRenderer.invoke('instr:check', tid),
  /** Cache fit: what this thread's pauses pick, or null while there are too few. */
  cacheFitOf: (tid: string): Promise<{ ttl: '5m' | '1h'; pauses: number; inBand: number } | null> => ipcRenderer.invoke('cachefit:of', tid),
  /** Fresh thread offer: a new thread like this one and a note for its first message. Nothing is sent. */
  freshThread: (tid: string): Promise<{ meta: ThreadMeta; note: string; byModel: boolean; from: string } | null> => ipcRenderer.invoke('thread:fresh', tid),
  trim: {
    /** How much has been shortened since the app started, and what is stored. */
    state: (): Promise<TrimState> => ipcRenderer.invoke('trim:state'),
    /** Delete the originals it stored. Only while it is stopped. */
    clear: (): Promise<{ ok: boolean; note: string }> => ipcRenderer.invoke('trim:clear'),
  },
  /** A Krypt app plugin (krypthub.ts) by its server name: found, open, and its settings. Looks only. */
  /** Databases (Plugins): added, changed, removed and tried here only. A connection string goes in and never comes back. */
  /** Local voices: pick Piper and a voice (a file dialog), and turn text into a WAV file's bytes. */
  piper: {
    pick: (what: 'program' | 'model'): Promise<Settings | string | null> => ipcRenderer.invoke('piper:pick', what),
    say: (text: string): Promise<Uint8Array> => ipcRenderer.invoke('piper:say', text),
  },
  codesearch: {
    state: (): Promise<CodeIndexState[]> => ipcRenderer.invoke('codesearch:state'),
    build: (pid: string): Promise<void> => ipcRenderer.invoke('codesearch:build', pid),
    drop: (key: string): Promise<void> => ipcRenderer.invoke('codesearch:drop', key),
  },
  db: {
    save: (c: Partial<DbConnection> & { secret?: string }): Promise<{ list: DbConnection[]; error?: string }> => ipcRenderer.invoke('db:save', c),
    remove: (id: string): Promise<DbConnection[]> => ipcRenderer.invoke('db:remove', id),
    test: (id: string): Promise<{ ok: boolean; note: string }> => ipcRenderer.invoke('db:test', id),
  },
  hub: {
    state: (server: string): Promise<MarketoState | null> => ipcRenderer.invoke('hub:state', server),
  },
  marketo: {
    /** Whether Krypt Marketo is on this computer and open. Looks only. */
    state: (): Promise<MarketoState> => ipcRenderer.invoke('marketo:state'),
  },
  iphoneHealth: (): Promise<{ ok: boolean; note: string }> => ipcRenderer.invoke('iphone:health'),
  android: {
    state: (): Promise<AndroidState> => ipcRenderer.invoke('android:state'),
    /** Start a device. Returns why not, or null once Android is up. */
    start: (avd?: string): Promise<string | null> => ipcRenderer.invoke('android:start', avd),
    stop: (): Promise<void> => ipcRenderer.invoke('android:stop'),
    onChange: (cb: (s: AndroidState) => void): (() => void) => {
      const fn = (_e: unknown, s: AndroidState): void => cb(s);
      ipcRenderer.on('android:changed', fn);
      return () => ipcRenderer.removeListener('android:changed', fn);
    },
  },
  desktop: {
    state: (): Promise<DesktopState> => ipcRenderer.invoke('desktop:state'),
    arm: (tid: string, windowId?: number): Promise<string | null> => ipcRenderer.invoke('desktop:arm', tid, windowId),
    /** Open windows, to hand one over instead of the whole screen. */
    windows: (): Promise<Array<{ id: number; title: string }>> => ipcRenderer.invoke('desktop:windows'),
    release: (): Promise<void> => ipcRenderer.invoke('desktop:release'),
    /** Write down which buttons the person presses, until `watched`. Answers with why not, or null. */
    watch: (): Promise<string | null> => ipcRenderer.invoke('desktop:watch'),
    watched: (): Promise<string> => ipcRenderer.invoke('desktop:watched'),
    /** A job on this computer, in a thread of its own that has the desktop. */
    task: (text: string): Promise<string> => ipcRenderer.invoke('desktop:task', text),
    onChange(cb: (s: DesktopState) => void): () => void {
      const fn = (_e: IpcRendererEvent, s: DesktopState): void => cb(s);
      ipcRenderer.on('desktop:changed', fn);
      return () => ipcRenderer.removeListener('desktop:changed', fn);
    },
  },
  profiles: {
    save: (p: { id?: string; name: string }): Promise<{ error?: string; profiles: BrowserProfile[] }> => ipcRenderer.invoke('profiles:save', p),
    remove: (id: string): Promise<BrowserProfile[]> => ipcRenderer.invoke('profiles:remove', id),
    sites: (id: string): Promise<Array<{ site: string; cookies: number }>> => ipcRenderer.invoke('profiles:sites', id),
    clear: (id: string, site?: string): Promise<void> => ipcRenderer.invoke('profiles:clear', id, site),
    pickCookies: (): Promise<{ token?: string; sites: Array<{ site: string; cookies: number; expired: number }>; skipped: number; error?: string } | null> => ipcRenderer.invoke('profiles:pickCookies'),
    importCookies: (id: string, token: string, sites: string[]): Promise<{ added: number; failed: number; error?: string }> => ipcRenderer.invoke('profiles:import', id, token, sites),
    dropFile: (): Promise<void> => ipcRenderer.invoke('profiles:dropFile'),
    setThread: (tid: string, id: string | null): Promise<void> => ipcRenderer.invoke('thread:profile', tid, id),
  },
  phone: {
    state: (): Promise<PhoneState> => ipcRenderer.invoke('phone:state'),
    newLink: (): Promise<void> => ipcRenderer.invoke('phone:newLink'),
    setBot: (token: string | null): Promise<void> => ipcRenderer.invoke('phone:setBot', token),
    unlink: (): Promise<void> => ipcRenderer.invoke('phone:unlink'),
    /** Give the person's own bot Kip's name (and on Discord his picture). Null, or why not. */
    beKip: (where: 'telegram' | 'discord'): Promise<string | null> => ipcRenderer.invoke('phone:beKip', where),
    setDiscord: (token: string | null): Promise<void> => ipcRenderer.invoke('phone:setDiscord', token),
    unlinkDiscord: (): Promise<void> => ipcRenderer.invoke('phone:unlinkDiscord'),
    /** Who the Discord bot answers: usernames, as typed. Returns the ones kept. */
    setDiscordNames: (names: string[] | string): Promise<string[]> => ipcRenderer.invoke('phone:setDiscordNames', names),
    onChange(cb: (s: PhoneState) => void): () => void {
      const fn = (_e: IpcRendererEvent, s: PhoneState): void => cb(s);
      ipcRenderer.on('phone:changed', fn);
      return () => ipcRenderer.removeListener('phone:changed', fn);
    },
  },
  /** Secrets for workflow steps: names only come back. */
  flowSecrets: {
    list: (): Promise<string[]> => ipcRenderer.invoke('flow:secrets'),
    set: (name: string, value: string): Promise<string[]> => ipcRenderer.invoke('flow:setSecret', name, value),
    remove: (name: string): Promise<string[]> => ipcRenderer.invoke('flow:removeSecret', name),
  },
  events: {
    keys: (): Promise<{ github: boolean; sentry: boolean }> => ipcRenderer.invoke('events:keys'),
    setKey: (kind: 'github' | 'sentry', v: string | null): Promise<{ github: boolean; sentry: boolean }> => ipcRenderer.invoke('events:setKey', kind, v),
    /** Look now. Resolves to an error message, or null. */
    check: (aid: string): Promise<string | null> => ipcRenderer.invoke('events:check', aid),
  },
  /** Web pages in the thread's folder, newest first; with a file name, that one if the preview can show it. */
  previewPages: (tid: string, ref?: string): Promise<Array<{ url: string; name: string; at: number }>> => ipcRenderer.invoke('preview:pages', tid, ref),
  setPreview: (tid: string, url: string): Promise<void> => ipcRenderer.invoke('thread:preview', tid, url),
  /** The page file in the thread's preview, in the person's browser. Resolves to what to say when it did not open there, or null. */
  openPreviewPage: (tid: string): Promise<string | null> => ipcRenderer.invoke('preview:open', tid),

  saveAutomation: (a: Automation): Promise<void> => ipcRenderer.invoke('automations:save', a),
  removeAutomation: (aid: string): Promise<void> => ipcRenderer.invoke('automations:remove', aid),
  runAutomation: (aid: string): Promise<string | null> => ipcRenderer.invoke('automations:run', aid),
  /** Stop the run it has going, also at a wait or a check. */
  stopAutomation: (aid: string): Promise<void> => ipcRenderer.invoke('automations:stop', aid),
  testAutomation: (aid: string): Promise<string | null> => ipcRenderer.invoke('automations:test', aid),
  /** Streamer mode: what this window hides (src/lib/mask.ts). */
  sharing: {
    get: (): Promise<Sharing> => ipcRenderer.invoke('sharing:get'),
    onChange(cb: (s: Sharing) => void): () => void {
      const fn = (_e: IpcRendererEvent, s: Sharing): void => cb(s);
      ipcRenderer.on('sharing:changed', fn);
      return () => ipcRenderer.removeListener('sharing:changed', fn);
    },
  },
  look: {
    /** The person's look, for Kip's island, which has no settings of its own. */
    get: (): Promise<Look | undefined> => ipcRenderer.invoke('look:get'),
    onChange(cb: (l: Look | undefined) => void): () => void {
      const fn = (_e: IpcRendererEvent, l: Look | undefined): void => cb(l);
      ipcRenderer.on('look:changed', fn);
      return () => ipcRenderer.removeListener('look:changed', fn);
    },
  },
  /** Profiles (shared/profile.ts). Main does each operation and answers with the settings as they are now. */
  myProfiles: {
    do: (op: ProfileOp): Promise<{ settings: Settings; error?: string }> => ipcRenderer.invoke('myprofiles:do', op),
    /** Save one as a file, its pictures inside. Opens the system's save dialog; `error` only when something went wrong. */
    export: (id: string): Promise<{ ok: boolean; note?: string; error?: string }> => ipcRenderer.invoke('myprofiles:export', id),
    /** Pick a profile file. It is added and put in use; its CSS arrives switched off (`css`: it has some). */
    import: (): Promise<{ settings?: Settings; css?: boolean; note?: string; error?: string }> => ipcRenderer.invoke('myprofiles:import'),
  },
  /** The address of a widget the person or Kip wrote (electron/widgets.ts). */
  serveWidget: (code: string, hosts: string[]): Promise<string> => ipcRenderer.invoke('widgets:serve', code, hosts),
  /** What Kip changed about how the app looks, and the way back. */
  kipLook: {
    onSaid(cb: (text: string, id: number) => void): () => void {
      const fn = (_e: IpcRendererEvent, text: string, id: number): void => cb(text, id);
      ipcRenderer.on('kiplook:said', fn);
      return () => ipcRenderer.removeListener('kiplook:said', fn);
    },
    undo: (id: number): Promise<{ ok: boolean; message: string }> => ipcRenderer.invoke('kiplook:undo', id),
  },
  /** Pictures and videos for backdrops and picture widgets: copied into the app's data, named by their contents. */
  backdrops: {
    /** Opens the system's file dialog. `file` is what settings keep; nothing when the person cancelled. */
    pick: (kind: 'image' | 'video' | 'any'): Promise<{ file?: string; video?: boolean; error?: string }> => ipcRenderer.invoke('backdrops:pick', kind),
    /** A picture dropped or pasted into the window. */
    add: (name: string, bytes: ArrayBuffer): Promise<{ file?: string; video?: boolean; error?: string }> => ipcRenderer.invoke('backdrops:add', name, bytes),
  },
  /** Settings changed outside the Settings window (the island hidden from its own button or the tray). */
  /** The list changed outside the Connectors page: a community plugin came or went. */
  onConnectors(cb: (c: Connector[]) => void): () => void {
    const fn = (_e: unknown, c: Connector[]): void => cb(c);
    ipcRenderer.on('connectors:changed', fn);
    return () => ipcRenderer.removeListener('connectors:changed', fn);
  },
  onSettings(cb: (s: Settings) => void): () => void {
    const fn = (_e: IpcRendererEvent, s: Settings): void => cb(s);
    ipcRenderer.on('settings:changed', fn);
    return () => ipcRenderer.removeListener('settings:changed', fn);
  },
  onAutomations(cb: (v: { list: Automation[]; hookBase: string | null }) => void): () => void {
    const fn = (_e: IpcRendererEvent, v: { list: Automation[]; hookBase: string | null }): void => cb(v);
    ipcRenderer.on('automations:changed', fn);
    return () => ipcRenderer.removeListener('automations:changed', fn);
  },

  onThreadEvent(cb: (ev: ThreadEvent) => void): () => void {
    const fn = (_e: IpcRendererEvent, ev: ThreadEvent): void => cb(ev);
    ipcRenderer.on('thread:event', fn);
    return () => ipcRenderer.removeListener('thread:event', fn);
  },
  /** Threads with an approval, a question or a plan waiting on the person: now, then whenever the set changes. */
  needsYou: (): Promise<string[]> => ipcRenderer.invoke('thread:needs'),
  onNeedsYou(cb: (tids: string[]) => void): () => void {
    const fn = (_e: IpcRendererEvent, tids: string[]): void => cb(tids);
    ipcRenderer.on('thread:needs', fn);
    return () => ipcRenderer.removeListener('thread:needs', fn);
  },
  /** The agents and services whose own usage limits can be read for the sidebar, and turning one on or off. */
  limitSources: (): Promise<LimitSourceView[]> => ipcRenderer.invoke('limits:sources'),
  setLimitSource: (id: string, on: boolean): Promise<LimitSourceView[]> => ipcRenderer.invoke('limits:setSource', id, on),
  /** Read the plan's windows again now (the sidebar's readout was pressed). */
  refreshLimits: (): Promise<LimitInfo[]> => ipcRenderer.invoke('limits:refresh'),
  onLimits(cb: (list: LimitInfo[]) => void): () => void {
    const fn = (_e: IpcRendererEvent, list: LimitInfo[]): void => cb(list);
    ipcRenderer.on('app:limits', fn);
    return () => ipcRenderer.removeListener('app:limits', fn);
  },
  onSelect(cb: (tid: string) => void): () => void {
    const fn = (_e: IpcRendererEvent, tid: string): void => cb(tid);
    ipcRenderer.on('app:select', fn);
    return () => ipcRenderer.removeListener('app:select', fn);
  },
  onProviders(cb: (list: ProviderView[]) => void): () => void {
    const fn = (_e: IpcRendererEvent, list: ProviderView[]): void => cb(list);
    ipcRenderer.on('providers:changed', fn);
    return () => ipcRenderer.removeListener('providers:changed', fn);
  },
  platform: process.platform,
};

export type KryptApi = typeof api;
contextBridge.exposeInMainWorld('krypt', api);
