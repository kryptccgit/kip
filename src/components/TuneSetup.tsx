import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Gauge, Share2 } from 'lucide-react';
import { TOKEN_PRESETS } from '@shared/tokenPresets';
import { outcome, runsOn, shown, tuneKey } from '@shared/tune';
import type { ProviderView, ScanEstimate, ScanResult, ScanState, ThreadMeta } from '@shared/types';
import { modelGroups, parsePick, type PickGroup } from '../lib/models';
import { useApp } from '../state/store';
import { TopDialog, TuneLoop } from './Loops';
import { BTN, BTN_PRIMARY } from './settings/parts';
import { tokens, usd } from './settings/UsageScan';
import { useClaudeAccount } from './SimpleStart';
import { TuneAutoLink } from './TuneAuto';
import { ResultPicture, ShareResult } from './TuneResult';

// Tune my setup: the usage scan as three plain screens. What it does and costs, how far it is,
// what came out. The same scan as Settings, Token use (electron/scan.ts), at its quick size, one model at a time, and
// it never uses a result by itself: that is a button. Opened from Home, the end of the setup guide, Usage, Help and
// the palette (`showTune` in the store); it starts only from the button on it.

export function TuneSetup() {
  const show = useApp((s) => s.showTune);
  return show ? <Tune first={show.key} fresh={show.again} /> : null;
}

/** The model a thread really uses, or new threads do: its agent, Auto's everyday model there when Auto is on, else its own. */
function useMain(at?: Pick<ThreadMeta, 'provider' | 'model' | 'auto'>): string {
  const s = useApp((x) => x.settings);
  const providers = useApp((x) => x.providers);
  return runsOn(s, providers, at);
}

/** An agent is tuned as a whole, whichever of its models is picked. */
const whole = (key: string, providers: ProviderView[]): string => {
  const { pid } = parsePick(key);
  return providers.find((p) => p.id === pid)?.kind === 'acp' ? tuneKey(pid, '') : key;
};

/** Everything that can be tuned, as the model menu groups it. An agent is there once: it brings its own tools. */
function tunable(providers: ProviderView[]): PickGroup[] {
  return modelGroups(providers)
    .map((g) => ({ ...g, options: g.options.filter((o) => !o.disabled && whole(o.value, providers) === o.value) }))
    .filter((g) => g.options.length);
}
const namesOf = (groups: PickGroup[]): Map<string, string> => new Map(groups.flatMap((g) => g.options.map((o) => [o.value, o.label] as const)));

/** The scan as it stands, followed while it runs. */
export function useScan(): ScanState | null {
  const [state, setState] = useState<ScanState | null>(null);
  useEffect(() => {
    void window.krypt.scanState().then(setState, () => undefined);
    return window.krypt.onScan(setState);
  }, []);
  return state;
}

/** A tune that found nothing to use, in a model's row and as the result's title. */
const NO_PICK: Record<ReturnType<typeof outcome>, { row: string; title: string }> = {
  stopped: { row: 'Stopped before the end. Not tuned yet', title: 'It stopped before the end' },
  close: { row: 'Too close to call. Nothing changed', title: 'Too close to call' },
  failed: { row: 'It failed the test tasks. Nothing changed', title: 'It failed the test tasks' },
  unmeasured: { row: 'It does not say what it uses. Nothing changed', title: 'Its cost cannot be compared' },
  nothing: { row: 'Tuned: nothing to change', title: 'Nothing to change' },
};

/** One model: whether it is tuned, its last result, and a new run, each one press away. */
function TuneRow({ k, name, scan, before }: { k: string; name: string; scan: ScanState; before?: () => void }) {
  const tuned = useApp((s) => s.settings.tuned?.[k]);
  const r = scan.results.find((x) => tuneKey(x.provider, x.model) === k);
  const label = (id?: string): string => TOKEN_PRESETS.find((p) => p.id === id)?.label ?? '';
  const says = tuned
    ? `Tuned: ${label(tuned.preset)}${tuned.saves > 0 ? `, ${tuned.saves}% less per task` : ''}`
    : r?.applied
      ? 'Tuned: in use'
      : r?.pick
        ? r.pick.saves > 0
          ? `Found ${r.pick.saves}% less per task. Not in use yet`
          : `Works best with ${label(r.pick.preset) || 'what it has'}. Not in use yet`
        : r
          ? NO_PICK[outcome(r)].row
          : 'Not tuned yet';
  const go = (again: boolean): void => {
    before?.();
    useApp.setState({ showTune: { key: k, again } });
  };
  return (
    <div data-tune-row={k} className="flex items-center gap-3 py-2">
      <Gauge className={`h-4 w-4 shrink-0 ${tuned ? 'text-emerald-300' : 'text-krypt-purple'}`} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-semibold text-white/90">{name}</div>
        <div className="text-[11px] leading-snug text-white/55">{says}</div>
      </div>
      {r && !scan.running && (
        <button type="button" className="shrink-0 px-1 text-xs text-white/60 hover:text-white" onClick={() => go(false)}>
          Result
        </button>
      )}
      <button type="button" data-open-tune className={`${BTN} shrink-0`} onClick={() => go(true)}>
        {scan.running ? 'Running…' : r || tuned ? 'Retune' : 'Tune'}
      </button>
    </div>
  );
}

const again = (scan: ScanState): string => {
  const list = (l: string[]): string => `${l.slice(0, 3).join(', ')}${l.length > 3 ? ' and more' : ''}`;
  return scan.running
    ? `Running: test ${Math.min(scan.done + 1, scan.total)} of ${scan.total}.`
    : scan.fresh.length
      ? `New here: ${list(scan.fresh)}. Tune for it.`
      : scan.stale.length
        ? `Worth running again for ${list(scan.stale)}.`
        : '';
};
const OTHER = 'text-[11px] font-semibold text-white/60 hover:text-white';

/** In the Usage button's panel: the model this place uses (the thread's own in a thread), and a way to any other. */
export function TuneHere({ thread, before }: { thread?: Pick<ThreadMeta, 'provider' | 'model' | 'auto'>; before: () => void }) {
  const providers = useApp((s) => s.providers);
  const main = useMain();
  const mine = useMain(thread);
  const scan = useScan();
  const names = useMemo(() => namesOf(tunable(providers)), [providers]);
  if (!scan || !names.size) return null;
  const k = names.has(mine) ? mine : names.has(main) ? main : [...names.keys()][0];
  const line = again(scan);
  return (
    <div className={`mt-2 rounded-xl border px-3 pb-2 ${line && !scan.running ? 'border-amber-300/25 bg-amber-300/[0.06]' : 'border-white/10'}`}>
      <TuneRow k={k} name={names.get(k)!} scan={scan} before={before} />
      <div className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1 text-[11px] leading-snug text-white/55">{line}</span>
        <button type="button" className={OTHER} onClick={() => (before(), useApp.setState({ showTune: { again: true } }))}>
          Another model
        </button>
      </div>
    </div>
  );
}

/** Settings, Models: the model in use and every one tuned so far. */
export function TuneList() {
  const providers = useApp((s) => s.providers);
  const tuned = useApp((s) => s.settings.tuned);
  const main = useMain();
  const scan = useScan();
  const names = useMemo(() => namesOf(tunable(providers)), [providers]);
  if (!scan || !names.size) return null;
  const keys = [...new Set([main, ...Object.keys(tuned ?? {}), ...scan.results.map((r) => tuneKey(r.provider, r.model))])].filter((k) => names.has(k));
  return (
    <div data-tune-list className="glass-card mt-4 rounded-xl px-4 py-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white">Tuned for your models</div>
          <div className="text-xs text-white/55">{again(scan) || 'Each model gets the cheapest settings it still works on.'}</div>
        </div>
        <button type="button" className={BTN} onClick={() => useApp.setState({ showTune: { again: true } })}>
          Tune another model
        </button>
        <button type="button" data-open-tune-auto className={BTN} onClick={() => useApp.setState({ showTuneAuto: true })}>
          Tune Auto
        </button>
      </div>
      {keys.length > 0 && (
        <div className="mt-2 divide-y divide-white/[0.06] border-t border-white/[0.06]">
          {keys.map((k) => (
            <TuneRow key={k} k={k} name={names.get(k)!} scan={scan} />
          ))}
        </div>
      )}
    </div>
  );
}

/** On a model's chip in Settings, Models. */
export function TuneChip({ k, name }: { k: string; name: string }) {
  return (
    <button type="button" data-tune-chip={k} title={`Tune ${name}`} aria-label={`Tune ${name}`} onClick={() => useApp.setState({ showTune: { key: k } })} className="rounded p-0.5 text-white/40 hover:bg-white/10 hover:text-white">
      <Gauge className="h-3 w-3" />
    </button>
  );
}

function Tune({ first, fresh }: { first?: string; fresh?: boolean }) {
  const close = (): void => useApp.setState({ showTune: null });
  const providers = useApp((s) => s.providers);
  const main = useMain();
  const [acct] = useClaudeAccount();
  const options = useMemo(() => tunable(providers), [providers]);
  const label = useMemo(() => namesOf(options), [options]);
  const [picked, setPicked] = useState<string | null>(first ?? null);
  const key = picked && label.has(picked) ? picked : label.has(main) ? main : [...label.keys()][0] ?? '';
  const name = label.get(key) ?? key;

  const [state, setState] = useState<ScanState | null>(null);
  const [est, setEst] = useState<{ of: string; e: ScanEstimate } | null>(null);
  const [again, setAgain] = useState(!!fresh);
  const [error, setError] = useState('');
  useEffect(() => {
    void window.krypt.scanState().then(setState);
    return window.krypt.onScan(setState);
  }, []);
  useEffect(() => {
    if (!key) return;
    let live = true;
    void window.krypt.scanEstimate([{ provider: parsePick(key).pid, model: parsePick(key).model }]).then((e) => live && setEst({ of: key, e }));
    return () => {
      live = false;
    };
  }, [key, state?.running]);

  // A run that ends while this is open shows what it found, whichever model or button this was opened with.
  const seen = useRef(0);
  useEffect(() => {
    if (!state) return;
    if (state.running) {
      seen.current ||= Date.now();
      return setAgain(false);
    }
    const last = state.results[0];
    if (seen.current && state.kind !== 'find' && last && Math.max(last.at, last.cutAt ?? 0) >= seen.current) setPicked(tuneKey(last.provider, last.model));
    seen.current = 0;
  }, [state]);

  if (!state) return null;
  const result = state.results.find((r) => tuneKey(r.provider, r.model) === key);
  const now = est?.of === key ? est.e : null;
  const signedOut = parsePick(key).pid === 'claude' && !!acct && !acct.signedIn && !acct.error;
  const blocked = !key ? 'There is no model to tune yet. Turn one on in Settings first.' : signedOut ? 'Nobody is signed in to Claude here. Sign in, or pick another model.' : now?.blocked;

  // Which way Claude is paid for is read from its sign-in; for the others it is only known that they can be a subscription.
  const via = parsePick(key).pid === 'claude' ? acct?.via : null;
  const billed = via === 'plan' ? 'Your Claude plan covers it: it counts toward your limit and is not a bill.' : via === 'key' ? 'It is billed to your API key.' : now?.plan ? 'On a subscription it counts toward your limit and is not a bill.' : 'It is billed to your key.';
  const start = async (): Promise<void> => {
    setError('');
    const r = await window.krypt.scanStart({ targets: [{ provider: parsePick(key).pid, model: parsePick(key).model }], size: 'quick', apply: false });
    if (!r.ok) return setError(r.error ?? 'It could not start.');
    setAgain(false);
  };
  const more = (
    <button
      onClick={() => {
        close();
        useApp.getState().setShowOnboarding(false);
        useApp.getState().openSettings('tokens');
      }}
      className="ml-auto text-xs text-white/50 hover:text-white"
    >
      All the options
    </button>
  );
  // Over the setup guide there is no settings page to go to: finish the guide first.
  const overGuide = !useApp.getState().settings.onboarded || useApp.getState().showOnboarding;

  if (state.running)
    return (
      <TopDialog title={state.kind === 'find' ? 'Comparing your models' : 'Tuning'} close={close}>
        {/* No example picture here: its green ticks read as this run's own results. */}
        <div className="text-sm text-white/80" role="status" data-tune="running">
          Test {Math.min(state.done + 1, state.total)} of {state.total}
          {state.now ? `: ${state.now}` : ''}
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-krypt-gradient transition-[width] duration-500" style={{ width: `${state.total ? Math.min(100, Math.round((state.done / state.total) * 100)) : 0}%` }} />
          </div>
          <div className="mt-2 text-xs text-white/50">{tokens(state.tokens)} tokens so far. You can close this: it carries on, and Tune my setup brings it back.</div>
        </div>
        <div className="mt-5 flex gap-2">
          <button className={BTN} onClick={() => void window.krypt.scanStop().then((s) => (setState(s), setError('Stopped. Nothing was changed.')))}>
            Stop
          </button>
          <button className={BTN} onClick={close}>
            Close
          </button>
        </div>
      </TopDialog>
    );

  if (result && !again) return <Outcome r={result} name={name} close={close} onState={setState} again={() => setAgain(true)} more={overGuide ? null : more} />;

  const c = now?.quick;
  return (
    <TopDialog title="Tune my setup" close={close}>
      <TuneLoop />
      <p className="mt-4 text-sm leading-relaxed text-white/75">Your model does three small tasks on different settings, and the app checks the answers. You get the cheapest settings that still get everything right.</p>
      <label className="mt-4 block">
        <span className="mb-1.5 block text-xs font-semibold text-white/60">Model to tune</span>
        <select className="input w-full py-2 text-sm" value={key} onChange={(e) => setPicked(e.target.value)} aria-label="Model to tune">
          {options.map((g) => (
            <optgroup key={g.label} label={g.label} className="bg-krypt-panel">
              {g.options.map((o) => (
                <option key={o.value} value={o.value} className="bg-krypt-panel">
                  {o.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-xs leading-relaxed text-white/65" data-tune="cost">
        {blocked ? (
          blocked
        ) : c && now ? (
          <>
            <div className="text-sm font-semibold text-white">{c.usd === null ? `About ${tokens(c.tokens)} tokens` : c.usd === 0 ? 'Free' : `About ${usd(c.usd)}`}</div>
            {c.usd === null ? 'This model has no known price. ' : c.usd > 0 ? `At list prices. ${billed} ` : ''}
            {c.runs} short runs{c.usd !== null ? `, about ${tokens(c.tokens)} tokens` : ''}
            {c.upTo > c.runs ? `. Up to ${c.maxUsd ? usd(c.maxUsd) : `${tokens(c.maxTokens)} tokens`} if a test fails or it is too close to call` : ''}. You can stop it any time.
          </>
        ) : (
          'Working out the cost…'
        )}
      </div>
      {error && <div role="status" className="mt-2 text-xs text-amber-200">{error}</div>}
      <div className="mt-5 flex items-center gap-2">
        <button className={BTN_PRIMARY} disabled={!c || !!blocked} onClick={() => void start()}>
          Start
        </button>
        <button className={BTN} onClick={close}>
          Not now
        </button>
        {!overGuide && more}
      </div>
      <div className="mt-4 border-t border-white/[0.07] pt-3 text-xs text-white/55">
        More than one model? <TuneAutoLink before={close}>Tune Auto</TuneAutoLink> finds which of them should do quick, everyday and hard work.
      </div>
    </TopDialog>
  );
}

function Outcome({ r, name, close, onState, again, more }: { r: ScanResult; name: string; close: () => void; onState: (s: ScanState) => void; again: () => void; more: React.ReactNode }) {
  const key = tuneKey(r.provider, r.model);
  const tuned = useApp((s) => s.settings.tuned?.[key]);
  const routing = useApp((s) => s.settings.routing);
  const p = r.pick;
  const preset = TOKEN_PRESETS.find((x) => x.id === p?.preset);
  const what = [preset?.label, p?.auto ? 'Auto model' : ''].filter(Boolean).join(' with ');
  const inUse = !!r.applied || (!!p && (!p.preset || tuned?.preset === p.preset) && (!p.auto || (routing.enabled && routing.newThreads)));
  const s = useMemo(() => shown(r), [r]);
  const [sharing, setSharing] = useState(false);
  if (sharing && s) return <ShareResult s={s} tasks={r.tasks} name={name} close={() => setSharing(false)} />;
  const title = s && inUse ? 'Your setup is optimized' : !p ? NO_PICK[outcome(r)].title : p.saves > 0 ? `${what} costs ${p.saves}% less` : p.preset === 'full' ? 'Keep everything on' : `${what} works best`;
  return (
    <TopDialog title={title} close={close}>
      <div data-tune="result">
        <p className="text-sm leading-relaxed text-white/75">
          {!p
            ? `${r.stopped ? `${r.stopped} ` : ''}${r.verdict}`
            : p.saves > 0
              ? `On ${name}, for the scan's ${r.tasks} small tasks. It got every one of them right.`
              : p.preset === 'full'
                ? `On ${name}, the leaner settings got a task wrong, so this model needs everything on.`
                : r.verdict}
        </p>
        {r.cut && <p className="mt-2 text-xs leading-relaxed text-amber-200/90">The last run ended early, so this is the result from before. {r.cut}</p>}
        {s && (
          <div className="mt-5">
            <ResultPicture s={s} />
          </div>
        )}
        {p && p.saves > 0 && preset?.cost && (
          <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-xs leading-relaxed text-white/65">
            <span className="font-semibold text-white/85">What you give up:</span> {preset.cost} The tasks are small and do not test that.
          </div>
        )}
        {inUse && (
          <div className="mt-3 flex items-center gap-2 text-sm font-semibold text-emerald-300">
            <Check className="h-4 w-4" /> In use for new threads on {name}
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {p && !inUse && (
            <button className={BTN_PRIMARY} onClick={() => void window.krypt.scanApply(key).then(onState)}>
              Use it
            </button>
          )}
          {s && (
            <button className={`${inUse ? BTN_PRIMARY : BTN} inline-flex items-center gap-1.5`} onClick={() => setSharing(true)}>
              <Share2 className="h-3.5 w-3.5" /> Share
            </button>
          )}
          <button className={BTN} onClick={close}>
            {p && !inUse ? 'Keep what I have' : 'Done'}
          </button>
          {(r.applied || r.prior) && (
            <button className={BTN} onClick={() => void window.krypt.scanUndo(key).then(onState)}>
              Put back what I had
            </button>
          )}
          <button className={BTN} onClick={again}>
            Tune again
          </button>
          {more}
        </div>
      </div>
    </TopDialog>
  );
}

/** The way in: Home, and wherever a plain button fits. */
export function TuneButton({ className }: { className?: string }) {
  return (
    <button data-open-tune onClick={() => useApp.setState({ showTune: {} })} className={className} title="Find the cheapest settings that still work on your own model">
      <Gauge className="h-4 w-4" /> Tune my setup
    </button>
  );
}
