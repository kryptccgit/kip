import { useEffect, useRef, useState, useSyncExternalStore, type InputHTMLAttributes } from 'react';
import { GitHubCard } from '../GitHubCard';
import * as speech from '../../lib/speak';
import { keptIn } from '../../lib/kept';
import { Check, Copy, Minus } from 'lucide-react';
import { deskPatch, deskReach, deskSaved } from '@shared/desk';
import { LABS_NOTE, OS_NAME, type PluginDef, type PluginOs, type PluginStatus, type PluginStep } from '@shared/plugins';
import type { AndroidState, CodeIndexState, DbConnection, DbKind, GitlabState, KryptPayState, KryptBioState, InstrReport, MarketoState, Settings, SpeechModelState, SpeechTry, TrimState } from '@shared/types';
import { PARAKEET_LANGS } from '../../lib/speechmodel';
import { useApp } from '../../state/store';
import { GlassSegmented } from '../glass/GlassSegmented';
import { ConfirmDelete, Toggle } from '../ui';
import { cls } from '../../lib/format';
import { projectPicks } from '../../lib/newThread';
import { BTN, Pill } from './parts';
import { LinkControls } from './LinkedComputers';

const OSES: PluginOs[] = ['win32', 'darwin', 'linux'];
const here = (): PluginOs => (window.krypt.platform === 'win32' || window.krypt.platform === 'darwin' ? window.krypt.platform : 'linux');

/** Where this computer is: the plugins page asks the same thing. */
export const pluginOs = here;
/** Whether a plugin's own setting has it on. */
export const pluginOn = (settings: Settings, p: PluginDef): boolean => (p.setting === 'github' ? useApp.getState().connectors.some((c) => c.id === 'github-linked' && c.enabled) : p.setting === 'desktopTools' ? deskReach(settings, window.krypt.platform) !== 'off' : !!settings[p.setting]);

/** A plugin's state in a word: off, ready, or what is in the way. */
/** The Labs mark: a plain tag, its meaning on hover and in words on the page it marks. */
export function LabsMark({ note = LABS_NOTE }: { note?: string }) {
  return (
    <span title={note} className="shrink-0 rounded-md border border-white/15 px-1.5 py-px text-[9px] font-semibold uppercase tracking-wider text-white/55">
      Labs
    </span>
  );
}

export function PluginPill({ p, st }: { p: PluginDef; st?: PluginStatus }) {
  const on = useApp((s) => pluginOn(s.settings, p));
  const os = here();
  const route = p.routes[os];
  return !route ? <Pill tone="off">Not on {OS_NAME[os]}</Pill> : route.elsewhere ? <Pill tone="off">Through a connector</Pill> : !on || !st ? null : st.ready ? <Pill tone="ok">Ready</Pill> : <Pill tone="warn">{p.id === 'kryptpay' || p.id === 'kryptbio' ? 'Needs a key' : 'Needs setup'}</Pill>;
}
/** The switch, where the plugin has one of its own on this system. */
export function PluginSwitch({ p, recheck }: { p: PluginDef; recheck: () => void }) {
  const on = useApp((s) => pluginOn(s.settings, p));
  const save = useApp((s) => s.saveSettings);
  const route = p.routes[here()];
  if (!route || route.elsewhere) return null;
  return <Toggle on={on} onChange={(v) => void (v ? turnOn(p) : p.setting === 'github' ? agentsOnGitHub(false) : save(p.setting === 'desktopTools' ? { desktopTools: 'off' } : { [p.setting]: false })).then(recheck)} />;
}

/** Switch a plugin on, on a press of Turn it on. */
const agentsOnGitHub = async (on: boolean): Promise<void> => {
  const r = await window.krypt.github.agents(on);
  if (!r.ok) useApp.getState().toast('error', r.error);
};
export const turnOn = (p: PluginDef): Promise<void> => p.setting === 'github' ? agentsOnGitHub(true) : Promise.resolve(useApp.getState().saveSettings(p.setting === 'desktopTools' ? deskPatch(useApp.getState().settings, 'act') : { [p.setting]: true })).then(() => undefined);

/** A plugin's own settings. `setup`: shown inside its setup steps. */
export function PluginControls({ p, recheck, setup = false }: { p: PluginDef; recheck: () => void; setup?: boolean }) {
  const on = useApp((s) => pluginOn(s.settings, p));
  return p.id === 'kryptpay' ? <KryptPayControls on={on} recheck={recheck} /> : p.id === 'kryptbio' ? <KryptBioControls on={on} recheck={recheck} /> : p.id === 'github' ? <GitHubCard plain onChange={recheck} /> : p.id === 'gitlab' ? <GitlabControls recheck={recheck} /> : p.id === 'issues' ? <IssueControls recheck={recheck} /> : p.id === 'marketo' ? <MarketoControls on={on} /> : p.id === 'editor' ? <EditorControls on={on} /> : p.id === 'trim' ? <TrimControls on={on} /> : p.id === 'instr' ? <InstrControls /> : p.id === 'cachefit' ? <CacheFitControls on={on} /> : p.id === 'checks' || p.id === 'batch' || p.id === 'fresh' ? <PresetNote /> : p.id === 'small' ? <div className="text-white/45">No Token use preset sets this switch. It counts from the next new conversation, because changing the instructions of one already going would cost it its cache.</div> : p.id === 'android' ? <AndroidControls on={on} recheck={recheck} /> : p.id === 'iphone' ? <IphoneControls on={on} /> : p.id === 'ocr' ? <OcrControls on={on} /> : p.id === 'images' ? <ImageControls on={on} /> : p.id === 'share' ? <ShareControls on={on} /> : p.id === 'recording' ? <RecordingControls on={on} /> : p.id === 'docker' ? <DockerControls on={on} /> : p.id === 'databases' ? <DatabaseControls open={setup} /> : p.id === 'codesearch' ? <CodeSearchControls /> : p.id === 'voices' ? <VoiceControls /> : p.id === 'dictation' ? <DictationControls recheck={recheck} /> : p.id === 'link' ? <LinkControls /> : p.id === 'desktop' ? <DesktopControls /> : <div className="text-white/45">Nothing to set here. The switch at the top is all there is.</div>;
}

/** One plugin in full: what an agent gets, every step for every system, and what is on this computer. */
export function PluginDetail({ p, st }: { p: PluginDef; st?: PluginStatus }) {
  const os = here();
  const route = p.routes[os];
  const [others, setOthers] = useState(false);
  return (
      <div className="space-y-3 text-xs leading-relaxed text-white/65">
        <div>{p.blurb}</div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-white/40">Works on</span>
          {OSES.map((o) => (
            <span key={o} className={cls('rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider', !p.routes[o] ? 'border-white/5 text-white/20 line-through' : o === os ? 'border-white/30 text-white/90' : 'border-white/10 text-white/45')}>
              {OS_NAME[o]}
            </span>
          ))}
        </div>
        {p.labs && <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-white/70">{LABS_NOTE}</div>}
        <div>
          <span className="text-white/40">What an agent gets: </span>
          {p.gives}
        </div>

        {route ? (
          <>
            <div>
              <div className="mb-1 font-semibold text-white/80">
                Setting it up on {OS_NAME[os]} <span className="font-normal text-white/40">with {route.with}</span>
              </div>
              <div className="mb-1.5 text-white/45">Needs: {route.needs}</div>
              {route.limit && <div className="mb-1.5 text-amber-200/80">{route.limit}</div>}
              <StepList steps={route.steps} />
              {p.also && p.also.on.includes(os) && (
                <div className="mt-2.5">
                  <div className="mb-1 font-semibold text-white/80">{p.also.title}</div>
                  <StepList steps={p.also.steps} />
                </div>
              )}
            </div>

            {st && (
              <div>
                <div className="mb-1 font-semibold text-white/80">On this computer now</div>
                <ul className="space-y-0.5">
                  {st.checks.map((c) => (
                    <li key={c.label} className="flex items-start gap-2">
                      {c.ok ? <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-300" /> : <Minus className="mt-0.5 h-3 w-3 shrink-0 text-amber-300" />}
                      <span>
                        <span className={c.ok ? 'text-white/80' : 'text-amber-100/90'}>{c.label}</span>
                        {c.note && <span className="text-white/40"> · {c.note}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

          </>
        ) : (
          <div className="text-amber-200/80">Not available on {OS_NAME[os]}.</div>
        )}

        <div>
          <button className="text-white/45 hover:text-white" onClick={() => setOthers(!others)}>
            {others ? 'Hide' : 'Show'} the other systems
          </button>
          {others && (
            <ul className="mt-1 space-y-1">
              {OSES.filter((o) => o !== os).map((o) => {
                const r = p.routes[o];
                return (
                  <li key={o}>
                    <span className="font-semibold text-white/75">{OS_NAME[o]}: </span>
                    {r ? `${r.with}. ${r.needs}${r.limit ? ` ${r.limit}` : ''}` : 'Not available.'}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="text-[11px] text-white/35">{p.tried}</div>
      </div>
  );
}

/** The Android emulator's own knobs: which device, its window, its memory, and whether a USB phone may be used. */
function AndroidControls({ on, recheck }: { on: boolean; recheck: () => void }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const [st, setSt] = useState<AndroidState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!on) return;
    void window.krypt.android.state().then(setSt);
    return window.krypt.android.onChange(setSt);
  }, [on]);
  if (!on) return <div className="text-white/40">Turn the plugin on to pick a device.</div>;
  if (!st) return null;
  if (!st.sdk) return <div className="text-amber-200/90">{st.note}</div>;
  const avd = settings.androidAvd && st.avds.includes(settings.androidAvd) ? settings.androidAvd : st.avds.length === 1 ? st.avds[0] : '';
  const up = st.devices.filter((d) => d.emulator || settings.androidReal);
  const refresh = (): void => {
    void window.krypt.android.state().then(setSt);
    recheck();
  };
  const start = (): void => {
    setBusy(true);
    setErr('');
    void window.krypt.android
      .start(avd || undefined)
      .then((why) => setErr(why ?? ''))
      .finally(() => {
        setBusy(false);
        refresh();
      });
  };
  return (
    <div className="space-y-2 text-krypt-muted">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="android-avd">Device</label>
        <select id="android-avd" className="input w-[220px] py-1 text-xs" value={avd} onChange={(e) => void save({ androidAvd: e.target.value })} disabled={!st.avds.length}>
          {!avd && <option value="">{st.avds.length ? 'Pick one' : 'None made yet'}</option>}
          {st.avds.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
        {st.running || st.starting || busy ? (
          <button className={BTN} disabled={!st.running} onClick={() => void window.krypt.android.stop().then(refresh)}>
            {st.running ? 'Stop the emulator' : 'Starting…'}
          </button>
        ) : (
          <button className={BTN} disabled={!avd} onClick={start} title={st.lowMemory ? 'Under 1.5 GB of memory is free: an emulator needs about 2 GB or more.' : undefined}>
            Start the emulator
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-1.5" title="Off: the emulator runs with no window, and you see it only through the agent's screenshots.">
          <input type="checkbox" checked={settings.androidWindow !== false} onChange={(e) => void save({ androidWindow: e.target.checked })} />
          Show the emulator's window
        </label>
        <label className="flex items-center gap-1.5" title="How much memory the emulator may take. Less leaves more for everything else, and Android gets slower.">
          Memory
          <select className="input w-[150px] py-1 text-xs" value={String(settings.androidMemory ?? 0)} onChange={(e) => void save({ androidMemory: Number(e.target.value) })}>
            <option value="0">The device's own</option>
            <option value="1536">1.5 GB</option>
            <option value="2048">2 GB</option>
            <option value="3072">3 GB</option>
            <option value="4096">4 GB</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5" title="A phone plugged in by USB holds your own apps and data. Off: only emulators are used.">
          <input type="checkbox" checked={!!settings.androidReal} onChange={(e) => void save({ androidReal: e.target.checked })} />
          Also use a phone plugged in by USB
        </label>
      </div>
      <div className={cls('text-[11px]', err || st.note || st.lowMemory ? 'text-amber-200/90' : 'text-white/40')}>
        {err ||
          st.note ||
          (up.length ? `Running now: ${up.map((d) => d.serial + (d.ours ? ' (started here)' : '')).join(', ')}.` : 'No device is running. Start one here, or the agent starts it when it needs it.') + (st.lowMemory ? ' Under 1.5 GB of memory is free, so an agent will not start one by itself.' : '')}
      </div>
    </div>
  );
}

/** Recording: the longest one runs. */
function RecordingControls({ on }: { on: boolean }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  if (!on) return <div className="text-white/40">Turn the plugin on to set how long a recording may run.</div>;
  return (
    <label className="flex items-center gap-2 text-krypt-muted" title="A recording the agent forgets to stop ends by itself after this long.">
      A recording stops after
      <input
        type="number"
        min={5}
        max={180}
        className="input w-[72px] py-1 text-xs"
        defaultValue={settings.recordSeconds ?? 30}
        onBlur={(e) => {
          const n = Math.min(180, Math.max(5, parseInt(e.target.value, 10) || 30));
          e.target.value = String(n);
          if (n !== (settings.recordSeconds ?? 30)) void save({ recordSeconds: n });
        }}
      />
      seconds
    </label>
  );
}

/** Krypt Pay: the shop's secret key (sent to main once, never shown again) and how far a live key may go. */
/** Krypt Bio: the key, the working light, what the next report holds and how the last one went. */
/** Issue threads: a Linear API key. GitHub and GitLab are read with the tokens they already have. */
function IssueControls({ recheck }: { recheck: () => void }) {
  const [has, setHas] = useState(false);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => void window.krypt.issues.linear().then((s) => setHas(s.hasKey)), []);
  const put = (v: string | null): void => {
    setBusy(true);
    void window.krypt.issues
      .setLinearKey(v)
      .then((s) => {
        setHas(s.hasKey);
        setKey('');
        recheck();
      })
      .finally(() => setBusy(false));
  };
  const btn = 'krypt-btn-ghost rounded-lg border px-2.5 py-1 text-xs font-semibold text-white/85 disabled:opacity-40';
  return (
    <div className="space-y-2" data-issue-controls>
      <div className="font-semibold text-white/80">Linear</div>
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="off"
          data-linear-key
          className="input flex-1 py-1.5 text-xs"
          placeholder={has ? 'A key is saved. Paste another to replace it.' : 'Personal API key: lin_api_…'}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && key.trim() && put(key)}
          {...savesItself((k) => (setKey(k), put(k)), key, busy)}
        />
        <button disabled={!key.trim() || busy} onClick={() => put(key)} className={btn}>
          Save
        </button>
        {has && (
          <button disabled={busy} onClick={() => put(null)} className={btn}>
            Remove
          </button>
        )}
      </div>
      <div className="text-white/45">The key goes only to api.linear.app, and only to read the one issue you name. GitHub issues use the GitHub token from Automations, Events; GitLab issues use the GitLab plugin&apos;s token.</div>
    </div>
  );
}

/** GitLab: a token for gitlab.com, and a GitLab of one's own with a token made on it. Tokens go to main and never come back. */
function GitlabControls({ recheck }: { recheck: () => void }) {
  const [st, setSt] = useState<GitlabState | null>(null);
  const [token, setToken] = useState('');
  const [host, setHost] = useState('');
  const [ownToken, setOwnToken] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void window.krypt.gitlab.state().then((s) => {
      setSt(s);
      setHost(s.host);
    });
  }, []);
  const put = (v: Parameters<typeof window.krypt.gitlab.set>[0], done: () => void): void => {
    setBusy(true);
    void window.krypt.gitlab
      .set(v)
      .then((s) => {
        setSt(s);
        if (!s.error) {
          done();
          setHost(s.host);
        }
        recheck();
      })
      .finally(() => setBusy(false));
  };
  const btn = 'krypt-btn-ghost rounded-lg border px-2.5 py-1 text-xs font-semibold text-white/85 disabled:opacity-40';
  const hostChanged = host.trim().toLowerCase() !== (st?.host ?? '');
  return (
    <div className="space-y-2" data-gitlab>
      <div className="font-semibold text-white/80">gitlab.com</div>
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="off"
          data-gitlab-token
          className="input flex-1 py-1.5 text-xs"
          placeholder={st?.com ? 'A token is saved. Paste another to replace it.' : 'Personal access token: glpat-…'}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && token.trim() && put({ token }, () => setToken(''))}
          {...savesItself((k) => (setToken(k), put({ token: k }, () => setToken(''))), token, busy)}
        />
        <button disabled={!token.trim() || busy} onClick={() => put({ token }, () => setToken(''))} className={btn}>
          Save
        </button>
        {st?.com && (
          <button disabled={busy} onClick={() => put({ token: null }, () => setToken(''))} className={btn}>
            Remove
          </button>
        )}
      </div>
      <div className="pt-1 font-semibold text-white/80">A GitLab of your own</div>
      <div className="flex gap-2">
        <input
          autoComplete="off"
          spellCheck={false}
          data-gitlab-host
          className="input flex-1 py-1.5 font-mono text-xs"
          placeholder="gitlab.example.com"
          value={host}
          onChange={(e) => setHost(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && hostChanged && put({ host }, () => setOwnToken(''))}
        />
        <button disabled={!hostChanged || busy} onClick={() => put({ host }, () => setOwnToken(''))} className={btn}>
          {host.trim() || !st?.host ? 'Save' : 'Remove'}
        </button>
      </div>
      {st?.host && (
        <div className="flex gap-2">
          <input
            type="password"
            autoComplete="off"
            data-gitlab-own-token
            className="input flex-1 py-1.5 text-xs"
            placeholder={st.own ? `A token for ${st.host} is saved. Paste another to replace it.` : `A token made on ${st.host}`}
            value={ownToken}
            onChange={(e) => setOwnToken(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && ownToken.trim() && put({ ownToken }, () => setOwnToken(''))}
            {...savesItself((k) => (setOwnToken(k), put({ ownToken: k }, () => setOwnToken(''))), ownToken, busy)}
          />
          <button disabled={!ownToken.trim() || busy} onClick={() => put({ ownToken }, () => setOwnToken(''))} className={btn}>
            Save
          </button>
          {st.own && (
            <button disabled={busy} onClick={() => put({ ownToken: null }, () => setOwnToken(''))} className={btn}>
              Remove
            </button>
          )}
        </div>
      )}
      {st?.error && <div className="text-amber-200/80">{st.error}</div>}
      <div className="text-white/45">
        A token goes only to the site it was saved for, over https, and only to read a branch&apos;s merge request or open one. Changing the host forgets its token. Branches are matched by their origin: gitlab.com, or the host named here.
      </div>
    </div>
  );
}

/** A pasted key is saved as it lands, and a typed one on leaving the box: a key left there unsaved looked saved and was not. */
const savesItself = (save: (key: string) => void, typed: string, busy: boolean): Pick<InputHTMLAttributes<HTMLInputElement>, 'onPaste' | 'onBlur'> => ({
  onPaste: (e) => {
    const k = e.clipboardData.getData('text').trim();
    if (!k || busy) return;
    e.preventDefault();
    save(k);
  },
  onBlur: () => void (typed.trim() && !busy && save(typed.trim())),
});

function KryptBioControls({ on, recheck }: { on: boolean; recheck: () => void }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const [st, setSt] = useState<KryptBioState | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  // Now, and once more a moment later: a switch sends a report, and its answer is not in yet.
  useEffect(() => {
    void window.krypt.kryptBio.state().then(setSt);
    const t = setTimeout(() => void window.krypt.kryptBio.state().then(setSt), 2500);
    return () => clearTimeout(t);
  }, [on, settings.kryptBioWorking]);
  const run = (p: Promise<KryptBioState>, clear = false): void => {
    setBusy(true);
    void p
      .then((s) => {
        setSt(s);
        if (clear && (s.hasKey || !key)) setKey('');
        recheck();
      })
      .finally(() => setBusy(false));
  };
  const n = (v: number): string => v.toLocaleString();
  const btn = 'krypt-btn-ghost rounded-lg border px-2.5 py-1 text-xs font-semibold text-white/85 disabled:opacity-40';
  return (
    <div className="space-y-2" data-krypt-bio>
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="off"
          className="input flex-1 py-1.5 text-xs"
          placeholder={st?.hasKey ? 'A key is saved. Paste another to replace it.' : 'API key: kbsk_…'}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && key.trim() && run(window.krypt.kryptBio.setKey(key), true)}
          {...savesItself((k) => (setKey(k), run(window.krypt.kryptBio.setKey(k), true)), key, busy)}
        />
        <button disabled={!key.trim() || busy} onClick={() => run(window.krypt.kryptBio.setKey(key), true)} className={btn}>
          Save
        </button>
        {st?.hasKey && (
          <button disabled={busy} onClick={() => { setKey(''); run(window.krypt.kryptBio.setKey(null), true); }} className={btn}>
            Remove
          </button>
        )}
      </div>
      {st?.error && st.error !== st.last?.note && <div className="text-amber-200/80">{st.error}</div>}
      <label className="flex items-center justify-between gap-3 pt-1">
        <span>
          <span className="font-semibold text-white/80">Show when it&apos;s working</span>
          <span className="block text-white/45">A live &quot;Working&quot; light on your page: visitors can tell when you&apos;re at your computer. Off: only the tokens used are sent.</span>
        </span>
        <Toggle on={settings.kryptBioWorking !== false} onChange={(v) => void save({ kryptBioWorking: v })} />
      </label>
      {st && (
        <div className="text-white/70">
          Today so far (UTC): <span className="font-mono text-white/90">{n(st.today.tokens)}</span> tokens used.
          {st.last ? ` Last report ${new Date(st.last.at).toLocaleTimeString()}: ${st.last.note}` : on && st.hasKey ? ' No report yet.' : ''}
        </div>
      )}
      <div className="flex items-center gap-3">
        <button disabled={busy || !on || !st?.hasKey} onClick={() => run(window.krypt.kryptBio.send())} className={btn} title="Send the numbers now, without waiting for the next minute">
          Send now
        </button>
        <span className="text-white/45">{on ? 'Sent about once a minute while an agent works, and when the count changes.' : 'Nothing is sent while the plugin is off.'}</span>
      </div>
      <div className="text-white/45">
        What is sent: a random id for this install, whether an agent is working, and the tokens used on each of the last seven days. Nothing else: no project, thread, model, prompt or code. It goes to krypt.cc with your key, and shows on your page only once you switch that on in your Krypt dashboard.
      </div>
    </div>
  );
}

function KryptPayControls({ on, recheck }: { on: boolean; recheck: () => void }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const [st, setSt] = useState<KryptPayState | null>(null);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => void window.krypt.kryptPay.state().then(setSt), [on]);
  const put = (k: string | null): void => {
    setBusy(true);
    void window.krypt.kryptPay
      .setKey(k)
      .then((s) => {
        setSt(s);
        if (s.hasKey || k === null) setKey('');
        recheck();
      })
      .finally(() => setBusy(false));
  };
  const a = st?.account;
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="off"
          className="input flex-1 py-1.5 text-xs"
          placeholder={st?.hasKey ? 'A key is saved. Paste another to replace it.' : 'Secret key: kpsk_live_… or kpsk_test_…'}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && key.trim() && put(key)}
          {...savesItself((k) => (setKey(k), put(k)), key, busy)}
        />
        <button disabled={!key.trim() || busy} onClick={() => put(key)} className="krypt-btn-ghost rounded-lg border px-2.5 py-1 text-xs font-semibold text-white/85 disabled:opacity-40">
          Save
        </button>
        {st?.hasKey && (
          <button disabled={busy} onClick={() => put(null)} className="krypt-btn-ghost rounded-lg border px-2.5 py-1 text-xs font-semibold text-white/85 disabled:opacity-40">
            Remove
          </button>
        )}
      </div>
      {st?.error && <div className="text-amber-200/80">{st.error}</div>}
      {st?.hasKey && (
        <div className="text-white/70">
          <span className={st.mode === 'live' ? 'font-semibold text-amber-200' : 'font-semibold text-emerald-300'}>{st.mode === 'live' ? 'Live key' : 'Test key'}</span>
          {a ? ` for ${a.shop || 'your shop'}${a.redacted ? ` (${a.redacted})` : ''}. ${a.scopes.length ? `It may: ${a.scopes.join(', ')}.` : 'It has full access.'}` : '. Press Check again to read the shop it is for.'}
          {st.mode === 'test' ? ' Nothing it does moves money or reaches a buyer.' : ' What an agent changes with it is real.'}
        </div>
      )}
      <div className="pt-1 font-semibold text-white/80">Changes with a live key</div>
      <GlassSegmented
        value={settings.kryptPayChanges ?? 'ask'}
        onChange={(v) => void save({ kryptPayChanges: v })}
        options={[
          { value: 'none', label: 'Look only' },
          { value: 'ask', label: 'Ask every time' },
          { value: 'mode', label: 'Ask if risky' },
          { value: 'full', label: 'Full access' },
        ]}
      />
      <div className="text-white/45">
        {(settings.kryptPayChanges ?? 'ask') === 'none'
          ? 'The agent reads your shop and changes nothing.'
          : settings.kryptPayChanges === 'full'
            ? "Krypt Pay adds no question of its own, not even for refunds, deletes or messages to buyers. Only the thread's access decides: in a thread on Full access nothing asks, and that money is real."
            : (settings.kryptPayChanges ?? 'ask') === 'ask'
            ? 'Every change to your real shop shows an approval card first, even in a thread on Full access.'
            : 'Refunds, ending or pausing access, deletes, and anything that reaches a buyer (replies, invoices, broadcasts, gifts, promo codes) always ask. Other changes follow the thread\'s mode.'}{' '}
        A test key is not held back: it follows the thread&apos;s mode. {settings.kryptPayChanges === 'full' ? 'Every agent may change things.' : 'Agents with their own approvals (Codex, Gemini CLI) only read with a live key, unless you pick Full access.'}
      </div>
    </div>
  );
}

/** Trim: how long is too long, how much stays, which tools, and what is stored. */
/** The Spend less plugins the Token use presets own: say so, because a preset or the home slider changes the switch. */
function PresetNote() {
  return <div className="text-white/45">The Token use presets and the Usage slider on the home screen set this switch too. Changing it by hand shows the preset as Custom.</div>;
}

/** Instruction check: the files the open thread's agent loads by itself, with rough sizes and the largest parts. */
function InstrControls() {
  const tid = useApp((s) => s.activeThreadId);
  const [r, setR] = useState<InstrReport | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const num = (n: number): string => (n >= 1000 ? `${(Math.round(n / 100) * 100).toLocaleString('en-US')}` : String(n));
  return (
    <div className="space-y-2" data-instr-check>
      <button
        className={BTN}
        disabled={!tid || busy}
        onClick={() => {
          if (!tid) return;
          setBusy(true);
          void window.krypt.instrCheck(tid).then(setR).finally(() => setBusy(false));
        }}
      >
        Check this thread
      </button>
      {!tid && <div className="text-white/45">Open a thread first: the list is for its project and its agent.</div>}
      {r === null && <div className="text-white/45">That thread has no folder to read.</div>}
      {r && !r.files.length && <div className="text-white/45">No instruction file here.</div>}
      {r && r.files.length > 0 && (
        <div className="space-y-1.5">
          <div className={r.warn ? 'text-amber-200/90' : 'text-white/70'}>
            About {num(r.total)} tokens at the start of every request{r.warn ? '. That is large.' : '.'}
          </div>
          {r.files.map((f) => (
            <div key={f.file} className="rounded-lg border border-white/[0.07] px-2.5 py-1.5">
              <div className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-white/85">{f.file}</span>
                <span className="shrink-0 text-white/55">about {num(f.tokens)}</span>
              </div>
              {f.sections.map((x) => (
                <div key={x.title} className="flex items-baseline gap-2 pl-3 text-white/45">
                  <span className="min-w-0 flex-1 truncate">{x.title}</span>
                  <span className="shrink-0">about {num(x.tokens)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Cache fit: what the open thread's pauses pick. */
function CacheFitControls({ on }: { on: boolean }) {
  const tid = useApp((s) => s.activeThreadId);
  const [fit, setFit] = useState<{ ttl: '5m' | '1h'; pauses: number; inBand: number } | null | undefined>(undefined);
  useEffect(() => {
    if (tid) void window.krypt.cacheFitOf(tid).then(setFit);
    else setFit(undefined);
  }, [tid, on]);
  return (
    <div className="space-y-1 text-white/45" data-cache-fit>
      {fit === undefined ? (
        <div>Open a thread to see what its pauses pick.</div>
      ) : fit === null ? (
        <div>The open thread has fewer than eight of your messages after the first: too few to go by, so your pick in Settings, Token use stands.</div>
      ) : (
        <div>
          The open thread: {fit.inBand} of your last {fit.pauses} pauses fell between five minutes and an hour, which picks <b className="text-white/80">{fit.ttl === '5m' ? 'five minutes' : 'an hour'}</b>
          {on ? ' when its session next starts, if it is on Claude itself.' : '. Turn the plugin on to use it.'}
        </div>
      )}
      <PresetNote />
    </div>
  );
}

function TrimControls({ on }: { on: boolean }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const toast = useApp((s) => s.toast);
  const [st, setSt] = useState<TrimState | null>(null);
  const load = (): void => void window.krypt.trim.state().then(setSt);
  useEffect(load, [on, settings.trimOver, settings.trimKeep, settings.trimTools]);
  const over = String(settings.trimOver ?? 6000);
  const keep = String(settings.trimKeep ?? 2000);
  const kb = (n: number): string => (n < 1024 ? `${n} characters` : n < 1048576 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
  return (
    <div className="space-y-2">
      {st && (
        <div className="text-white/70">
          {st.folded ? (
            <>
              Since the app started: <span className="font-semibold text-emerald-300">{st.folded}</span> {st.folded === 1 ? 'output' : 'outputs'} shortened, {kb(st.savedChars)} kept out of conversations.
            </>
          ) : on ? (
            'Nothing shortened since the app started.'
          ) : (
            'Off: agents read every output in full.'
          )}
        </div>
      )}
      <div className="pt-1 font-semibold text-white/80">Shorten output longer than</div>
      <GlassSegmented
        value={over}
        onChange={(v) => void save({ trimOver: Number(v) })}
        options={[
          { value: '3000', label: '3 KB' },
          { value: '6000', label: '6 KB' },
          { value: '10000', label: '10 KB' },
          { value: '16000', label: '16 KB' },
        ]}
      />
      <div className="pt-1 font-semibold text-white/80">Keep about</div>
      <GlassSegmented
        value={keep}
        onChange={(v) => void save({ trimKeep: Number(v) })}
        options={[
          { value: '1000', label: '1 KB' },
          { value: '2000', label: '2 KB' },
          { value: '4000', label: '4 KB' },
        ]}
      />
      <div className="text-white/45">A lower first number shortens more often; a higher second number keeps more of each. Never more than half of the first is kept. These two take effect at once and reopen nothing.</div>
      <div className="pt-1 font-semibold text-white/80">Which output</div>
      <GlassSegmented
        value={settings.trimTools ?? 'all'}
        onChange={(v) => void save({ trimTools: v })}
        options={[
          { value: 'shell', label: 'Shell commands' },
          { value: 'all', label: 'Tool servers too' },
        ]}
      />
      <div className="text-white/45">
        {(settings.trimTools ?? 'all') === 'shell'
          ? 'Only what Bash and PowerShell print.'
          : 'Also long text answers from connectors and other tool servers (a page, a log, a list). Those go back marked as content to read, never as instructions.'}{' '}
        Turning the plugin on or off reopens idle threads, and the first message after it rebuilds the prompt cache once.
      </div>
      <div className="flex items-center justify-between gap-3 pt-1">
        <span className="text-white/60">
          Kept originals: <span className="text-white/85">{st && st.storedFiles ? `${st.storedFiles}, ${kb(st.storedBytes)}` : 'none'}</span>
          <span className="block text-white/45">In plain text in this app's data folder, for two weeks, and gone with their thread.</span>
        </span>
        <button
          disabled={!st || st.storedFiles === 0}
          onClick={() =>
            void window.krypt.trim.clear().then((r) => {
              toast(r.ok ? 'ok' : 'warn', r.ok ? 'Kept originals cleared.' : r.note);
              load();
            })
          }
          className="krypt-btn-ghost rounded-lg border px-2.5 py-1 text-xs font-semibold text-white/85 disabled:opacity-40"
        >
          Clear
        </button>
      </div>
    </div>
  );
}

/** Krypt Marketo: how far an agent may go, and whether a call may open the hub. */
function MarketoControls({ on }: { on: boolean }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const [st, setSt] = useState<MarketoState | null>(null);
  useEffect(() => void window.krypt.marketo.state().then(setSt), [on, settings.marketoLaunch]);
  const use = settings.marketoUse ?? 'mode';
  return (
    <div className="space-y-2">
      {st && (
        <div className="text-white/70">
          {st.found ? (
            <>
              <span className="font-semibold text-emerald-300">Found</span>
              {st.version ? `, version ${st.version}` : ''}
              {st.running === undefined ? '.' : st.running ? ', open now.' : ', closed now.'}
            </>
          ) : (
            <span className="text-amber-200/80">Krypt Marketo was not found on this computer. Threads get its tools once it is installed and has been opened once.</span>
          )}
        </div>
      )}
      <div className="pt-1 font-semibold text-white/80">What an agent may do</div>
      <GlassSegmented
        value={use}
        onChange={(v) => void save({ marketoUse: v })}
        options={[
          { value: 'look', label: 'Look only' },
          { value: 'ask', label: 'Ask before every change' },
          { value: 'mode', label: "Follow the thread's mode" },
        ]}
      />
      <div className="text-white/45">
        {use === 'look'
          ? 'The agent reads your reels, accounts, numbers and pages, and does nothing else: no reel made, no click, no post.'
          : use === 'ask'
            ? 'Everything that is not a read (a reel made, a click or typing in an account, a post, a setting) shows an approval card first, even in a thread on Full access. That is a card per click.'
            : 'Reads never ask. Everything else asks in a thread that asks before tools, and runs without a card in a thread on Full access.'}{' '}
        Marketo&apos;s own limits and its Approve bar apply whatever you pick here. The same on every agent.
      </div>
      <label className="flex items-center justify-between gap-3 pt-1">
        <span>
          <span className="font-semibold text-white/80">Open Marketo when a tool needs it</span>
          <span className="block text-white/45">Off: a call made while Marketo is closed fails and the agent tells you to open it.</span>
        </span>
        <Toggle on={settings.marketoLaunch !== false} onChange={(v) => void save({ marketoLaunch: v })} />
      </label>
    </div>
  );
}

/** Krypt Editor: how far an agent may go, and whether a call may open the editor. */
function EditorControls({ on }: { on: boolean }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const [st, setSt] = useState<MarketoState | null>(null);
  useEffect(() => void window.krypt.hub.state('krypt-editor').then(setSt), [on, settings.kryptEditorLaunch]);
  const use = settings.kryptEditorUse ?? 'mode';
  return (
    <div className="space-y-2">
      {st && (
        <div className="text-white/70">
          {st.found ? (
            <>
              <span className="font-semibold text-emerald-300">Found</span>
              {st.version ? `, version ${st.version}` : ''}
              {st.running === undefined ? '.' : st.running ? ', open now.' : ', closed now.'}
            </>
          ) : (
            <span className="text-amber-200/80">Krypt Editor was not found on this computer. Threads get its tools once it is installed and has been opened once.</span>
          )}
        </div>
      )}
      <div className="pt-1 font-semibold text-white/80">What an agent may do</div>
      <GlassSegmented
        value={use}
        onChange={(v) => void save({ kryptEditorUse: v })}
        options={[
          { value: 'look', label: 'Look only' },
          { value: 'ask', label: 'Ask before every change' },
          { value: 'mode', label: "Follow the thread's mode" },
        ]}
      />
      <div className="text-white/45">
        {use === 'look'
          ? 'The agent reads the project, its transcript and its media, and changes nothing.'
          : use === 'ask'
            ? 'Every change to the project, and every export, shows an approval card first, even in a thread on Full access.'
            : 'Reads never ask. Changes ask in a thread that asks before tools, and run without a card in a thread on Full access.'}{' '}
        Whatever you pick, making pictures, video or voices with an AI service, recording a window and sending a video to Marketo always ask first. The same on every agent.
      </div>
      <label className="flex items-center justify-between gap-3 pt-1">
        <span>
          <span className="font-semibold text-white/80">Open the editor when a tool needs it</span>
          <span className="block text-white/45">Off: a call made while the editor is closed fails and the agent tells you to open it.</span>
        </span>
        <Toggle on={settings.kryptEditorLaunch !== false} onChange={(v) => void save({ kryptEditorLaunch: v })} />
      </label>
    </div>
  );
}

/** Local voices: Piper's program and voice, picked in a file dialog, and a try. */
function VoiceControls() {
  const settings = useApp((s) => s.settings);
  const [err, setErr] = useState('');
  const reading = useSyncExternalStore(speech.subscribe, speech.current) === 'plugin-try';
  const pick = async (what: 'program' | 'model'): Promise<void> => {
    const r = await window.krypt.piper.pick(what);
    setErr(typeof r === 'string' ? r : '');
  };
  const name = (p?: string): string => (p ? p.split(/[\\/]/).pop() ?? p : 'not picked');
  const ready = !!settings.piper && !!settings.piperProgram && !!settings.piperModel;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <span className="w-14 font-semibold text-white/80">Program</span>
        <span className="min-w-0 flex-1 truncate text-white/60">{name(settings.piperProgram)}</span>
        <button className={BTN} onClick={() => void pick('program')}>
          Pick piper
        </button>
      </div>
      <div className="flex items-center gap-2">
        <span className="w-14 font-semibold text-white/80">Voice</span>
        <span className="min-w-0 flex-1 truncate text-white/60">{name(settings.piperModel)}</span>
        <button className={BTN} onClick={() => void pick('model')}>
          Pick a voice
        </button>
      </div>
      {err && <div className="text-rose-300/90">{err}</div>}
      <div className="flex items-center gap-2 pt-1">
        <button
          className={BTN}
          disabled={!ready}
          onClick={() => (reading ? speech.stop() : speech.speak('plugin-try', 'This is how replies will sound with this voice.', { rate: settings.readRate, piper: true, onError: (m) => useApp.getState().toast('warn', m) }))}
        >
          {reading ? 'Stop' : 'Try it'}
        </button>
        <span className="text-white/45">{ready ? 'Plays through your speakers.' : 'Pick both and turn the plugin on to try it.'}</span>
      </div>
    </div>
  );
}

/** Codebase search: the model and port, and the indexes on this computer. */
function CodeSearchControls() {
  const settings = useApp((s) => s.settings);
  const projects = projectPicks(useApp((s) => s.projects), useApp((s) => s.threads));
  const save = useApp((s) => s.saveSettings);
  const [list, setList] = useState<CodeIndexState[]>([]);
  const [modelText, setModelText] = useState(settings.codeSearchModel ?? 'nomic-embed-text');
  const [portText, setPortText] = useState(String(settings.codeSearchPort ?? 11434));
  const [pick, setPick] = useState('');
  useEffect(() => {
    const look = (): void => void window.krypt.codesearch.state().then(setList);
    look();
    const t = window.setInterval(look, 2000);
    return () => window.clearInterval(t);
  }, []);
  const mb = (n: number): string => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
  const short = (p: string): string => p.split(/[\\/]/).filter(Boolean).slice(-2).join('/');
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-white/80">Model</span>
        <input className="input w-52 py-1 text-xs" value={modelText} onChange={(e) => setModelText(e.target.value)} onBlur={() => void save({ codeSearchModel: modelText.trim() || undefined })} />
        <span className="ml-2 font-semibold text-white/80">Port</span>
        <input
          className="input w-20 py-1 text-xs"
          value={portText}
          onChange={(e) => setPortText(e.target.value.replace(/\D/g, '').slice(0, 5))}
          onBlur={() => void save({ codeSearchPort: Number(portText) || undefined })}
        />
        <span className="text-white/40">on 127.0.0.1. Ollama is 11434, LM Studio 1234. A new model builds every index again.</span>
      </div>
      <div className="pt-1 font-semibold text-white/80">Indexes</div>
      {list.length === 0 && <div className="text-white/45">None yet. The first search in a thread builds its folder&apos;s index, or build one now.</div>}
      {list.map((ix) => (
        <div key={ix.key} className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-white/[0.02] px-2.5 py-1.5">
          <span className="min-w-0 flex-1 truncate">
            <span className="font-semibold text-white/85">{short(ix.root)}</span>
            <span className="text-white/40">
              {' '}
              · {ix.files} files{ix.bytes ? ` · ${mb(ix.bytes)}` : ''} · {ix.model}
              {ix.capped ? ' · too large, partly indexed' : ''}
            </span>
            {ix.building && <span className="block text-krypt-purple">Building: {ix.building.done} of {ix.building.total} files</span>}
            {ix.error && <span className="block text-rose-300/90">{ix.error}</span>}
          </span>
          <button className={BTN} disabled={!!ix.building} onClick={() => void window.krypt.codesearch.drop(ix.key)}>
            Delete
          </button>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <select className="input py-1 text-xs" value={pick} onChange={(e) => setPick(e.target.value)}>
          <option value="">Pick a project</option>
          {projects.filter((p) => p.id !== 'KIP').map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <button className={BTN} disabled={!pick} onClick={() => void window.krypt.codesearch.build(pick)}>
          Build its index now
        </button>
      </div>
    </div>
  );
}

const WRITES: Array<{ value: DbConnection['writes']; label: string }> = [
  { value: 'never', label: 'No changes' },
  { value: 'ask', label: 'Ask every time' },
  { value: 'mode', label: "Thread's mode" },
];

/** Databases: the list, each one's rule for changes, and a form to add one. The connection string goes in and never comes back. */
function DatabaseControls({ open = false }: { open?: boolean }) {
  const settings = useApp((s) => s.settings);
  const projects = projectPicks(useApp((s) => s.projects), useApp((s) => s.threads));
  const save = useApp((s) => s.saveSettings);
  const list = settings.dbConnections ?? [];
  const [form, setForm] = useState<{ id?: string; name: string; kind: DbKind; secret: string; projectId: string; writes: DbConnection['writes'] } | null>(open && !list.length ? { name: '', kind: 'postgres', secret: '', projectId: '', writes: 'never' } : null);
  const [err, setErr] = useState('');
  const [tests, setTests] = useState<Record<string, { ok: boolean; note: string } | 'busy'>>({});
  const put = async (c: Partial<DbConnection> & { secret?: string }): Promise<boolean> => {
    const r = await window.krypt.db.save(c);
    setErr(r.error ?? '');
    return !r.error;
  };
  const test = async (id: string): Promise<void> => {
    setTests((t) => ({ ...t, [id]: 'busy' }));
    const r = await window.krypt.db.test(id);
    setTests((t) => ({ ...t, [id]: r }));
  };
  const rows = settings.dbRows ?? 200;
  return (
    <div className="space-y-2">
      {list.length === 0 && !form && <div className="text-white/45">No database added yet.</div>}
      {list.map((c) => {
        const t = tests[c.id];
        return (
          <div key={c.id} className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-2.5">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-white/90">{c.name}</span>
              <span className="text-white/40">
                {c.kind === 'postgres' ? 'Postgres' : c.kind === 'mysql' ? 'MySQL' : 'SQLite'} · {c.label}
                {c.projectId ? ` · only ${projects.find((p) => p.id === c.projectId)?.name ?? 'one project'}` : ''}
              </span>
              <span className="ml-auto flex gap-1.5">
                <button className={BTN} disabled={t === 'busy'} onClick={() => void test(c.id)}>
                  {t === 'busy' ? 'Trying' : 'Test'}
                </button>
                <button className={BTN} onClick={() => setForm({ id: c.id, name: c.name, kind: c.kind, secret: '', projectId: c.projectId ?? '', writes: c.writes })}>
                  Change
                </button>
                <ConfirmDelete question="Remove it?" title="Its saved address and password go too. The database itself is not touched." className={BTN} onConfirm={() => void window.krypt.db.remove(c.id)}>
                  Remove
                </ConfirmDelete>
              </span>
            </div>
            {t && t !== 'busy' && <div className={cls('mt-1', t.ok ? 'text-emerald-300' : 'text-rose-300/90')}>{t.note}</div>}
            <div className="mt-2 flex items-center gap-2">
              <span className="text-white/55">Changes</span>
              <GlassSegmented size="xs" value={c.writes} onChange={(v) => void put({ ...c, writes: v })} options={WRITES} />
            </div>
          </div>
        );
      })}
      {form ? (
        <div className="space-y-2 rounded-lg border border-white/[0.1] bg-white/[0.03] p-2.5">
          <div className="flex gap-2">
            <input className="input flex-1 py-1.5 text-xs" placeholder="Name the agent uses, e.g. shop" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <GlassSegmented
              size="xs"
              value={form.kind}
              onChange={(v) => setForm({ ...form, kind: v })}
              options={[
                { value: 'postgres', label: 'Postgres' },
                { value: 'mysql', label: 'MySQL' },
                { value: 'sqlite', label: 'SQLite' },
              ]}
            />
          </div>
          <input
            type="password"
            className="input w-full py-1.5 text-xs"
            placeholder={form.id ? 'Saved. Type a new one to replace it.' : form.kind === 'sqlite' ? 'Full path of the .db file' : form.kind === 'mysql' ? 'mysql://user:password@host:3306/database' : 'postgres://user:password@host:5432/database'}
            value={form.secret}
            onChange={(e) => setForm({ ...form, secret: e.target.value })}
          />
          <div className={open ? 'hidden' : 'flex flex-wrap items-center gap-2'}>
            <span className="text-white/55">For</span>
            <select className="input py-1 text-xs" value={form.projectId} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
              <option value="">every project</option>
              {projects.filter((p) => p.id !== 'KIP').map((p) => (
                <option key={p.id} value={p.id}>
                  only {p.name}
                </option>
              ))}
            </select>
            <span className="ml-2 text-white/55">Changes</span>
            <GlassSegmented size="xs" value={form.writes} onChange={(v) => setForm({ ...form, writes: v })} options={WRITES} />
          </div>
          {err && <div className="text-rose-300/90">{err}</div>}
          <div className="flex gap-1.5">
            <button
              className={BTN}
              onClick={async () => {
                if (await put({ id: form.id, name: form.name, kind: form.kind, secret: form.secret || undefined, projectId: form.projectId || undefined, writes: form.writes })) setForm(null);
              }}
            >
              Save
            </button>
            <button
              className={BTN}
              onClick={() => {
                setForm(null);
                setErr('');
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button className={BTN} onClick={() => setForm({ name: '', kind: 'postgres', secret: '', projectId: '', writes: 'never' })}>
          Add a database
        </button>
      )}
      <div className={open ? 'hidden' : 'flex items-center gap-2 pt-1'}>
        <span className="font-semibold text-white/80">Rows per answer</span>
        <GlassSegmented
          size="xs"
          value={String(rows === 50 || rows === 1000 ? rows : 200)}
          onChange={(v) => void save({ dbRows: Number(v) })}
          options={[
            { value: '50', label: '50' },
            { value: '200', label: '200' },
            { value: '1000', label: '1000' },
          ]}
        />
      </div>
      <div className="text-white/45">
        {open ? 'Agents can only read it. You can allow changes later, in Settings on this page.' : 'Reads run read-only and one statement at a time. "Ask every time" shows an approval card before each change, even in a thread on Full access. The same on every agent.'}
      </div>
    </div>
  );
}

/** Docker: every container, or only this project's. */
function DockerControls({ on }: { on: boolean }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  if (!on) return <div className="text-white/40">Turn the plugin on to choose which containers it reaches.</div>;
  return (
    <div className="space-y-1.5">
      <GlassSegmented
        value={settings.dockerScope ?? 'all'}
        onChange={(v) => void save({ dockerScope: v })}
        options={[
          { value: 'all', label: 'Every container' },
          { value: 'project', label: "Only the project's" },
        ]}
      />
      <div className="text-white/45">Only the project's: containers Docker Compose started from the thread's own folder. Others are not listed and cannot be stopped or read.</div>
    </div>
  );
}

/** Offline dictation: the program and the speech model, each picked in a file dialog. */
const megabytes = (n: number): string => `${Math.round(n / 1_000_000).toLocaleString('en-US')} MB`;

/** Offline dictation: which engine, Parakeet's model (fetched on this button only), or whisper.cpp's own files. */
function DictationControls({ recheck }: { recheck: () => void }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const toast = useApp((s) => s.toast);
  const engine = settings.dictationEngine ?? (settings.dictationModel ? 'whisper' : 'parakeet');
  const [m, setM] = useState<SpeechModelState | null>(null);
  const [tried, setTried] = useState<SpeechTry | 'busy' | null>(null);
  const was = useRef<string>('');
  useEffect(() => {
    void window.krypt.speech.state().then(setM);
    return window.krypt.speech.on(setM);
  }, []);
  // The checklist above follows the model: look again when a download ends or the model goes.
  useEffect(() => {
    const now = `${m?.status}:${!!m?.installed}`;
    if (was.current && was.current !== now && m?.status !== 'downloading') recheck();
    was.current = now;
  }, [m, recheck]);
  const pick = (what: 'program' | 'model' | 'clear-program'): void =>
    void window.krypt.dictationPick(what).then((r) => {
      if (typeof r === 'string') return toast('warn', r);
      if (!r) return;
      useApp.setState({ settings: r });
      recheck();
    });
  const base = (p?: string): string => (p ? p.split(/[\\/]/).pop() ?? p : '');
  const busy = m?.status === 'downloading';
  const lang = (settings.voiceLanguage ?? '').toLowerCase();
  return (
    <div className="space-y-2 text-krypt-muted" data-dictation>
      <GlassSegmented
        value={engine}
        onChange={(v) => void save({ dictationEngine: v }).then(recheck)}
        options={[
          { value: 'parakeet', label: 'Parakeet' },
          { value: 'whisper', label: 'whisper.cpp' },
        ]}
      />
      {engine === 'parakeet' ? (
        <div className="space-y-2" data-speech-model={m?.status ?? ''}>
          <div>
            NVIDIA Parakeet TDT 0.6b v3 (licence CC BY 4.0), in the form of the sherpa-onnx project. It comes from {m?.source ?? 'huggingface.co/csukuangfj'}, a page of that project&apos;s author: {megabytes(m?.size ?? 672_000_000)} to download, and the same on disk. Nothing is fetched until you press the button.
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!m?.installed && !busy && (
              <button className={BTN} onClick={() => void window.krypt.speech.get().then(setM)}>
                Download the model ({megabytes(m?.size ?? 672_000_000)})
              </button>
            )}
            {busy && (
              <>
                <span className="text-white/80">Downloading {m?.percent ?? 0}%</span>
                <button className={BTN} onClick={() => void window.krypt.speech.cancel().then(setM)}>
                  Cancel
                </button>
              </>
            )}
            {m?.installed && !busy && (
              <>
                <span className="text-white/80">On this computer since {new Date(m.installed.at).toLocaleDateString()}</span>
                {m.sample && (
                  <button
                    className={BTN}
                    disabled={tried === 'busy'}
                    title="Runs the short recording that came with the model through the engine. No microphone is used."
                    onClick={() => {
                      setTried('busy');
                      void window.krypt.speech.try().then(setTried);
                    }}
                  >
                    {tried === 'busy' ? 'Listening' : 'Try it'}
                  </button>
                )}
                <button
                  className={BTN}
                  onClick={() => {
                    setTried(null);
                    void window.krypt.speech.remove().then(setM);
                  }}
                >
                  Remove
                </button>
              </>
            )}
          </div>
          {m?.error && <div className="text-amber-200/90">{m.error}</div>}
          {tried && tried !== 'busy' && (
            <div className={tried.ok ? 'text-white/70' : 'text-amber-200/90'} data-speech-try>
              {tried.ok
                ? `Heard, from its ${tried.seconds.toFixed(1)} second sample in ${(tried.ms / 1000).toFixed(1)} s${tried.loadMs > 500 ? ` (after ${(tried.loadMs / 1000).toFixed(1)} s to load the model)` : ''}: "${tried.text}"`
                : tried.message}
            </div>
          )}
          {lang && !PARAKEET_LANGS.includes(lang.slice(0, 2)) && (
            <div className="text-amber-200/90">Settings, General, Voice names the language &quot;{lang}&quot;, which Parakeet does not cover. Use whisper.cpp for it.</div>
          )}
          <div className="text-white/45">
            It works out the language from what you say (25 European languages); the Voice language setting is not used. The model stays in memory for five minutes after you last dictated. With this plugin off, the microphone button uses ElevenLabs when a key is saved.
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-[62px]">Program</span>
            <span className="min-w-0 max-w-[260px] truncate font-mono text-[11px] text-white/80" title={settings.dictationProgram || undefined}>
              {settings.dictationProgram ? base(settings.dictationProgram) : 'whisper-cli on the PATH'}
            </span>
            <button className={BTN} onClick={() => pick('program')}>
              Pick
            </button>
            {settings.dictationProgram && (
              <button className={BTN} onClick={() => pick('clear-program')} title="Use whisper-cli from the PATH again">
                Clear
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-[62px]">Model</span>
            <span className="min-w-0 max-w-[260px] truncate font-mono text-[11px] text-white/80" title={settings.dictationModel || undefined}>
              {settings.dictationModel ? base(settings.dictationModel) : 'none picked'}
            </span>
            <button className={BTN} onClick={() => pick('model')}>
              Pick
            </button>
          </div>
          <div className="text-white/45">The language follows Settings, General, Voice: a two-letter code there is used, anything else lets whisper detect it. With this plugin off, the microphone button uses ElevenLabs when a key is saved.</div>
        </>
      )}
    </div>
  );
}

/** Share a preview: how long a link lives and who may open it. */
function ShareControls({ on }: { on: boolean }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  if (!on) return <div className="text-white/40">Turn the plugin on to set how long a link lives.</div>;
  return (
    <div className="space-y-2 text-krypt-muted">
      <label className="flex items-center gap-2">
        A link stops after
        <input
          type="number"
          min={5}
          max={480}
          className="input w-[72px] py-1 text-xs"
          defaultValue={settings.shareMinutes ?? 30}
          onBlur={(e) => {
            const n = Math.min(480, Math.max(5, parseInt(e.target.value, 10) || 30));
            e.target.value = String(n);
            if (n !== (settings.shareMinutes ?? 30)) void save({ shareMinutes: n });
          }}
        />
        minutes
      </label>
      <label className="flex items-center gap-2" title="Leave empty and anyone with the link can open it. With addresses here, Cloudflare emails the visitor a one-time code first. Needs cloudflared 2026.9.2 or later. The addresses go to Cloudflare.">
        Only these people
        <input
          className="input w-[300px] py-1 text-xs"
          placeholder="anyone with the link"
          defaultValue={settings.shareMail ?? ''}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v !== (settings.shareMail ?? '')) void save({ shareMail: v });
          }}
        />
      </label>
      <div className="text-white/45">Email addresses or *@a-domain, with commas between. While a link is up, anyone who has it sees what that local site serves, so stop it when you are done.</div>
    </div>
  );
}

/** Numbered setup steps: a link opens in the browser, a command is shown to copy and never run. */
function StepList({ steps }: { steps: PluginStep[] }) {
  const toast = useApp((s) => s.toast);
  return (
    <ol className="space-y-1.5">
      {steps.map((s, i) => (
        <li key={i} className="flex gap-2">
          <span className="mt-px w-4 shrink-0 text-right text-white/35">{i + 1}.</span>
          <div className="min-w-0 flex-1">
            {keptIn(s.text)}{' '}
            {s.link && (
              <button onClick={() => void window.krypt.openExternal(s.link!.url)} className="text-krypt-purple hover:text-white">
                {s.link.label}
              </button>
            )}
            {s.command && (
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-md border border-white/10 bg-black/40 px-2 py-1 font-mono text-[11px] text-white/85">{s.command}</code>
                <button className={BTN} title="Copy the command" onClick={() => void navigator.clipboard.writeText(s.command!).then(() => toast('ok', 'Copied. Paste it in a terminal.'))}>
                  <Copy className="h-3 w-3" />
                </button>
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Image generation: which server, which model, how big and how many steps. */
function ImageControls({ on }: { on: boolean }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const [models, setModels] = useState<string[]>([]);
  useEffect(() => {
    if (on) void window.krypt.imageModels().then(setModels);
  }, [on, settings.imageGenUrl]);
  if (!on) return <div className="text-white/40">Turn the plugin on to pick a model.</div>;
  const remote = !!settings.imageGenUrl && !/^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:|\/|$)/i.test(settings.imageGenUrl);
  return (
    <div className="space-y-2 text-krypt-muted">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="flex items-center gap-1.5">
          Model
          <select className="input w-[240px] py-1 text-xs" value={settings.imageGenModel && models.includes(settings.imageGenModel) ? settings.imageGenModel : ''} onChange={(e) => void save({ imageGenModel: e.target.value })}>
            <option value="">{models.length ? `The first one (${models[0]})` : 'None found'}</option>
            {models.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5" title="The side of a picture when the agent names no size. Bigger needs more video memory and time.">
          Size
          <select className="input w-[90px] py-1 text-xs" value={String(settings.imageGenSize ?? 512)} onChange={(e) => void save({ imageGenSize: Number(e.target.value) })}>
            <option value="512">512</option>
            <option value="768">768</option>
            <option value="1024">1024</option>
          </select>
        </label>
        <label className="flex items-center gap-1.5" title="More steps are slower and often better. 20 suits most models; fast models want 4 to 8.">
          Steps
          <input
            type="number"
            min={4}
            max={60}
            className="input w-[64px] py-1 text-xs"
            defaultValue={settings.imageGenSteps ?? 20}
            onBlur={(e) => {
              const n = Math.min(60, Math.max(4, parseInt(e.target.value, 10) || 20));
              e.target.value = String(n);
              if (n !== (settings.imageGenSteps ?? 20)) void save({ imageGenSteps: n });
            }}
          />
        </label>
      </div>
      <label className="flex items-center gap-1.5" title="Leave empty to use ComfyUI on this computer (ports 8188 and 8000).">
        Address
        <input
          className="input w-[280px] py-1 font-mono text-xs"
          placeholder="this computer"
          defaultValue={settings.imageGenUrl ?? ''}
          onBlur={(e) => {
            const v = e.target.value.trim();
            if (v !== (settings.imageGenUrl ?? '')) void save({ imageGenUrl: v });
          }}
        />
      </label>
      {remote && <div className="text-amber-200/80">That address is another computer: the agent's prompts and the pictures travel there.</div>}
    </div>
  );
}

/** Screen reading: only when asked, or with every screenshot. */
function OcrControls({ on }: { on: boolean }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  if (!on) return <div className="text-white/40">Turn the plugin on to choose when it reads.</div>;
  return (
    <label className="flex items-start gap-1.5 text-krypt-muted" title="Off: the agent asks for the words with its text tool when it wants them. On: every screenshot comes with them, which suits models that read no pictures and costs a little more on ones that do.">
      <input type="checkbox" className="mt-0.5" checked={!!settings.ocrWith} onChange={(e) => void save({ ocrWith: e.target.checked })} />
      <span>Add the words to every screenshot (best for free models that read no pictures; otherwise the agent asks when it wants them)</span>
    </label>
  );
}

/** Where the virtual iPhone's control channel is: a port on Windows, a socket file on Linux. */
function IphoneControls({ on }: { on: boolean }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const [note, setNote] = useState<{ ok: boolean; note: string } | null>(null);
  if (!on) return <div className="text-white/40">Turn the plugin on to set where the phone answers.</div>;
  return (
    <div className="flex flex-wrap items-center gap-3 text-krypt-muted">
      {window.krypt.platform === 'win32' ? (
        <label className="flex items-center gap-2" title="The emulator's control port. 4456 unless you changed it there.">
          Port
          <input
            type="number"
            className="input w-[84px] py-1 text-xs"
            defaultValue={settings.iphonePort ?? 4456}
            onBlur={(e) => {
              const n = parseInt(e.target.value, 10);
              const ok = n > 0 && n < 65536;
              e.target.value = String(ok ? n : settings.iphonePort ?? 4456);
              if (ok && n !== (settings.iphonePort ?? 4456)) void save({ iphonePort: n });
            }}
          />
        </label>
      ) : (
        <label className="flex items-center gap-2" title="The socket file vphone-linux makes when started with VSOCK=uds.">
          Socket
          <input
            className="input w-[260px] py-1 font-mono text-xs"
            defaultValue={settings.iphoneSocket ?? '/tmp/vphone-vsock/3.sock'}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v.startsWith('/') && v !== (settings.iphoneSocket ?? '/tmp/vphone-vsock/3.sock')) void save({ iphoneSocket: v });
            }}
          />
        </label>
      )}
      <button className={BTN} onClick={() => void window.krypt.iphoneHealth().then(setNote)}>
        Check the phone
      </button>
      {note && <span className={note.ok ? 'text-emerald-300/90' : 'text-amber-200/90'}>{note.note}</span>}
    </div>
  );
}

/** Desktop control: how far it reaches and how long an idle thread keeps it. */
function DesktopControls() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const reach = deskReach(settings, window.krypt.platform);
  const saver = deskSaved(settings, window.krypt.platform);
  const windows = window.krypt.platform === 'win32';
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <GlassSegmented
          value={reach}
          onChange={(v) => void save(deskPatch(settings, v))}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'look', label: 'Look' },
            { value: 'act', label: 'Look and act' },
          ]}
        />
        {reach !== 'off' && (
          <label className="flex items-center gap-2 text-krypt-muted" title="How long a thread keeps the desktop without using it before it is taken back.">
            Taken back after
            <input
              type="number"
              min={1}
              max={60}
              className="input w-[64px] py-1 text-xs"
              defaultValue={settings.desktopMinutes ?? 10}
              onBlur={(e) => {
                const n = Math.min(60, Math.max(1, parseInt(e.target.value, 10) || 10));
                e.target.value = String(n);
                if (n !== (settings.desktopMinutes ?? 10)) void save({ desktopMinutes: n });
              }}
            />
            idle minutes
          </label>
        )}
      </div>
      {saver && <div className="text-white/70">Off because Token use is on Saver: it adds about 3k tokens to every request. Pick Look and act to have it on anyway.</div>}
      {reach !== 'off' && windows && (
        <label className="flex items-start gap-1.5 text-krypt-muted" title="The Desktop button then lists your open windows. The agent sees only the one you pick, and a click or key anywhere else is refused. Made for a remote desktop window, so the agent works on another computer instead of this one.">
          <input type="checkbox" className="mt-0.5" checked={!!settings.desktopOneWindow} onChange={(e) => void save({ desktopOneWindow: e.target.checked })} />
          <span>Pick a window when handing over (the agent sees and uses only that one: a remote desktop window, say)</span>
        </label>
      )}
      {reach === 'act' && (
        <label className="flex items-start gap-1.5 text-krypt-muted" title="By the button's name, in the languages most people use. A button that is only a picture is not caught.">
          <input type="checkbox" className="mt-0.5" checked={settings.desktopAsk !== false} onChange={(e) => void save({ desktopAsk: e.target.checked })} />
          <span>Always ask me before it presses Send, Delete, Pay or the like</span>
        </label>
      )}
      {reach === 'act' && window.krypt.platform === 'darwin' && <div className="text-amber-200/80">On a Mac, allow Kip Agent under System Settings, Privacy and Security, Accessibility (for the mouse and keyboard) and Screen Recording (for pictures).</div>}
      {reach === 'act' && window.krypt.platform === 'linux' && <div className="text-amber-200/80">On Linux the mouse and keyboard need an X11 session and the xdotool program (for example: sudo apt install xdotool). Password boxes cannot be recognised here: the agent is told never to type one.</div>}
      <div className="text-white/45">
        It works in your open apps in the background, and you go on using the mouse and keyboard. It takes them only for what can&apos;t be done that way, and never while you use them. Pictures and the words in your windows go to that thread's model provider, so close what it should not see. It cannot act on Kip's own window, and it refuses to type into password boxes it can recognise. Agents over ACP (Codex and others) get it too; they ask permission their own way, so
        for them handing over the desktop is the permission. Stop, or Ctrl+Alt+End from anywhere, takes the desktop back.
      </div>
    </div>
  );
}
