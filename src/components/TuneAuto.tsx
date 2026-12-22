import { useEffect, useMemo, useState } from 'react';
import { Check, Share2 } from 'lucide-react';
import { shownAuto } from '@shared/tune';
import { TIERS, TIER_LABEL, type AutoSuggest, type FindEstimate, type FindResult, type ScanState } from '@shared/types';
import { modelGroups } from '../lib/models';
import { useApp } from '../state/store';
import { TopDialog } from './Loops';
import { BTN, BTN_PRIMARY } from './settings/parts';
import { tokens, usd } from './settings/UsageScan';
import { ResultPicture, ShareResult } from './TuneResult';

// Tune Auto: the search for the cheapest model that works (electron/scan.ts, find), with the
// models already picked from what is connected. The cost is on screen before Start, and nothing is used before a button.

export function TuneAuto() {
  const show = useApp((s) => s.showTuneAuto);
  return show ? <Dialog /> : null;
}

export function TuneAutoLink({ before, children }: { before?: () => void; children: React.ReactNode }) {
  return (
    <button type="button" data-open-tune-auto onClick={() => (before?.(), useApp.setState({ showTuneAuto: true }))} className="font-semibold text-white/80 underline decoration-white/25 underline-offset-2 hover:text-white">
      {children}
    </button>
  );
}

function Dialog() {
  const close = (): void => useApp.setState({ showTuneAuto: false });
  const providers = useApp((s) => s.providers);
  const [state, setState] = useState<ScanState | null>(null);
  const [offer, setOffer] = useState<AutoSuggest | null>(null);
  const [picks, setPicks] = useState<string[]>([]);
  const [est, setEst] = useState<{ of: string; e: FindEstimate } | null>(null);
  const [again, setAgain] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    void window.krypt.scanState().then(setState);
    void window.krypt.autoSuggest().then((o) => {
      setOffer(o);
      setPicks(o.models.filter((m) => m.on).map((m) => m.key));
    });
    return window.krypt.onScan(setState);
  }, []);
  const of = picks.join();
  useEffect(() => {
    let live = true;
    if (picks.length) void window.krypt.findEstimate(picks).then((e) => live && setEst({ of, e }));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [of, state?.running]);
  const names = useMemo(() => new Map(modelGroups(providers).flatMap((g) => g.options.map((o) => [o.value, o.label] as const))), [providers]);
  useEffect(() => {
    if (state?.running) setAgain(false);
  }, [state?.running]);
  if (!state || !offer) return null;

  if (state.running)
    return (
      <TopDialog title={state.kind === 'find' ? 'Comparing your models' : 'A tune is running'} close={close}>
        {/* No example picture here: its green ticks read as this run's own results. */}
        <div className="text-sm text-white/80" role="status" data-tune-auto="running">
          Test {Math.min(state.done + 1, state.total)} of {state.total}
          {state.now ? `: ${state.now}` : ''}
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10">
            <div className="h-full rounded-full bg-krypt-gradient transition-[width] duration-500" style={{ width: `${state.total ? Math.min(100, Math.round((state.done / state.total) * 100)) : 0}%` }} />
          </div>
          <div className="mt-2 text-xs text-white/50">{tokens(state.tokens)} tokens so far. You can close this: it carries on.</div>
        </div>
        <div className="mt-5 flex gap-2">
          <button className={BTN} onClick={() => void window.krypt.scanStop().then((s) => (setState(s), setAgain(true), setError('Stopped. Nothing was changed.')))}>
            Stop
          </button>
          <button className={BTN} onClick={close}>
            Close
          </button>
        </div>
      </TopDialog>
    );

  if (state.find && !again) return <Found f={state.find} names={names} close={close} onState={setState} again={() => (setError(''), setAgain(true))} />;

  // What is offered, and anything added by hand. An agent is only ever compared with itself.
  const rows = [...offer.models, ...picks.filter((k) => !offer.models.some((m) => m.key === k)).map((key) => ({ key, label: names.get(key) ?? key }))];
  const others = modelGroups(providers.filter((p) => !p.signedOut))
    .filter((g) => (offer.agent ? g.options.some((o) => o.value.startsWith(`${offer.agent}::`)) : !g.agent))
    .map((g) => ({ ...g, options: g.options.filter((o) => !o.disabled && !o.value.endsWith('::') && !o.value.endsWith('::auto') && !rows.some((r) => r.key === o.value)) }))
    .filter((g) => g.options.length);
  const e = est?.of === of ? est.e : null;
  const blocked = picks.length < 2 ? (offer.agent && rows.length < 2 ? 'This agent has listed one model here, so there is nothing to compare. Auto sorts its thinking level instead where it has one, and Tune my setup finds the best level.' : rows.length < 2 ? 'Auto needs at least two models to choose between. Add another in Settings, Models.' : 'Pick at least two models to compare.') : e?.blocked;
  const flip = (k: string): void => setPicks(picks.includes(k) ? picks.filter((x) => x !== k) : [...picks, k]);
  const start = async (): Promise<void> => {
    setError('');
    const r = await window.krypt.findStart(picks);
    if (!r.ok) setError(r.error ?? 'It could not start.');
  };
  return (
    <TopDialog title="Tune Auto" close={close}>
      <p className="text-sm leading-relaxed text-white/75">{offer.agent ? `Your ${providers.find((p) => p.id === offer.agent)?.name ?? ''} models`.replace('  ', ' ') : 'Your models'} do the same six small tasks, and the app checks the answers. Auto then sends quick and everyday work to the cheapest that got everything right.</p>
      <div className="mt-4 space-y-1.5" data-tune-auto="pick">
        {rows.map((m) => {
          const role = TIERS.filter((t) => offer.now[t] === m.key);
          return (
            <label key={m.key} className="flex cursor-pointer items-center gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-sm text-white/90 hover:bg-white/[0.06]">
              <input type="checkbox" className="accent-krypt-purple" checked={picks.includes(m.key)} onChange={() => flip(m.key)} />
              <span className="min-w-0 flex-1 truncate">{names.get(m.key) ?? m.label}</span>
              {role.length > 0 && <span className="shrink-0 text-[11px] text-white/50">{role.map((t) => TIER_LABEL[t]).join(', ')} now</span>}
            </label>
          );
        })}
      </div>
      {others.length > 0 && (
        <select className="input mt-2 w-full py-1.5 text-xs" value="" aria-label="Add a model to compare" onChange={(ev) => ev.target.value && setPicks([...picks, ev.target.value])}>
          <option value="" className="bg-krypt-panel">
            Add another model…
          </option>
          {others.map((g) => (
            <optgroup key={g.label} label={g.label} className="bg-krypt-panel">
              {g.options.map((o) => (
                <option key={o.value} value={o.value} className="bg-krypt-panel">
                  {o.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      )}
      <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-xs leading-relaxed text-white/65" data-tune-auto="cost">
        {blocked ? (
          blocked
        ) : e ? (
          <>
            <div className="text-sm font-semibold text-white">{e.usd === null ? `About ${tokens(e.tokens)} tokens` : e.usd === 0 ? 'Free' : `About ${usd(e.usd)}`}</div>
            {e.usd === null ? 'Not every model here has a known price. ' : e.usd > 0 ? `At list prices.${e.plan ? ' On a subscription it counts toward your limit and is not a bill.' : ' It is billed to your keys.'} ` : ''}
            {e.runs} short runs{e.usd !== null ? `, about ${tokens(e.tokens)} tokens` : ''}. Up to {e.maxUsd ? usd(e.maxUsd) : `${tokens(e.maxTokens)} tokens`} if the first pick does not hold up. You can stop it any time.
          </>
        ) : (
          'Working out the cost…'
        )}
      </div>
      {error && <div role="status" className="mt-2 text-xs text-amber-200">{error}</div>}
      <div className="mt-5 flex items-center gap-2">
        <button className={BTN_PRIMARY} disabled={!e || !!blocked} onClick={() => void start()}>
          Start
        </button>
        <button className={BTN} onClick={close}>
          Not now
        </button>
      </div>
    </TopDialog>
  );
}

function Found({ f, names, close, onState, again }: { f: FindResult; names: Map<string, string>; close: () => void; onState: (s: ScanState) => void; again: () => void }) {
  const routing = useApp((s) => s.settings.routing);
  const save = useApp((s) => s.saveSettings);
  const s = useMemo(() => shownAuto(f), [f]);
  const [sharing, setSharing] = useState(false);
  if (sharing && s) return <ShareResult s={s} tasks={new Set(f.models.flatMap((m) => m.runs.map((r) => r.task))).size} name="everyday work, with Auto model" tile="Everyday model" close={() => setSharing(false)} />;
  const changes = Object.keys(f.tiers).length > 0;
  const onAuto = routing.enabled && routing.newThreads;
  const inUse = !!f.applied || (!changes && !f.stopped && onAuto);
  const name = (k: string): string => names.get(k) ?? f.models.find((m) => m.key === k)?.label ?? k.slice(k.indexOf('::') + 2);
  return (
    <TopDialog title={f.stopped ? 'It stopped before the end' : inUse ? 'Auto is tuned' : changes ? 'A better line-up for Auto' : 'Auto already has the right models'} close={close}>
      <div data-tune-auto="result">
        {s && (
          <>
            <div className="mb-2 text-xs font-semibold text-white/60">Everyday work</div>
            <ResultPicture s={s} />
          </>
        )}
        {!f.stopped && f.chose && (
          <div className={`grid grid-cols-3 gap-2 ${s ? 'mt-4' : ''}`}>
            {TIERS.map((t) => {
              const k = f.chose![t];
              const m = f.models.find((x) => x.key === k);
              // A quick model is held to the easy tasks only: a miss on a harder one is not work it would be given.
              const runs = (m?.runs ?? []).filter((r) => t !== 'small' || !f.easy || f.easy.includes(r.task));
              const good = runs.filter((r) => r.ok).length;
              return (
                <div key={t} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5" data-tier={t}>
                  <div className="text-[11px] text-white/50">{TIER_LABEL[t]}</div>
                  <div className="mt-0.5 break-words text-sm font-bold leading-tight text-white">{k ? name(k) : 'None'}</div>
                  <div className="mt-1 text-[11px] text-white/55">
                    {f.tiers[t] ? 'New' : 'Stays'}
                    {runs.length ? `, ${good}/${runs.length} ${t === 'small' && f.easy ? 'easy ones ' : ''}passed` : ''}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <p className="mt-3 text-xs leading-relaxed text-white/60">
          {f.stopped ? `${f.stopped} ` : ''}
          {f.verdict}
        </p>
        {f.cut && <p className="mt-2 text-xs leading-relaxed text-amber-200/90">The last run ended early, so this is the result from before. {f.cut}</p>}
        {inUse && (
          <div className="mt-3 flex items-center gap-2 text-sm font-semibold text-emerald-300">
            <Check className="h-4 w-4" /> New threads start on Auto with these
          </div>
        )}
        <div className="mt-5 flex flex-wrap items-center gap-2">
          {!inUse && !f.stopped && (
            <button className={BTN_PRIMARY} onClick={() => (changes ? void window.krypt.findApply().then(onState) : void save({ routing: { ...routing, enabled: true, newThreads: true } }))}>
              {changes ? 'Use these' : 'Start new threads on Auto'}
            </button>
          )}
          {s && (
            <button className={`${inUse ? BTN_PRIMARY : BTN} inline-flex items-center gap-1.5`} onClick={() => setSharing(true)}>
              <Share2 className="h-3.5 w-3.5" /> Share
            </button>
          )}
          <button className={BTN} onClick={close}>
            {inUse || f.stopped ? 'Done' : 'Keep what I have'}
          </button>
          {(f.applied || f.prior) && (
            <button className={BTN} onClick={() => void window.krypt.findUndo().then(onState)}>
              Put back what I had
            </button>
          )}
          <button className={BTN} onClick={again}>
            Tune again
          </button>
        </div>
      </div>
    </TopDialog>
  );
}
