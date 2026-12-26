import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { TOKEN_PRESETS } from '@shared/tokenPresets';
import { untouched } from '@shared/agentTiers';
import { inDollars, median, passed, passes, perPass, runsOn, tuneKey, versus } from '@shared/tune';
import { TIERS, TIER_LABEL, type FindEstimate, type FindResult, type ScanArm, type ScanCost, type ScanEstimate, type ScanResult, type ScanRun, type ScanSize, type ScanState, type ScanTarget } from '@shared/types';
import { useAsked } from '../../lib/asked';
import { useApp } from '../../state/store';
import { cls, smallUsd } from '../../lib/format';
import { modelGroups, parsePick } from '../../lib/models';
import { cash } from '../../lib/screen';
import { Toggle } from '../ui';
import { ShareResultButton } from '../TuneResult';
import { BTN, BTN_PRIMARY, Card, Heading } from './parts';

const SELECT = 'input py-1.5 text-xs';

export const tokens = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));
export const usd = (n: number): string => cash(n >= 10 ? `$${n.toFixed(0)}` : n >= 0.1 ? `$${n.toFixed(2)}` : smallUsd(n));
const secs = (ms: number): string => (ms >= 120_000 ? `${Math.round(ms / 60_000)} min` : ms >= 9_950 ? `${Math.round(ms / 1000)} s` : `${(ms / 1000).toFixed(1)} s`);
const used = (r: Pick<ScanRun, 'input' | 'output' | 'cacheRead' | 'cacheWrite'>): number => r.input + r.output + r.cacheRead + r.cacheWrite;
const speed = (runs: ScanRun[]): string => secs(median(runs.map((r) => r.ms)));
const when = (at: number): string => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const presetName = (id: string | undefined): string => TOKEN_PRESETS.find((p) => p.id === id)?.label ?? 'your own mix';

const SIZES: Array<[ScanSize, string]> = [
  ['quick', 'Quick: everything on against the leanest'],
  ['full', 'Full: all four presets'],
  ['deep', 'Deep: six tasks, three of them harder'],
];

/** What it is going to use, said before it starts. */
function costLine(c: ScanCost, plan: boolean): string {
  const many = c.upTo > c.runs;
  const money = c.usd === null ? 'At least one model has no known price, so there is no dollar figure.' : c.usd === 0 ? 'Free at list prices.' : `About ${usd(c.usd)} at list prices${many && c.maxUsd !== null ? `, ${usd(c.maxUsd)} at most` : ''}.`;
  return `${c.runs} short runs, about ${tokens(c.tokens)} tokens, most of them cached re-reads${many ? `. Up to ${c.upTo} runs and ${tokens(c.maxTokens)} tokens if something fails or is too close to call` : ''}. ${money}${plan && c.usd ? ' On a subscription that counts toward your limit, not a bill.' : ''}`;
}

/** Everything some runs used, the cache warm-ups included: what it cost the person, not what is compared. */
function spent(parts: Array<{ runs: ScanRun[]; warm?: ScanArm['warm'] }>): string {
  const all = parts.flatMap((a) => [...a.runs.map((x) => ({ tokens: used(x), cost: x.cost })), ...(a.warm ? [a.warm] : [])]);
  const cost = all.every((x) => x.cost !== null) ? all.reduce((n, x) => n + (x.cost ?? 0), 0) : null;
  if (parts.some((a) => a.runs.some((x) => x.unmeasured))) return 'tokens that were not reported';
  return `${tokens(all.reduce((n, x) => n + x.tokens, 0))} tokens in all${cost ? ` (${usd(cost)} at list prices)` : ''}`;
}

/** No figure for these runs: they did not say what they used, or show nothing at all beside others of the same agent that did not say. */
const silent = (runs: ScanRun[], all: Array<{ runs: ScanRun[] }>): boolean => runs.some((x) => x.unmeasured) || (!runs.some(used) && all.some((a) => a.runs.some((x) => x.unmeasured)));

/**
 * The usage scan (electron/scan.ts) for the models the person picks: which preset each does best on, or which of them
 * is the cheapest that works. It spends their tokens, so the estimate is on screen before the button, and it starts
 * from these buttons and nowhere else.
 */
export function UsageScan() {
  const providers = useApp((s) => s.providers);
  const settings = useApp((s) => s.settings);
  const [state, setState] = useAsked('scan');
  const [mode, setMode] = useState<'tune' | 'find'>(() => useApp.getState().scanPick?.mode ?? 'tune');
  // Each estimate with the picks it is for: the button waits until the one on screen is for what is picked now.
  const [gotEst, setEst] = useState<{ of: string; e: ScanEstimate } | null>(null);
  const [gotFind, setFind] = useState<{ of: string; e: FindEstimate } | null>(null);
  const [size, setSize] = useState<ScanSize>('quick');
  const [apply, setApply] = useState(true);
  const [error, setError] = useState('');

  // Everything connected, as the model menu lists it. An agent alone ("codex::") can be scanned, not compared.
  const groups = useMemo(() => modelGroups(providers).map((g) => ({ ...g, options: g.options.filter((o) => !o.disabled) })).filter((g) => g.options.length), [providers]);
  const label = useMemo(() => new Map(groups.flatMap((g) => g.options.map((o) => [o.value, o.label] as const))), [groups]);
  // What the person runs now: what new threads start on, the default model and Auto's first choices. The shipped tiers
  // are Claude's: no choice of somebody whose new threads run on an agent, or who is not signed in to Claude.
  const mine = useMemo(() => {
    const main = runsOn(settings, providers);
    const agent = providers.find((p) => p.id === parsePick(main).pid)?.kind === 'acp';
    const tiers = agent && untouched(settings.routing) ? [] : TIERS.map((t) => settings.routing.tiers?.[t]?.[0] ?? '').filter((k) => !(settings.claudeOut && k.startsWith('claude::')));
    return [...new Set([main, tuneKey(settings.defaultProvider || 'claude', settings.defaultModel), ...tiers])].filter((k) => label.has(k));
  }, [settings, providers, label]);
  // From a new-model note: start on that model (and, for an agent, the one it would replace), once.
  const [chosen, setChosen] = useState<string[] | null>(() => useApp.getState().scanPick?.keys ?? null);
  useEffect(() => {
    if (useApp.getState().scanPick) useApp.setState({ scanPick: null });
  }, []);
  const isAgent = (k: string): boolean => providers.find((p) => p.id === parsePick(k).pid)?.kind === 'acp';
  // An agent is scanned as it is, and compared by its models: the other kind of pick is left out of each.
  const fits = (k: string): boolean => label.has(k) && (mode === 'tune' ? !isAgent(k) || !parsePick(k).model : !!parsePick(k).model);
  const picks = (chosen ?? (mode === 'tune' ? mine.slice(0, 1) : mine)).filter(fits);
  const all = mine.filter(fits);
  const of = picks.join('|');
  const est = gotEst?.of === of ? gotEst.e : null;
  const find = gotFind?.of === of ? gotFind.e : null;
  const set = (next: string[]): void => setChosen([...new Set(next)]);

  useEffect(() => window.krypt.onScan(setState), [setState]);
  const targets: ScanTarget[] = picks.map((k) => ({ provider: parsePick(k).pid, model: parsePick(k).model }));
  const connected = providers.map((p) => `${p.id}:${p.enabled}:${(p.models ?? []).length}`).join();
  useEffect(() => {
    let off = false;
    void window.krypt.scanState().then((s) => !off && setState(s));
    if (picks.length && mode === 'tune') void window.krypt.scanEstimate(targets).then((e) => !off && setEst({ of, e }));
    else if (picks.length) void window.krypt.findEstimate(picks).then((e) => !off && setFind({ of, e }));
    return () => {
      off = true;
    };
    // `picks` and `targets` are new arrays every time: their contents are what counts.
  }, [of, mode, connected, state?.running, state?.results[0]?.at]);

  if (!state) return null;
  const running = state.running;
  const blocked = !picks.length ? 'Pick a model first.' : mode === 'tune' ? est?.blocked : find?.blocked;
  const ready = !!picks.length && (mode === 'tune' ? !!est : !!find) && !blocked;

  const start = async (): Promise<void> => {
    setError('');
    const res = mode === 'tune' ? await window.krypt.scanStart({ targets, size, apply }) : await window.krypt.findStart(picks);
    if (!res.ok) setError(res.error ?? 'It could not start.');
  };
  const tuned = Object.entries(settings.tuned ?? {});

  return (
    <>
      <Heading
        note={
          <>
            Your own models do a few small tasks and the app checks each result itself, so this works for any model you connect, including ones this app has never heard of. It uses your tokens: the estimate is below, and it stops by itself
            at twice that, at your spending ceiling, or when you press Stop. The runs happen in a folder of the app's, start none of your own MCP servers, are listed nowhere and are deleted afterwards. Small tasks cannot show everything:
            nothing here browses, uses a skill, runs a long session or starts a subagent.
          </>
        }
      >
        Tune it for your models
      </Heading>

      {(state.fresh.length > 0 || state.stale.length > 0) && !running && (
        <div className="mb-3 space-y-1 rounded-lg border border-amber-300/25 bg-amber-300/[0.06] px-3 py-2 text-xs leading-relaxed text-amber-100/90" role="status">
          {state.fresh.length > 0 && <div>New model connections detected: {state.fresh.join(', ')}. Scan them to tune token use for what you run now.</div>}
          {state.stale.length > 0 && <div>Due for another scan: {state.stale.join(', ')}. The presets or the tasks changed since the last one, or it is over 90 days old.</div>}
        </div>
      )}

      <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
        <div className="flex flex-wrap gap-2" role="group" aria-label="What to do">
          {(
            [
              ['tune', 'Best preset for each model'],
              ['find', 'Cheapest model that works'],
            ] as const
          ).map(([id, text]) => (
            <button key={id} type="button" aria-pressed={mode === id} disabled={running} onClick={() => setMode(id)} className={cls(BTN, mode === id ? 'bg-white/[0.12]' : 'opacity-70')}>
              {text}
            </button>
          ))}
        </div>
        <div className="mt-2 text-xs leading-relaxed text-white/55">
          {mode === 'tune'
            ? 'Each model does the same tasks with everything on and with less. The cheapest set that passed them all is kept for that model alone: new threads on it start with it, and nothing changes for your other models.'
            : 'Every model you pick does the same six tasks. The cheapest that pass, twice, are offered for quick and everyday work in Auto model. Nothing changes until you press the button under the result.'}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5" data-scan-picks>
          {picks.map((k) => (
            <span key={k} className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.05] py-1 pl-2.5 pr-1 text-xs text-white/90">
              {label.get(k)}
              <button type="button" disabled={running} aria-label={`Leave out ${label.get(k)}`} onClick={() => set(picks.filter((x) => x !== k))} className="rounded p-0.5 text-white/40 hover:text-white disabled:opacity-40">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          <select className={`${SELECT} w-[170px]`} aria-label="Add a model" value="" disabled={running} onChange={(e) => e.target.value && set([...picks, e.target.value])}>
            <option value="" className="bg-krypt-panel">
              Add a model
            </option>
            {groups.map((g) => {
              const left = g.options.filter((o) => fits(o.value) && !picks.includes(o.value));
              return left.length ? (
                <optgroup key={g.label} label={g.label} className="bg-krypt-panel">
                  {left.map((o) => (
                    <option key={o.value} value={o.value} className="bg-krypt-panel">
                      {o.label}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
          </select>
          {all.some((k) => !picks.includes(k)) && (
            <button type="button" className={BTN} disabled={running} onClick={() => set([...picks, ...all])}>
              Add every model I use
            </button>
          )}
        </div>
        {mode === 'tune' && (
          <select className={`${SELECT} mt-2 w-[300px]`} aria-label="Scan size" value={size} disabled={running} onChange={(e) => setSize(e.target.value as ScanSize)}>
            {SIZES.map(([v, l]) => (
              <option key={v} value={v} className="bg-krypt-panel">
                {l}
              </option>
            ))}
          </select>
        )}

        {!running && (
          <div className="mt-2.5 text-xs leading-relaxed text-white/70" data-scan-estimate>
            {blocked ?? (mode === 'tune' ? est && costLine(est[size], est.plan) : find && costLine(find, find.plan))}
            {!blocked && mode === 'tune' && est && (
              <>
                {est.last && (
                  <span className="text-white/45">
                    {' '}
                    The last scan of this one used {tokens(est.last.tokens)} tokens in {est.last.runs} runs{est.last.usd !== null ? ` (${usd(est.last.usd)})` : ''}.
                  </span>
                )}
                {size === 'deep' && est.models.some((m) => m.presets) && (
                  <div className="mt-1 text-white/45">
                    Adds a rename across files, a figure worked out from four files, and the one wrong rule among forty. On Claude it also tries one effort lower. The harder tasks have not been measured on a real model, so the estimate is
                    rougher.
                  </div>
                )}
                {est.models.some((m) => !m.presets && !m.blocked) && <div className="mt-1 text-white/45">This agent runs its own tools, so presets do not shape it: the scan compares it as it is with Auto model moving it between its own models.</div>}
                {est.models.filter((m) => m.blocked).map((m) => (
                  <div key={m.provider + m.model} className="mt-1 text-white/45">
                    Skipped: {m.blocked}
                  </div>
                ))}
              </>
            )}
            {!blocked && mode === 'find' && !!find?.unpriced.length && <div className="mt-1 text-white/45">No price known for {find.unpriced.join(', ')}: next to priced models they are tested but not ranked. You can set a price under Your prices on the Activity and usage page, once the model has been used.</div>}
          </div>
        )}

        {running && (
          <div className="mt-2.5 text-xs leading-relaxed text-white/80" role="status">
            Run {Math.min(state.done + 1, state.total)} of {state.total}
            {state.now ? `: ${state.now}` : ''}. {tokens(state.tokens)} tokens so far.
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-white/60" style={{ width: `${state.total ? Math.min(100, Math.round((state.done / state.total) * 100)) : 0}%` }} />
            </div>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-3">
          {running ? (
            <button type="button" className={BTN} onClick={() => void window.krypt.scanStop().then(setState)}>
              Stop
            </button>
          ) : (
            <button type="button" className={BTN_PRIMARY} disabled={!ready} onClick={() => void start()}>
              {mode === 'find' ? `Compare ${picks.length} models` : picks.length > 1 ? `Scan ${picks.length} models` : 'Scan'}
            </button>
          )}
          {!running && mode === 'tune' && <Toggle frost on={apply} onChange={setApply} label="Use the best set when it ends" />}
        </div>
        {error && <div className="mt-2 text-xs text-rose-200">{error}</div>}
      </div>

      {tuned.length > 0 && (
        <div className="mt-3 rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 text-xs" data-tuned>
          <div className="text-white/45">In use for new threads on these models, in place of the preset above:</div>
          {tuned.map(([key, t]) => (
            <div key={key} className="mt-1.5 flex flex-wrap items-center gap-2 text-white/85">
              <span className="font-semibold">{label.get(key) ?? key}</span>
              <span className="text-white/60">
                {presetName(t.preset)}
                {t.effort ? `, ${t.effort} effort` : ''}
                {t.saves > 0 ? `, ${t.saves}% less on the scan's tasks` : ''}
              </span>
              <button type="button" disabled={running} className="text-white/45 underline-offset-2 hover:text-white hover:underline disabled:opacity-40" onClick={() => void window.krypt.scanClear(key).then(setState)}>
                Use the app's preset
              </button>
            </div>
          ))}
        </div>
      )}

      {state.find && <Found f={state.find} busy={running} label={label} onState={setState} />}
      {state.results.map((r, i) => (
        <Result key={tuneKey(r.provider, r.model)} r={r} name={label.get(tuneKey(r.provider, r.model)) ?? (r.model || r.providerName)} open={i === 0 && (!state.find || state.find.at < r.at)} busy={running} onState={setState} />
      ))}
    </>
  );
}

const TH = 'py-1 pr-3 font-normal';

function Found({ f, busy, label, onState }: { f: FindResult; busy: boolean; label: Map<string, string>; onState: (s: ScanState) => void }) {
  const priced = f.models.every((m) => m.runs.every((r) => r.cost !== null));
  const picks = TIERS.filter((t) => f.tiers[t]);
  return (
    <div className="mt-3">
      <Card title="Cheapest model that works" sub={when(f.at)} defaultOpen>
        <div data-found>
          <table className="w-full text-left text-xs">
            <thead className="text-white/45">
              <tr>
                <th className={TH}>Model</th>
                <th className={TH}>Passed</th>
                <th className={`${TH} text-right`}>{priced ? 'List price a task' : 'Tokens a task'}</th>
                <th className="py-1 text-right font-normal">Time a task</th>
              </tr>
            </thead>
            <tbody className="text-white/85">
              {f.models.map((m) => {
                const failed = m.runs.filter((x) => !x.ok);
                const n = Math.max(1, m.runs.length);
                const roles = picks.filter((t) => f.tiers[t] === m.key);
                return (
                  <tr key={m.key} className="border-t border-white/[0.06] align-top">
                    <td className="py-1.5 pr-3">
                      <span className={cls(roles.length > 0 && 'font-semibold text-white')}>{m.label}</span>
                      {roles.length > 0 && <span className="ml-2 text-white/55">{roles.map((t) => TIER_LABEL[t]).join(', ')}</span>}
                      {m.out && <div className="text-white/40">Not ranked. {m.out}</div>}
                      {failed.length > 0 && <div className="text-white/40">{[...new Set(failed.map((x) => x.why ?? 'not passed'))].join('; ')}</div>}
                    </td>
                    <td className="py-1.5 pr-3 font-mono">
                      {m.runs.length - failed.length} of {m.runs.length}
                    </td>
                    <td className="py-1.5 pr-3 text-right font-mono">{!m.runs.length ? '' : silent(m.runs, f.models) ? 'not reported' : priced ? usd(m.runs.reduce((t, r) => t + (r.cost ?? 0), 0) / n) : tokens(m.runs.reduce((t, r) => t + used(r), 0) / n)}</td>
                    <td className="py-1.5 text-right font-mono">{m.runs.length ? speed(m.runs) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-2.5 text-xs leading-relaxed text-white/80">
            {f.stopped ? `${f.stopped} ` : ''}
            {f.verdict}
            {f.cut ? ` The last run ended early, so this is the result from before. ${f.cut}` : ''}
          </div>
          <div className="mt-1 text-xs text-white/45">
            A model that failed an easy task did not get the harder ones, so prices a task compare only between models with the same number of runs. It used {spent(f.models)}.
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-white/70">
            {f.applied ? (
              <>
                <span>In use: Auto model starts new threads with these.</span>
                <button type="button" className={BTN} disabled={busy} onClick={() => void window.krypt.findUndo().then(onState)}>
                  Put back what I had
                </button>
              </>
            ) : picks.length ? (
              <>
                <button type="button" className={BTN} disabled={busy} onClick={() => void window.krypt.findApply().then(onState)}>
                  Use these in Auto model
                </button>
                <span>
                  {picks.map((t) => `${TIER_LABEL[t]}: ${label.get(f.tiers[t]!) ?? f.tiers[t]}`).join(', ')}. New threads start on Auto, and what each tier had stays behind as its backup.
                </span>
              </>
            ) : f.stopped ? null : (
              <span>Auto model already has the right ones, so there is nothing to change.</span>
            )}
            {f.prior && !f.applied && (
              <button type="button" className={BTN} disabled={busy} onClick={() => void window.krypt.findUndo().then(onState)}>
                Put back what I had
              </button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}

function Result({ r, name, open, busy, onState }: { r: ScanResult; name: string; open: boolean; busy: boolean; onState: (s: ScanState) => void }) {
  const key = tuneKey(r.provider, r.model);
  const now = useApp((s) => s.settings.tuned?.[key]);
  const routing = useApp((s) => s.settings.routing);
  const n = Math.max(1, r.tasks);
  const base = r.arms.find((a) => a.id === r.base);
  const dollars = inDollars(r.arms);
  const already = !!r.pick && (!r.pick.preset || (now?.preset === r.pick.preset && now?.effort === r.pick.effort)) && (!r.pick.auto || (routing.enabled && routing.newThreads));
  const gives = TOKEN_PRESETS.find((p) => p.id === r.pick?.preset)?.cost;
  return (
    <div className="mt-3">
      <Card
        title={name}
        sub={`${r.model ? `${r.providerName}, ` : ''}${r.size}, ${when(r.at)}${r.applied || already ? `. Uses ${presetName(r.pick?.preset)}` : ''}`}
        defaultOpen={open}
      >
        <div data-scan-result={key}>
          {r.arms.length > 0 && (
            <table className="w-full text-left text-xs">
              <thead className="text-white/45">
                <tr>
                  <th className={TH}>Usage set</th>
                  <th className={TH}>Passed</th>
                  <th className={`${TH} text-right`}>{dollars ? 'List price' : 'Weighed'}</th>
                  <th className={`${TH} text-right`}>Time a task</th>
                  <th className="py-1 text-right font-normal">Against {base?.label.toLowerCase() ?? 'the first'}</th>
                </tr>
              </thead>
              <tbody className="text-white/85">
                {r.arms.map((a) => {
                  const blank = a.runs.length > 0 && silent(a.runs, r.arms);
                  const v = base && a !== base && a.runs.length >= n && !blank && !silent(base.runs, r.arms) ? versus(base.runs, a.runs, dollars) : null;
                  const diff = v ? Math.round(v.saves) : null;
                  const failed = a.runs.filter((x) => !x.ok);
                  const ran = [...new Set(a.runs.map((x) => x.model).filter(Boolean))];
                  const cost = perPass(a, n, dollars);
                  return (
                    <tr key={a.id} className={cls('border-t border-white/[0.06] align-top', r.pick?.arm === a.id && 'text-white')}>
                      <td className="py-1.5 pr-3">
                        <span className={cls(r.pick?.arm === a.id && 'font-semibold')}>{a.label}</span>
                        {r.pick?.arm === a.id && <span className="ml-2 text-white/55">best</span>}
                        {passes(a, n) > 1 && <span className="ml-2 text-white/40">{passes(a, n)} passes</span>}
                        {a.auto && ran.length > 0 && <div className="text-white/40">ran on {ran.join(', ')}</div>}
                        {failed.length > 0 && <div className="text-white/40">{failed.map((x) => x.why ?? 'not passed').join('; ')}</div>}
                      </td>
                      <td className="py-1.5 pr-3 font-mono">
                        {passed(a)} of {a.runs.length}
                      </td>
                      <td className="py-1.5 pr-3 text-right font-mono">{blank ? 'not reported' : !a.runs.length ? '' : dollars ? usd(cost) : tokens(cost)}</td>
                      <td className="py-1.5 pr-3 text-right font-mono">{a.runs.length ? speed(a.runs) : ''}</td>
                      <td className="py-1.5 text-right font-mono">{diff === null ? '' : diff > 0 ? `${diff}% less` : diff < 0 ? `${-diff}% more` : 'the same'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <div className="mt-2.5 text-xs leading-relaxed text-white/80">
            {r.stopped ? `${r.stopped} ` : ''}
            {r.verdict}
            {r.cut ? ` The last run ended early, so this is the result from before. ${r.cut}` : ''}
            {!dollars && r.arms.some((a) => a.runs.length) && !r.arms.some((a) => a.runs.some((x) => x.unmeasured)) ? ' It cost nothing or no price is known for every run, so sets are compared by tokens, with cached ones at a tenth and output at five times.' : ''}
          </div>
          {r.pick && gives && <div className="mt-1 text-xs leading-relaxed text-white/45">What {presetName(r.pick.preset)} gives up, which these tasks do not test: {gives}</div>}
          <div className="mt-1 text-xs leading-relaxed text-white/45">
            The price is for one pass over the {n} tasks. The scan used {spent(r.arms)}
            {r.arms.some((a) => a.warm) ? ', the small turns that warm the cache included. The table leaves those out: it compares what a task costs in a project already in use.' : '.'}
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-white/70">
            {r.applied ? (
              <>
                <span>In use for new threads on this model.</span>
                <button type="button" className={BTN} disabled={busy} onClick={() => void window.krypt.scanUndo(key).then(onState)}>
                  Put back what I had
                </button>
              </>
            ) : r.pick && already ? (
              <span>Already in use for this model.</span>
            ) : r.pick ? (
              <>
                <span>Not in use.</span>
                <button type="button" className={BTN} disabled={busy} onClick={() => void window.krypt.scanApply(key).then(onState)}>
                  Use it for this model
                </button>
              </>
            ) : null}
            {r.prior && !r.applied && (
              <button type="button" className={BTN} disabled={busy} onClick={() => void window.krypt.scanUndo(key).then(onState)}>
                Put back what I had
              </button>
            )}
            <ShareResultButton r={r} name={name} />
          </div>
        </div>
      </Card>
    </div>
  );
}
