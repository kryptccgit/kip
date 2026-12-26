import type { FreeState } from '@shared/free';
import { FreeKeys } from './FreeKeys';
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, Download, FolderPlus, Gauge, Loader2, Play, RefreshCw, Sparkles } from 'lucide-react';
import { startsOnAuto } from '@shared/agentTiers';
import { DEFAULT_CLAUDE, firstModel, KIP, type AiFound, type ClaudeAccount, type ProviderView } from '@shared/types';
import { useApp } from '../state/store';
import { Head } from '../kip/Head';
import { anyAi } from '../lib/begin';
import { GUIDE_VIDEO } from '../lib/links';
import { cls } from '../lib/format';
import { simpleModes } from '../lib/simple';
import { GlassButton } from './glass/GlassButton';
import { ClaudeSignInButton } from './ClaudeSignIn';
import { QuickStart } from './QuickStart';
import { ServiceLogo } from './ServiceLogo';
import { Toggle, useEscape } from './ui';

// The first-run guide, full screen, a page at a time.
// Welcome and style, what this computer already has (aiscan.ts looks; the person ticks what to add, and Next adds it),
// the main AI for threads and for Kip, how much it may do, and Kip with Begin. Threads without a project have the Kip
// Agent folder, and the last page can open one. Shown once on a fresh install, once on an installed copy's first start;
// Settings, General brings it back. For a day a one-button screen (QuickStart) stood in front of it: too little (the
// owner, 2026-12-22: "its way to far, i liked what we used to have"). It is left for the two places where only an AI is
// missing: leaving without having picked one, and Send on Home with nothing set up.

const PAGES = ['Welcome', 'Your AI', 'Main AI', 'Permissions', 'Begin'] as const;

export function Onboarding() {
  const ready = useApp((s) => s.ready);
  const done = useApp((s) => s.settings.onboarded);
  const fresh = useApp((s) => s.projects.length === 0 && s.threads.filter((t) => t.projectId !== KIP).length === 0);
  const forced = useApp((s) => s.showOnboarding);
  const installed = useApp((s) => s.guideNow);
  // Decided once: adding the first project mid-guide must not close it.
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    if (!ready || open !== null) return;
    const show = (!done && fresh) || installed;
    setOpen(show);
    // The rest of the app asks the store whether the guide is up (the note about an update waits for it).
    if (show) useApp.getState().setShowOnboarding(true);
  }, [ready, done, fresh, installed, open]);
  useEffect(() => {
    if (forced) setOpen(true);
  }, [forced]);
  if (!open) return null;
  return createPortal(
    <Guide
      close={(tour) => {
        setOpen(false);
        useApp.getState().setShowOnboarding(false);
        void useApp.getState().saveSettings({ onboarded: true, installGuided: true });
        // The quick tour, when asked for on the last page, after the home screen has drawn.
        if (tour) setTimeout(() => useApp.getState().setShowTour(true), 700);
      }}
    />,
    document.body,
  );
}

/** Can it answer now? Claude signed in, an agent turned on, a model server with a key or with models found on it, free models with a model. */
const usable = (p: ProviderView, acct: ClaudeAccount | null): boolean =>
  p.id === 'claude' ? !!acct?.signedIn : p.enabled && !p.keyRefused && (p.kind === 'acp' || p.hasKey || (p.models ?? []).some((m) => m !== 'auto'));
/** What can be the main AI. */
const canLead = (p: ProviderView, acct: ClaudeAccount | null): boolean => usable(p, acct) && (p.kind !== 'endpoint' || p.id === 'free' || (p.models ?? []).length > 0);
const modelOf = (p: ProviderView): string => (p.id === 'claude' ? DEFAULT_CLAUDE : p.kind === 'acp' ? '' : p.id === 'free' ? 'auto' : firstModel(p));
/** Start new threads on this one. */
const leadWith = (p: ProviderView): Promise<void> => {
  const { settings, saveSettings } = useApp.getState();
  // Run again and the same one picked: the model chosen for it since stays, while it is still there.
  if (settings.onboarded && settings.defaultProvider === p.id && (p.kind === 'endpoint' ? (p.models ?? []).includes(settings.defaultModel) : p.kind === 'acp' || !!settings.defaultModel)) return Promise.resolve();
  // Auto model for new threads, on Claude and on agents alike, on a first setup: an agent whose models it can't tell apart
  // yet starts on its own pick (store.createThread). A model server has nothing to choose between until it is set up.
  // Run again, Auto stays as the person has it: what can't use it never starts on it (startsOnAuto).
  const auto = settings.onboarded ? {} : { routing: { ...settings.routing, ...(p.kind === 'endpoint' ? { newThreads: false } : { enabled: true, newThreads: true }) } };
  return saveSettings({ defaultProvider: p.id, defaultModel: modelOf(p), ...auto });
};
/** One AI and no more: threads and Kip both take it, as the Main AI page would set, and the page is not shown. */
async function onlyOne(acct: ClaudeAccount | null): Promise<boolean> {
  // The sign-in is still being read: the page waits for it, this does not.
  if (!acct) return false;
  const s = useApp.getState();
  const ready = s.providers.filter((p) => canLead(p, acct));
  if (ready.length !== 1) return false;
  const p = ready[0];
  if (s.settings.defaultProvider !== p.id || !s.settings.onboarded) await leadWith(p);
  // Run again with Kip on this very one: the model picked for him stays.
  if (s.settings.kipProvider && !(s.settings.onboarded && s.settings.kipProvider === p.id)) await s.saveSettings({ kipProvider: undefined, kipModel: undefined });
  const kip = s.threads.find((t) => t.projectId === KIP);
  if (kip && !kip.sessionId && kip.provider !== p.id) await window.krypt.setProvider(kip.id, p.id, modelOf(p));
  return true;
}
const titleOf = (p: ProviderView): string => p.name;

/** The first screen's one button: turn it on, start threads and Kip on it. */
async function startWith(r: AiFound): Promise<void> {
  const K = window.krypt;
  if (r.kind === 'free') {
    const f = await K.free.check('kilo');
    if (!f.ok) throw new Error(`The free models did not answer: ${f.message}`);
    // A server on this computer is read again even when on: its saved list may name a model that is gone. So is an
    // agent whose program is missing (`get`): adding it is what downloads that.
  } else if (r.id !== 'claude' && (!r.on || r.kind === 'local' || !!r.get)) await K.aiAdd([r.id]);
  const s = useApp.getState();
  const now = (await K.boot()).providers;
  s.setProviders(now);
  const p = now.find((x) => x.id === r.id);
  if (!p) throw new Error(`${r.name} could not be turned on.`);
  if (p.kind === 'endpoint' && p.id !== 'free' && !modelOf(p)) throw new Error(`${p.name} is not answering or has no model. Start it, then try again.`);
  await leadWith(p);
  // Simple or Advanced is left alone: a new install is in Simple already (Guide), and a pick of Advanced stands. Run
  // again later, what Kip has of his own stays too.
  const own = s.settings.onboarded && !!s.settings.kipProvider;
  if (!own) await s.saveSettings({ kipProvider: undefined, kipModel: undefined });
  const kip = s.threads.find((t) => t.projectId === KIP);
  if (!own && kip && !kip.sessionId && kip.provider !== p.id) await K.setProvider(kip.id, p.id, modelOf(p));
}

function Guide({ close }: { close: (tour?: boolean) => void }) {
  const [page, setPage] = useState(0);
  const providers = useApp((s) => s.providers);
  const lead = useApp((s) => s.settings.defaultProvider);
  // The settings name Claude before anybody chose: on a first setup nothing counts as the main AI until the person picks.
  const [first] = useState(() => !useApp.getState().settings.onboarded);
  const [picked, setPicked] = useState(!first);
  // Set up before, and nothing here can answer (Send on Home brought them): the one question is which AI.
  const [quick, setQuick] = useState(() => {
    const s = useApp.getState();
    return !first && !anyAi(s.providers, s.claudeFound || !!s.settings.claudePath);
  });
  // Leaving a first setup without a pick asks the one question that matters, which AI: once, only when one here can
  // answer, and with a way past it. Skip means skip.
  const [asked, setAsked] = useState(false);
  const leave = (): void => {
    if (picked || quick || asked || !providers.some((p) => canLead(p, acct))) return close();
    setAsked(true);
    setQuick(true);
  };
  useEscape(() => (first && quick && !asked ? undefined : leave()));
  const [acct, setAcct] = useState<ClaudeAccount | null>(null);
  const checkClaude = (): void => {
    window.krypt.claudeAccount().then(setAcct, (e: Error) => setAcct({ found: false, signedIn: false, plan: null, via: null, error: e.message }));
  };
  useEffect(checkClaude, []);
  // A new install starts in Simple unless the person picks Advanced; skipping the guide keeps it.
  useEffect(() => {
    const st = useApp.getState().settings;
    if (!st.experience && !st.onboarded) void useApp.getState().saveSettings({ experience: 'simple' });
  }, []);

  const last = page === PAGES.length - 1;
  // Leaving "Your AI" adds what is ticked there. It was a button of its own, and Next went past it: the next page then
  // did not offer the agents the person had just seen ticked.
  const adder = useRef<(() => Promise<boolean>) | null>(null);
  const [adding, setAdding] = useState(false);
  // Next waits for the scan: nothing is ticked before it is back, so the AIs that are here would be passed over.
  const [scanning, setScanning] = useState(true);
  const next = async (): Promise<void> => {
    if (page === 1 && adder.current) {
      setAdding(true);
      const ok = await adder.current().finally(() => setAdding(false));
      if (!ok) return;
    }
    if (page === 1) {
      const only = await onlyOne(acct);
      setSkipMain(only);
      if (only) setPicked(true);
      return setPage(only ? 3 : 2);
    }
    setPage(page + 1);
  };
  // With one AI there is nothing to pick: the page is left out. That is known only after "Your AI", so Main AI counts as
  // part of that step: a page of its own made the count go from "2 of 5" to "3 of 4".
  const [skipMain, setSkipMain] = useState(false);
  const steps = PAGES.filter((name) => name !== 'Main AI');
  const nth = page < 2 ? page : page - 1;
  const leads = providers.filter((p) => canLead(p, acct));
  const needsPick = page === 2 && leads.length > 0 && !(picked && leads.some((p) => p.id === lead));

  if (quick)
    return (
      <div role="dialog" aria-modal="true" aria-label="Set up Kip" className="fixed inset-0 z-[95] flex flex-col bg-[#07070a] text-white">
        <div className="drag h-10 shrink-0" />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <QuickStart start={(r) => startWith(r).then(() => close())} more={() => setQuick(false)} recheck={checkClaude} close={first && !asked ? undefined : () => close()} closeLabel={first ? 'Skip for now' : undefined} />
        </div>
      </div>
    );

  return (
    <div role="dialog" aria-modal="true" aria-label="Set up Kip" data-guide={page + 1} className="fixed inset-0 z-[95] flex flex-col bg-[#07070a] text-white">
      {/* The window's drag strip: the guide covers the whole window, so it carries its own. Clear of the window's buttons on the right. */}
      <div className="drag flex h-10 shrink-0 items-center gap-2 px-6 pr-40">
        {steps.map((name, i) => (
          <div key={name} className={cls('h-1 rounded-full transition-all', i === nth ? 'w-10 bg-krypt-gradient' : i < nth ? 'w-6 bg-white/50' : 'w-6 bg-white/15')} />
        ))}
        <div className="ml-2 text-[11px] uppercase tracking-[0.18em] text-white/40">
          {nth + 1} of {steps.length} · {PAGES[page]}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div key={page} className="mx-auto flex min-h-full w-full max-w-[920px] animate-fade-in flex-col justify-center px-10 py-10">
          {page === 0 && <WelcomePage />}
          {page === 1 && <ScanPage acct={acct} recheck={checkClaude} adder={adder} onScanning={setScanning} />}
          {page === 2 && <MainPage acct={acct} picked={picked} onPick={() => setPicked(true)} />}
          {page === 3 && <PermissionsPage />}
          {page === 4 && <BeginPage begin={close} canTune={leads.length > 0} />}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-4 border-t border-white/[0.06] px-10 py-5">
        {page > 0 && (
          <button onClick={() => setPage(page === 3 && skipMain ? 1 : page - 1)} className="flex items-center gap-1.5 rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-white/75 hover:bg-white/[0.06]">
            <ArrowLeft className="h-4 w-4" /> Back
          </button>
        )}
        {!last && (
          <button onClick={leave} className="text-sm text-white/40 hover:text-white/75">
            Skip setup
          </button>
        )}
        {/* Kept in place on the last page, so the bar does not change its height. */}
        <div className={cls('ml-auto', last && 'invisible')}>
          <GlassButton variant="primary" onClick={() => void next()} disabled={adding || needsPick || (page === 1 && scanning)} className="flex items-center gap-2 px-7 py-3 text-sm font-semibold">
            {adding && <Loader2 className="h-4 w-4 animate-spin" />}
            {adding ? 'Adding…' : page === 0 ? 'Get started' : needsPick ? 'Pick one' : 'Next'}
          </GlassButton>
        </div>
      </div>
    </div>
  );
}

function Title({ kicker, children, note }: { kicker?: string; children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="mb-8">
      {kicker && <div className="mb-3 text-xs font-semibold uppercase tracking-[0.22em] text-white/40">{kicker}</div>}
      <h1 className="text-4xl font-bold tracking-tight text-white">{children}</h1>
      {note && <p className="mt-3 max-w-[640px] text-base leading-relaxed text-white/60">{note}</p>}
    </div>
  );
}

function Choice({ on, onClick, title, note, badge }: { on: boolean; onClick: () => void; title: React.ReactNode; note: string; badge?: string }) {
  return (
    // A column: a button centres its words by itself, so beside a longer card the title sat lower.
    <button onClick={onClick} className={cls('flex flex-col rounded-2xl border p-5 text-left transition', on ? 'border-white/40 bg-white/[0.07]' : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]')}>
      <div className="flex items-center gap-2 text-base font-semibold text-white">
        {title}
        {badge && <span className="rounded-full bg-krypt-purple/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-violet-200">{badge}</span>}
        {on && <Check className="ml-auto h-4 w-4 text-emerald-300" />}
      </div>
      <div className="mt-2 text-sm leading-relaxed text-white/55">{note}</div>
    </button>
  );
}

function WelcomePage() {
  const experience = useApp((s) => s.settings.experience);
  const save = useApp((s) => s.saveSettings);
  return (
    <>
      <div className="mb-10 flex items-center gap-5">
        <img src="./krypt.png" alt="" className="h-20 w-20" onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')} />
        <div>
          <div className="text-5xl font-bold tracking-tight">
            <span className="text-krypt-brand">Kip</span> Agent
          </div>
          <div className="mt-2 text-lg text-white/60">Runs the AI you already have. Every read, edit and command in front of you.</div>
        </div>
      </div>
      {GUIDE_VIDEO && (
        <button data-guide-video onClick={() => void window.krypt.openExternal(GUIDE_VIDEO)} className="group mb-10 flex w-full items-center gap-5 rounded-2xl border border-krypt-purple/30 bg-krypt-purple/[0.08] p-5 text-left transition hover:border-krypt-purple/60 hover:bg-krypt-purple/[0.14]">
          <span className="relative block aspect-video w-52 shrink-0 overflow-hidden rounded-xl border border-white/10">
            <img src="./guide.jpg" alt="" className="h-full w-full object-cover" />
            <span className="absolute bottom-2 right-2 flex h-9 w-9 items-center justify-center rounded-full bg-krypt-gradient shadow-lg transition group-hover:scale-110">
              <Play className="ml-0.5 h-4 w-4 fill-white text-white" />
            </span>
          </span>
          <span className="min-w-0">
            <span className="block text-lg font-semibold text-white">Watch the guide</span>
            <span className="mt-0.5 block text-sm text-white/55">Everything Kip does, start to finish, in one video. Opens in your browser. You can watch it later from Help.</span>
          </span>
        </button>
      )}
      <div className="mb-4 text-sm font-semibold uppercase tracking-[0.18em] text-white/40">How do you want it?</div>
      <div className="grid grid-cols-2 gap-4">
        <Choice on={experience === 'simple'} onClick={() => void save({ experience: 'simple' })} title="Simple" badge="New to agents" note="The choices that matter, in plain words. Presets, free models, starter tasks, and every approval says what yes does." />
        <Choice on={experience === 'advanced'} onClick={() => void save({ experience: 'advanced' })} title="Advanced" note="Every setting and control: effort, rules, worktrees, automations, terminals, side chats, teams." />
      </div>
      <p className="mt-4 text-sm text-white/40">Switch any time at the top of Settings. Switching changes what you see, never what you set.</p>
    </>
  );
}

// Page two: the scan. Everything it found is listed with a tick; on a first setup what is ready and not yet on is ticked for you.
// Next turns on the ticked ones, and stays here when something went wrong. Free models are ticked only when nothing else can answer: turning them on is
// the one call outside this computer (Kilo Gateway's list), and their card says they may keep what is typed.
function ScanPage({ acct, recheck, adder, onScanning }: { acct: ClaudeAccount | null; recheck: () => void; adder: MutableRefObject<(() => Promise<boolean>) | null>; onScanning: (on: boolean) => void }) {
  const setProviders = useApp((s) => s.setProviders);
  const [rows, setRows] = useState<AiFound[] | null>(null);
  useEffect(() => onScanning(rows === null), [rows, onScanning]);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  // Run again, nothing is ticked for them: what is off may have been turned off, and Next would turn it on again.
  const [first] = useState(() => !useApp.getState().settings.onboarded);
  const simple = useApp((s) => s.settings.experience === 'simple');
  const scan = (): void => {
    setRows(null);
    setMsg(null);
    window.krypt.aiScan().then(
      (r) => {
        setRows(r);
        const mine = r.filter((x) => first && x.kind !== 'claude' && x.kind !== 'free' && x.ready && !x.on && !x.trace).map((x) => x.id);
        // Nothing here can answer: free models are ticked, or a beginner's Next would lead to a page with nothing on it.
        const none = first && !r.some((x) => x.kind !== 'free' && x.ready && !x.trace) && r.some((x) => x.id === 'free' && !x.on);
        setTicked(new Set(none ? ['free'] : mine));
      },
      (e: Error) => {
        setRows([]);
        setMsg(e.message);
      },
    );
  };
  useEffect(scan, []);
  const toggle = (id: string): void =>
    setTicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const [free, setFree] = useState<FreeState | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  useEffect(() => void window.krypt.free.state().then(setFree), [rows]);
  const add = async (): Promise<boolean> => {
    if (!ticked.size) return true;
    setBusy(true);
    setMsg(null);
    let ok = true;
    // One at a time: a download that fails leaves the others added.
    for (const id of ticked) {
      try {
        if (id === 'free') {
          const r = await window.krypt.free.check('kilo');
          if (!r.ok) throw new Error(`Free models: ${r.message}`);
        } else await window.krypt.aiAdd([id]);
      } catch (e) {
        ok = false;
        setMsg(`${(e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}. Next goes on without it.`);
      }
    }
    setProviders((await window.krypt.boot()).providers);
    setTicked(new Set());
    if (!ok) setRows(await window.krypt.aiScan());
    setBusy(false);
    return ok;
  };
  useEffect(() => {
    adder.current = add;
    return () => {
      adder.current = null;
    };
  });
  // What can answer first, then what only left a folder behind or, for Claude, has no sign-in.
  const weak = (r: AiFound): number => (r.trace || (r.kind === 'claude' && !r.ready) ? 1 : 0);
  const found = (rows ?? []).filter((r) => r.found || r.kind === 'free').sort((a, b) => weak(a) - weak(b) || Number(a.kind === 'free') - Number(b.kind === 'free') || a.name.localeCompare(b.name));
  const missing = (rows ?? []).filter((r) => !r.found && r.kind !== 'free' && r !== (rows ?? []).find((x) => x.id === 'opencode' && !!x.get));
  const claude = (rows ?? []).find((r) => r.id === 'claude');
  // OpenCode's free models: offered on the Free models card, even when OpenCode was never here (the app downloads it).
  const oc = (rows ?? []).find((r) => r.id === 'opencode' && (r.ready || !!r.get));
  const freeRow = (rows ?? []).find((r) => r.id === 'free');
  const kiloOn = !!free?.sources.find((v) => v.id === 'kilo')?.enabled;
  return (
    <>
      <Title kicker="Your AI" note="Kip looked for coding agents and model servers already on this computer. It only looked: nothing was started or sent. Next adds what is ticked; you can add more later in Settings.">
        {rows === null ? 'Looking around…' : found.some((r) => r.kind !== 'free' && (r.ready || (r.found && r.kind !== 'claude'))) ? 'Here is what you have' : 'Start with a free AI'}
      </Title>
      {rows === null ? (
        <div className="flex items-center gap-3 text-white/55">
          <Loader2 className="h-5 w-5 animate-spin" /> Checking for Codex, Claude, Gemini, Copilot, OpenCode, Ollama, LM Studio and more…
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            {found.map((r) => {
              const already = r.kind !== 'free' && r.on && r.ready;
              const canTick = !already && r.kind !== 'claude' && r.kind !== 'free' && (r.ready || !!r.get);
              return (
                // The whole card ticks it; the box is its button for the keyboard.
                <div key={r.id} onClick={canTick && !busy ? () => toggle(r.id) : undefined} className={cls('flex items-start gap-3.5 rounded-2xl border p-4', canTick && !busy && 'cursor-pointer hover:border-white/30', ticked.has(r.id) || already ? 'border-white/30 bg-white/[0.06]' : 'border-white/10 bg-white/[0.02]', r.trace && !r.get && !ticked.has(r.id) && !already && 'opacity-60')}>
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-white/85">
                    <ServiceLogo id={r.id} size={18} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-white">{r.name}</div>
                    <div className="mt-0.5 text-xs leading-relaxed text-white/50">{r.note}</div>
                    {r.parts && (
                      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-white/40">
                        {r.parts.map((p) => (
                          <span key={p.name} className={p.found ? 'text-white/65' : undefined}>
                            {p.name}: {p.found ? 'here' : 'not here'}
                          </span>
                        ))}
                      </div>
                    )}
                    {r.id === 'claude' && r.found && !r.ready && (
                      <div className="mt-2">
                        <ClaudeSignInButton
                          onDone={() => {
                            recheck();
                            scan();
                          }}
                        />
                      </div>
                    )}
                    {r.id === 'free' && (
                      <div className="mt-2.5 space-y-2">
                        <FreeOption
                          label="Kilo Gateway"
                          note="Nothing to install. About 200 requests an hour, shared by your network."
                          on={!!freeRow?.on && kiloOn}
                          ticked={ticked.has('free')}
                          busy={busy}
                          onToggle={() => toggle('free')}
                        />
                        {oc && (
                          <FreeOption
                            label="OpenCode's free models"
                            note={oc.ready ? 'OpenCode is here: turns it on. It starts on its own free model, no account needed.' : `Downloads OpenCode (about 130 MB, from ${oc.get}) into Kip's own folder and runs its free models. No account needed.`}
                            on={oc.on && oc.ready}
                            ticked={ticked.has('opencode')}
                            busy={busy}
                            download={!oc.ready}
                            onToggle={() => toggle('opencode')}
                          />
                        )}
                        {free && !keysOpen && (
                          <button onClick={(e) => (e.stopPropagation(), setKeysOpen(true))} disabled={busy} className="text-left text-xs text-violet-200 hover:underline">
                            Want more? Add free keys from up to 11 other services, one at a time
                          </button>
                        )}
                        {free && keysOpen && (
                          <div onClick={(e) => e.stopPropagation()}>
                            <FreeKeys
                              st={free}
                              onState={setFree}
                              onDone={() => {
                                setKeysOpen(false);
                                void window.krypt.aiScan().then(setRows);
                              }}
                            />
                          </div>
                        )}
                        <div className="text-[11px] leading-relaxed text-white/35">Pick both and one takes over when the other runs out. Free models may log your prompts: keep private code out.</div>
                      </div>
                    )}
                  </div>
                  {already ? (
                    <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-300">
                      <Check className="h-3.5 w-3.5" /> On
                    </span>
                  ) : canTick ? (
                    <button
                      onClick={(e) => (e.stopPropagation(), toggle(r.id))}
                      disabled={busy}
                      aria-pressed={ticked.has(r.id)}
                      title={r.get ? `Download it from ${r.get}` : undefined}
                      aria-label={`${r.get ? 'Download' : 'Add'} ${r.name}`}
                      className={cls('flex h-6 w-6 shrink-0 items-center justify-center rounded-md border', ticked.has(r.id) ? 'border-transparent bg-krypt-gradient' : 'border-white/25 hover:border-white/50')}
                    >
                      {ticked.has(r.id) ? <Check className="h-4 w-4 text-white" /> : r.get ? <Download className="h-3.5 w-3.5 text-white/60" /> : null}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            <button onClick={scan} disabled={busy} className="flex items-center gap-1.5 rounded-xl border border-white/10 px-3.5 py-2 text-sm text-white/65 hover:bg-white/[0.05]">
              <RefreshCw className="h-3.5 w-3.5" /> Look again
            </button>
            {busy && ticked.has('opencode') && !oc?.ready && (
              <span className="flex items-center gap-2 text-sm text-white/55">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Downloading OpenCode…
              </span>
            )}
            {msg && <span className="text-sm text-amber-200/90">{msg}</span>}
          </div>
          {missing.length > 0 && (
            <div className="mt-8 text-sm leading-relaxed text-white/40">
              Not found here: {missing.map((r) => r.name).join(', ')}. Install one and press Look again, or set it up later in Settings, {simple ? '"Add another"' : 'Agent programs'}. An API key (OpenAI, OpenRouter, DeepSeek and others) goes in Settings, Models.
            </div>
          )}
          {claude && !claude.found && acct?.found === false && <div className="mt-2 text-sm text-white/40">The built-in engine (Claude Code), which runs free, local and hosted models, was not found. Pick a build in Settings, General{simple ? ' (switch to Advanced to see that page)' : ''}.</div>}
        </>
      )}
    </>
  );
}

// One way to free models on the Free models card: a tick, or On once it is.
function FreeOption({ label, note, on, ticked, busy, download, onToggle }: { label: string; note: string; on: boolean; ticked: boolean; busy: boolean; download?: boolean; onToggle: () => void }) {
  const words = (
    <span className="min-w-0 flex-1">
      <span className="block text-[13px] font-semibold text-white/90">{label}</span>
      <span className="mt-0.5 block text-[11px] leading-relaxed text-white/45">{note}</span>
    </span>
  );
  const box = 'flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left';
  if (on)
    return (
      <div className={cls(box, 'border-white/10 bg-white/[0.02]')}>
        {words}
        <span className="flex shrink-0 items-center gap-1 text-xs font-semibold text-emerald-300">
          <Check className="h-3.5 w-3.5" /> On
        </span>
      </div>
    );
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={busy}
      aria-pressed={ticked}
      aria-label={`${download ? 'Download' : 'Add'} ${label}`}
      className={cls(box, 'group/f transition', ticked ? 'border-white/30 bg-white/[0.06]' : 'border-white/10 bg-white/[0.02] hover:border-white/30')}
    >
      {words}
      <span className={cls('flex h-6 w-6 shrink-0 items-center justify-center rounded-md border', ticked ? 'border-transparent bg-krypt-gradient' : 'border-white/25 group-hover/f:border-white/50')}>
        {ticked ? <Check className="h-4 w-4 text-white" /> : download ? <Download className="h-3.5 w-3.5 text-white/60" /> : null}
      </span>
    </button>
  );
}

// Page three: what new threads start on, and what Kip runs on: any of them (an agent gets his tools over http, kip.ts).
function MainPage({ acct, picked, onPick }: { acct: ClaudeAccount | null; picked: boolean; onPick: () => void }) {
  const providers = useApp((s) => s.providers);
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const ready = providers.filter((p) => canLead(p, acct)).sort((a, b) => Number(a.id === 'free') - Number(b.id === 'free') || a.name.localeCompare(b.name));
  const makeDefault = (p: ProviderView): void => {
    void leadWith(p);
    onPick();
  };
  // Nothing is ticked for the person: no AI goes before another.
  const main = picked ? ready.find((p) => p.id === settings.defaultProvider) : undefined;
  const kipSame = !settings.kipProvider || settings.kipProvider === settings.defaultProvider;
  const kip = kipSame && main ? main : (main && ready.find((p) => p.id === settings.kipProvider)) ?? main;
  const setKip = (p: ProviderView): void => void save(p.id === settings.defaultProvider ? { kipProvider: undefined, kipModel: undefined } : { kipProvider: p.id, kipModel: modelOf(p) });
  // What is shown is what Kip gets: when it is not the main AI, it is saved as Kip's own.
  useEffect(() => {
    if (kip && kip.id !== settings.defaultProvider && settings.kipProvider !== kip.id) setKip(kip);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kip?.id, settings.defaultProvider]);
  // Kip's conversation, if there is one and it has not started, follows at once; a started one keeps its model, and
  // none is made here (a new one takes the setting, store.createThread).
  const kipT = useApp((s) => s.threads.find((t) => t.projectId === KIP));
  useEffect(() => {
    if (!kip || !kipT || kipT.sessionId || kipT.provider === kip.id) return;
    void window.krypt.setProvider(kipT.id, kip.id, settings.kipProvider === kip.id ? settings.kipModel || modelOf(kip) : modelOf(kip));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kip?.id, kipT?.id]);

  if (!ready.length)
    return (
      <Title kicker="Main AI" note="Nothing can answer yet. Go back and add one: free models need no account at all.">
        Pick your main AI
      </Title>
    );
  return (
    <>
      <Title kicker="Main AI" note="New threads start on this one. Any thread can switch in its model menu.">
        Pick your main AI
      </Title>
      <div className="grid grid-cols-3 gap-3">
        {ready.map((p) => (
          <button key={p.id} onClick={() => makeDefault(p)} className={cls('flex items-center gap-3 rounded-2xl border p-4 text-left transition', main?.id === p.id ? 'border-white/40 bg-white/[0.07]' : 'border-white/10 bg-white/[0.02] hover:border-white/20')}>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06]">
              <ServiceLogo id={p.id} size={16} />
            </span>
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{titleOf(p)}</span>
            {main?.id === p.id && <Check className="h-4 w-4 shrink-0 text-emerald-300" />}
          </button>
        ))}
      </div>
      {main && startsOnAuto(settings, main) && <p className="mt-3 text-sm text-white/45">{titleOf(main)} starts on Auto: a smaller or a bigger model by how hard each message is. Change it in Settings, {settings.experience === 'simple' ? '"Cheaper model for small messages"' : 'Auto model'}.</p>}

      {main && (
        <>
      <div className="mt-12 mb-4 flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#2a1f45] ring-1 ring-white/10">
          <span className="flex gap-1">
            <span className="h-2 w-1.5 rounded-full bg-[#7DF9E9]" />
            <span className="h-2 w-1.5 rounded-full bg-[#7DF9E9]" />
          </span>
        </div>
        <div>
          <div className="text-lg font-semibold">Kip runs on</div>
          <div className="text-sm text-white/50">Kip starts and watches threads for you. He can run on something else than your threads do.</div>
        </div>
      </div>
        <div className="grid grid-cols-3 gap-3">
          {ready.map((p) => (
            <button key={p.id} onClick={() => setKip(p)} className={cls('flex items-center gap-3 rounded-2xl border p-4 text-left transition', kip?.id === p.id ? 'border-white/40 bg-white/[0.07]' : 'border-white/10 bg-white/[0.02] hover:border-white/20')}>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/[0.06]">
                <ServiceLogo id={p.id} size={16} />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm font-semibold">{titleOf(p)}</span>
              {kip?.id === p.id && <Check className="h-4 w-4 shrink-0 text-emerald-300" />}
            </button>
          ))}
        </div>
        </>
      )}
    </>
  );
}

// Advanced, four choices:
// Ask first holds Ask and Auto edit, told apart by a switch for edits; Auto, Plan, Full access with a
// plain warning. Each thread still changes its own mode, and every mode stays in Settings.
function PermissionsPage() {
  const mode = useApp((s) => s.settings.defaultMode);
  const simple = useApp((s) => s.settings.experience === 'simple');
  const save = useApp((s) => s.saveSettings);
  const auto = useApp((s) => s.settings.autoUpdate !== false);
  const asks = mode === 'default' || mode === 'acceptEdits';
  return (
    <>
      <Title kicker="Permissions" note={simple ? 'What new threads start with. Each thread can change it, and so can Settings, "How careful it is".' : 'What new threads start with. Each thread can change it, and Rules in Settings can always ask before things like git push.'}>
        How much may it do without asking?
      </Title>
      {/* Simple: the same choices, by the same names, as its Settings and every message box. */}
      {simple ? (
        <div className="grid grid-cols-3 gap-4 max-[860px]:grid-cols-1">
          {simpleModes(mode).map((m) => (
            <Choice key={m.id} on={mode === m.id} onClick={() => void save({ defaultMode: m.id })} title={m.label} badge={m.id === 'default' ? 'Safest start' : m.id === 'bypassPermissions' ? 'No approvals' : undefined} note={m.note} />
          ))}
        </div>
      ) : (
      <div className="grid grid-cols-2 gap-4">
        <div className={cls('rounded-2xl border transition', asks ? 'border-white/40 bg-white/[0.07]' : 'border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]')}>
          <button onClick={() => !asks && void save({ defaultMode: 'default' })} className="block w-full p-5 pb-3 text-left">
            <div className="flex items-center gap-2 text-base font-semibold text-white">
              Ask first
              <span className="rounded-full bg-krypt-purple/20 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-violet-200">Safest start</span>
              {asks && <Check className="ml-auto h-4 w-4 text-emerald-300" />}
            </div>
            <div className="mt-2 text-sm leading-relaxed text-white/55">It asks before it runs a command{mode === 'acceptEdits' ? '. Files it changes freely.' : ' or changes a file.'}</div>
          </button>
          <label className="flex cursor-pointer items-center gap-2.5 px-5 pb-4 text-sm text-white/70">
            <input
              type="checkbox"
              checked={mode === 'acceptEdits'}
              onChange={(e) => void save({ defaultMode: e.target.checked ? 'acceptEdits' : 'default' })}
              className="h-4 w-4 accent-violet-400"
            />
            Edit freely: change files without asking
          </label>
        </div>
        <Choice on={mode === 'auto'} onClick={() => void save({ defaultMode: 'auto' })} title="Auto" note="On Claude a classifier approves the safe calls and asks when it isn't sure. Other models and agents may ask more." />
        <Choice on={mode === 'plan'} onClick={() => void save({ defaultMode: 'plan' })} title="Plan first" note="It reads and writes a plan. Nothing changes until you approve the plan." />
        <Choice
          on={mode === 'bypassPermissions'}
          onClick={() => void save({ defaultMode: 'bypassPermissions' })}
          title="Full access"
          badge="No approvals"
          note="It edits and runs every command without asking, so nothing stops a bad one. Best in a project you can restore, like one in git."
        />
      </div>
      )}
      {mode === 'bypassPermissions' && (
        <p className="mt-4 text-sm text-amber-200/90">Full access for every new thread. Rules in Settings{simple ? ' (switch to Advanced to see them)' : ''} still stop what you list there on Claude, free models and model servers. An agent with its own tools, like Codex, can't be stopped by them once it asks nothing.</p>
      )}
      <div data-auto-update className="mt-8 flex items-center gap-4 rounded-2xl border border-white/10 bg-white/[0.02] p-5">
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold">Update automatically</div>
          <div className="mt-1 text-sm leading-relaxed text-white/55">{window.krypt.platform === 'linux' ? 'Kip tells you when a new version is out. You download it yourself.' : 'New versions download by themselves. Nothing installs until you press Install.'}</div>
        </div>
        <Toggle on={auto} onChange={(v) => void save({ autoUpdate: v })} />
      </div>
    </>
  );
}

/** The last page: Kip's head, as on the logo, and one button. The folder and the tour are offered, never in the way. */
function BeginPage({ begin, canTune }: { begin: (tour: boolean) => void; /** An AI here can answer, so there is something to tune. */ canTune: boolean }) {
  const projects = useApp((s) => s.projects);
  const addProject = useApp((s) => s.addProject);
  const project = projects.filter((p) => !p.scratch && !p.scan).at(-1);
  // Smaller in a low window, so Begin is on screen without scrolling.
  const fit = (): number => Math.round(Math.max(80, Math.min(250, (window.innerHeight - 340) * 0.45)));
  const [size, setSize] = useState(fit);
  useEffect(() => {
    const on = (): void => setSize(fit());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const small = 'flex items-center gap-2 rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-white/70 transition hover:bg-white/[0.06] hover:text-white';
  return (
    <div data-begin className="flex flex-col items-center text-center">
      <div className="relative">
        <div className="absolute left-1/2 top-1/2 h-[340px] w-[340px] -translate-x-1/2 -translate-y-1/2 animate-glow rounded-full bg-krypt-purple/25 blur-[90px] [animation-duration:4s]" />
        <div className="relative animate-kip-land">
          <Head size={size} className="animate-kip-float motion-reduce:animate-none" />
        </div>
      </div>
      <h1 className="mt-4 animate-rise text-5xl [@media(max-height:640px)]:mt-1 [@media(max-height:640px)]:text-4xl font-bold tracking-tight [animation-delay:350ms]">
        Hi, I&apos;m <span className="text-krypt-brand">Kip</span>.
      </h1>
      <p className="mt-3 max-w-[460px] animate-rise text-lg leading-relaxed text-white/60 [animation-delay:500ms]">You&apos;re all set. Say what you want done, and watch every step as it happens.</p>
      <div className="mt-8 animate-rise [animation-delay:650ms] [@media(max-height:640px)]:mt-4">
        <GlassButton variant="primary" autoFocus data-begin-go onClick={() => begin(false)} className="flex h-16 w-64 items-center justify-center gap-3 text-xl font-bold">
          Begin <ArrowRight className="h-5 w-5" />
        </GlassButton>
      </div>
      <div className="mt-8 flex animate-rise flex-wrap items-center justify-center gap-3 [animation-delay:800ms]">
        <button onClick={() => begin(true)} className={small}>
          <Sparkles className="h-4 w-4" /> Show me around first
        </button>
        {canTune && (
          <button
            data-begin-tune
            onClick={() => {
              begin(false);
              // Its own dialog, once the guide is off the screen. Nothing runs until its button is pressed.
              setTimeout(() => useApp.setState({ showTune: {} }), 300);
            }}
            className={small}
            title="Tests your AI on a few small tasks and finds the cheapest settings that still work. It shows what that costs first."
          >
            <Gauge className="h-4 w-4" /> Tune my setup
          </button>
        )}
        <button onClick={() => void addProject()} className={small} title={project?.path ?? 'Threads then work in that folder. You can add one any time from the sidebar.'}>
          {project ? <Check className="h-4 w-4 text-emerald-300" /> : <FolderPlus className="h-4 w-4" />} {project ? project.name : 'Open a project folder'}
        </button>
      </div>
    </div>
  );
}
