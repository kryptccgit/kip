import { StreamerMode } from './settings/StreamerMode';
import { VoiceEndSelect, useVoiceEndHint } from './settings/VoiceEnd';
import { kept } from '../lib/kept';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ArrowDown, ArrowUp, Copy, Plus, Terminal, Trash2 } from 'lucide-react';
import { othersOf } from '@shared/accounts';
import { startsOnAuto } from '@shared/agentTiers';
import { autoRunsOn } from '@shared/tune';
import { DEFAULT_CLAUDE, EFFORTS, MODES, type CliState, type Effort, type PermissionMode } from '@shared/types';
import { useApp, type SettingsTab } from '../state/store';
import { agentModel, modelGroups, parsePick, pickValue } from '../lib/models';
import * as speech from '../lib/speak';
import { GlassSegmented } from './glass/GlassSegmented';
import { Toggle } from './ui';
import { AUTO, ModelMenu } from './Composer';
import { Row } from './settings/parts';
import { HomeRow } from './settings/HomeRow';
import { UpdatesSection } from './settings/UpdatesSection';
import { ClaudeAccess } from './settings/ClaudeAccess';
import { ModelsTab } from './settings/ModelsTab';
import { AgentsTab } from './settings/AgentsTab';
import { ConnectorsTab } from './settings/ConnectorsTab';
import { KipTab } from './settings/KipTab';
import { RulesTab } from './settings/RulesTab';
import { PhoneTab } from './settings/PhoneTab';
import { AutoTab } from './settings/AutoTab';
import { TokensTab } from './settings/TokensTab';
import { eleven, GetParakeet } from './VoiceSetup';
import { KeysTab } from './settings/KeysTab';
import { EnvTab } from './settings/EnvTab';
import { TemplatesTab } from './settings/TemplatesTab';
import { AppearanceTab } from './settings/AppearanceTab';
import { OverlaysTab } from './settings/OverlaysTab';
import { PlatesTab } from './settings/PlatesTab';
import { RepingsTab } from './settings/RepingsTab';
import { keyLabel } from '../lib/keys';

/** One section of Settings, as the page in HubPage.tsx shows it. */
export function SettingsSection({ tab }: { tab: SettingsTab }) {
  return tab === 'general' ? <GeneralTab /> : tab === 'appearance' ? <AppearanceTab /> : tab === 'auto' ? <AutoTab /> : tab === 'tokens' ? <TokensTab /> : tab === 'models' ? <ModelsTab /> : tab === 'agents' ? <AgentsTab /> : tab === 'templates' ? <TemplatesTab /> : tab === 'kip' ? <KipTab /> : tab === 'rules' ? <RulesTab /> : tab === 'phone' ? <PhoneTab /> : tab === 'keys' ? <KeysTab /> : tab === 'env' ? <EnvTab /> : tab === 'overlays' ? <OverlaysTab /> : tab === 'plates' ? <PlatesTab /> : tab === 'repings' ? <RepingsTab /> : <ConnectorsTab />;
}

function GeneralTab() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const claudeFound = useApp((s) => s.claudeFound);
  const providers = useApp((s) => s.providers);
  const defaultProv = providers.find((p) => p.id === settings.defaultProvider);
  const defaultPick = pickValue(settings.defaultProvider, defaultProv?.kind === 'acp' ? agentModel(defaultProv, settings.defaultModel) : settings.defaultModel);
  const newOnAuto = startsOnAuto(settings, defaultProv);
  const autoAt = autoRunsOn(settings, providers);
  return (
    <>
          {/* A Row, so the settings search finds it (it reads label="..." from this file). */}
          <div className="mb-6 rounded-xl border border-white/[0.08] bg-white/[0.03] px-4">
            <Row label="Setup guide" hint="The first-run walk again: how you want it, your AI, permissions, where files go.">
            <button
              className="shrink-0 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/85 hover:border-krypt-purple/40 hover:text-white"
              onClick={() => {
                useApp.getState().setShowSettings(false);
                useApp.getState().setShowOnboarding(true);
              }}
            >
              Run it again
            </button>
            </Row>
            <Row label="Quick tour" hint="Lights the main buttons one at a time and says what each is for.">
            <button
              className="shrink-0 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/85 hover:border-krypt-purple/40 hover:text-white"
              onClick={() => {
                useApp.getState().setShowSettings(false);
                setTimeout(() => useApp.getState().setShowTour(true), 300);
              }}
            >
              Take the tour
            </button>
            </Row>
          </div>
          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">New threads</div>
          <div className="divide-y divide-white/[0.06]">
            <Row label="Auto model" hint="Each message goes to the cheapest model that can do it: quick questions to a small model, hard work to a big one. Pick Auto in any model menu; the cog beside it tunes it.">
              <div className="flex items-center gap-2">
                {settings.routing.enabled && (
                  <button onClick={() => useApp.getState().setSettingsTab('auto')} className="krypt-btn-ghost rounded-lg border px-2.5 py-1 text-xs font-semibold text-white/80">
                    Tune
                  </button>
                )}
                <Toggle on={settings.routing.enabled} onChange={(v) => void save({ routing: { ...settings.routing, enabled: v } })} />
              </div>
            </Row>
            <Row label="Model" hint={newOnAuto ? `New threads start on Auto, which picks among ${autoAt ? `the models of ${autoAt}` : 'your models'} for each message. Pick a model to start on that one instead. For Auto on another AI, pick one of its models, then Auto.` : settings.routing.enabled && settings.routing.newThreads ? 'Auto has nothing to choose between here, so new threads start on this one. Turn on more in Models and in Agent programs.' : 'Turn on more in Models and in Agent programs.'}>
              <ModelMenu
                value={defaultPick}
                groups={modelGroups(providers, { current: { pid: settings.defaultProvider, model: settings.defaultModel } })}
                auto={{ on: newOnAuto, label: autoAt || undefined }}
                onChange={(v) => {
                  if (v === AUTO) return void save({ routing: { ...settings.routing, newThreads: true } });
                  const { pid, model } = parsePick(v);
                  // An agent's own pick carries no model: keep the saved one, unless it is one of that agent's models (then the pick would not show).
                  const keep = agentModel(providers.find((p) => p.id === pid), settings.defaultModel) ? DEFAULT_CLAUDE : settings.defaultModel;
                  void save({ defaultProvider: pid, defaultModel: model || keep, routing: { ...settings.routing, newThreads: false } });
                }}
              />
            </Row>
            <Row label="Effort" hint="Higher thinks longer and costs more.">
              <select className="input w-[180px] py-1.5 text-xs" value={settings.defaultEffort} onChange={(e) => void save({ defaultEffort: e.target.value as Effort })}>
                {EFFORTS.map((x) => (
                  <option key={x} value={x} className="bg-krypt-panel">
                    {x}
                  </option>
                ))}
              </select>
            </Row>
            <Row label="Permissions" hint={MODES.find((m) => m.id === settings.defaultMode)?.note}>
              <select className="input w-[180px] py-1.5 text-xs" value={settings.defaultMode} onChange={(e) => void save({ defaultMode: e.target.value as PermissionMode })}>
                {MODES.map((m) => (
                  <option key={m.id} value={m.id} className="bg-krypt-panel">
                    {m.label}
                  </option>
                ))}
              </select>
            </Row>
          </div>

          <div className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Threads</div>
          <div className="divide-y divide-white/[0.06]">
            <HomeRow />
            <Row label="Messages while it works" hint={settings.followUp === 'queue' ? `Wait for the turn to end, then go one by one. ${keyLabel('sendOther', settings.keys)} steers instead.` : `Go into the running turn at its next step. ${keyLabel('sendOther', settings.keys)} queues instead.`}>
              <GlassSegmented
                size="xs"
                value={settings.followUp}
                onChange={(v) => void save({ followUp: v })}
                options={[
                  { value: 'queue', label: 'Queue' },
                  { value: 'steer', label: 'Steer' },
                ]}
              />
            </Row>
            <Row label="Suggest the next message" hint="When a turn ends, the text model offers a likely next message in grey in the empty message box. Tab takes it into the box; nothing is sent by it. Only for the thread you are looking at, one small call per turn, billed to that thread. With only an agent such as Codex it stays quiet: it needs free models, a model server, Claude, or a text model picked below.">
              <Toggle on={settings.suggestNext === true} onChange={(v) => void save({ suggestNext: v })} />
            </Row>
            <Row label="Text model" hint="Writes thread titles, commit messages and pull request text. Auto: the thread's own model server, else Haiku when you are signed in to Claude, else another model you have. Free services, which may keep what they read, get a Claude or agent thread's words only when new threads run on free models. With only an agent such as Codex, the agent writes commit messages and pull request text, and threads take the agent's own name for them or their first words.">
              <select className="input w-[220px] py-1.5 text-xs" value={settings.textModel} onChange={(e) => void save({ textModel: e.target.value })}>
                <option value="" className="bg-krypt-panel">
                  Auto
                </option>
                {modelGroups(providers)
                  .filter((g) => !g.agent)
                  .map((g) => (
                    <optgroup key={g.label} label={g.label} className="bg-krypt-panel">
                      {g.options.map((o) => (
                        <option key={o.value} value={o.value} className="bg-krypt-panel">
                          {o.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
              </select>
            </Row>
            <Row label="Name threads with the text model" hint="Off: a thread is named after its first words.">
              <Toggle on={settings.aiTitles} onChange={(v) => void save({ aiTitles: v })} />
            </Row>
            <Row label="Archive idle threads" hint="Threads nobody touched for a while leave the list and their worktree is cleaned up. Pinned ones stay.">
              <select className="input w-[180px] py-1.5 text-xs" value={settings.autoSettleDays} onChange={(e) => void save({ autoSettleDays: Number(e.target.value) })}>
                {[0, 3, 7, 14, 30].map((d) => (
                  <option key={d} value={d} className="bg-krypt-panel">
                    {d ? `After ${d} days` : 'Never'}
                  </option>
                ))}
              </select>
            </Row>
          </div>

          <FailoverSection />

          <div className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Built-in engine</div>
          <Row label="Engine" hint={`A copy of Claude Code. It runs free, local and hosted models as well as Claude. ${settings.claudePath ? 'Using your own build.' : claudeFound ? 'Using the one that ships with Kip.' : 'None found. Pick a claude executable.'}`}>
            <div className="flex gap-2">
              <button
                onClick={() => void window.krypt.pickClaude()}
                className="krypt-btn-ghost rounded-lg border px-3 py-1.5 text-xs font-semibold text-white/90"
              >
                Pick…
              </button>
              {settings.claudePath && (
                <button onClick={() => void window.krypt.clearClaude()} className="krypt-btn-ghost rounded-lg border px-3 py-1.5 text-xs font-semibold text-white/70">
                  Bundled
                </button>
              )}
            </div>
          </Row>
          {settings.claudePath && <div className="-mt-1 truncate font-mono text-[11px] text-white/45">{settings.claudePath}</div>}
          <ClaudeAccess />
          <div className="mt-2 text-xs leading-relaxed text-krypt-muted">
            Only for Claude&apos;s own models: a Claude sign-in, a key saved here, or an <span className="font-mono text-white/70">ANTHROPIC_API_KEY</span> in your environment. Projects load their AGENTS.md or CLAUDE.md on every agent.
          </div>

          <CliSection />

          <VoiceSection />

          <div className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Presence</div>
          <div className="divide-y divide-white/[0.06]">
            <Row label="Start with the computer" hint="Kip waits in the tray after sign-in with little loaded. The kip command, automations, your phone and Discord work; the rest loads when you open it. Installed app only.">
              <Toggle on={settings.openAtLogin} onChange={(v) => void save({ openAtLogin: v })} />
            </Row>
            <Row label="Keep running in the tray" hint="Closing the window hides it. Quit from the tray icon.">
              <Toggle on={settings.keepInTray} onChange={(v) => void save({ keepInTray: v })} />
            </Row>
            <Row label="Notifications" hint="A desktop notification when a thread finishes or needs you while Kip is in the background.">
              <Toggle on={settings.notifications} onChange={(v) => void save({ notifications: v })} />
            </Row>
            <Row label="Discord presence" hint="Shows Kip and whether an agent is working. Never project names or code.">
              <Toggle on={settings.discordPresence} onChange={(v) => void save({ discordPresence: v })} />
            </Row>
            <StreamerMode />
            <Row label="Krypt suggestions" hint="When you talk about selling, license keys, payments, a bio page or picking a coding agent, your AI may mention Krypt Pay, Krypt Bio or Krypt Code once in that thread. They are ours, and it says so. Off: it is never told about them.">
              <Toggle on={settings.kryptFits !== false} onChange={(v) => void save({ kryptFits: v })} />
            </Row>
            <Row label="Krypt Code tip" hint="After a model declines a request, a line above the message box points at Krypt Code, Krypt's own coding agent.">
              <Toggle on={settings.kryptCodeTip !== false} onChange={(v) => void save({ kryptCodeTip: v })} />
            </Row>
          </div>
          <UpdatesSection />
    </>
  );
}

const LANGS: [string, string][] = [
  ['', 'Detect'],
  ['en', 'English'],
  ['es', 'Spanish'],
  ['fr', 'French'],
  ['de', 'German'],
  ['it', 'Italian'],
  ['pt', 'Portuguese'],
  ['nl', 'Dutch'],
  ['pl', 'Polish'],
  ['ru', 'Russian'],
  ['uk', 'Ukrainian'],
  ['tr', 'Turkish'],
  ['ar', 'Arabic'],
  ['hi', 'Hindi'],
  ['ja', 'Japanese'],
  ['ko', 'Korean'],
  ['zh', 'Chinese'],
];

function VoiceSection() {
  const endHint = useVoiceEndHint();
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const ready = useApp((s) => s.voiceKey);
  const setReady = useApp((s) => s.setVoiceKey);
  const [hasKey, setHasKey] = useState(false);
  const [key, setKey] = useState('');
  useEffect(() => void window.krypt.voiceState().then((v) => setHasKey(v.key)), [ready]);
  // Parakeet unless the person has a key and never chose this computer.
  const here = !!settings.dictationLocal || !hasKey;
  const [show, setShow] = useState<'here' | 'eleven' | null>(null);
  // Sent here for a key (VoiceSetup), whether this page was open already or not: its box shows only under ElevenLabs.
  const find = useApp((s) => s.settingsFind);
  useEffect(() => {
    if (!eleven.wanted) return;
    eleven.wanted = false;
    setShow('eleven');
  }, [find]);
  const on = show ?? (here ? 'here' : 'eleven');
  const whisper = (settings.dictationEngine ?? (settings.dictationModel ? 'whisper' : 'parakeet')) === 'whisper';
  const store = async (v: string | null): Promise<void> => {
    // A key saved here is meant to be used.
    if (v) await save({ dictationLocal: false });
    setReady(await window.krypt.setVoiceKey(v));
    setHasKey(!!v);
    setKey('');
  };
  return (
    <>
      <div className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Voice input</div>
      <div className="mt-1 text-xs leading-relaxed text-krypt-muted">
        Talk instead of type with the mic button or <span className="font-mono text-white/70">{keyLabel('dictate', settings.keys)}</span>. Nothing is recorded unless the mic button is red.
      </div>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Runs on" hint={on === 'here' ? 'Free, no key, and no sound leaves your computer.' : 'Speech goes to ElevenLabs Scribe on your own key and is billed to your ElevenLabs account.'}>
          <GlassSegmented<'here' | 'eleven'>
            size="xs"
            value={on}
            onChange={(v) => {
              setShow(v);
              // ElevenLabs takes over once it has a key: until then the microphone keeps what works.
              if (v === 'here') void save({ dictationLocal: true });
              else if (hasKey) void save({ dictationLocal: false });
            }}
            options={[
              { value: 'here', label: 'This computer' },
              { value: 'eleven', label: 'ElevenLabs' },
            ]}
          />
        </Row>
        {on === 'here' && !whisper && (
          <Row label="Parakeet" hint="The speech model: 25 European languages, English included.">
            <div className="flex min-w-[220px] flex-col items-stretch gap-2">
              <GetParakeet />
            </div>
          </Row>
        )}
        {on === 'here' && whisper && (
          <Row label="whisper.cpp" hint="Your own program and model, picked under Plugins, Offline dictation.">
            <button onClick={() => useApp.getState().openPlugins()} className="krypt-btn-ghost rounded-lg border px-3 py-1.5 text-xs font-semibold text-white/70">
              Open Plugins
            </button>
          </Row>
        )}
        {on === 'eleven' && (
        <Row label="ElevenLabs key" hint={hasKey ? `Saved. ${kept()}.` : 'A key with Speech to Text access is enough.'}>
          <div className="flex gap-2">
            <input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && key.trim() && void store(key)}
              placeholder={hasKey ? '••••••••' : 'sk_…'}
              className="input w-[180px] py-1.5 text-xs"
            />
            <button disabled={!key.trim()} onClick={() => void store(key)} className="krypt-btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
              Save
            </button>
            {hasKey && (
              <button onClick={() => void store(null)} className="krypt-btn-ghost rounded-lg border px-3 py-1.5 text-xs font-semibold text-white/70">
                Remove
              </button>
            )}
            {!hasKey && (
              <button onClick={() => void window.krypt.openExternal('https://elevenlabs.io/app/settings/api-keys')} className="px-1 text-xs text-krypt-purple hover:text-white">
                Get a key
              </button>
            )}
          </div>
        </Row>
        )}
        <Row label="When you stop talking" hint={endHint}>
          <VoiceEndSelect />
        </Row>
        <Row label="Language" hint="Detect works for most speech. Pick one if short clips come back in the wrong language.">
          <select className="input w-[180px] py-1.5 text-xs" value={settings.voiceLanguage} onChange={(e) => void save({ voiceLanguage: e.target.value })}>
            {LANGS.map(([v, l]) => (
              <option key={v} value={v} className="bg-krypt-panel">
                {l}
              </option>
            ))}
          </select>
        </Row>
      </div>
      <ReadAloud />
    </>
  );
}

/** Replies read out by the computer's own voices: free, and nothing leaves the machine. */
function ReadAloud() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const reading = useSyncExternalStore(speech.subscribe, speech.current) === 'settings-try';
  useEffect(() => {
    if (!speech.available()) return;
    const load = (): void => setVoices(window.speechSynthesis.getVoices());
    load();
    window.speechSynthesis.addEventListener('voiceschanged', load);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', load);
      if (speech.current() === 'settings-try') speech.stop();
    };
  }, []);
  if (!speech.available()) return null;
  const on = settings.readAloud !== false;
  return (
    <>
      <div className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Read aloud</div>
      <div className="mt-1 text-xs leading-relaxed text-krypt-muted">A button on each reply reads it out with a voice installed on this computer. Nothing is sent anywhere and nothing is billed. Code blocks are skipped.</div>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Read aloud button" hint="Shown when you point at a reply, next to Copy.">
          <Toggle on={on} onChange={(v) => void save({ readAloud: v })} />
        </Row>
        {on && (
          <Row label="Voice" hint={voices.length ? 'More voices come from your system settings (Windows: Time and language, Speech).' : 'This computer reports no voices.'}>
            <div className="flex gap-2">
              <select className="input w-[220px] py-1.5 text-xs" value={settings.readVoice ?? ''} onChange={(e) => void save({ readVoice: e.target.value })}>
                <option value="" className="bg-krypt-panel">
                  System default
                </option>
                {voices.map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI} className="bg-krypt-panel">
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
              <button
                onClick={() => (reading ? speech.stop() : speech.speak('settings-try', 'This is how replies will sound.', { voice: settings.readVoice, rate: settings.readRate, piper: !!settings.piper && !!settings.piperProgram && !!settings.piperModel, onError: (m) => useApp.getState().toast('warn', m) }))}
                className="krypt-btn-ghost rounded-lg border px-3 py-1.5 text-xs font-semibold text-white/80"
              >
                {reading ? 'Stop' : 'Try it'}
              </button>
            </div>
          </Row>
        )}
        {on && (
          <Row label="Speed">
            <select className="input w-[220px] py-1.5 text-xs" value={settings.readRate ?? 1} onChange={(e) => void save({ readRate: Number(e.target.value) })}>
              {[
                [0.8, 'Slower'],
                [1, 'Normal'],
                [1.25, 'Faster'],
                [1.5, 'Fast'],
                [2, 'Fastest'],
              ].map(([v, l]) => (
                <option key={v} value={v} className="bg-krypt-panel">
                  {l}
                </option>
              ))}
            </select>
          </Row>
        )}
      </div>
    </>
  );
}

/** Backups for when a model runs out: in order. Claude, model servers, free models and other agents (ACP). */
function FailoverSection() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const providers = useApp((s) => s.providers);
  const list = settings.failover;
  const groups = modelGroups(providers);
  const label = (v: string): string => {
    const o = groups.flatMap((g) => g.options.map((x) => ({ ...x, g: g.label }))).find((x) => x.value === v);
    return o ? `${o.g} · ${o.label}` : v.replace('::', ' ');
  };
  /** A backup that is one of several accounts of its service: when it is passed over, and why. */
  const accounts = (v: string): string | null => {
    const others = othersOf(providers, v.split('::')[0]).map((p) => p.name);
    if (settings.accountSwitch) return null;
    return others.length ? `Skipped for threads that ran on ${others.join(' or ')}, or while that is out. Same service, and switching accounts at a limit is off (Agent programs).` : null;
  };
  const set = (next: string[]): void => void save({ failover: next });
  const move = (i: number, d: number): void => {
    const next = list.slice();
    [next[i], next[i + d]] = [next[i + d], next[i]];
    set(next);
  };
  return (
    <>
      <div className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">When a model runs out</div>
      <div className="mt-1 text-xs leading-relaxed text-krypt-muted">
        A thread that hits a usage limit, runs out of credits or finds its model overloaded moves to the first backup here that is not out too, and carries on. Each backup is tried once. Between Claude, model servers and free models the conversation itself moves. To or from another agent (Codex, Gemini CLI…) the new one is handed the conversation so far as a transcript, and earlier messages can no longer be rewound to; Kip, side chats, reviews and automation runs never move to another agent. The button in the thread's header goes back to the first model. When its reset time was known, your first message after it goes back by itself, unless the thread is on Auto or moved to or from an agent.
      </div>
      <div className="mt-2 space-y-1.5">
        {list.map((v, i) => (
          <div key={v} className="glass-card flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs">
            <span className="w-4 text-white/35">{i + 1}</span>
            <span className="min-w-0 flex-1 text-white/85">
              <span className="block truncate">{label(v)}</span>
              {accounts(v) && <span className="block text-[11px] leading-relaxed text-white/45">{accounts(v)}</span>}
            </span>
            <button disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-white/40 hover:text-white disabled:opacity-30" title="Earlier">
              <ArrowUp className="h-3 w-3" />
            </button>
            <button disabled={i === list.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-white/40 hover:text-white disabled:opacity-30" title="Later">
              <ArrowDown className="h-3 w-3" />
            </button>
            <button onClick={() => set(list.filter((x) => x !== v))} className="rounded p-1 text-white/40 hover:text-rose-300" title="Remove">
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
      <label className="mt-2 inline-flex items-center gap-1.5 text-xs text-white/60">
        <Plus className="h-3.5 w-3.5" />
        <select className="input w-[240px] py-1.5 text-xs" value="" onChange={(e) => e.target.value && set([...list.filter((x) => x !== e.target.value), e.target.value])}>
          <option value="" className="bg-krypt-panel">
            Add a backup…
          </option>
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label} className="bg-krypt-panel">
              {g.options
                .filter((o) => !list.includes(o.value))
                .map((o) => (
                  <option key={o.value} value={o.value} className="bg-krypt-panel">
                    {o.label}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
    </>
  );
}

/** The kip command: on or off, where it lives, and getting it on the PATH. */
function CliSection() {
  const on = useApp((s) => s.settings.cli);
  const save = useApp((s) => s.saveSettings);
  const toast = useApp((s) => s.toast);
  const [st, setSt] = useState<CliState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => void window.krypt.cli.state().then(setSt), on ? 300 : 0);
    return () => clearTimeout(t);
  }, [on]);
  const win = window.krypt.platform === 'win32';
  // Not ln -sf: another program's kip command may already be there.
  const link = st ? `sudo mkdir -p /usr/local/bin && sudo ln -s "${st.folder}/kip" /usr/local/bin/kip` : '';
  return (
    <>
      <div className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Command line</div>
      <Row label="The kip command" hint="Type kip in a project's folder to chat with any AI you have on, or kip “fix the tests” for one job. kip help lists the rest. It can't answer approvals, and threads it starts get no more than your default permissions.">
        <Toggle on={on} onChange={(v) => void save({ cli: v })} />
      </Row>
      {on && st && (
        <div className="mt-1 space-y-2 text-xs text-krypt-muted">
          <div className="flex items-center gap-2">
            <Terminal className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-white/55" title={st.folder}>
              {st.folder}
            </span>
            {st.onPath ? (
              <span className="shrink-0 text-emerald-300/80">On your PATH</span>
            ) : win ? (
              <button
                disabled={busy}
                onClick={() => {
                  setBusy(true);
                  void window.krypt.cli
                    .addToPath()
                    .then((n) => {
                      setSt(n);
                      toast(n.onPath ? 'ok' : 'warn', n.onPath ? 'Added. Open a new terminal and type kip.' : n.error ?? 'Could not add it.');
                    })
                    .finally(() => setBusy(false));
                }}
                className="krypt-btn-ghost shrink-0 rounded-lg border px-3 py-1 text-xs font-semibold text-white/90"
              >
                Add to PATH
              </button>
            ) : null}
          </div>
          {!st.onPath && !win && (
            <div className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-white/55">{link}</span>
              <button onClick={() => void navigator.clipboard.writeText(link).then(() => toast('ok', 'Copied. Run it in a terminal.'))} className="rounded p-1 text-white/40 hover:text-white" title="Copy">
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
          {st.error && <div className="text-amber-200/80">{st.error}</div>}
        </div>
      )}
    </>
  );
}
