import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { DEFAULT_ROUTING, EFFORTS, TIERS, TIER_LABEL, type Effort, type RouteChoice, type RoutingSettings, type Tier } from '@shared/types';
import { otherAccount } from '@shared/accounts';
import { builtinEffort, builtinSource, builtinTiers, routable, serviceTiers, untouched } from '@shared/agentTiers';
import { modelGroups } from '../../lib/models';
import { autoLabel } from '../../lib/threadPick';
import { headRows } from '../../lib/waitText';
import { useApp } from '../../state/store';
import { Toggle } from '../ui';
import { BTN, Heading, Row } from './parts';

// Auto model's tuning: which models make up each tier, how a message is
// sorted, effort, background work and plan limits. The engine is
// electron/route.ts.

const TIER_NOTE: Record<Tier, string> = {
  small: 'Questions, tiny edits, yes and no, running a command.',
  normal: 'A normal change, a bug in one place.',
  hard: 'Design, big changes across files, tricky bugs, security, performance, Plan mode.',
};

const SELECT = 'input py-1.5 text-xs';

/** Settings with every field there, whatever an older version saved. */
function filled(r: Partial<RoutingSettings> | undefined): RoutingSettings {
  const x = r ?? {};
  return {
    ...DEFAULT_ROUTING,
    ...x,
    tiers: { ...DEFAULT_ROUTING.tiers, ...(x.tiers ?? {}) },
    effort: { ...DEFAULT_ROUTING.effort, ...(x.effort ?? {}) },
    background: { ...DEFAULT_ROUTING.background, ...(x.background ?? {}) },
    limitGuard: { ...DEFAULT_ROUTING.limitGuard, ...(x.limitGuard ?? {}) },
  };
}

export function AutoTab() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const limits = useApp((s) => s.limits);
  const providers = useApp((s) => s.providers);
  const r = filled(settings.routing);
  const set = (patch: Partial<RoutingSettings>): void => void save({ routing: { ...r, ...patch } });
  const heads = headRows(providers, limits);

  return (
    <>
      <Heading note="Each message goes to the cheapest model that can do it. Pick Auto in a thread's model menu (or as the default for new threads). Only models you turned on are used, each within its own limits.">Auto model</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Auto model" hint="Off: the menus don't offer Auto, and every thread stays on the model it has.">
          <Toggle on={r.enabled} onChange={(v) => set({ enabled: v })} />
        </Row>
        <Row label="New threads start on Auto" hint="Off: they start on the default model in General.">
          <Toggle on={r.newThreads} onChange={(v) => set({ newThreads: v })} />
        </Row>
        <Row label="Tune Auto" hint="Your own models do six small tasks. The cheapest that get them right do your quick and everyday work. You see the cost first.">
          <button type="button" data-open-tune-auto className={BTN} onClick={() => useApp.setState({ showTuneAuto: true })}>
            Tune Auto
          </button>
        </Row>
      </div>

      <Heading note="Rules are free and instant. The text model reads each message instead: better at telling a big job from a small one, for one cheap call per message (pick the text model in Settings, General).">How a message is sorted</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Sorting">
          <select className={`${SELECT} w-[200px]`} value={r.judge} onChange={(e) => set({ judge: e.target.value as RoutingSettings['judge'] })}>
            <option value="rules" className="bg-krypt-panel">
              Rules (free)
            </option>
            <option value="model" className="bg-krypt-panel">
              The text model reads it
            </option>
          </select>
        </Row>
        <div className="grid grid-cols-2 gap-3 py-3">
          <Words label="Always Hard" hint="One per line, matched anywhere in the message." value={r.hardWords} onSave={(v) => set({ hardWords: v })} placeholder={'migration\nauth'} />
          <Words label="Always Quick" hint="Checked after Always Hard." value={r.quickWords} onSave={(v) => set({ quickWords: v })} placeholder={'rename\nbump version'} />
        </div>
      </div>
      <TryIt />
      <OwnTiers r={r} />

      <Heading note="Each tier uses its first model that is on and hasn't run out; the rest are its backups, in order. A tier with nothing usable borrows from the nearest one. Claude, model servers and free models; other agents pick from their own models below.">Tiers</Heading>
      <div className="space-y-2.5">
        {TIERS.map((t) => (
          <TierCard key={t} tier={t} r={r} set={set} />
        ))}
      </div>
      <AgentTiers r={r} set={set} />
      <div className="mt-2 divide-y divide-white/[0.06]">
        <Row label="Effort follows the tier" hint="Claude models, and for another agent the reasoning level picked for the tier under Agents with their own models (Codex has its own built in). Off: each thread keeps the effort it has.">
          <Toggle on={r.autoEffort} onChange={(v) => set({ autoEffort: v })} />
        </Row>
        <Row label="Start on the everyday model" hint="A message that only looks hard (it says implement or refactor, it is long, it names many files) starts on the everyday tier. It goes up when a check has failed twice, when you say the last try did not work, or when you ask (use the best model, think hard, or a model of your tiers by name). Your own hard words and Plan mode still go straight to the top. On a 24-task benchmark the tasks sent up on their wording cost four times what the everyday model needed to pass them.">
          <Toggle on={r.cheapFirst !== false} onChange={(v) => set({ cheapFirst: v })} />
        </Row>
        {r.cheapFirst !== false && (
          <Row label="Learn from each project" hint="In a project where at least half of the recent tasks that started on the everyday model had to go up later (4 or more of them, in the last 30 days), such tasks start on the top tier there. Read from the run journal on this computer. As older tasks age out, it tries the everyday model again.">
            <Toggle on={r.learn !== false} onChange={(v) => set({ learn: v })} />
          </Row>
        )}
        <Row label="Keep a warm conversation's model" hint="After a turn the conversation sits in the prompt cache, and a different model starts cold: the whole conversation is written to its cache again. Auto still steps up to a bigger model at once.">
          <Toggle on={r.sticky} onChange={(v) => set({ sticky: v })} />
        </Row>
        {r.sticky && (
          <Row label="Warm for" hint="Auto: as long as Claude's cache keeps it, read from the last turn. An hour on a Claude plan, five minutes on most API keys.">
            <select className={`${SELECT} w-[200px]`} value={r.warmMinutes ?? 0} onChange={(e) => set({ warmMinutes: Number(e.target.value) })}>
              {[
                [0, 'Auto (what the cache says)'],
                [5, '5 minutes'],
                [60, '1 hour'],
              ].map(([v, l]) => (
                <option key={v} value={v} className="bg-krypt-panel">
                  {l}
                </option>
              ))}
            </select>
          </Row>
        )}
      </div>

      <Heading note="A thread can start helpers of its own, on the thread's own model. A smaller one costs less; it can also miss things and report them wrongly to the model that asked. Applies with Auto on or off, on Claude itself, when a thread's session next starts.">Subagents</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Subagents run on" hint="A tier's first Claude model, when the thread is on a bigger one. Never a bigger model than the thread's.">
          <select className={`${SELECT} w-[200px]`} value={r.subagentTier ?? 'same'} onChange={(e) => set({ subagentTier: e.target.value as 'same' | Tier })}>
            <option value="same" className="bg-krypt-panel">
              The thread's model
            </option>
            {(['normal', 'small'] as Tier[]).map((t) => (
              <option key={t} value={t} className="bg-krypt-panel">
                {TIER_LABEL[t]} at most
              </option>
            ))}
          </select>
        </Row>
      </div>

      <Heading note="Kip, his check-ins and briefs, teammates and side chats: work nobody reads message by message. A thread or automation whose model someone picked by hand is left alone.">Background work</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Route background work" hint="It goes on Auto even when you didn't pick Auto for it.">
          <Toggle on={r.background.on} onChange={(v) => set({ background: { ...r.background, on: v } })} />
        </Row>
        {r.background.on && (
          <Row label="Never above" hint="The biggest tier background work may use.">
            <select className={`${SELECT} w-[200px]`} value={r.background.maxTier} onChange={(e) => set({ background: { ...r.background, maxTier: e.target.value as Tier } })}>
              {TIERS.map((t) => (
                <option key={t} value={t} className="bg-krypt-panel">
                  {TIER_LABEL[t]}
                </option>
              ))}
            </select>
          </Row>
        )}
      </div>

      <ShareRows heads={heads} />

      <Heading note="Some AIs say how much of your plan you have used. The figure is the AI's own, from its fullest window.">Before a plan runs out</Heading>
      <div data-heads className="mb-1 max-w-[420px] space-y-1 text-xs">
        {heads.map((h) => (
          <div key={h.id} className="flex justify-between gap-3">
            <span className="min-w-0 truncate text-white/70">{h.name}</span>
            <span className="shrink-0 font-mono text-white/85">{h.said}</span>
          </div>
        ))}
        {!heads.length && <div className="text-krypt-muted">No reading yet. One arrives after a turn on an AI that reports its limits.</div>}
      </div>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Move work off an AI near its limit" hint="Background work and Quick and Everyday messages go to another service in their tier (or the nearest tier with one). Hard messages stay. A conversation still in the cache stays until 95%. Once a limit is reached, everything moves. A thread on an agent program keeps to that program's own models.">
          <Toggle on={r.limitGuard.on} onChange={(v) => set({ limitGuard: { ...r.limitGuard, on: v } })} />
        </Row>
        {r.limitGuard.on && (
          <Row label="Start at">
            <select className={`${SELECT} w-[200px]`} value={r.limitGuard.at} onChange={(e) => set({ limitGuard: { ...r.limitGuard, at: Number(e.target.value) } })}>
              {[50, 60, 70, 75, 80, 85, 90, 95].map((n) => (
                <option key={n} value={n} className="bg-krypt-panel">
                  {n}% used
                </option>
              ))}
            </select>
          </Row>
        )}
      </div>
      <div className="mt-4 text-[11px] leading-relaxed text-white/35">
        Every routed message shows where it went and why under the message. The Usage page shows what Auto saved against your default model. When a model runs out, the backups in General take over as before, and Auto skips that model until its limit resets, or for a while when that is not known.
      </div>
    </>
  );
}

const KIND = { plan: 'your plan', paid: 'charges per use', free: 'free', local: 'on your computer' } as const;

/** Share new work (electron/spread.ts). */
function ShareRows({ heads }: { heads: ReturnType<typeof headRows> }) {
  const share = useApp((s) => s.settings.share) ?? { on: false, ais: [] };
  const save = useApp((s) => s.saveSettings);
  const providers = useApp((s) => s.providers);
  const [ais, setAis] = useState<Awaited<ReturnType<typeof window.krypt.shareChoices>>>([]);
  useEffect(() => {
    let on = true;
    void window.krypt.shareChoices().then((l) => on && setAis(l));
    return () => void (on = false);
  }, [providers]);
  const picked = ais.filter((a) => share.ais.includes(a.id));
  return (
    <>
      <Heading note="A new thread starts on whichever of the AIs you tick has room: yours, and the ones Kip, his jobs and teammates start. Naming an AI always wins. A thread stays where it started.">Share new work</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Share new work between AIs" hint="Off: everything starts on your default. On: each AI you tick gets the tasks that start on it and your project's files.">
          <Toggle on={share.on} onChange={(v) => void save({ share: { ...share, on: v } })} />
        </Row>
      </div>
      {share.on && (
        <div className="mt-1 max-w-[520px]" role="group" aria-label="AIs that share new work">
          {ais.map((a) => (
            <label key={a.id} className="flex cursor-pointer items-center gap-2.5 rounded-md px-1 py-1.5 text-xs hover:bg-white/[0.03]">
              <input type="checkbox" className="accent-krypt-purple" checked={share.ais.includes(a.id)} onChange={(e) => void save({ share: { ...share, ais: e.target.checked ? [...share.ais.filter((x) => !otherAccount(providers, x, a.id)), a.id] : share.ais.filter((x) => x !== a.id) } })} />
              <span className="min-w-0 flex-1 truncate text-white/85">{a.name}</span>
              <span className="shrink-0 text-white/50">{[KIND[a.kind], heads.find((h) => h.id === a.id)?.said].filter(Boolean).join(', ')}</span>
            </label>
          ))}
          <div className="mt-1 text-[11px] leading-relaxed text-white/45">
            {picked.length < 2 ? 'Tick at least two. Until then everything starts on your default.' : 'The one with the fewest threads at work goes next, then the one with the most left. Nearly full ones wait. One that charges per use is taken only when no other has room.'}
            {ais.some((a) => ais.some((b) => otherAccount(providers, a.id, b.id))) && ' One account per service: ticking another unticks the first.'}
          </div>
        </div>
      )}
    </>
  );
}

function Words({ label, hint, value, onSave, placeholder }: { label: string; hint: string; value: string; onSave: (v: string) => void; placeholder: string }) {
  const [v, setV] = useState(value);
  return (
    <div>
      <div className="text-sm font-semibold text-white">{label}</div>
      <div className="mb-1.5 mt-0.5 text-xs text-krypt-muted">{hint}</div>
      <textarea className="input h-[84px] w-full resize-none py-1.5 font-mono text-xs" value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} />
    </div>
  );
}

/** Type a message, see where Auto would send it now. */
function TryIt() {
  const providers = useApp((s) => s.providers);
  const [text, setText] = useState('');
  const [res, setRes] = useState<RouteChoice | null | 'none'>(null);
  const [busy, setBusy] = useState(false);
  const run = async (): Promise<void> => {
    if (!text.trim()) return;
    setBusy(true);
    try {
      setRes((await window.krypt.routePreview(text)) ?? 'none');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="glass-card mt-3 rounded-xl px-3.5 py-3">
      <div className="text-xs font-semibold text-white/80">Try a message</div>
      <div className="mt-2 flex gap-2">
        <input className="input flex-1 py-1.5 text-xs" value={text} placeholder="refactor the auth module to use sessions" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void run()} />
        <button disabled={busy || !text.trim()} onClick={() => void run()} className={BTN}>
          {busy ? 'Sorting…' : 'Where would it go?'}
        </button>
      </div>
      {res && (
        <div className="mt-2 text-xs text-white/70">
          {res === 'none' ? (
            'No usable model in any tier: the thread would stay on the model it has.'
          ) : (
            <>
              <span className="font-semibold text-white">{TIER_LABEL[res.tier]}</span> → {autoLabel(res.key, providers)}
              {res.effort || res.agentEffort ? ` · effort ${res.effort ?? res.agentEffort}` : ''} <span className="text-white/45">({res.why})</span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Other agents (ACP) run their own models: Auto moves an agent between its own models, inside its own session.
 * The list is what the agent offered the last time a thread opened it.
 */
function AgentTiers({ r, set }: { r: RoutingSettings; set: (p: Partial<RoutingSettings>) => void }) {
  const providers = useApp((s) => s.providers);
  const threads = useApp((s) => s.threads);
  const pricedModels = useApp((s) => s.settings.pricedModels);
  const pricesAt = useApp((s) => s.settings.pricesAt);
  const guesses = useApp((s) => s.settings.agentGuess);
  const agents = providers.filter((p) => p.kind === 'acp' && p.enabled);
  if (!agents.length) return null;
  const money = (n: number): string => `$${n >= 10 ? n.toFixed(0) : n >= 1 ? n.toFixed(2).replace(/\.?0+$/, '') : n.toFixed(3).replace(/\.?0+$/, '')}`;
  const choicesOf = (pid: string, category: string): Array<{ value: string; name: string }> => {
    for (const t of [...threads].sort((a, b) => b.updatedAt - a.updatedAt)) {
      if (t.provider !== pid || !t.agent) continue;
      const o = t.agent.options.find((x) => x.category === category) ?? (category === 'model' ? t.agent.options.find((x) => x.id === 'model') : undefined);
      if (o?.choices.length) return o.choices;
    }
    return [];
  };
  const modelsOf = (pid: string): Array<{ value: string; name: string }> => choicesOf(pid, 'model');
  const putEffort = (pid: string, tier: Tier, v: string): void => {
    const cur = { ...(r.agentEffort?.[pid] ?? {}) };
    if (v) cur[tier] = v;
    else delete cur[tier];
    set({ agentEffort: { ...(r.agentEffort ?? {}), [pid]: cur } });
  };
  const put = (pid: string, tier: Tier, v: string): void => {
    const cur = { ...(r.agents?.[pid] ?? {}) };
    if (v) cur[tier] = v;
    else delete cur[tier];
    set({ agents: { ...(r.agents ?? {}), [pid]: cur } });
  };
  return (
    <>
      <Heading note="Codex, Gemini CLI and the other agents run their own models, and Auto moves an agent between them inside its own session. With nothing picked here an agent's models are sorted by what they cost: hard work on its newest top-priced model, everyday work on the newest at a half to an eighth of that price, quick messages on its cheapest. A model that comes out later is sorted the same way, with no update of the app. Codex also has its model families built in, for when no price is known. Where prices are not known or all the same, quick messages go to a model that calls itself small (Mini, Flash, Lite) and the rest stays on the agent's own model; an agent without one keeps its model and Auto sorts the thinking level. That is a first guess until you tune or pick. Auto never moves a thread from a free model to a paid one, or to another service inside the agent, by itself. Their limits are their own: moving work near a limit, below, does not apply.">Agents with their own models</Heading>
      <div className="mb-2.5 space-y-1">
        <Row
          label="Sort agents' models by price"
          hint={`List prices in dollars per million tokens (in / out, shown beside each model) from OpenRouter's public model list, matched by model name and read at most once a day; nothing of yours is sent. They are estimates for sorting, never a bill: an agent on a subscription is not charged them.${pricesAt ? ` Last read ${new Date(pricesAt).toLocaleDateString()}.` : ' Not read yet: it is read when an agent thread opens.'} Off: only your picks and the built-in families are used.`}
        >
          <Toggle on={r.byPrice !== false} onChange={(v) => set({ byPrice: v })} />
        </Row>
      </div>
      <div className="space-y-2.5">
        {agents.map((p) => {
          const models = modelsOf(p.id);
          const mine = r.agents?.[p.id] ?? {};
          const priced = pricedModels?.[p.id];
          const built = builtinTiers(p, models, priced, r, guesses?.[p.id]);
          const priceOf = (v: string | undefined): string => {
            const m = priced?.find((x) => x.value === v);
            return m ? ` (${money(m.input)} / ${money(m.output)})` : '';
          };
          const levels = choicesOf(p.id, 'thought_level');
          const myLevels = r.agentEffort?.[p.id] ?? {};
          // Thinking levels stand in only when there are no models to sort between.
          const byLevel = !Object.keys(built).length && r.byPrice !== false ? guesses?.[p.id]?.effort : undefined;
          const builtLevels = byLevel ?? builtinEffort(p);
          const known = routable({ ...r, agents: {} }, p, priced, guesses?.[p.id]);
          return (
            <div key={p.id} className="glass-card rounded-xl px-3.5 py-3">
              <div className="text-sm font-semibold text-white">{p.name}</div>
              {!models.length ? (
                <div className="mt-1 text-xs text-krypt-muted">
                  {known ? `Auto already knows ${p.name}'s models and needs nothing set here. ` : ''}Start a thread on {p.name} once: its models show here after it opens.
                </div>
              ) : (
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {TIERS.map((t) => (
                    <label key={t} className="text-xs text-krypt-muted">
                      {TIER_LABEL[t]}
                      <select className={`${SELECT} mt-1 w-full`} value={mine[t] ?? ''} onChange={(e) => put(p.id, t, e.target.value)}>
                        <option value="" className="bg-krypt-panel">
                          {built[t] ? `${{ price: 'By price', name: 'Built in', guess: 'By name' }[builtinSource(p, models, priced, r, t)]}: ${models.find((m) => m.value === built[t])?.name ?? built[t]}${priceOf(built[t])}` : byLevel ? 'The model the thread is on' : 'Nothing (nearest tier)'}
                        </option>
                        {models.map((m) => (
                          <option key={m.value} value={m.value} className="bg-krypt-panel">
                            {m.name}
                            {priceOf(m.value)}
                          </option>
                        ))}
                        {mine[t] && !models.some((m) => m.value === mine[t]) && (
                          <option value={mine[t]} className="bg-krypt-panel">
                            {mine[t]} (no longer offered)
                          </option>
                        )}
                      </select>
                      {r.autoEffort && levels.length > 0 && (
                        <select className={`${SELECT} mt-1 w-full`} aria-label={`${p.name} reasoning for ${TIER_LABEL[t]}`} value={myLevels[t] ?? ''} onChange={(e) => putEffort(p.id, t, e.target.value)}>
                          <option value="" className="bg-krypt-panel">
                            {builtLevels[t] ? `Reasoning, built in: ${levels.find((l) => l.value === builtLevels[t])?.name ?? builtLevels[t]}` : "Reasoning: the agent's own"}
                          </option>
                          {levels.map((l) => (
                            <option key={l.value} value={l.value} className="bg-krypt-panel">
                              Reasoning: {l.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </label>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

/** What Auto works out by itself for each model server (route.tiersOn), said where the tiers are picked. */
function OwnTiers({ r }: { r: RoutingSettings }) {
  const providers = useApp((s) => s.providers);
  const priced = useApp((s) => s.settings.pricedModels);
  const claudeOut = useApp((s) => !!s.settings.claudeOut);
  const rows = providers.map((p) => ({ p, ...serviceTiers(p, priced?.[p.id], r) })).filter((x) => x.tiers.normal);
  // The person's own tiers win as soon as there are any that can answer.
  if (!rows.length || (!untouched(r) && !(claudeOut && TIERS.every((t) => r.tiers[t].every((k) => k.startsWith('claude::')))))) return null;
  return (
    <>
      <Heading note="Worked out from the models in each server's menu. A thread on that server stays on it: Auto does not move to another account by itself. Pick models under Tiers, or tune, and those are used instead.">Sorted by itself</Heading>
      <div className="space-y-2.5" data-own-tiers>
        {rows.map(({ p, tiers, by }) => (
          <div key={p.id} className="glass-card rounded-xl px-3.5 py-3">
            <div className="text-sm font-semibold text-white">
              {p.name} <span className="ml-1 text-xs font-normal text-white/45">{by === 'price' ? 'by list price' : 'by size, a first guess until you tune'}</span>
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
              {TIERS.map((t) => (
                <div key={t} className="min-w-0">
                  <div className="text-krypt-muted">{TIER_LABEL[t]}</div>
                  <div className="truncate text-white/85" title={tiers[t]}>
                    {tiers[t]}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

function TierCard({ tier, r, set }: { tier: Tier; r: RoutingSettings; set: (p: Partial<RoutingSettings>) => void }) {
  const providers = useApp((s) => s.providers);
  const list = r.tiers[tier];
  const claudeOut = useApp((s) => !!s.settings.claudeOut);
  // Claude Code models only: Claude, model servers, free models.
  const groups = modelGroups(providers).filter((g) => !g.agent);
  const label = (v: string): string => {
    const o = groups.flatMap((g) => g.options.map((x) => ({ ...x, g: g.label }))).find((x) => x.value === v);
    return o ? `${o.g} · ${o.label}${claudeOut && v.startsWith('claude::') ? ' (not signed in)' : ''}` : `${v.replace('::', ' ')} (off or gone)`;
  };
  const put = (next: string[]): void => set({ tiers: { ...r.tiers, [tier]: next } });
  const move = (i: number, d: number): void => {
    const next = list.slice();
    [next[i], next[i + d]] = [next[i + d], next[i]];
    put(next);
  };
  return (
    <div className="glass-card rounded-xl px-3.5 py-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white">{TIER_LABEL[tier]}</div>
          <div className="text-xs text-krypt-muted">{TIER_NOTE[tier]}</div>
        </div>
        {r.autoEffort && (
          <select title="Effort for this tier (Claude models)" className={`${SELECT} w-[130px]`} value={r.effort[tier]} onChange={(e) => set({ effort: { ...r.effort, [tier]: e.target.value as Effort } })}>
            {EFFORTS.map((x) => (
              <option key={x} value={x} className="bg-krypt-panel">
                Effort {x}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="mt-2 space-y-1">
        {list.length === 0 && <div className="text-xs text-amber-200/80">No models: messages for this tier borrow from the nearest tier.</div>}
        {list.map((v, i) => (
          <div key={v} className="flex items-center gap-2 rounded-lg bg-white/[0.03] px-2.5 py-1 text-xs">
            <span className="w-4 text-white/35">{i + 1}</span>
            <span className="min-w-0 flex-1 truncate text-white/85">{label(v)}</span>
            <button disabled={i === 0} onClick={() => move(i, -1)} className="rounded p-1 text-white/40 hover:text-white disabled:opacity-30" title="Earlier">
              <ArrowUp className="h-3 w-3" />
            </button>
            <button disabled={i === list.length - 1} onClick={() => move(i, 1)} className="rounded p-1 text-white/40 hover:text-white disabled:opacity-30" title="Later">
              <ArrowDown className="h-3 w-3" />
            </button>
            <button onClick={() => put(list.filter((x) => x !== v))} className="rounded p-1 text-white/40 hover:text-rose-300" title="Remove">
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
      <label className="mt-2 inline-flex items-center gap-1.5 text-xs text-white/60">
        <Plus className="h-3.5 w-3.5" />
        <select className={`${SELECT} w-[260px]`} value="" onChange={(e) => e.target.value && put([...list.filter((x) => x !== e.target.value), e.target.value])}>
          <option value="" className="bg-krypt-panel">
            Add a model…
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
    </div>
  );
}
