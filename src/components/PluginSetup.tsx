import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, Check, Copy, ExternalLink, Loader2 } from 'lucide-react';
import type { PluginDef, PluginStatus } from '@shared/plugins';
import { guideFor, PACKS, TRY, USE, type KeyFor, type PackId, type PackState, type SetupStep } from '@shared/pluginsetup';
import type { SpeechModelState } from '@shared/types';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { tryPrompt } from '../lib/tryPrompt';
import { PluginScene, SetupArt } from './PluginArt';
import { BTN, BTN_PRIMARY } from './settings/parts';
import { PluginControls, PluginDetail, pluginOn, pluginOs, PluginSwitch } from './settings/PluginsTab';

// One plugin's page, for somebody in a hurry first: every step on one card at the top (paste the key, Save, switch it
// on), a step whose check passes ticked off. Under it the short animations, then its settings, then the exact steps.

const BIG = cls(BTN_PRIMARY, 'shrink-0 px-4 py-2 text-sm');
/** A plugin with nothing to set up: its switch is the whole card. */
const JUST_ON: SetupStep = { title: 'Turn it on', say: 'Nothing to install.', do: { kind: 'switch' }, art: { kind: 'switch' } };
const passed = (step: SetupStep, st: PluginStatus | undefined): boolean => {
  const hits = step.done ? (st?.checks ?? []).filter((c) => step.done!.test(c.label)) : [];
  return hits.length > 0 && hits.every((c) => c.ok);
};
/** The steps this computer still needs, by the page's own checks. */
const left = (steps: SetupStep[], st?: PluginStatus): SetupStep[] => steps.filter((s) => s.done && !passed(s, st));
/** Whether a plugin is off and has steps left, so its row says Set up in place of a switch. */
export const needsSetup = (p: PluginDef, on: boolean, st?: PluginStatus): boolean => !on && left(guideFor(p.id, pluginOs()), st).length > 0;

export function PluginPageBody({ p, st, recheck }: { p: PluginDef; st?: PluginStatus; recheck: () => void }) {
  const on = useApp((s) => pluginOn(s.settings, p));
  const os = pluginOs();
  const route = p.routes[os];
  const here = !!route && !route.elsewhere;
  const guide = here ? guideFor(p.id, os) : [];
  const steps = guide.length ? guide : [JUST_ON];
  const todo = left(steps, st);
  const ready = on && !!st?.ready && !todo.length;
  // Back from the browser, or from an installer: look again. Never on a timer.
  const waits = here && todo.length > 0;
  useEffect(() => {
    if (!waits) return;
    window.addEventListener('focus', recheck);
    return () => window.removeEventListener('focus', recheck);
  }, [waits]);
  const arts = ready ? [] : steps.filter((s) => s.art.kind !== 'switch');
  const ask = TRY[p.id];
  return (
    <div className="mt-6 space-y-4">
      {!route ? (
        <Lead title={`Not on ${os === 'win32' ? 'Windows' : os === 'darwin' ? 'Mac' : 'Linux'}`} />
      ) : route.elsewhere ? (
        <div className="space-y-4">
          <Lead title="Works through a connector" line={route.limit} />
          <button className={BIG} onClick={() => useApp.getState().openSettings('connectors')}>
            Open Connectors
          </button>
        </div>
      ) : (
        <div data-plugin-quick className="divide-y divide-white/[0.07] rounded-2xl border border-white/[0.12] bg-white/[0.03] px-5">
          {steps.map((s, i) => (
            <Quick key={s.title} n={steps.length > 1 ? i + 1 : 0} p={p} step={s} st={st} on={on} ready={ready} recheck={recheck} />
          ))}
          {ready && ask && (
            <button data-plugin-try onClick={() => void tryPrompt(ask).then((ok) => ok && useApp.getState().setShowPlugins(false))} title="Puts this in a message box. Nothing is sent until you send it." className="flex w-full items-center gap-3 py-3.5 text-left text-sm text-white/60 hover:text-white">
              <span className="min-w-0 flex-1">
                Try it: <span className="text-white/90">{ask}</span>
              </span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          )}
          {route.limit && <div className="py-3 text-xs text-amber-200/80">{route.limit}</div>}
        </div>
      )}
      <div data-plugin-arts className={cls('grid gap-4', arts.length ? 'min-[1100px]:grid-cols-2' : 'max-w-2xl')}>
        <Art title="What it does">
          <PluginScene id={p.id} />
        </Art>
        {arts.map((s) => (
          <Art key={s.title} title={s.title}>
            <SetupArt art={s.art} />
          </Art>
        ))}
      </div>
      {here && on && (
        <Fold title="Settings">
          <PluginControls p={p} recheck={recheck} />
        </Fold>
      )}
      <Fold title="Exact steps and details" open={!on}>
        <PluginDetail p={p} st={st} />
      </Fold>
    </div>
  );
}

const Art = ({ title, children }: { title: string; children: ReactNode }) => (
  <div>
    <div className="mb-2 text-xs font-semibold text-white/55">{title}</div>
    {children}
  </div>
);

/** One line of the card at the top: what it is, and the one thing to press. */
function Quick({ n, p, step, st, on, ready, recheck }: { n: number; p: PluginDef; step: SetupStep; st?: PluginStatus; on: boolean; ready: boolean; recheck: () => void }) {
  const [again, setAgain] = useState(false);
  const toggle = step.do.kind === 'switch';
  const done = toggle ? on : passed(step, st);
  const checks = step.done ? (st?.checks ?? []).filter((c) => step.done!.test(c.label)) : [];
  const said = done ? checks.map((c) => c.note).filter(Boolean).join(' ') : '';
  const missing = !done && on && step.do.kind !== 'key' ? checks.find((c) => !c.ok)?.note : undefined;
  const line = toggle ? (ready ? USE[p.id] ?? 'Ask for it in any thread.' : on && n ? 'It is on, and starts working when the rest is done.' : n ? step.say : USE[p.id] ?? step.say) : done ? said || 'Done.' : step.say;
  return (
    <div data-quick={step.do.kind} data-done={done} className="flex items-center gap-x-6 gap-y-3 py-4 max-[1250px]:flex-wrap">
      <div className="flex min-w-[240px] flex-1 items-start gap-3">
        {n > 0 && <Num n={n} done={done} />}
        <div className="min-w-0">
          <div className="text-[15px] font-semibold text-white">{toggle && on ? "It's on" : step.title}</div>
          <div className="mt-0.5 text-xs leading-relaxed text-white/55">{line}</div>
          {missing && <div className="mt-1 text-xs text-amber-200/90">{missing}</div>}
        </div>
      </div>
      {toggle ? (
        <PluginSwitch p={p} recheck={recheck} />
      ) : done && !again ? (
        step.do.kind === 'key' && (
          <button className={BTN} onClick={() => setAgain(true)}>
            Change
          </button>
        )
      ) : step.do.kind === 'manual' ? null : (
        <div className={cls('min-w-0', step.do.kind === 'key' || step.do.kind === 'form' || step.do.kind === 'command' ? 'w-[56%] max-[1250px]:w-full' : 'max-w-[46%] max-[1250px]:max-w-full')}>
          <Act p={p} step={step} st={st} recheck={() => (setAgain(false), recheck())} />
        </div>
      )}
    </div>
  );
}

const Lead = ({ title, line }: { title: string; line?: string }) => (
  <div>
    <div className="flex items-center gap-2.5 text-xl font-bold tracking-tight text-white">
      {title}
    </div>
    {line && <div className="mt-1.5 text-sm leading-relaxed text-white/65">{line}</div>}
  </div>
);
const Num = ({ n, done }: { n: number; done: boolean }) => (
  <span className={cls('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold', done ? 'bg-emerald-500/25 text-emerald-300' : 'bg-krypt-purple text-white')}>{done ? <Check className="h-3.5 w-3.5" /> : n}</span>
);

function Fold({ title, open = false, children }: { title: string; open?: boolean; children: ReactNode }) {
  const [start] = useState(open);
  return (
    <details open={start} className="group rounded-2xl border border-white/[0.08] bg-white/[0.02]" data-plugin-fold={title}>
      <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-3 text-sm font-semibold text-white/75 hover:text-white">
        <ArrowRight className="h-3.5 w-3.5 text-white/40 transition-transform group-open:rotate-90" /> {title}
      </summary>
      <div className="px-5 pb-5 text-xs leading-relaxed text-white/65">{children}</div>
    </details>
  );
}

/** The one thing to press in a step. */
function Act({ p, step, st, recheck }: { p: PluginDef; step: SetupStep; st?: PluginStatus; recheck: () => void }) {
  const toast = useApp((s) => s.toast);
  const save = useApp((s) => s.saveSettings);
  const d = step.do;
  if (d.kind === 'pack') return <PackAct id={d.pack} recheck={recheck} />;
  if (d.kind === 'speech') return <SpeechAct recheck={recheck} />;
  if (d.kind === 'key') return <KeyAct d={d} step={step} st={st} recheck={recheck} />;
  if (d.kind === 'link')
    return (
      <button className={BIG} onClick={() => void window.krypt.openExternal(d.url)}>
        {d.label} <ExternalLink className="ml-1 inline h-3.5 w-3.5" />
      </button>
    );
  if (d.kind === 'setting')
    return (
      <button className={BIG} onClick={() => void save(d.patch).then(recheck)}>
        {d.label}
      </button>
    );
  if (d.kind === 'command')
    return (
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg border border-white/10 bg-black/40 px-3 py-2 font-mono text-xs text-white/85">{d.command}</code>
          <button className={BTN_PRIMARY} onClick={() => void navigator.clipboard.writeText(d.command).then(() => toast('ok', 'Copied. Paste it in a terminal.'))}>
            <Copy className="mr-1 inline h-3 w-3" /> Copy
          </button>
        </div>
        {d.url && <Out url={d.url}>{d.label ?? 'Its page'}</Out>}
      </div>
    );
  if (d.kind === 'form')
    return (
      <div className="text-xs text-white/65">
        <PluginControls p={p} recheck={recheck} setup />
      </div>
    );
  return null;
}

const Out = ({ url, children }: { url: string; children: ReactNode }) => (
  <button className="text-xs text-white/55 underline decoration-white/25 underline-offset-2 hover:text-white" onClick={() => void window.krypt.openExternal(url)}>
    {children}
  </button>
);

function Meter({ percent, label }: { percent?: number; label: string }) {
  return (
    <div className="space-y-2" role="status">
      <div className="flex items-center gap-2 text-sm text-white/80">
        <Loader2 className="h-4 w-4 animate-spin" /> {label}
        {percent !== undefined && <span className="ml-auto font-mono text-xs text-white/60">{percent}%</span>}
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-white/10">
        <div className={cls('h-full rounded-full bg-krypt-gradient transition-[width] duration-300', percent === undefined && 'w-full animate-glow')} style={percent === undefined ? undefined : { width: `${percent}%` }} />
      </div>
    </div>
  );
}

function PackAct({ id, recheck }: { id: PackId; recheck: () => void }) {
  const [all, setAll] = useState<PackState[] | null>(null);
  const [err, setErr] = useState('');
  const pack = PACKS[id];
  const s = all?.find((x) => x.id === id);
  const waits = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => {
    void window.krypt.packs.state().then(setAll);
    const off = window.krypt.packs.on(setAll);
    return () => {
      off();
      waits.current.forEach(clearTimeout);
    };
  }, []);
  // A program that was just started needs a moment before it answers: a few looks after a press, then no more.
  const lookSoon = (): void => {
    waits.current.forEach(clearTimeout);
    waits.current = [0, 4_000, 10_000, 20_000, 40_000].map((ms) => setTimeout(recheck, ms));
  };
  if (!s) return null;
  if (s.status === 'working') return <Meter percent={s.percent} label={`Getting ${pack.name}${pack.winget && s.percent === undefined ? '. Your computer may ask you to allow it.' : ''}`} />;
  const page = (
    <button className={BIG} onClick={() => void window.krypt.openExternal(pack.page)}>
      Open its download page <ExternalLink className="ml-1 inline h-3.5 w-3.5" />
    </button>
  );
  return (
    <div className="space-y-2.5" data-pack={id}>
      {s.have && s.opens ? (
        <button className={BIG} onClick={() => void window.krypt.packs.open(id).then((e) => (setErr(e ?? ''), lookSoon()))}>
          Open {pack.name}
        </button>
      ) : s.can ? (
        <button className={BIG} onClick={() => void window.krypt.packs.get(id).then((v) => (setAll(v), lookSoon()))}>
          {pack.winget || pack.brew ? 'Install' : 'Get'} {pack.name}
        </button>
      ) : (
        page
      )}
      <div className="text-xs leading-relaxed text-white/50">
        {pack.note} {s.can && !s.have && <Out url={pack.page}>{pack.winget || pack.brew ? 'Its page' : 'The license'}</Out>}
        {s.can && !s.have && (pack.winget || pack.brew) && '. Installing it accepts its license.'}
      </div>
      {(s.error || err) && (
        <div className="space-y-2 text-xs text-amber-200/90">
          <div>That did not work: {s.error || err}</div>
          {s.error && page}
        </div>
      )}
    </div>
  );
}

function SpeechAct({ recheck }: { recheck: () => void }) {
  const [m, setM] = useState<SpeechModelState | null>(null);
  useEffect(() => {
    void window.krypt.speech.state().then(setM);
    return window.krypt.speech.on(setM);
  }, []);
  useEffect(() => {
    if (m?.installed && m.status === 'idle') recheck();
  }, [m?.installed, m?.status]);
  if (!m) return null;
  if (m.status !== 'idle' && m.status !== 'error') return <Meter percent={m.percent ?? 0} label="Getting the speech model" />;
  return (
    <div className="space-y-2">
      <button className={BIG} onClick={() => void window.krypt.speech.get().then(setM)}>
        Download it
      </button>
      <div className="text-xs text-white/50">NVIDIA Parakeet, from Hugging Face. 25 European languages. For any other language, pick whisper.cpp in Settings once it is on.</div>
      {m.error && <div className="text-xs text-amber-200/90">{m.error}</div>}
    </div>
  );
}

const SAVE: Record<KeyFor, (k: string) => Promise<string | undefined>> = {
  kryptpay: async (k) => {
    const s = await window.krypt.kryptPay.setKey(k);
    return s.error || (s.hasKey ? undefined : 'That key was not taken.');
  },
  kryptbio: async (k) => {
    const s = await window.krypt.kryptBio.setKey(k);
    return s.error || (s.hasKey ? undefined : 'That key was not taken.');
  },
  gitlab: async (k) => (await window.krypt.gitlab.set({ token: k })).error || undefined,
  linear: async (k) => ((await window.krypt.issues.setLinearKey(k)).hasKey ? undefined : 'That key was not taken.'),
};

function KeyAct({ d, step, st, recheck }: { d: Extract<SetupStep['do'], { kind: 'key' }>; step: SetupStep; st?: PluginStatus; recheck: () => void }) {
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [tried, setTried] = useState(false);
  const put = async (): Promise<void> => {
    if (!key.trim() || busy) return;
    setBusy(true);
    setErr('');
    setTried(false);
    try {
      const no = await SAVE[d.for](key.trim());
      if (no) setErr(no);
      else {
        setKey('');
        setTried(true);
        recheck();
      }
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // Saved, and the service said no to it: its own words.
  const bad = tried ? st?.checks.find((c) => step.done?.test(c.label) && !c.ok)?.note : undefined;
  return (
    <form className="space-y-1.5" onSubmit={(e) => (e.preventDefault(), void put())}>
      <div className="flex items-center gap-2">
        <input type="password" autoFocus autoComplete="off" aria-label="Paste the key" data-setup-key={d.for} className="input min-w-0 flex-1 py-2 text-sm" placeholder={`Paste your key: ${d.holder}`} value={key} onChange={(e) => (setKey(e.target.value), setErr(''))} />
        <button type="submit" data-key-save disabled={busy || !key.trim()} className={BIG}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save'}
        </button>
        <button type="button" className={cls(BTN, 'shrink-0 py-2')} onClick={() => void window.krypt.openExternal(d.url)}>
          Get a key <ExternalLink className="ml-1 inline h-3 w-3" />
        </button>
      </div>
      <div className={cls('text-xs', err || bad ? 'text-amber-200/90' : 'text-white/40')}>{err || bad || (tried ? 'Saved. Checking it now.' : 'Kept encrypted on this computer. No AI ever sees it.')}</div>
    </form>
  );
}
