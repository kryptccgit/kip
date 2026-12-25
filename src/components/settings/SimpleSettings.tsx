import { SavedSummary } from '../SavedSummary';
import { useEffect, useState } from 'react';
import { Bot, Check, ChevronDown, ChevronRight, Cpu, KeyRound, Loader2, RefreshCw } from 'lucide-react';
import { startsOnAuto } from '@shared/agentTiers';
import { PLAIN as NO_BACKDROP } from '@shared/look';
import { TOKEN_PRESETS, tokenPresetOf, tokenPresetPatch, type TokenPresetId } from '@shared/tokenPresets';
import { DEFAULT_CLAUDE, DEFAULT_ROUTING, firstModel } from '@shared/types';
import { GitHubCard } from '../GitHubCard';
import { ServiceLogo } from '../ServiceLogo';
import { useApp } from '../../state/store';
import { cls } from '../../lib/format';
import { simpleModes } from '../../lib/simple';
import { Toggle } from '../ui';
import { ExperienceSwitch, useClaudeAccount, useOthersReady } from '../SimpleStart';
import { ClaudeSignInButton } from '../ClaudeSignIn';
import { TuneList } from '../TuneSetup';
import { BackdropTiles } from './customize/BackdropTab';
import { lookNow, setLook, useLook } from './customize/live';
import { PresetGrid } from './customize/ProfilesTab';
import { openCustomize } from './customize/tabs';
import { FreeModels } from './FreeModels';
import { LogsPanel } from './LogsSection';
import { UpdateRows } from './UpdatesSection';
import { StreamerMode } from './StreamerMode';
import { HideSecretsRow } from './HideSecrets';
import { VoiceEndSelect, useVoiceEndHint } from './VoiceEnd';

// Settings in Simple: one page of choices, each explained, the recommended one marked. Every choice writes the same
// settings the Advanced pages do, so switching back shows them there. A few lines open an Advanced page for the
// details; nothing here is a setting of its own.

const CHOICE = 'rounded-xl border p-3.5 text-left transition';
const on = (yes: boolean): string => (yes ? 'border-white/40 bg-white/[0.07]' : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]');

/** The presets in plain words. Token use and Usage show the full notes (shared/tokenPresets.ts). */
const PLAIN: Record<TokenPresetId, string> = {
  full: 'Uses the most. Nothing left out.',
  balanced: 'Good for almost everyone.',
  lean: 'Uses less. Very long chats are summarized sooner.',
  saver: 'Uses the least. Turns off skills, browser control and using your apps.',
};

function Section({ n, title, note, children }: { n: number; title: string; note: string; children: React.ReactNode }) {
  return (
    <section className="mb-9">
      <div className="flex items-baseline gap-2.5">
        <span className="font-mono text-xs text-krypt-purple">{String(n).padStart(2, '0')}</span>
        <h2 className="text-lg font-bold tracking-tight text-white">{title}</h2>
      </div>
      <p className="mb-3.5 mt-1 max-w-[640px] text-sm leading-relaxed text-white/55">{note}</p>
      {children}
    </section>
  );
}

const Badge = ({ children, tone = 'rec' }: { children: React.ReactNode; tone?: 'rec' | 'now' }) => (
  <span className={cls('rounded-full px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider', tone === 'rec' ? 'bg-krypt-purple/20 text-violet-200' : 'bg-emerald-500/15 text-emerald-200')}>{children}</span>
);

export function SimpleSettings() {
  const endHint = useVoiceEndHint();
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const openSettings = useApp((s) => s.openSettings);
  const openPlugins = useApp((s) => s.openPlugins);
  const free = useApp((s) => s.providers.find((p) => p.id === 'free'));
  const providers = useApp((s) => s.providers);
  const agents = providers.filter((p) => p.kind === 'acp' && p.enabled);
  // What the first screen found on this computer and is not on yet: this is where the model menu sends people for it.
  const [here, setHere] = useState<Array<{ id: string; name: string }>>([]);
  useEffect(() => {
    let on = true;
    void window.krypt.lookLocal().catch(() => undefined);
    window.krypt.aiScan().then((l) => on && setHere(l.filter((r) => r.kind === 'agent' && r.ready && !r.trace).map((r) => ({ id: r.id, name: r.name }))), () => undefined);
    return () => void (on = false);
  }, []);
  // On, and so in every thread's model menu. What new threads start with stays as it is: another press picks it.
  const turnOn = async (r: { id: string; name: string }): Promise<void> => {
    const s = useApp.getState();
    try {
      await window.krypt.aiAdd([r.id]);
      s.setProviders((await window.krypt.boot()).providers);
      s.toast('ok', `${r.name} is on. It is in the model menu of every thread now.`);
    } catch (e) {
      s.toast('error', (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
  };
  const [acct, recheck] = useClaudeAccount();
  const ready = useOthersReady();
  const [showFree, setShowFree] = useState(false);
  // One that is off starts nothing: a new thread goes to Claude then (store.createThread), so that is what is marked.
  const pid = providers.find((p) => p.id === settings.defaultProvider)?.enabled ? settings.defaultProvider : 'claude';
  const onAgent = agents.find((p) => p.id === pid);
  const routing = settings.routing ?? DEFAULT_ROUTING;
  // Model servers the person set up, ready to use. By name, none first.
  const servers = providers.filter((p) => p.kind === 'endpoint' && p.id !== 'free' && p.enabled && !!firstModel(p)).sort((a, b) => a.name.localeCompare(b.name));
  const prov = providers.find((p) => p.id === pid);
  const autoOn = routing.enabled && routing.newThreads;
  // With Auto on, would a new thread really start on it? Free models, a server with nothing to sort and an agent whose
  // models can't be told apart do not. So a pick above never touches Auto's own switch.
  const stays = !startsOnAuto({ ...settings, routing: { ...routing, enabled: true, newThreads: true } }, prov);
  const preset = tokenPresetOf(settings);
  const cap = settings.spendCap ?? { day: 0, month: 0 };
  const [capText, setCapText] = useState(cap.day ? String(cap.day) : '');
  const bg = useLook().bg ?? NO_BACKDROP;

  return (
    <div>
      <div className="mb-8 flex flex-wrap items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.02] px-4 py-3">
        <ExperienceSwitch />
        <span className="min-w-0 flex-1 text-xs leading-relaxed text-white/55">You are in Simple: the choices most people need. Advanced shows every setting and control. Switching changes what you see, never what you set.</span>
      </div>
      {/* The setup guide and the quick tour again (Advanced has them under General). */}
      <div className="-mt-5 mb-8 flex flex-wrap gap-2">
        {(
          [
            ['Run the setup guide again', () => useApp.getState().setShowOnboarding(true)],
            ['Take the quick tour', () => setTimeout(() => useApp.getState().setShowTour(true), 300)],
            ['Open my Kip folder', () => void window.krypt.openHome()],
          ] as const
        ).map(([label, go]) => (
          <button
            key={label}
            onClick={() => {
              useApp.getState().setShowSettings(false);
              go();
            }}
            className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/80 hover:border-krypt-purple/40 hover:text-white"
          >
            {label}
          </button>
        ))}
      </div>

      <Section n={1} title="What answers you" note="The model your threads talk to. You can change it for any one thread in its message box; this is what new threads start with.">
        <div className="grid grid-cols-2 gap-2 max-[1100px]:grid-cols-1">
          {/* Every AI on a plan is a tile of the same size, by name: none has a card of its own (AGENTS.md, No AI goes first). */}
          <div className={cls(CHOICE, 'col-span-full', on(pid === 'claude' || !!onAgent))}>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Bot className="h-4 w-4 text-krypt-purple" /> The plans you already pay for {(pid === 'claude' || onAgent) && <Badge tone="now">In use</Badge>}
            </div>
            <div className="mt-1 text-xs leading-relaxed text-white/55">Antigravity, Claude, Codex, Copilot, Gemini and others run here on your own plan. Each signs in its own way.</div>
            <div data-plans className="mt-3 grid grid-cols-3 gap-2">
              {[
                ...(acct?.signedIn ? [{ id: 'claude', name: 'Claude', note: acct.plan ?? '', use: () => void save({ defaultProvider: 'claude', defaultModel: DEFAULT_CLAUDE }) }] : []),
                ...agents.map((x) => ({ id: x.id, name: x.name, note: '', use: () => void save({ defaultProvider: x.id, defaultModel: '' }) })),
                ...here.filter((r) => !agents.some((x) => x.id === r.id)).map((r) => ({ id: r.id, name: r.name, note: 'On this computer. Press to turn on', use: () => void turnOn(r) })),
              ]
                .sort((x, y) => x.name.localeCompare(y.name))
                .map((x) => (
                  <button key={x.id} data-plan={x.id} aria-pressed={pid === x.id} onClick={() => pid !== x.id && x.use()} className={cls('flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left', pid === x.id ? 'border-white/35 bg-white/[0.09]' : 'border-white/10 hover:border-white/25 hover:bg-white/[0.05]')}>
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-white/85"><ServiceLogo id={x.id} size={14} /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-white">{x.name}</span>
                      <span className="block truncate text-[11px] text-white/45">{pid === x.id ? 'New threads start here' : x.note || 'Use for new threads'}</span>
                    </span>
                    {pid === x.id && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" />}
                  </button>
                ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {acct === null && <span className="flex items-center gap-1.5 text-xs text-white/50"><Loader2 className="h-3 w-3 animate-spin" /> Looking for sign-ins</span>}
              {acct && !acct.signedIn && acct.found && <ClaudeSignInButton onDone={recheck} label="Sign in to Claude" className="krypt-btn-ghost flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold text-white/90" />}
              <button onClick={() => openSettings('agents')} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-white/70 hover:text-white">
                <ChevronRight className="h-3 w-3" /> Add another
              </button>
              {acct !== null && (
                <button onClick={recheck} title="Check again" className="ml-auto rounded p-1 text-white/40 hover:text-white">
                  <RefreshCw className="h-3 w-3" />
                </button>
              )}
            </div>
          </div>
          <div className={cls(CHOICE, on(pid === 'free'))}>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Cpu className="h-4 w-4 text-emerald-300" /> Free models {pid === 'free' ? <Badge tone="now">In use</Badge> : <Badge>No card</Badge>}
            </div>
            <div className="mt-1 text-xs leading-relaxed text-white/55">Open models from services with a free tier. One needs no key; the others take a free key each. Smaller models than the paid ones, and each service has its own limits.</div>
            <div className="mt-2.5 text-xs text-white/75">{ready.free ? <span className="flex items-center gap-1.5"><Check className="h-3.5 w-3.5 text-emerald-300" /> At least one free service is on.</span> : <span className="text-white/50">No free service is on yet.</span>}</div>
            <div className="mt-3 flex flex-wrap gap-2">
              {pid !== 'free' && ready.free && (
                <button onClick={() => void save({ defaultProvider: 'free', defaultModel: 'auto' })} className="krypt-btn-ghost rounded-lg border px-3 py-1.5 text-xs font-semibold text-white/90">
                  Use free models for new threads
                </button>
              )}
              <button onClick={() => setShowFree((v) => !v)} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-white/70 hover:text-white">
                {showFree ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />} {ready.free ? 'Free services' : 'Turn one on'}
              </button>
            </div>
          </div>
          <div className={cls(CHOICE, on(pid !== 'claude' && pid !== 'free' && !onAgent))}>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <KeyRound className="h-4 w-4 text-sky-300" /> Your own key {pid !== 'claude' && pid !== 'free' && !onAgent && <Badge tone="now">In use</Badge>}
            </div>
            <div className="mt-1 text-xs leading-relaxed text-white/55">OpenRouter, OpenAI, Groq, DeepSeek and others, or a model running on this computer (Ollama, LM Studio). You pay that service, or nothing for a local one.</div>
            {servers.length > 0 && (
              <div data-servers className="mt-3 space-y-1.5">
                {servers.map((p) => (
                  <button key={p.id} aria-pressed={pid === p.id} onClick={() => pid !== p.id && void save({ defaultProvider: p.id, defaultModel: firstModel(p) })} className={cls('flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left', pid === p.id ? 'border-white/35 bg-white/[0.09]' : 'border-white/10 hover:border-white/25 hover:bg-white/[0.05]')}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-white">{p.name}</span>
                      <span className="block truncate text-[11px] text-white/45">{pid === p.id ? `New threads start here${autoOn && !stays ? ', on Auto' : settings.defaultModel ? `, on ${settings.defaultModel}` : ''}` : 'Use for new threads'}</span>
                    </span>
                    {pid === p.id && <Check className="h-3.5 w-3.5 shrink-0 text-emerald-300" />}
                  </button>
                ))}
              </div>
            )}
            <button onClick={() => openSettings('models')} className="krypt-btn-ghost mt-3 rounded-lg border px-3 py-1.5 text-xs font-semibold text-white/90">
              Add a key or a local model
            </button>
          </div>
        </div>
        {showFree && free && (
          <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.015] p-4">
            <div className="mb-3 text-xs leading-relaxed text-white/55">Turn on one or more. Kilo needs no key. For the others, the service&apos;s own page gives you a free key: paste it into its card. Free threads move to the next service when one runs out.</div>
            <FreeModels p={free} />
          </div>
        )}
      </Section>

      <GitHubCard />

      <Section n={2} title="How careful it is" note="What new threads may do without asking you. Each thread can change it in its message box. Whatever you pick, a thread never goes past what you see there.">
        <div className="grid grid-cols-3 gap-2 max-[1100px]:grid-cols-1">
          {simpleModes(settings.defaultMode).map((m) => (
            <button key={m.id} onClick={() => void save({ defaultMode: m.id })} className={cls(CHOICE, 'flex flex-col', on(settings.defaultMode === m.id))}>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                {m.label} {m.id === 'default' && <Badge>Recommended</Badge>} {m.id === 'bypassPermissions' && <Badge>No approvals</Badge>} {settings.defaultMode === m.id && <Check className="h-3.5 w-3.5 text-emerald-300" />}
              </div>
              <div className="mt-1 text-xs leading-relaxed text-white/55">{m.note}</div>
            </button>
          ))}
        </div>
        <div className="mt-3 rounded-xl border border-white/[0.08] bg-white/[0.015] px-4">
          <HideSecretsRow label="Keep keys away from the model" />
        </div>
      </Section>

      <Section n={3} title="Spending" note="How much each message carries, whether small messages go to a cheaper model, and a daily limit. On a subscription these save your plan's limits; on a key they save money.">
        <SavedSummary />
        <div className="grid grid-cols-4 gap-2 max-[1100px]:grid-cols-2">
          {TOKEN_PRESETS.map((p) => (
            <button key={p.id} onClick={() => void save(tokenPresetPatch(p.id, settings))} className={cls(CHOICE, 'flex flex-col', on(preset === p.id))}>
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                {p.label} {p.id === 'balanced' && <Badge>Recommended</Badge>} {preset === p.id && <Check className="h-3.5 w-3.5 text-emerald-300" />}
              </div>
              <div className="mt-1 text-[11px] leading-relaxed text-white/50">{PLAIN[p.id]}</div>
            </button>
          ))}
        </div>
        {onAgent && <div className="mt-2 text-xs text-white/45">{onAgent.name} brings its own tools and instructions, so these change less there.</div>}
        {preset === null && <div className="mt-2 text-xs text-white/45">You changed some of these by hand in Advanced. Picking one here sets them all.</div>}
        <div className="mt-4 divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.015]">
          <div className="flex items-center gap-4 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-white">Cheaper model for small messages</div>
              <div className="text-xs text-white/50">Auto sends a quick question to a smaller model and real work to the strong one. {stays ? `New threads start on ${pid === 'free' ? 'free models' : onAgent ? onAgent.name : 'your own server'}. Auto has nothing to choose between there, so this changes nothing for them.` : autoOn ? 'New threads start on Auto.' : 'Turn it on and new threads start on Auto.'}</div>
            </div>
            <Toggle on={autoOn} onChange={(v) => void save({ routing: { ...routing, enabled: v || routing.enabled, newThreads: v } })} />
          </div>
          <div className="flex items-center gap-4 px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-white">Daily limit</div>
              <div className="text-xs text-white/50">Past it, nothing starts by itself (Kip, automations, retries). Your own messages still go. Empty: no limit.</div>
            </div>
            <span className="text-sm text-white/50">$</span>
            <input
              className="input w-24 py-1.5 text-sm"
              inputMode="decimal"
              placeholder="No limit"
              value={capText}
              onChange={(e) => setCapText(e.target.value.replace(/[^\d.]/g, '').slice(0, 7))}
              onBlur={() => void save({ spendCap: { ...cap, day: Math.max(0, Number(capText) || 0) } })}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          </div>
        </div>
        <TuneList />
      </Section>

      <Section n={4} title="Look" note="Make it yours. Each look is a profile: its colours, its backdrop and its home screen. Press one to use it, and Krypt to come back.">
        <PresetGrid className="grid-cols-4 max-[1100px]:grid-cols-3" />
        <div className="mb-2 mt-5 text-sm font-semibold text-white">What is behind everything</div>
        <BackdropTiles bg={bg} change={(patch) => setLook({ bg: { ...(lookNow().bg ?? NO_BACKDROP), ...patch } })} />
        <button onClick={() => openCustomize('profiles')} className="mt-3 flex items-center gap-1 text-xs font-semibold text-white/55 hover:text-white">
          Your profiles, colours, layout, text size and home screens <ChevronRight className="h-3 w-3" />
        </button>
      </Section>

      <Section n={5} title="Streaming and recording" note="Hide who you are while others can see your screen.">
        <div className="rounded-xl border border-white/[0.08] bg-white/[0.015] px-4">
          <StreamerMode />
        </div>
      </Section>

      <Section n={6} title="Extras" note="Things you can add when you want them. Each says what it needs before you turn it on.">
        <div className="grid grid-cols-3 gap-2 max-[1100px]:grid-cols-1">
          {[
            { title: 'Plugins', note: 'Databases, codebase search, local voices, phones, Krypt apps.', run: () => openPlugins() },
            { title: 'Your phone', note: 'Answer approvals and follow threads from your phone or Telegram.', run: () => openSettings('phone') },
            { title: 'Kip', note: 'Your helper: starts threads, watches them, tells you what happened.', run: () => openSettings('kip') },
          ].map((x) => (
            <button key={x.title} onClick={x.run} className={cls(CHOICE, on(false), 'flex items-start gap-2')}>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white">{x.title}</div>
                <div className="mt-0.5 text-xs leading-relaxed text-white/50">{x.note}</div>
              </div>
              <ChevronRight className="mt-0.5 h-4 w-4 shrink-0 text-white/35" />
            </button>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between gap-4 rounded-xl border border-white/[0.08] bg-white/[0.015] px-4 py-3">
          <div>
            <div className="text-sm font-semibold text-white">When you stop talking to the mic</div>
            <div className="text-xs text-white/50">{endHint}</div>
          </div>
          <VoiceEndSelect />
        </div>
        <div className="mt-3 flex items-center justify-between rounded-xl border border-white/[0.08] bg-white/[0.015] px-4 py-3">
          <div>
            <div className="text-sm font-semibold text-white">Read replies aloud</div>
            <div className="text-xs text-white/50">A button on each reply, with your computer&apos;s own voices. Nothing is sent anywhere.</div>
          </div>
          <Toggle on={settings.readAloud !== false} onChange={(v) => void save({ readAloud: v })} />
        </div>
      </Section>
      <Section n={7} title="Version and updates" note="Which version you have, and whether a newer one is out.">
        <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.015] px-4">
          <UpdateRows />
        </div>
      </Section>
      <Section n={8} title="Logs and bug reports" note="Something broke, or could be better? Save the logs here and send them to us.">
        <LogsPanel />
      </Section>
    </div>
  );
}
