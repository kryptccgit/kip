import { useEffect, useState } from 'react';
import { Check, ChevronRight, Loader2 } from 'lucide-react';
import { KIP, type ClaudeAccount } from '@shared/types';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { GlassSegmented } from './glass/GlassSegmented';

// The parts of Simple that sit outside Settings: the switch, the getting-started list on the welcome screen, and the
// starter tasks in an empty thread (src/lib/simple.ts says what Simple is).

/** Simple or Advanced. Used at the top of Settings and in the first-run guide. */
export function ExperienceSwitch({ size = 'sm' }: { size?: 'xs' | 'sm' }) {
  const value = useApp((s) => (s.settings.experience === 'simple' ? 'simple' : 'advanced'));
  const save = useApp((s) => s.saveSettings);
  return (
    <GlassSegmented
      size={size}
      value={value}
      onChange={(v) => {
        void save({ experience: v });
        // The guided page is Simple's home in Settings; Advanced opens on the Overview.
        const s = useApp.getState();
        if (s.showSettings) s.setSettingsTab('overview');
      }}
      options={[
        { value: 'simple', label: 'Simple', title: 'The choices most people need, explained. Everything else stays as it is.' },
        { value: 'advanced', label: 'Advanced', title: 'Every setting, every control.' },
      ]}
    />
  );
}

/** The Claude sign-in, asked once per window: the answer comes from starting a Claude Code process (no prompt). */
let account: Promise<ClaudeAccount> | null = null;
/** Every place that shows the sign-in: told when it is read again, so a sign-in in one shows in all. */
const watchers = new Set<() => void>();
/** A fresh reading from elsewhere (the sign-in window): every `useClaudeAccount` shows it. */
export function setClaudeAccount(a: ClaudeAccount): void {
  account = Promise.resolve(a);
  for (const w of [...watchers]) w();
}
/** The sign-in as last read here, or read now when nothing has asked yet. */
export const claudeAccountNow = (): Promise<ClaudeAccount> =>
  (account ??= window.krypt.claudeAccount().catch((e: Error) => ({ found: false, signedIn: false, plan: null, via: null, error: e.message })));
export function useClaudeAccount(): [ClaudeAccount | null, () => void] {
  const [acct, setAcct] = useState<ClaudeAccount | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => {
    const again = (): void => setN((x) => x + 1);
    watchers.add(again);
    return () => void watchers.delete(again);
  }, []);
  useEffect(() => {
    let live = true;
    void claudeAccountNow().then((a) => live && setAcct(a));
    return () => {
      live = false;
    };
  }, [n]);
  return [
    acct,
    () => {
      account = null;
      setAcct(null);
      for (const w of [...watchers]) w();
    },
  ];
}

/**
 * A Claude turn's cost on a Claude plan sign-in is what the same work would cost on the API, not a bill: say so.
 * True for work on Claude itself when Claude Code is signed in with a plan (not an API key). `provider`: what that work
 * ran on, not what its thread is on now (planCost.ts).
 */
export function usePlanCost(provider: string | undefined): boolean {
  const [acct] = useClaudeAccount();
  return (provider ?? 'claude') === 'claude' && acct?.via === 'plan';
}
export const PLAN_COST_NOTE = 'Your Claude plan covers this. It is what the same work would cost at API prices, shown so you can compare.';

/** Whether something other than Claude can answer: free models with a service on, or a model server with a key or models. */
export function useOthersReady(): { free: boolean; other: boolean } {
  const providers = useApp((s) => s.providers);
  const free = providers.some((p) => p.id === 'free' && p.enabled && (p.models ?? []).some((m) => m !== 'auto'));
  const other = providers.some((p) => p.id !== 'claude' && p.id !== 'free' && p.enabled && (p.kind === 'acp' || p.hasKey || (p.models?.length ?? 0) > 0));
  return { free, other };
}

/** The welcome screen's list in Simple: three steps that tick themselves off from what is really there. */
export function GettingStarted() {
  const projects = useApp((s) => s.projects);
  const sent = useApp((s) => s.threads.some((t) => t.projectId !== KIP && !t.side && (!!t.sessionId || t.costUsd > 0)));
  const addProject = useApp((s) => s.addProject);
  const [acct] = useClaudeAccount();
  const { free, other } = useOthersReady();
  const answers = !!acct?.signedIn || free || other;
  const steps = [
    {
      done: answers,
      busy: acct === null && !free && !other,
      title: 'Something to answer you',
      note: answers ? (acct?.signedIn ? `Claude is signed in${acct.plan ? ` (${acct.plan})` : ''}.` : free ? 'Free models are on.' : 'A model is set up.') : 'Set up the agent or model you already use, or turn on free models. Free needs no card.',
      action: answers ? undefined : { label: 'Set it up', run: () => useApp.getState().setShowOnboarding(true) },
    },
    {
      done: projects.length > 0,
      title: 'A folder to work in',
      note: projects.length ? (projects.some((p) => !p.scratch) ? `${projects.filter((p) => !p.scratch).at(-1)!.name} is open.` : 'Scratch, for now. Open a folder when you have a project.') : 'The project the agent reads and changes. Pick any folder.',
      action: projects.length ? undefined : { label: 'Open a folder', run: () => void addProject() },
    },
    {
      done: sent,
      title: 'Your first task',
      note: sent ? 'Done. Every thread is in the sidebar.' : 'Say what you want in the box above, in plain words.',
      action: undefined,
    },
  ];
  const left = steps.filter((s) => !s.done).length;
  // Only while nothing can answer: with an AI on, the box above says it all.
  if (answers || (acct === null && !free && !other)) return null;
  return (
    <div className="no-drag mt-7 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4">
      <div className="flex items-baseline justify-between">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Getting started</div>
        <div className="text-[11px] text-white/40">{3 - left} of 3 done</div>
      </div>
      <div className="mt-3 space-y-2">
        {steps.map((s, i) => (
          <div key={s.title} className="flex items-center gap-3">
            <span className={cls('flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold', s.done ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200' : 'border-white/15 text-white/50')}>
              {s.done ? <Check className="h-3.5 w-3.5" /> : s.busy ? <Loader2 className="h-3 w-3 animate-spin" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <div className={cls('text-sm font-semibold', s.done ? 'text-white/60' : 'text-white')}>{s.title}</div>
              <div className="text-xs text-white/50">{s.note}</div>
            </div>
            {s.action && (
              <button onClick={s.action.run} className="krypt-btn-ghost flex shrink-0 items-center gap-1 rounded-lg border px-3 py-1.5 text-xs font-semibold text-white/90">
                {s.action.label} <ChevronRight className="h-3 w-3" />
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

