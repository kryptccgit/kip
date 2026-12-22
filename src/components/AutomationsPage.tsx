import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, Copy, Pencil, Play, Plus, RefreshCw, Square, Trash2, X, Zap } from 'lucide-react';
import { DEFAULT_CLAUDE, firstModel, KIP, MODES, type Automation, type AutomationRun, type EventTrigger, type Grant, type PermissionMode, type Schedule, type Settings, type WorkflowStep } from '@shared/types';
import { useShallow } from 'zustand/react/shallow';
import { cronNext, cronOk } from '@shared/cron';
import { flowOf, stepsToFlow, type Flow } from '@shared/flow';
import { routable, startsOnAuto } from '@shared/agentTiers';
import { FlowEditor } from './FlowCanvas';
import { useApp } from '../state/store';
import { cls, smallUsd } from '../lib/format';
import { kept } from '../lib/kept';
import { TopButtons } from './HomeTop';
import { agentModel, modelGroups, parsePick, pickValue } from '../lib/models';
import { GlassSegmented } from './glass/GlassSegmented';
import { ConfirmDelete, Toggle, useEscape } from './ui';
import { AUTO, ModelMenu } from './Composer';
import { BTN, BTN_PRIMARY, Heading, Pill } from './settings/parts';
import { LimitsEditor } from './settings/RulesTab';
import { cash } from '../lib/screen';
import { eventMissing, formMissing, moreSet } from '../lib/autoform';
import { projectPicks } from '../lib/newThread';
import { modelNotes, simpleGroups, simpleModes, useSimple } from '../lib/simple';
import { usePlanCost } from './SimpleStart';

// Automations: prompts that run by themselves on a schedule, by hand, or when
// another app calls their local URL. Every run is an ordinary thread.

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const WEEKDAYS = [1, 2, 3, 4, 5];

interface Template {
  name: string;
  blurb: string;
  prompt: string;
  schedule: Schedule;
  mode: PermissionMode;
  worktree?: boolean;
  hook?: boolean;
  threadPer?: Automation['threadPer'];
  fresh?: boolean;
  whenBusy?: Automation['whenBusy'];
  event?: EventTrigger;
  goal?: Automation['goal'];
  /** Kip's own jobs: set up through Settings, Kip, not the editor. */
  chief?: 'brief' | 'checkin';
  /** A workflow example: what the run does after the prompt. The person sees and can change every step before saving. */
  steps?: Array<Omit<WorkflowStep, 'id'>>;
  /** A workflow example drawn with paths (branches, loops). */
  flow?: Flow;
}

/** Examples for the Workflows tab. Run by hand unless the person gives them a schedule. */
const WORKFLOWS: Template[] = [
  {
    name: 'Test, fix, ship',
    blurb: 'Make the change; while the tests fail the agent is shown the output and fixes them (at most four rounds); then your yes before the write-up.',
    prompt: 'Describe the change you want here. Make it, and keep it small.',
    schedule: { kind: 'manual' },
    mode: 'auto',
    worktree: true,
    flow: {
      start: 'test',
      startAt: { x: 0, y: 40 },
      nodes: [
        // No Fail path: a drawn loop back to a fix step is bounded only by the run's limits, and its agent is not shown the output. The check's own tries are both.
        { id: 'test', kind: 'check', x: 320, y: 40, command: 'npm test', tries: 4 },
        { id: 'ask', kind: 'approve', x: 640, y: 20, text: 'The tests pass. Look at the changes, then go on to the write-up?' },
        { id: 'notes', kind: 'prompt', x: 960, y: 20, text: 'Write a short summary of what you changed and why, as it would read in a pull request description.' },
      ],
      edges: [
        { from: 'test', port: 'pass', to: 'ask' },
        { from: 'ask', port: 'yes', to: 'notes' },
      ],
    },
  },
  {
    name: 'Three checks at once',
    blurb: 'Tests, the linter and a review run in parallel; when all are done you get one message with the review.',
    prompt: 'Read what changed on this branch (git diff main...HEAD) and say in two lines what it does. Change nothing.',
    schedule: { kind: 'manual' },
    mode: 'auto',
    flow: {
      start: 'split',
      startAt: { x: 0, y: 140 },
      nodes: [
        { id: 'split', kind: 'split', x: 300, y: 140, paths: 3 },
        { id: 'tests', kind: 'check', x: 620, y: 0, command: 'npm test', tries: 2 },
        { id: 'lint', kind: 'check', x: 620, y: 150, command: 'npm run lint', tries: 2 },
        { id: 'review', kind: 'prompt', x: 620, y: 300, text: 'Review the change for bugs and risky edits. List what you find, most serious first. Change nothing.', mode: 'plan' },
        { id: 'join', kind: 'join', x: 940, y: 150 },
        { id: 'tell', kind: 'message', x: 1240, y: 150, to: 'me', text: 'Tests and lint pass. The review: {{out.review}}' },
      ],
      edges: [
        { from: 'split', port: 'p1', to: 'tests' },
        { from: 'split', port: 'p2', to: 'lint' },
        { from: 'split', port: 'p3', to: 'review' },
        { from: 'tests', port: 'pass', to: 'join' },
        { from: 'lint', port: 'pass', to: 'join' },
        { from: 'review', port: 'next', to: 'join' },
        { from: 'join', port: 'next', to: 'tell' },
      ],
    },
  },
  {
    name: 'Triage the inbox',
    blurb: 'Read new issues; anything urgent asks you before the agent starts on it, the rest ends quietly.',
    prompt: 'Read the open issues opened since yesterday (gh issue list). Say in a few lines what each is about. End your reply with the single word URGENT if any of them blocks people right now, else ROUTINE.',
    schedule: { kind: 'manual' },
    mode: 'auto',
    flow: {
      start: 'urgent',
      startAt: { x: 0, y: 40 },
      nodes: [
        { id: 'urgent', kind: 'branch', x: 320, y: 40, match: 'URGENT', how: 'contains' },
        { id: 'ask', kind: 'approve', x: 640, y: 0, text: 'Something urgent came in. Start on a fix?' },
        { id: 'work', kind: 'prompt', x: 960, y: 0, text: 'Start on the most urgent issue: find the cause and fix it. Keep the change small.' },
        { id: 'quiet', kind: 'end', x: 640, y: 210, outcome: 'done', text: 'Nothing urgent.' },
      ],
      edges: [
        { from: 'urgent', port: 'yes', to: 'ask' },
        { from: 'urgent', port: 'no', to: 'quiet' },
        { from: 'ask', port: 'yes', to: 'work' },
      ],
    },
  },
  {
    name: 'Fix, test, review',
    blurb: 'Do the task, make the tests pass, then wait for you before the write-up.',
    prompt: 'Describe the change you want here. Make it, and keep it small.',
    schedule: { kind: 'manual' },
    mode: 'auto',
    worktree: true,
    steps: [
      { kind: 'check', command: 'npm test', onFail: 'fix', tries: 3 },
      { kind: 'approve', text: 'The tests pass. Look at the changes, then go on to the write-up?' },
      { kind: 'prompt', text: 'Write a short summary of what you changed and why, as it would read in a pull request description.' },
    ],
  },
  {
    name: 'Plan, then build',
    blurb: 'A plan first, your go-ahead, then the work and a check.',
    prompt: 'Describe what you want built here. Do not change anything yet: read the code and write a short plan with the files you would touch.',
    schedule: { kind: 'manual' },
    mode: 'auto',
    worktree: true,
    steps: [
      { kind: 'approve', text: 'Read the plan. Build it?' },
      { kind: 'prompt', text: 'Build what you planned. Keep to the plan; say so if you had to leave it.' },
      { kind: 'check', command: 'npm run typecheck', onFail: 'fix', tries: 3 },
    ],
  },
  {
    name: 'Release notes',
    blurb: 'Draft the notes from the commits, wait for your edits, then write the file.',
    prompt: 'Read the commits since the last tag (git describe, git log) and draft release notes in plain words, grouped by what changed for the person using it. Do not write any file yet.',
    schedule: { kind: 'manual' },
    mode: 'auto',
    steps: [
      { kind: 'approve', text: 'Read the draft. Write it to CHANGELOG.md?' },
      { kind: 'prompt', text: 'Add the notes to the top of CHANGELOG.md (make the file if there is none). Change nothing else.' },
    ],
  },
];

const TEMPLATES: Template[] = [
  {
    name: 'Morning check',
    blurb: 'Weekdays at 9: run the tests and the linter, fix what broke.',
    prompt: 'Run the test suite and the linter for this project. If anything fails, find the cause and fix it. Finish with a short summary: what failed, why, and what you changed.',
    schedule: { kind: 'daily', time: '09:00', days: WEEKDAYS },
    mode: 'auto',
    worktree: true,
  },
  {
    name: 'Dependency watch',
    blurb: 'Mondays: outdated packages and security advisories. Changes nothing.',
    prompt: "Check this project's dependencies for updates and known security advisories (npm outdated and npm audit, or the same for this stack). Change nothing. Report what is out of date, what is risky, and what you would upgrade first and why.",
    schedule: { kind: 'daily', time: '10:00', days: [1] },
    mode: 'auto',
  },
  {
    name: 'End of day notes',
    blurb: "Weekdays at 6: today's commits in plain words.",
    prompt: "Summarize the commits made on {{date}} in this repository in plain language: what changed, why it matters, and anything that looks risky or unfinished. Use git log and git show. Don't change any files.",
    schedule: { kind: 'daily', time: '18:00', days: WEEKDAYS },
    mode: 'auto',
    threadPer: 'automation',
    fresh: true,
  },
  {
    name: 'TODO sweeper',
    blurb: 'Fridays: fix one TODO on its own branch, with a test.',
    prompt: 'Find the TODO and FIXME comments in this project. Pick the one that is quickest to finish safely, finish it, add or update a test that covers it, and run the tests. Explain which one you picked and why.',
    schedule: { kind: 'daily', time: '15:00', days: [5] },
    mode: 'auto',
    worktree: true,
  },
  {
    name: 'Issue triage',
    blurb: 'Every morning: diagnose new GitHub issues. Needs the GitHub connector.',
    prompt: 'Using the GitHub connector, list the issues opened on this repository in the last day. For each one, find the code it is about and write a short diagnosis: likely cause, files involved, and how hard the fix looks. Do not comment on or change the issues.',
    schedule: { kind: 'daily', time: '08:30', days: [1, 2, 3, 4, 5, 6, 0] },
    mode: 'auto',
  },
  {
    name: 'Fix a failed build',
    blurb: 'Started by your CI or another app through its URL.',
    prompt: 'A build failed. Here is what the build system sent:\n\n{{event}}\n\nFind the failing step, reproduce it here, and fix it. Run the tests before you finish.',
    schedule: { kind: 'manual' },
    mode: 'auto',
    worktree: true,
    hook: true,
  },
  {
    name: 'Review new PRs',
    blurb: 'When a pull request opens on GitHub: review it and say what to fix.',
    prompt: 'One or more pull requests were opened:\n\n{{event}}\n\nFor each one, check out its branch (gh pr checkout), read the diff, run the tests, and review it: bugs, missing tests, risky changes. Do not push or comment on GitHub. Finish with a short verdict on each.',
    schedule: { kind: 'manual' },
    mode: 'auto',
    worktree: true,
    event: { kind: 'github', repo: '', on: ['pr'] },
  },
  {
    name: 'Fix failing CI',
    blurb: 'When a GitHub Actions run fails: find why and fix it, until the check passes.',
    prompt: 'One or more CI runs failed:\n\n{{event}}\n\nFor each one, read its log (gh run view --log-failed), reproduce the failure here, and fix it.',
    schedule: { kind: 'manual' },
    mode: 'auto',
    worktree: true,
    event: { kind: 'github', repo: '', on: ['ci'] },
    goal: { text: 'The failing step passes here.', check: 'npm test', attempts: 3 },
  },
  {
    name: 'Sentry triage',
    blurb: 'When a new Sentry error shows up: find the cause and propose a fix.',
    prompt: 'One or more new errors were reported in Sentry:\n\n{{event}}\n\nFor each one, find the code it comes from, explain the likely cause, and write the smallest fix with a test. Do not deploy anything.',
    schedule: { kind: 'manual' },
    mode: 'auto',
    worktree: true,
    event: { kind: 'sentry', org: '', project: '' },
  },
  {
    name: 'When files change',
    blurb: 'Someone edits files in a folder: check the change and update what depends on it.',
    prompt: 'These files changed:\n\n{{event}}\n\nLook at what changed. Update anything that depends on them (docs, types, tests) and run the tests. Change nothing else.',
    schedule: { kind: 'manual' },
    mode: 'acceptEdits',
    event: { kind: 'files', folder: '', pattern: '' },
  },
  {
    name: 'Morning brief',
    blurb: 'Kip, weekdays at 8:30: what happened, what needs you, what to do first.',
    prompt: '',
    schedule: { kind: 'daily', time: '08:30', days: WEEKDAYS },
    mode: 'default',
    chief: 'brief',
  },
  {
    name: 'Check-ins',
    blurb: 'Kip, every 3 hours: anything stuck, failed or waiting on you. Skipped on quiet days.',
    prompt: '',
    schedule: { kind: 'interval', minutes: 180 },
    mode: 'default',
    chief: 'checkin',
  },
];

function describeEvent(e: EventTrigger): string {
  if (e.kind === 'github') return `GitHub ${e.repo || '?'}: ${e.on.map((o) => (o === 'pr' ? 'new PRs' : o === 'issue' ? 'new issues' : 'failed CI')).join(', ')}`;
  if (e.kind === 'sentry') return `Sentry ${e.project || '?'}`;
  return `files in ${e.folder || 'the project'}${e.pattern ? ` (${e.pattern})` : ''}`;
}

function describe(s: Schedule): string {
  if (s.kind === 'manual') return 'By hand';
  if (s.kind === 'once') return `Once, ${new Date(s.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}`;
  if (s.kind === 'cron') return `Cron ${s.expr}`;
  if (s.kind === 'interval') return s.minutes % 60 === 0 ? `Every ${s.minutes / 60 === 1 ? 'hour' : `${s.minutes / 60} hours`}` : `Every ${s.minutes} minutes`;
  const days = s.days.length === 7 ? 'Every day' : s.days.length === 5 && WEEKDAYS.every((d) => s.days.includes(d)) ? 'Weekdays' : [...s.days].sort().map((d) => DAYS[d]).join(', ');
  return `${days} at ${fmtClock(s.time)}`;
}

/** The start of the next hour, for a new one-time run. */
function nextHour(): number {
  const d = new Date();
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return d.getTime();
}

/** A time as the value a datetime-local input wants. */
function localStamp(at: number): string {
  const d = new Date(at);
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function cronLine(expr: string): string {
  if (!cronOk(expr)) return 'Five fields, for example 0 9 1 * * for 09:00 on the first of each month.';
  const next = cronNext(expr, Date.now());
  return next ? `Next: ${new Date(next).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : 'That never comes up.';
}

function fmtClock(hhmm: string): string {
  const [h, m] = hhmm.split(':').map((x) => parseInt(x, 10));
  const d = new Date();
  d.setHours(h || 0, m || 0);
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

function when(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const mins = Math.round((ts - now.getTime()) / 60_000);
  if (mins >= 0 && mins < 60) return mins <= 1 ? 'in a minute' : `in ${mins} min`;
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  if (d.toDateString() === now.toDateString()) return `today ${time}`;
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (d.toDateString() === tomorrow.toDateString()) return `tomorrow ${time}`;
  return `${d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} ${time}`;
}

function RunPill({ r }: { r: AutomationRun }) {
  if (r.status === 'running') return <span className="rounded-full border border-krypt-purple/40 bg-krypt-purple/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">Running</span>;
  if (r.status === 'waiting') return <Pill tone="warn">Needs you</Pill>;
  if (r.status === 'done') return <Pill tone="ok">Done</Pill>;
  if (r.status === 'failed') return <span className="rounded-full border border-rose-400/40 bg-rose-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-rose-200">Failed</span>;
  if (r.status === 'stopped') return <Pill tone="off">Stopped</Pill>;
  return <Pill tone="off">Skipped</Pill>;
}

const TRIGGER: Record<AutomationRun['trigger'], string> = { schedule: 'On schedule', manual: 'By hand', url: 'By URL', missed: 'Missed run', event: 'On an event', test: 'Test run' };

/**
 * The workflow on the canvas, and what it looked like when it was put there. Kept while the app runs (memory only):
 * this is a page, a click on a thread leaves it, and a drawing must outlive that.
 */
const bench: { work: Automation | null; base: string } = { work: null, base: '' };
const benchDirty = (): boolean => !!bench.work && JSON.stringify(bench.work) !== bench.base;

/** The same for the plain form: what is typed in it (null while nothing differs from what it opened with), and whether it was open. */
const form: { work: Automation | null; base: string; open: boolean } = { work: null, base: '', open: false };

/** A run under way: at work, at a wait or a check, or waiting for the person. */
const going = (a: Automation): boolean => a.runs.some((r) => r.status === 'running' || r.status === 'waiting');

/** What a run cost. On a Claude plan it is a comparison, not a bill, and says so. */
function RunCost({ usd, provider }: { usd: number; provider: string | undefined }) {
  const plan = usePlanCost(provider);
  const v = cash(usd < 1 ? smallUsd(usd) : `$${usd.toFixed(2)}`);
  return <span className="shrink-0 font-mono text-white/40">{plan ? `≈ ${v} at API prices` : v}</span>;
}

/** In Run now's place while a run is under way (one at a time). At a wait or a check the thread itself has no Stop. */
const StopRun = ({ onStop }: { onStop: () => void }) => (
  <button title="Stop the run under way" onClick={onStop} className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-rose-200/90 hover:bg-rose-500/15">
    <Square className="h-3 w-3 fill-current" /> Stop
  </button>
);

/** Something typed here and not saved, at the top of the list: a workflow on the canvas, or the form. */
function Unsaved({ name, onOpen, onDiscard }: { name: string; onOpen: () => void; onDiscard: () => void }) {
  return (
    <div className="glass-card flex items-center gap-3 rounded-xl px-3.5 py-2.5">
      <Pencil className="h-4 w-4 shrink-0 text-amber-200/80" />
      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{name}</span>
      <Pill tone="warn">Not saved</Pill>
      <button onClick={onOpen} className={BTN}>
        Open
      </button>
      <ConfirmDelete question="Discard it?" onConfirm={onDiscard} className={BTN}>
        Discard
      </ConfirmDelete>
    </div>
  );
}

/**
 * Automations and workflows, as a page in the main pane in a thread's place (showAutomations in the store; picking a
 * thread, Settings or Esc leaves it). Two tabs: every automation as a list, and the workflow builder, which is the
 * canvas itself with a picker for which workflow is on it. Frosted, not live glass.
 */
export function AutomationsPage() {
  // Re-render for what this page shows, not for every streamed token in some thread.
  useApp(useShallow((st) => [st.automations, st.threads, st.projects, st.activeThreadId, st.providers, st.settings, st.hookBase, st.automationsTab]));
  const s = useApp.getState();
  const close = (): void => s.setShowAutomations(false);
  /** A plain automation open in the form. */
  const [editing, setForm] = useState<Automation | null>(() => (form.open ? form.work : null));
  const setEditing = (a: Automation | null): void => {
    form.open = !!a;
    setForm(a);
  };
  const [, redraw] = useState(0);
  const simple = useSimple();
  /** The list and the form share one scrolling box: the form opens at its top, and a save ends on the saved row. */
  const box = useRef<HTMLDivElement>(null);
  const justSaved = useRef<string | null>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = 0;
  }, [editing]);
  useEffect(() => {
    // A new one is in the list only once main has sent it back.
    const row = justSaved.current && !editing ? box.current?.querySelector(`[data-auto="${CSS.escape(justSaved.current)}"]`) : null;
    if (!row) return;
    justSaved.current = null;
    row.scrollIntoView({ block: 'nearest' });
  });
  const [open, setOpen] = useState<string | null>(null);
  const tab = s.automationsTab;
  const flows = tab === 'workflows';
  /** A workflow is an automation with steps. */
  const workflows = s.automations.filter((a) => flowOf(a));
  /** Goes up when another workflow takes the canvas, so the canvas starts over with it. */
  const [mount, setMount] = useState(0);
  const [dirty, setDirty] = useState(benchDirty);

  // Esc steps back from the form, else leaves the page. What is on the canvas stays in memory either way.
  const blocked = useApp((st) => st.showPalette || st.showActivity || st.showBoard || st.showImport || st.showServers || st.showComputers);
  useEscape(() => {
    // The port saves when its box loses focus, and a box taken away by Esc never does.
    (document.activeElement as HTMLElement | null)?.blur();
    if (!flows && editing) setEditing(null);
    else close();
  }, !blocked);

  const blank = (t?: Template, quiet = false): Automation | null => {
    // The open thread's project, unless that is Kip's folder or a chat's own: then the first real one.
    const at = s.threads.find((x) => x.id === s.activeThreadId)?.projectId;
    const real = s.projects.filter((p) => !p.scratch && !p.scan);
    const pid = real.find((p) => p.id === at)?.id ?? real[0]?.id ?? at ?? s.projects.find((p) => !p.scan)?.id;
    if (!pid) {
      if (!quiet) s.toast('warn', 'Open a project first: automations run in a project folder.');
      return null;
    }
    const prov = s.providers.find((p) => p.id === s.settings.defaultProvider && p.enabled) ?? s.providers.find((p) => p.id === 'claude')!;
    return {
      id: crypto.randomUUID(),
      name: t?.name ?? '',
      enabled: true,
      projectId: pid,
      prompt: t?.prompt ?? '',
      provider: prov.id,
      model: prov.kind === 'acp' ? '' : prov.id === s.settings.defaultProvider ? s.settings.defaultModel : prov.kind === 'claude' ? DEFAULT_CLAUDE : firstModel(prov),
      // On Auto when new threads are.
      ...(startsOnAuto(s.settings, prov) ? { auto: true } : {}),
      mode: t?.mode ?? 'auto',
      schedule: t?.schedule ?? { kind: 'daily', time: '09:00', days: WEEKDAYS },
      threadPer: t?.threadPer ?? 'run',
      fresh: t?.fresh,
      worktree: t?.worktree ?? false,
      hook: t?.hook ?? false,
      catchUp: true,
      event: t?.event,
      goal: t?.goal,
      flow: t?.flow ? structuredClone(t.flow) : stepsToFlow(t?.steps?.map((x) => ({ ...x, id: crypto.randomUUID().slice(0, 8) }))),
      createdAt: Date.now(),
      failures: 0,
      runs: [],
    };
  };

  /** Put a workflow on the canvas. The older list of steps opens as the same chain, and is saved as a drawn flow. */
  const put = (a: Automation): void => {
    const w = a.flow || !a.steps?.length ? a : { ...a, flow: stepsToFlow(a.steps), steps: undefined };
    bench.work = w;
    bench.base = JSON.stringify(w);
    setDirty(false);
    setMount((n) => n + 1);
  };
  /** Another workflow may take the canvas only when nothing on it would be lost. */
  const free = (): boolean => {
    if (!benchDirty()) return true;
    s.toast('warn', `Save or discard your changes to ${bench.work!.name.trim() || 'the new workflow'} first${flows ? '' : ': it is at the top of the Automations list'}.`);
    return false;
  };
  /** Open the form. What is typed and not saved in it stays until it is saved or discarded. */
  const openForm = (a: Automation): void => {
    if (form.work && form.work.id === a.id) return setEditing(form.work);
    if (form.work) return s.toast('warn', `Save or discard your changes to ${form.work.name.trim() || 'the new automation'} first: it is at the top of the list.`);
    form.base = JSON.stringify(a);
    setEditing(a);
  };
  const dropForm = (): void => {
    form.work = null;
    form.base = '';
    form.open = false;
  };
  /** A new workflow starts by hand: give it a schedule on its Start node if it should run by itself. */
  const newFlow = (t?: Template, quiet = false): void => {
    const a = blank(t, quiet);
    if (!a) return;
    if (!t) a.schedule = { kind: 'manual' };
    put(a);
  };
  const toCanvas = (a: Automation): void => {
    const same = bench.work?.id === a.id;
    if (!same && !free()) return;
    if (!same || !benchDirty()) put(a);
    s.setAutomationsTab('workflows');
  };
  // The Workflows tab is the builder: it never opens empty. The first workflow, or a blank one to draw on.
  useEffect(() => {
    if (!flows || bench.work) return;
    const first = useApp.getState().automations.find((a) => flowOf(a));
    if (first) put(first);
    else newFlow(undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flows]);

  const start = (t?: Template): void => {
    if (t?.chief)
      return void window.krypt.setUpChief(t.chief).then((a) => {
        s.toast('ok', `${a.name} is on. It runs in Kip's folder; edit it to change the time.`);
      });
    // An example with steps is a workflow: it opens on the canvas.
    if (t?.steps?.length || t?.flow) {
      if (!free()) return;
      newFlow(t);
      if (bench.work) s.setAutomationsTab('workflows');
      return;
    }
    const a = blank(t);
    if (a) openForm(a);
  };
  const edit = (a: Automation): void => (flowOf(a) ? toCanvas(a) : openForm(a));
  const turn = (a: Automation, on: boolean): void => {
    // Its one time is over: on, it would say so and never run.
    if (on && a.schedule.kind === 'once' && a.schedule.at <= Date.now()) {
      if (flowOf(a)) {
        s.toast('warn', 'That time has passed. Pick a new one under Start and save, then turn it on.');
        return toCanvas(a);
      }
      if (form.work?.id === a.id) form.work = { ...form.work, enabled: true };
      else if (!form.work) s.toast('warn', 'That time has passed. Pick a new one and save.');
      return openForm({ ...a, enabled: true });
    }
    // An unsaved copy in the form would put the old switch back when it is saved.
    if (form.work?.id === a.id) form.work = { ...form.work, enabled: on };
    if (!on && going(a)) s.toast('warn', `${a.name} is off. The run under way goes on: press Stop beside it to end it.`);
    void window.krypt.saveAutomation({ ...a, enabled: on });
  };
  const stopRun = (a: Automation): void => void window.krypt.stopAutomation(a.id).then(() => s.toast('ok', `Stopped ${a.name}.`));
  const remove = (a: Automation): void => {
    if (form.work?.id === a.id) dropForm();
    if (bench.work?.id === a.id) {
      bench.work = null;
      bench.base = '';
      setDirty(false);
      // The builder never sits empty: the next workflow, or a blank one. The store still holds the removed one here.
      if (flows) {
        const first = s.automations.find((x) => x.id !== a.id && flowOf(x));
        if (first) put(first);
        else newFlow(undefined, true);
      }
    }
    void window.krypt.removeAutomation(a.id);
  };

  const runNow = async (a: Automation): Promise<void> => {
    const err = await window.krypt.runAutomation(a.id);
    if (err) s.toast('warn', err);
    else s.toast('ok', `Started ${a.name}.`);
  };
  const openThread = (tid?: string): void => {
    if (!tid || !s.threads.some((t) => t.id === tid)) return s.toast('warn', 'That thread was deleted.');
    void s.selectThread(tid);
  };

  // The builder's own header: which workflow is on the canvas, and what can be done with the saved one.
  const cur = bench.work;
  const saved = cur ? s.automations.find((x) => x.id === cur.id) : undefined;
  const listed = saved && !workflows.some((w) => w.id === saved.id) ? [...workflows, saved] : workflows;
  const pickFlow = (v: string): void => {
    if (v === 'new' || v === saved?.id || !free()) return;
    if (v === 'blank') return newFlow();
    if (v.startsWith('ex:')) return newFlow(WORKFLOWS[Number(v.slice(3))]);
    const a = s.automations.find((x) => x.id === v);
    if (a) put(a);
  };
  const lastRun = saved ? saved.runs.find((r) => r.status !== 'skipped') ?? saved.runs[0] : undefined;

  return (
    <div className="relative flex h-full flex-col">
      {/* The window's own buttons sit over this strip on Windows and Linux; Usage and Help sit left of them. */}
      <div className="drag h-10 shrink-0" />
      <TopButtons className={cls('absolute top-1.5 z-20', window.krypt.platform === 'darwin' ? 'right-4' : 'right-[150px]')} />
      <div className="no-drag flex min-h-0 flex-1 flex-col">
        <div className={cls('flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 pb-4', flows ? 'px-6' : 'mx-auto w-full max-w-[1000px] px-10 max-[1240px]:px-6')}>
          {!flows && editing && (
            <button onClick={() => setEditing(null)} title="Back" className="rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <h1 className={cls('glass-title font-bold tracking-tight', flows ? 'text-2xl' : 'text-3xl')}>{!flows && editing ? `${s.automations.some((a) => a.id === editing.id) ? 'Edit' : 'New'} automation` : flows ? 'Workflows' : 'Automations'}</h1>
          {!flows && !editing && (
            <button onClick={() => start()} className={cls(BTN_PRIMARY, 'flex items-center gap-1.5')}>
              <Plus className="h-3.5 w-3.5" /> New
            </button>
          )}
          {flows && cur && (
            <>
              <select aria-label="The workflow on the canvas" title="The workflow on the canvas" className="input w-[250px] py-1.5 text-sm" value={saved ? saved.id : 'new'} onChange={(e) => pickFlow(e.target.value)}>
                {!saved && <option value="new">{cur.name.trim() || 'New workflow'}</option>}
                {listed.length > 0 && (
                  <optgroup label="Your workflows">
                    {listed.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label="Start a new one">
                  <option value="blank">Blank workflow</option>
                  {WORKFLOWS.map((t, i) => (
                    <option key={t.name} value={`ex:${i}`}>
                      Example: {t.name}
                    </option>
                  ))}
                </optgroup>
              </select>
              <button onClick={() => free() && newFlow()} className={cls(BTN_PRIMARY, 'flex items-center gap-1.5')}>
                <Plus className="h-3.5 w-3.5" /> New workflow
              </button>
              {dirty ? <Pill tone="warn">Not saved</Pill> : !saved ? <Pill tone="off">New</Pill> : lastRun ? <RunPill r={lastRun} /> : null}
            </>
          )}
          <div className="ml-auto flex items-center gap-1">
            {flows && saved && (
              <>
                <button
                  onClick={() => {
                    setOpen(saved.id);
                    s.setAutomationsTab('all');
                  }}
                  className={BTN}
                  title="Its runs, in the Automations list"
                >
                  Runs
                </button>
                {going(saved) ? (
                  <StopRun onStop={() => stopRun(saved)} />
                ) : (
                  <button title={dirty ? 'Run now (the saved version)' : 'Run now'} onClick={() => void runNow(saved)} className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white">
                    <Play className="h-3.5 w-3.5" />
                  </button>
                )}
                <ConfirmDelete title="Delete" onConfirm={() => remove(saved)} className="rounded-lg p-1.5 text-white/40 hover:bg-rose-500/15 hover:text-rose-200">
                  <Trash2 className="h-3.5 w-3.5" />
                </ConfirmDelete>
                <Toggle on={saved.enabled} onChange={(v) => turn(saved, v)} />
              </>
            )}
            <button onClick={close} title="Close (Esc)" className="ml-2 rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {flows ? (
          <div className="flex min-h-0 flex-1 flex-col px-6 pb-5">
            {cur ? (
              <>
                {!saved && !dirty && (
                  <div className="mb-3 flex shrink-0 flex-wrap items-center gap-1.5 text-xs text-krypt-muted">
                    <span className="mr-1">Draw it from Start, or begin with an example:</span>
                    {WORKFLOWS.map((t) => (
                      <button key={t.name} onClick={() => newFlow(t)} title={t.blurb} className="rounded-lg border border-white/[0.08] px-2 py-1 font-semibold text-white/75 hover:border-krypt-purple/40 hover:text-white">
                        {t.name}
                      </button>
                    ))}
                  </div>
                )}
                <div className="min-h-0 flex-1">
                  <Editor
                    key={mount}
                    start={cur}
                    stepsFirst
                    cancel="Discard changes"
                    onChange={(a) => {
                      bench.work = a;
                      const d = benchDirty();
                      setDirty((was) => (was === d ? was : d));
                    }}
                    onDone={(a) => {
                      if (!a) {
                        // Back to the saved drawing, or for one never saved, to a clean start.
                        const back = useApp.getState().automations.find((x) => x.id === cur.id);
                        if (back) put(back);
                        else {
                          bench.work = null;
                          const first = workflows[0];
                          if (first) put(first);
                          else newFlow(undefined, true);
                        }
                        return;
                      }
                      // On and off is the header's switch: the drawing's own copy may be older.
                      const next = { ...a, enabled: saved?.enabled ?? a.enabled };
                      bench.work = next;
                      bench.base = JSON.stringify(next);
                      setDirty(false);
                      void window.krypt.saveAutomation(next).then(() => s.toast('ok', `Saved ${next.name}.`));
                    }}
                  />
                </div>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center text-sm text-krypt-muted">Open a project first: a workflow runs in a project folder.</div>
            )}
          </div>
        ) : (
          <div ref={box} className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[1000px] px-10 pb-14 max-[1240px]:px-6">
              {editing ? (
                <Editor
                  // What was typed before the canvas was looked at, when there is any.
                  start={form.work?.id === editing.id ? form.work : editing}
                  onChange={(a) => {
                    form.work = JSON.stringify(a) === form.base ? null : a;
                  }}
                  toFlow={(a) => {
                    if (!free()) return;
                    put(a);
                    // What the form changed is not saved yet: the canvas says so. One never saved is all unsaved.
                    const stored = s.automations.find((x) => x.id === a.id);
                    if (!stored) {
                      bench.base = '';
                      setDirty(true);
                    } else if (JSON.stringify(stored) !== bench.base) {
                      bench.base = JSON.stringify(stored);
                      setDirty(true);
                    }
                    dropForm();
                    setEditing(null);
                    s.setAutomationsTab('workflows');
                  }}
                  onDone={(a) => {
                    if (a) void window.krypt.saveAutomation(a).then(() => s.toast('ok', `Saved ${a.name}.`));
                    if (a) justSaved.current = a.id;
                    dropForm();
                    setEditing(null);
                  }}
                />
              ) : (
                <>
                  <div className="mb-5 text-sm text-krypt-muted">
                    Prompts that run by themselves: on a schedule, by hand, or when another app calls them. Each run is a normal thread you can read, continue or undo. To add more steps, edit one and press Open as a workflow{simple ? ' under More options' : ''}.
                  </div>
                  <div className="space-y-2">
                    {form.work && (
                      <Unsaved
                        name={form.work.name.trim() || 'New automation'}
                        onOpen={() => form.work && setEditing(form.work)}
                        onDiscard={() => {
                          dropForm();
                          redraw((n) => n + 1);
                        }}
                      />
                    )}
                    {bench.work && benchDirty() && (
                      <Unsaved
                        name={`${bench.work.name.trim() || 'New workflow'} (workflow)`}
                        onOpen={() => s.setAutomationsTab('workflows')}
                        onDiscard={() => {
                          bench.work = null;
                          bench.base = '';
                          setDirty(false);
                          redraw((n) => n + 1);
                        }}
                      />
                    )}
                    {s.automations.map((a) => {
                      const last = a.runs.find((r) => r.status !== 'skipped') ?? a.runs[0];
                      const proj = a.projectId === KIP ? { name: 'Kip' } : s.projects.find((p) => p.id === a.projectId);
                      return (
                        <div key={a.id} data-auto={a.id} className="glass-card rounded-xl">
                          <div className="flex items-center gap-3 px-3.5 py-2.5">
                            <Zap className={cls('h-4 w-4 shrink-0', a.enabled ? 'text-krypt-purple' : 'text-white/25')} />
                            <button onClick={() => setOpen(open === a.id ? null : a.id)} className="min-w-0 flex-1 text-left">
                              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                                <span className="truncate">{a.name}</span>
                                {last && <RunPill r={last} />}
                              </div>
                              <div className="truncate text-[11px] text-white/45">
                                {proj?.name ?? 'Project gone'} · {a.event && a.schedule.kind === 'manual' ? describeEvent(a.event) : describe(a.schedule)}
                                {a.event && a.schedule.kind !== 'manual' ? ` · ${describeEvent(a.event)}` : ''}
                                {a.hook ? ' · URL' : ''}
                                {flowOf(a) ? ` · workflow, ${flowOf(a)!.nodes.length + 1} steps` : ''}
                                {a.goal ? ' · goal' : ''}
                                {a.precheck ? ' · check first' : ''}
                                {a.eventState?.error ? ' · ' : ''}
                                {a.eventState?.error && <span className="text-amber-200/90">{a.eventState.error}</span>}
                                {a.eventState?.waiting ? ' · ' : ''}
                                {a.eventState?.waiting && <span className="text-amber-200/90" title={a.eventState.waiting}>{a.eventState.waiting}</span>}
                                {a.enabled && a.nextRun ? ` · next ${when(a.nextRun)}` : ''}
                                {!a.enabled && a.failures >= 5 ? ' · turned off after 5 failures' : ''}
                              </div>
                            </button>
                            {going(a) ? (
                              <StopRun onStop={() => stopRun(a)} />
                            ) : (
                              <button title="Run now" onClick={() => void runNow(a)} className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white">
                                <Play className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button title={flowOf(a) ? 'Edit on the canvas' : 'Edit'} onClick={() => edit(a)} className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white">
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <ConfirmDelete title="Delete" onConfirm={() => remove(a)} className="rounded-lg p-1.5 text-white/40 hover:bg-rose-500/15 hover:text-rose-200">
                              <Trash2 className="h-3.5 w-3.5" />
                            </ConfirmDelete>
                            <Toggle on={a.enabled} onChange={(v) => turn(a, v)} />
                          </div>
                          {open === a.id && (
                            <div className="space-y-1 border-t border-white/[0.06] px-3.5 py-2.5">
                              {a.hook && <HookUrl a={a} />}
                              {a.event && a.event.kind !== 'files' && <EventStatus a={a} />}
                              {a.runs.length === 0 && <div className="text-xs text-white/40">No runs yet.</div>}
                              {a.runs.map((r) => (
                                <button key={r.id} onClick={() => openThread(r.threadId)} disabled={!r.threadId} className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left text-xs hover:bg-white/[0.04] disabled:hover:bg-transparent">
                                  <span className="w-[150px] shrink-0 text-white/70">{new Date(r.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</span>
                                  <span className="w-[90px] shrink-0 text-white/40">
                                    {TRIGGER[r.trigger]}
                                    {r.attempt && r.attempt > 1 ? ` · try ${r.attempt}` : ''}
                                  </span>
                                  <RunPill r={r} />
                                  <span className="min-w-0 flex-1 truncate text-white/45">{r.note ?? ''}</span>
                                  {r.costUsd ? <RunCost usd={r.costUsd} provider={(s.threads.find((t) => t.id === r.threadId) ?? a).provider} /> : null}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <Heading note="Pick one and change it to fit.">Start from an example</Heading>
                  <div className="grid grid-cols-2 gap-2">
                    {TEMPLATES.map((t) => (
                      <button key={t.name} onClick={() => start(t)} className="glass-card flex flex-col rounded-xl px-3 py-2.5 text-left transition hover:border-krypt-purple/40">
                        <div className="flex items-center justify-between text-[13px] font-semibold text-white">
                          {t.name} <Plus className="h-3.5 w-3.5 text-white/40" />
                        </div>
                        <div className="mt-0.5 text-xs text-krypt-muted">{t.blurb}</div>
                      </button>
                    ))}
                  </div>

                  <Background />
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function EventStatus({ a }: { a: Automation }) {
  const toast = useApp((s) => s.toast);
  const [busy, setBusy] = useState(false);
  const st = a.eventState;
  return (
    <div className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-white/50">
      <span className="min-w-0 flex-1 truncate">
        {st?.error ? <span className="text-amber-200/90">{st.error}</span> : st?.checked ? `Last looked ${when(st.checked)}. Looks every 2 minutes.` : 'Not looked yet. Looks every 2 minutes.'}
      </span>
      <button
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void window.krypt.events.check(a.id).then((err) => {
            setBusy(false);
            toast(err ? 'warn' : 'ok', err ?? 'Looked. Anything new starts a run.');
          });
        }}
        className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-white/60 hover:bg-white/10 hover:text-white"
      >
        <RefreshCw className={cls('h-3 w-3', busy && 'animate-spin')} /> Check now
      </button>
    </div>
  );
}

function HookUrl({ a }: { a: Automation }) {
  const base = useApp((s) => s.hookBase);
  const port = useApp((s) => s.settings.hookPort);
  const toast = useApp((s) => s.toast);
  if (!a.hookKey) return null;
  const url = `${base ?? `http://127.0.0.1:${port}`}/run/${a.id}?key=${a.hookKey}`;
  const curl = `curl -X POST "${url}" -H "content-type: application/json" -d "{\\"build\\": \\"failed\\"}"`;
  const copy = (t: string): void => void navigator.clipboard.writeText(t).then(() => toast('ok', 'Copied.'));
  return (
    <div className="mb-2 rounded-lg border border-white/[0.06] bg-black/20 p-2.5 text-xs">
      <div className="mb-1 flex items-center gap-2 text-white/70">
        POST to this address to start a run. The body becomes {'{{event}}'}.
        {!base && <span className="text-amber-200">Not listening: port {port} is busy or URL triggers are off.</span>}
      </div>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-white/60">{url}</code>
        <button onClick={() => copy(url)} title="Copy address" className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-white">
          <Copy className="h-3.5 w-3.5" />
        </button>
        <button onClick={() => copy(curl)} className="rounded px-1.5 py-0.5 text-[11px] text-white/40 hover:bg-white/10 hover:text-white">
          Copy curl
        </button>
      </div>
      <div className="mt-1 text-[11px] text-white/35">Only this computer can reach it. Keep the key private: anyone with it can start this automation.</div>
    </div>
  );
}

function Background() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  return (
    <>
      <Heading note="Automations run while Kip is open and the computer is awake. Kip keeps an idle computer from falling asleep while something works, not between runs.">In the background</Heading>
      <div className="divide-y divide-white/[0.06]">
        <label className="flex items-center justify-between gap-6 py-2.5">
          <div>
            <div className="text-sm font-semibold text-white">Keep running in the tray</div>
            <div className="text-xs text-krypt-muted">With an automation on, closing the window hides it instead of quitting.</div>
          </div>
          <Toggle on={settings.keepInTray} onChange={(v) => void save({ keepInTray: v })} />
        </label>
        <label className="flex items-center justify-between gap-6 py-2.5">
          <div>
            <div className="text-sm font-semibold text-white">Start with the computer</div>
            <div className="text-xs text-krypt-muted">Opens in the tray at sign-in, so morning runs happen. Installed app only.</div>
          </div>
          <Toggle on={settings.openAtLogin} onChange={(v) => void save({ openAtLogin: v })} />
        </label>
        <div className="flex items-center justify-between gap-6 py-2.5">
          <div>
            <div className="text-sm font-semibold text-white">Port for URL triggers</div>
            <div className="text-xs text-krypt-muted">On 127.0.0.1 only. 0 turns URL triggers off.</div>
          </div>
          <input
            type="number"
            min={0}
            max={65535}
            className="input w-[100px] py-1.5 text-xs"
            defaultValue={settings.hookPort}
            onBlur={(e) => {
              const n = parseInt(e.target.value, 10);
              if (Number.isFinite(n) && n >= 0 && n <= 65535 && n !== settings.hookPort) void save({ hookPort: n });
            }}
          />
        </div>
      </div>
    </>
  );
}

/** One empty list for a store read: a new [] on every read is a change every time, and the page loops until React stops it (2026-12-20: no saved agents crashed Workflows). */
const NO_AGENTS: NonNullable<Settings['templates']> = [];

function Editor({ start, stepsFirst = false, toFlow, onDone, onChange, cancel = 'Cancel' }: { start: Automation; stepsFirst?: boolean; toFlow?: (a: Automation) => void; onDone: (a: Automation | null) => void; onChange?: (a: Automation) => void; cancel?: string }) {
  const projects = projectPicks(useApp((s) => s.projects), useApp((s) => s.threads));
  const providers = useApp((s) => s.providers);
  const agents = useApp((s) => s.settings?.templates ?? NO_AGENTS);
  // The older list of steps opens as the same chain on the canvas, and is saved as a drawn flow.
  const [a, setA] = useState<Automation>(() => (start.flow || !start.steps?.length ? start : { ...start, flow: stepsToFlow(start.steps), steps: undefined }));
  const set = (patch: Partial<Automation>): void => setA((x) => ({ ...x, ...patch }));
  // The builder keeps the working copy outside this component, so it outlives the page.
  const told = useRef(onChange);
  told.current = onChange;
  useEffect(() => told.current?.(a), [a]);
  const sch = a.schedule;
  const prov = providers.find((p) => p.id === a.provider);
  const pick = pickValue(a.provider, prov?.kind === 'acp' ? agentModel(prov, a.model) : a.model);
  /** An agent is on Auto only where Auto can sort its models, as in a thread: a new one may start on it, so it must be there to go back to. */
  const canAuto = useApp((s) => prov?.kind !== 'acp' || routable(s.settings.routing, prov, s.settings.pricedModels?.[prov.id], s.settings.agentGuess?.[prov.id]));
  const askMode = a.mode === 'default' || a.mode === 'plan';
  const autoOnOther = a.mode === 'auto' && prov?.kind !== 'claude';
  const missing = formMissing(a, { projects: projects.map((p) => p.id), agent: prov?.kind === 'acp', canvas: stepsFirst, now: Date.now() });
  /** Simple's form: what to do, when, where and which AI. The rest is under More options, closed. */
  const plain = useSimple() && !stepsFirst;
  const groups = modelGroups(providers, { current: { pid: a.provider, model: a.model } });
  const [every, setEvery] = useState(() => (sch.kind === 'interval' ? (sch.minutes % 60 === 0 ? { n: sch.minutes / 60, unit: 'h' } : { n: sch.minutes, unit: 'm' }) : { n: 1, unit: 'h' }));
  const applyEvery = (n: number, unit: string): void => {
    setEvery({ n, unit });
    set({ schedule: { kind: 'interval', minutes: Math.max(5, (n || 0) * (unit === 'h' ? 60 : 1)) } });
  };

  const fields = (
    <>
      <div className={cls('grid gap-3', stepsFirst ? 'grid-cols-1' : 'grid-cols-2')}>
        <div>
          <div className="mb-1 text-xs font-semibold text-white/80">Name</div>
          <input autoFocus className="input py-1.5 text-sm" placeholder="Morning check" value={a.name} onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold text-white/80">Project</div>
          <select className="input py-1.5 text-sm" value={a.projectId} onChange={(e) => set({ projectId: e.target.value })}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value={KIP}>Kip (his own folder)</option>
          </select>
        </div>
      </div>

      <div>
        <div className="mb-1 text-xs font-semibold text-white/80">{stepsFirst ? 'First, tell the agent' : 'What to do'}</div>
        <textarea rows={5} className="input resize-y py-2 text-sm" placeholder="Run the tests. If anything fails, fix it and explain what broke." value={a.prompt} onChange={(e) => set({ prompt: e.target.value })} />
        <div className={cls('mt-1 text-[11px] text-white/40', plain && 'hidden')}>
          <span className="font-mono">{'{{date}}'}</span> and <span className="font-mono">{'{{time}}'}</span> become the run&apos;s date and time; <span className="font-mono">{'{{event}}'}</span> becomes what started the run (a URL call, a PR, an error, changed files); <span className="font-mono">{'{{digest}}'}</span> becomes what your threads and automations did since the last run.
        </div>
      </div>


      <div>
        <div className="mb-1.5 text-xs font-semibold text-white/80">When</div>
        <GlassSegmented<Schedule['kind']>
          size="xs"
          value={sch.kind}
          onChange={(k) => {
            if (k === 'manual') set({ schedule: { kind: 'manual' } });
            else if (k === 'daily') set({ schedule: { kind: 'daily', time: '09:00', days: WEEKDAYS } });
            else if (k === 'once') set({ schedule: { kind: 'once', at: nextHour() } });
            else if (k === 'cron') set({ schedule: { kind: 'cron', expr: '0 9 1 * *' } });
            else applyEvery(every.n, every.unit);
          }}
          options={[
            { value: 'daily', label: 'At a time' },
            { value: 'interval', label: 'Every' },
            { value: 'once', label: 'Once' },
            ...(!plain || sch.kind === 'cron' ? [{ value: 'cron' as const, label: 'Cron' }] : []),
            // The builder's side panel is narrow: the short form there.
            { value: 'manual', label: plain && !a.event && !a.hook ? 'Only by hand' : a.event ? (stepsFirst ? 'On events' : 'Only on events') : stepsFirst ? 'By hand or URL' : 'Only by hand or URL' },
          ]}
        />
        {sch.kind === 'daily' && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <input type="time" className="input w-[120px] py-1.5 text-sm" value={sch.time} onChange={(e) => set({ schedule: { ...sch, time: e.target.value || '09:00' } })} />
            <span className="text-xs text-white/40">on</span>
            {DAYS.map((d, i) => {
              const on = sch.days.includes(i);
              return (
                <button
                  key={d}
                  onClick={() => set({ schedule: { ...sch, days: on ? sch.days.filter((x) => x !== i) : [...sch.days, i] } })}
                  className={cls('rounded-lg border px-2 py-1 text-xs font-semibold', on ? 'border-krypt-purple/50 bg-krypt-purple/20 text-white' : 'border-white/10 text-white/40 hover:text-white')}
                >
                  {d}
                </button>
              );
            })}
          </div>
        )}
        {sch.kind === 'interval' && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <input type="number" min={1} className="input w-[80px] py-1.5 text-sm" value={every.n} onChange={(e) => applyEvery(parseInt(e.target.value, 10) || 1, every.unit)} />
            <select className="input w-[110px] py-1.5 text-sm" value={every.unit} onChange={(e) => applyEvery(every.n, e.target.value)}>
              <option value="m">minutes</option>
              <option value="h">hours</option>
            </select>
            <span className="text-xs text-white/40">Five minutes at the least. The first run is one interval from now; Run now starts one at once. A run missed while Kip was closed starts soon after it opens.</span>
          </div>
        )}
        {sch.kind === 'once' && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2">
            <input type="datetime-local" className="input w-[230px] py-1.5 text-sm" value={localStamp(sch.at)} onChange={(e) => set({ schedule: { kind: 'once', at: e.target.value ? new Date(e.target.value).getTime() : nextHour() } })} />
            <span className={cls('text-xs', sch.at > Date.now() ? 'text-white/40' : 'text-amber-200/90')}>{sch.at > Date.now() ? 'Runs one time, then turns itself off.' : 'That moment has passed. Pick a later one.'}</span>
          </div>
        )}
        {sch.kind === 'cron' && (
          <div className="mt-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <input className="input w-[200px] py-1.5 font-mono text-sm" spellCheck={false} placeholder="0 9 1 * *" value={sch.expr} onChange={(e) => set({ schedule: { kind: 'cron', expr: e.target.value } })} />
              <span className={cls('text-xs', cronOk(sch.expr) ? 'text-white/40' : 'text-amber-200/90')}>{cronLine(sch.expr)}</span>
            </div>
            <div className="mt-1 text-[11px] text-white/40">Minute, hour, day of month, month, day of week (0 is Sunday), in this computer&apos;s time. Runs are at least five minutes apart.</div>
          </div>
        )}
      </div>

      {!plain && <EventEditor a={a} set={set} />}

      {/* One column in the builder's side panel: the model button is wider than half of it. */}
      <div className={cls('grid gap-3', stepsFirst ? 'grid-cols-1' : 'grid-cols-2')}>
        <div>
          <div className="mb-1 text-xs font-semibold text-white/80">Agent and model</div>
          <ModelMenu
            value={pick}
            groups={plain ? simpleGroups(groups, pick, modelNotes(useApp.getState().settings, providers)) : groups}
            auto={!canAuto && !a.auto ? undefined : { on: !!a.auto }}
            onChange={(v) => {
              // Auto keeps the model below as where it falls back to.
              if (v === AUTO) return set({ auto: true });
              const { pid, model } = parsePick(v);
              set({ provider: pid, model, auto: false });
            }}
          />
        </div>
        <div>
          <div className="mb-1 text-xs font-semibold text-white/80">Permissions</div>
          <select className="input py-1.5 text-sm" value={a.mode} onChange={(e) => set({ mode: e.target.value as PermissionMode })}>
            {(plain ? simpleModes(a.mode) : MODES).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}: {m.note}
              </option>
            ))}
          </select>
        </div>
      </div>
      {askMode && <div className="-mt-2 text-xs text-amber-200/90">Nobody is watching a scheduled run: in this mode it stops at its first edit or command and waits for you (you get a notification).</div>}
      {autoOnOther && <div className="-mt-2 text-xs text-amber-200/90">{plain ? 'With this model it may stop and ask you more often. The run waits until you answer.' : <>Auto mode&apos;s safety check is a Claude feature. With this model it may ask instead; Edit freely is the safer pick here.</>}</div>}
      {a.mode === 'bypassPermissions' && <div className="-mt-2 text-xs text-rose-200/90">Full access runs every command with nobody watching. {plain ? 'Best in a project you can restore, like one in git.' : 'Pair it with a worktree.'}</div>}

      <MoreOptions fold={plain} holds={moreSet(a)} startOpen={!!eventMissing(start.event)}>
      {plain && <EventEditor a={a} set={set} />}
      <PrecheckEditor a={a} set={set} />

      {!stepsFirst && toFlow && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] px-3.5 py-2.5">
          <div>
            <div className="text-sm font-semibold text-white">More steps after this one</div>
            <div className="text-xs text-krypt-muted">Open it as a workflow: checks, your approvals, conditions and more agent steps, drawn on a canvas.</div>
          </div>
          <button className={`${BTN} shrink-0 whitespace-nowrap`} onClick={() => toFlow(a)}>
            Open as a workflow
          </button>
        </div>
      )}
      <GoalEditor a={a} set={set} />

      {agents.length > 0 && a.projectId !== KIP && (
        <div className="flex items-center justify-between gap-4 rounded-xl border border-white/[0.06] px-3.5 py-2.5">
          <div>
            <div className="text-sm font-semibold text-white">Run as one of your agents</div>
            <div className="text-xs text-krypt-muted">Its instructions and skills go with every run. The model and mode above stay. With Keep one thread it is a standing agent: one conversation, run on this schedule.</div>
          </div>
          <select value={a.templateId ?? ''} onChange={(e) => set({ templateId: e.target.value || undefined })} className="rounded-lg border border-white/10 bg-black/40 px-2 py-1.5 text-xs text-white">
            <option value="">None</option>
            {agents.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            {a.templateId && !agents.some((t) => t.id === a.templateId) && <option value={a.templateId}>A removed agent</option>}
          </select>
        </div>
      )}

      <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.06] px-3.5">
        <label className="flex items-center justify-between gap-6 py-2.5">
          <div>
            <div className="text-sm font-semibold text-white">Its own worktree each run</div>
            <div className="text-xs text-krypt-muted">A fresh branch in a separate folder. Your project folder is never touched. Needs a git repository.</div>
          </div>
          <Toggle on={!!a.worktree} onChange={(v) => set({ worktree: v })} />
        </label>
        <label className="flex items-center justify-between gap-6 py-2.5">
          <div>
            <div className="text-sm font-semibold text-white">Keep one thread</div>
            <div className="text-xs text-krypt-muted">Every run continues the same conversation, so the agent remembers earlier runs. Off: a new thread each time.</div>
          </div>
          <Toggle on={a.threadPer === 'automation'} onChange={(v) => set({ threadPer: v ? 'automation' : 'run' })} />
        </label>
        {a.threadPer === 'automation' && (
          <label className="flex items-center justify-between gap-6 py-2.5">
            <div>
              <div className="text-sm font-semibold text-white">Clean context each run</div>
              <div className="text-xs text-krypt-muted">The thread keeps every run on screen, but each run starts a new session and sends none of the earlier ones. Off: the agent remembers earlier runs, and each run sends all of them again.</div>
            </div>
            <Toggle on={!!a.fresh} onChange={(v) => set({ fresh: v })} />
          </label>
        )}
        {a.threadPer === 'automation' && (
          <label data-when-busy className="flex items-center justify-between gap-6 py-2.5">
            <div>
              <div className="text-sm font-semibold text-white">Wait for a busy thread</div>
              <div className="text-xs text-krypt-muted">When a run is due and its thread is still working, hold the run and start it when the thread is free. Off: that run is skipped. A held run is dropped when the app closes.</div>
            </div>
            <Toggle on={a.whenBusy === 'wait'} onChange={(v) => set({ whenBusy: v ? 'wait' : undefined })} />
          </label>
        )}
        <label className="flex items-center justify-between gap-6 py-2.5">
          <div>
            <div className="text-sm font-semibold text-white">Start from a URL</div>
            <div className="text-xs text-krypt-muted">A local address other apps, scripts and CI can POST to. You get it after saving.</div>
          </div>
          <Toggle on={!!a.hook} onChange={(v) => set({ hook: v })} />
        </label>
        {sch.kind !== 'manual' && (
          <label className="flex items-center justify-between gap-6 py-2.5">
            <div>
              <div className="text-sm font-semibold text-white">Skip when nothing happened</div>
              <div className="text-xs text-krypt-muted">A scheduled run starts only if some thread or automation did something since the last one. For check-ins and digests.</div>
            </div>
            <Toggle on={!!a.quietSkip} onChange={(v) => set({ quietSkip: v })} />
          </label>
        )}
        {(sch.kind === 'daily' || sch.kind === 'once' || sch.kind === 'cron') && (
          <label className="flex items-center justify-between gap-6 py-2.5">
            <div>
              <div className="text-sm font-semibold text-white">Catch up on a missed run</div>
              <div className="text-xs text-krypt-muted">If the app was closed or the computer was asleep at run time, run once when it is back.</div>
            </div>
            <Toggle on={a.catchUp} onChange={(v) => set({ catchUp: v })} />
          </label>
        )}
      </div>

      <LimitsPart a={a} set={set} />
      <GrantsPart a={a} set={set} />
      </MoreOptions>
    </>
  );
  const actions = (
    <>
      <button disabled={!!missing} onClick={() => onDone({ ...a, name: a.name.trim(), prompt: a.prompt.trim(), ...(stepsFirst ? {} : { flow: undefined, steps: undefined }) })} className={BTN_PRIMARY}>
        Save
      </button>
      <button onClick={() => onDone(null)} className={cls(BTN, 'whitespace-nowrap')}>
        {cancel}
      </button>
      {missing && <span className={cls('self-center text-white/50', stepsFirst ? 'text-[11px]' : 'text-xs')}>{missing}</span>}
    </>
  );
  if (stepsFirst)
    return <FlowEditor a={a} set={set} startPanel={<div className="space-y-4 pb-2">{fields}</div>} startLine={a.event && sch.kind === 'manual' ? describeEvent(a.event) : describe(sch)} actions={actions} />;
  return (
    <div className="space-y-4">
      {fields}
      <div className="flex gap-2">{actions}</div>
    </div>
  );
}

type Setter = (patch: Partial<Automation>) => void;

/** Simple's fold for the rest of the form. Closed it still says what is set inside, and that is saved all the same. */
function MoreOptions({ fold, holds, startOpen, children }: { fold: boolean; holds: string[]; startOpen: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(startOpen);
  if (!fold) return <>{children}</>;
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-2 rounded-lg py-1.5 text-left hover:text-white">
        <Arrow className="h-4 w-4 shrink-0 text-white/50" />
        <span className="shrink-0 text-sm font-semibold text-white">More options</span>
        <span className="min-w-0 truncate text-xs text-krypt-muted">{holds.length ? `On: ${holds.join(', ')}` : 'More steps, events, limits and what it may do'}</span>
      </button>
      {open && children}
    </>
  );
}

function EventEditor({ a, set }: { a: Automation; set: Setter }) {
  const toast = useApp((s) => s.toast);
  const [keys, setKeys] = useState<{ github: boolean; sentry: boolean } | null>(null);
  const [token, setToken] = useState('');
  useEffect(() => void window.krypt.events.keys().then(setKeys), []);
  const ev = a.event;
  const kind = ev?.kind ?? 'none';
  const pick = (k: 'none' | EventTrigger['kind']): void =>
    set({
      event: k === 'none' ? undefined : k === 'github' ? { kind: 'github', repo: '', on: ['pr'] } : k === 'sentry' ? { kind: 'sentry', org: '', project: '' } : { kind: 'files', folder: '', pattern: '' },
    });
  const saveKey = (k: 'github' | 'sentry'): void =>
    void window.krypt.events.setKey(k, token.trim() || null).then((v) => {
      setKeys(v);
      setToken('');
      toast('ok', `Saved. ${kept()}.`);
    });
  const lbl = 'mb-0.5 text-[11px] text-white/45';
  return (
    <div>
      <div className="mb-1.5 text-xs font-semibold text-white/80">Also start on an event</div>
      <GlassSegmented<'none' | EventTrigger['kind']>
        size="xs"
        value={kind}
        onChange={pick}
        options={[
          { value: 'none', label: 'No' },
          { value: 'github', label: 'GitHub' },
          { value: 'sentry', label: 'Sentry' },
          { value: 'files', label: 'Files change' },
        ]}
      />
      {ev?.kind === 'github' && (
        <div className="mt-2.5 space-y-2">
          <div className="flex items-end gap-3">
            <label className="flex-1">
              <div className={lbl}>Repository</div>
              <input className="input py-1.5 font-mono text-xs" placeholder="owner/repo" value={ev.repo} onChange={(e) => set({ event: { ...ev, repo: e.target.value.trim() } })} />
            </label>
            {(['pr', 'issue', 'ci'] as const).map((o) => {
              const on = ev.on.includes(o);
              return (
                <button
                  key={o}
                  onClick={() => set({ event: { ...ev, on: on ? ev.on.filter((x) => x !== o) : [...ev.on, o] } })}
                  className={cls('rounded-lg border px-2 py-1.5 text-xs font-semibold', on ? 'border-krypt-purple/50 bg-krypt-purple/20 text-white' : 'border-white/10 text-white/40 hover:text-white')}
                >
                  {o === 'pr' ? 'New PRs' : o === 'issue' ? 'New issues' : 'Failed CI'}
                </button>
              );
            })}
          </div>
          <TokenRow has={!!keys?.github} placeholder="GitHub token (not needed when GitHub is linked under Connectors)" value={token} setValue={setToken} onSave={() => saveKey('github')} onClear={() => void window.krypt.events.setKey('github', null).then(setKeys)} note="No token: Kip uses the GitHub CLI's sign-in (gh auth login) if you have one." />
        </div>
      )}
      {ev?.kind === 'sentry' && (
        <div className="mt-2.5 space-y-2">
          <div className="grid grid-cols-3 gap-3">
            <label>
              <div className={lbl}>Organization</div>
              <input className="input py-1.5 font-mono text-xs" placeholder="my-org" value={ev.org} onChange={(e) => set({ event: { ...ev, org: e.target.value.trim() } })} />
            </label>
            <label>
              <div className={lbl}>Project</div>
              <input className="input py-1.5 font-mono text-xs" placeholder="web" value={ev.project} onChange={(e) => set({ event: { ...ev, project: e.target.value.trim() } })} />
            </label>
            <label>
              <div className={lbl}>Host (self-hosted only)</div>
              <input className="input py-1.5 font-mono text-xs" placeholder="sentry.io" value={ev.host ?? ''} onChange={(e) => set({ event: { ...ev, host: e.target.value.trim() || undefined } })} />
            </label>
          </div>
          <TokenRow has={!!keys?.sentry} placeholder="Sentry auth token (event:read, project:read)" value={token} setValue={setToken} onSave={() => saveKey('sentry')} onClear={() => void window.krypt.events.setKey('sentry', null).then(setKeys)} />
        </div>
      )}
      {ev?.kind === 'files' && (
        <div className="mt-2.5 grid grid-cols-2 gap-3">
          <label>
            <div className={lbl}>Folder (in the project; empty: all of it)</div>
            <input className="input py-1.5 font-mono text-xs" placeholder="docs" value={ev.folder} onChange={(e) => set({ event: { ...ev, folder: e.target.value } })} />
          </label>
          <label>
            <div className={lbl}>Only these files (globs, comma separated)</div>
            <input className="input py-1.5 font-mono text-xs" placeholder="*.md, src/api/**" value={ev.pattern ?? ''} onChange={(e) => set({ event: { ...ev, pattern: e.target.value } })} />
          </label>
          <div className="col-span-2 text-[11px] text-white/40">Waits for edits to settle, then runs at most once a minute. Changes made while an agent works in this folder don&apos;t count. node_modules, .git and build folders are skipped.</div>
        </div>
      )}
      {ev && ev.kind !== 'files' && <div className="mt-1.5 text-[11px] text-white/40">Looks every 2 minutes while the app is open. The first look only notes what is already there: only new ones start a run. New ones found in the same look share one run; {'{{event}}'} holds the details of each.</div>}
    </div>
  );
}

function TokenRow({ has, placeholder, value, setValue, onSave, onClear, note }: { has: boolean; placeholder: string; value: string; setValue: (v: string) => void; onSave: () => void; onClear: () => void; note?: string }) {
  return (
    <div>
      <div className="flex gap-2">
        <input type="password" className="input flex-1 py-1.5 text-xs" placeholder={has ? 'Token saved. Paste a new one to replace it.' : placeholder} value={value} onChange={(e) => setValue(e.target.value)} />
        <button disabled={!value.trim()} onClick={onSave} className={BTN}>
          Save token
        </button>
        {has && (
          <button onClick={onClear} className={BTN}>
            Remove
          </button>
        )}
      </div>
      {note && !has && <div className="mt-1 text-[11px] text-white/40">{note}</div>}
    </div>
  );
}

/** A command that runs first: no work, no run (and no tokens spent). Its output goes to the agent. */
function PrecheckEditor({ a, set }: { a: Automation; set: Setter }) {
  const p = a.precheck;
  return (
    <div className="rounded-xl border border-white/[0.06] px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-6">
        <div>
          <div className="text-sm font-semibold text-white">Check first</div>
          <div className="text-xs text-krypt-muted">A command runs in the project folder before each scheduled run. If it fails, or prints the same as last time, the run is skipped and costs nothing.</div>
        </div>
        <Toggle on={!!p} onChange={(v) => set({ precheck: v ? { command: '', changed: true } : undefined })} />
      </div>
      {p && (
        <div className="mt-2 space-y-2">
          <input className="input py-1.5 font-mono text-xs" placeholder="gh pr list --search review-requested:@me --json number,title" value={p.command} onChange={(e) => set({ precheck: { ...p, command: e.target.value } })} />
          <label className="flex items-center justify-between gap-6">
            <span className="text-xs text-white/60">Skip when its output is the same as last time</span>
            <Toggle on={p.changed} onChange={(v) => set({ precheck: { ...p, changed: v } })} />
          </label>
          <div className="text-[11px] text-white/40">
            Exit 0 means there is work. Its output goes to the agent: put <span className="font-mono text-white/60">{'{{check}}'}</span> in the prompt where it belongs, or it goes at the end. Running it by hand always runs.
          </div>
          {a.precheckNote && <div className="text-[11px] text-white/45">{a.precheckNote}</div>}
        </div>
      )}
    </div>
  );
}

/** A workflow: what a run does after its prompt, one step after another in the same thread. */
function GoalEditor({ a, set }: { a: Automation; set: Setter }) {
  const g = a.goal;
  return (
    <div className="rounded-xl border border-white/[0.06] px-3.5 py-2.5">
      <label className="flex items-center justify-between gap-6">
        <div>
          <div className="text-sm font-semibold text-white">Work toward a goal</div>
          <div className="text-xs text-krypt-muted">When a run ends short of it, the agent is sent back to keep at it, up to a number of tries.</div>
        </div>
        <Toggle on={!!g} onChange={(v) => set({ goal: v ? { text: '', attempts: 3 } : undefined })} />
      </label>
      {g && (
        <div className="mt-2.5 space-y-2">
          <input className="input py-1.5 text-sm" placeholder="All tests pass and the build is green." value={g.text} onChange={(e) => set({ goal: { ...g, text: e.target.value } })} />
          <div className="flex gap-3">
            <label className="flex-1">
              <div className="mb-0.5 text-[11px] text-white/45">Check command (optional: exit code 0 means met)</div>
              <input className="input py-1.5 font-mono text-xs" placeholder="npm test" value={g.check ?? ''} onChange={(e) => set({ goal: { ...g, check: e.target.value || undefined } })} />
            </label>
            <label className="w-[110px]">
              <div className="mb-0.5 text-[11px] text-white/45">Tries</div>
              <input type="number" min={1} max={10} className="input py-1.5 text-sm" value={g.attempts} onChange={(e) => set({ goal: { ...g, attempts: Math.min(10, Math.max(1, parseInt(e.target.value, 10) || 1)) } })} />
            </label>
          </div>
          <div className="text-[11px] text-white/40">{g.check ? 'The command runs in the run’s folder after each try.' : 'No command: the agent says whether it met the goal, and you can read why.'}</div>
        </div>
      )}
    </div>
  );
}

/**
 * Grants: what this automation's runs may do beyond reading. A test run reads for real, makes no call
 * that changes anything, and lists what it wanted, each a click away from being granted.
 */
function GrantsPart({ a, set }: { a: Automation; set: Setter }) {
  const saved = useApp((s) => s.automations.find((x) => x.id === a.id));
  const toast = useApp((s) => s.toast);
  const g = a.grants ?? { on: false, list: [] };
  const put = (list: Grant[]): void => set({ grants: { on: g.on, list } });
  const has = (tool: string, match: string): boolean => g.list.some((x) => x.tool === tool && x.match === match);
  const testing = !!saved?.runs.some((r) => r.trigger === 'test' && (r.status === 'running' || r.status === 'waiting'));
  // An agent with its own tools is held through its own ask-first mode (acp.hold); one with none is refused.
  const otherAgent = useApp((s) => s.providers.find((p) => p.id === a.provider)?.kind === 'acp');
  const wanted = saved?.wanted ?? [];
  const test = (): void => void window.krypt.testAutomation(a.id).then((err) => toast(err ? 'warn' : 'ok', err ?? 'Test run started in a thread of its own. What it wants to do shows up here.'));
  return (
    <div className="rounded-xl border border-white/[0.06] px-3.5 py-2.5">
      <label className="flex items-center justify-between gap-6">
        <div>
          <div className="text-sm font-semibold text-white">Only what is granted</div>
          <div className="text-xs text-krypt-muted">Its runs read freely, and change things only as listed below; anything else is refused and logged. An agent with its own tools (Codex, Gemini CLI) runs in its ask-first mode, so this holds for what it asks about.</div>
        </div>
        <Toggle on={g.on} onChange={(v) => set({ grants: { on: v, list: g.list } })} />
      </label>
      <div className="mt-2.5 space-y-1.5">
        {g.list.map((x, i) => (
          <div key={i} className="flex items-center gap-2">
            <input className="input w-[150px] py-1 font-mono text-xs" placeholder="Bash" value={x.tool} onChange={(e) => put(g.list.map((y, j) => (j === i ? { ...y, tool: e.target.value } : y)))} />
            <input className="input min-w-0 flex-1 py-1 font-mono text-xs" placeholder="the command (npm test, or npm test * for any flags), a folder, a site, or empty for any" value={x.match} onChange={(e) => put(g.list.map((y, j) => (j === i ? { ...y, match: e.target.value } : y)))} />
            <button onClick={() => put(g.list.filter((_y, j) => j !== i))} className="rounded-lg p-1 text-white/40 hover:bg-white/10 hover:text-white" title="Remove">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {g.list.length > 0 && (
          <div className="text-[11px] leading-relaxed text-white/35">
            A command grant covers exactly that command; end it with * (npm test *) to cover anything after it, every flag included, and some flags write files or run programs (git log --output=), so star only commands you would let do anything. A grant on a connector tool covers the whole call once its words equal one of the call's values. A chained line (a &amp;&amp; b, a | b) needs a grant for each part, and anything beyond plain commands (a command inside another, output written to a file) needs a grant with no words. A grant on Write or Edit names a folder, one on WebFetch a site (example.com).
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button onClick={() => put([...g.list, { tool: '', match: '' }])} className={BTN}>
            Add a grant
          </button>
          <button onClick={test} disabled={!saved || testing} className={BTN} title="Runs the saved automation once. It reads for real; every call that could change something is refused and noted.">
            {testing ? 'Test run going…' : 'Test run'}
          </button>
          {!saved && <span className="text-[11px] text-white/40">Save first: a test run uses the saved automation.</span>}
          {saved && otherAgent && <span className="text-[11px] text-white/40">This agent is held through its own ask-first mode. What it runs without asking there is not held.</span>}
        </div>
      </div>
      {wanted.length > 0 && (
        <div className="mt-3 border-t border-white/[0.06] pt-2.5">
          <div className="mb-1.5 text-xs text-white/55">The last test run wanted to:</div>
          <div className="space-y-1">
            {wanted.map((w, i) => (
              <div key={i} className="flex items-center gap-2 text-xs">
                <span className="w-[110px] shrink-0 truncate font-mono text-white/70">{w.tool}</span>
                <span className="min-w-0 flex-1 truncate text-white/50" title={w.line}>
                  {w.match ? <span className="font-mono text-white/75">{w.match}</span> : 'any call'} · {w.line}
                  {w.n > 1 ? ` (${w.n} times)` : ''}
                </span>
                {has(w.tool, w.match) ? (
                  <span className="shrink-0 text-[11px] text-emerald-200/80">granted</span>
                ) : (
                  <button onClick={() => put([...g.list, { tool: w.tool, match: w.match }])} className="shrink-0 rounded-lg border border-white/10 px-2 py-0.5 text-[11px] font-semibold text-white/80 hover:bg-white/[0.07]">
                    Grant
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="mt-1.5 text-[11px] text-white/35">A grant covers exactly what is shown; a * at the end covers anything after it. Save to keep what you granted.</div>
        </div>
      )}
    </div>
  );
}

function LimitsPart({ a, set }: { a: Automation; set: Setter }) {
  const defaults = useApp((s) => s.settings.runLimits);
  return (
    <div className="rounded-xl border border-white/[0.06] px-3.5 py-2.5">
      <label className="flex items-center justify-between gap-6">
        <div>
          <div className="text-sm font-semibold text-white">Its own limits</div>
          <div className="text-xs text-krypt-muted">
            Off: the defaults from Settings, Rules ({defaults.minutes ? `${defaults.minutes} min` : 'no time limit'}, {defaults.tools ? `${defaults.tools} tool calls` : 'no call limit'}, {defaults.usd ? cash(`$${defaults.usd}`) : 'no spending limit'}).
          </div>
        </div>
        <Toggle on={!!a.limits} onChange={(v) => set({ limits: v ? { ...defaults } : undefined })} />
      </label>
      {a.limits && (
        <div className="mt-2.5">
          <LimitsEditor value={a.limits} onChange={(v) => set({ limits: v })} />
        </div>
      )}
    </div>
  );
}
