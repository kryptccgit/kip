import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Search, X } from 'lucide-react';
import type { ActivityEntry, CacheBreaks, PlanReport, UsageReport } from '@shared/types';
import { useApp } from '../state/store';
import { cls, smallUsd } from '../lib/format';
import { GlassPanel } from './glass/GlassPanel';
import { GLASS_TINTS } from './glass/glassPresets';
import { GlassSegmented } from './glass/GlassSegmented';
import { BTN } from './settings/parts';
import { ShareSavingsButton } from './ShareSavings';
import { UnitToggle, useUnit } from './UnitToggle';
import { TuneButton } from './TuneSetup';
import { ModelsTab } from './ModelsTab';
import { RunsTab } from './RunsTab';
import { FindingsTab } from './FindingsTab';
import { useEscape } from './ui';
import { cash } from '../lib/screen';

// What the agents did and what it cost: the usage page (spend and tokens by
// day, model and project, with a CSV export) and the activity log (every tool
// call and approval, and who allowed it).

type Tab = 'usage' | 'models' | 'runs' | 'findings' | 'log';

export function ActivityModal() {
  const show = useApp((s) => s.showActivity);
  if (!show) return null;
  return createPortal(<Activity />, document.body);
}

function Activity() {
  const close = (): void => {
    // Prices save when their box loses focus, and a box taken away never says so.
    (document.activeElement as HTMLElement | null)?.blur();
    useApp.getState().setShowActivity(false);
  };
  const [tab, setTab] = useState<Tab>('usage');
  useEscape(close);
  return (
    <div role="dialog" aria-modal="true" data-look className="fixed inset-0 z-[90] flex animate-fade-in items-center justify-center bg-black/55 p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <GlassPanel preset="modal" tint={GLASS_TINTS.modal} className="w-full max-w-[900px] rounded-3xl">
        <div className="flex h-[82vh] flex-col">
          <div className="flex items-center gap-4 px-7 pb-4 pt-6">
            <h2 className="glass-title text-2xl font-bold tracking-tight">Activity</h2>
            <GlassSegmented<Tab> size="xs" value={tab} onChange={setTab} options={[{ value: 'usage', label: 'Usage' }, { value: 'models', label: 'Models' }, { value: 'runs', label: 'Runs' }, { value: 'findings', label: 'Findings' }, { value: 'log', label: 'Log' }]} />
            <button onClick={close} className="ml-auto rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-7">{tab === 'usage' ? <Usage /> : tab === 'models' ? <ModelsTab /> : tab === 'runs' ? <RunsTab /> : tab === 'findings' ? <FindingsTab /> : <Log />}</div>
        </div>
      </GlassPanel>
    </div>
  );
}

// ── Usage ─────────────────────────────────────────────────────────────────
/** Whole dollars past a thousand, with separators. */
const bigMoney = (n: number): string => (n >= 1000 ? cash(`$${Math.round(n).toLocaleString()}`) : money(n));
const money = (n: number): string => cash(n >= 100 ? `$${n.toFixed(0)}` : n >= 1 ? `$${n.toFixed(2)}` : smallUsd(n));
/** A sum that leaves out turns nobody knows a price for: said when it is all of them, a plus when it is some. */
const spend = (x: { cost: number; noPrice?: boolean }): string => (x.noPrice ? (x.cost > 0 ? `${money(x.cost)}+` : 'no price') : money(x.cost));
const tokens = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));
/** Prompts: whole numbers while they are short enough to read. */
const count = (n: number): string => (n < 100_000 ? n.toLocaleString() : tokens(n));
const dayLabel = (d: string, long = false): string => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, long ? { weekday: 'short', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' });

function Usage() {
  const claudeOut = useApp((s) => !!s.settings.claudeOut);
  const [days, setDays] = useState<'7' | '30' | '90' | '0'>('0');
  const [r, setR] = useState<UsageReport | null>(null);
  const measure = useUnit(r);
  const toast = useApp((s) => s.toast);
  useEffect(() => void window.krypt.usageReport(Number(days)).then(setR), [days]);
  if (!r) return null;
  const t = r.total;
  const all = t.input + t.output + t.cacheRead + t.cacheWrite;
  // The app's own calls (a title, a commit message) are no turns, but they used something.
  const empty = t.turns === 0 && all === 0;
  const ref = modelName(r.reference);
  return (
    <>
      <div className="mb-4 flex items-center gap-3">
        <GlassSegmented<'7' | '30' | '90' | '0'> size="xs" value={days} onChange={setDays} options={[{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }, { value: '0', label: 'All time' }]} />
        <UnitToggle unit={measure} />
        <TuneButton className={cls(BTN, 'ml-auto flex items-center gap-1.5')} />
        <button
          onClick={() => void window.krypt.exportUsage(Number(days)).then((f) => f && toast('ok', `Saved ${f}`))}
          className={cls(BTN, 'flex items-center gap-1.5')}
        >
          <Download className="h-3.5 w-3.5" /> Export CSV
        </button>
        <ShareSavingsButton r={r} days={Number(days)} />
      </div>

      {/* The four people read first, in both units. */}
      <div data-top4 className="mb-3 grid grid-cols-4 gap-2">
        <Big label="Tokens used" value={tokens(r.top.used)} exact={r.top.used} note="everything sent and written" spark={r.days.map((d) => d.tokens)} />
        <Big label="Tokens saved" value={tokens(r.top.saved)} exact={r.top.saved} note="not paid for at full price" spark={r.days.map((d) => d.savedTokens)} />
        <Big label="Tokens cached" value={tokens(r.top.cached)} exact={r.top.cached} note={t.input + t.cacheRead > 0 ? `${Math.round(r.cache.hitRate * 100)}% of what was sent` : 'read again from the cache'} spark={r.days.map((d) => d.cached)} />
        <Big label="Prompts sent" value={count(r.top.prompts)} exact={r.top.prompts} note="messages you typed" spark={r.days.map((d) => d.prompts)} />
      </div>

      <SavedHero r={r} days={Number(days)} refName={ref} unit={measure} />

      {r.offClaude.tokens > 0 && (
        <div className="glass-card mt-2 flex items-center gap-4 rounded-xl px-4 py-3">
          <div className="shrink-0">
            <div className="text-[11px] text-krypt-muted">On free, local and other servers</div>
            <div className="text-xl font-bold tracking-tight text-white">{all > 0 ? `${Math.round((r.offClaude.tokens / all) * 100)}%` : '0%'}</div>
          </div>
          <div className="min-w-0 flex-1">
            <Meter share={all > 0 ? r.offClaude.tokens / all : 0} />
            <div className="mt-1.5 text-xs text-white/55">
              {tokens(r.offClaude.tokens)} tokens ran on free models, models on your computer and other services. At {ref}&apos;s list price they would have cost about {money(r.offClaude.value)}{claudeOut ? '' : ', and none of them count against a Claude plan'}.
            </div>
          </div>
        </div>
      )}

      <PlanCard />

      {empty ? (
        <div className="mt-6 rounded-xl border border-white/[0.06] p-6 text-center text-sm text-krypt-muted">
          Nothing counted in this span yet. Every turn from now on is counted here{r.since ? '' : ', starting with the next one'}.
        </div>
      ) : (
        <>
          <div className="mt-6 flex items-center gap-3">
            <div className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">{measure === 'cost' ? 'Spent and saved per day' : 'Tokens per day'}</div>
              <div className="flex items-center gap-3 text-[11px] text-white/55">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-white/30" /> {measure === 'cost' ? 'Spent' : 'Full price'}
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-krypt-gradient" /> Saved
                </span>
              </div>
          </div>
          <DayBars days={r.days} measure={measure} />
          {r.total.cacheRead + r.total.cacheWrite > 0 && <CacheBreaksCard b={r.cacheBreaks} />}
          <div className="mt-6 grid grid-cols-2 gap-4">
            <Table
              title="By model"
              head={['Model', 'Spend', 'Tokens', 'From cache', 'Turns']}
              rows={r.byModel.map((m) => {
                const sent = m.input + m.cacheRead + m.cacheWrite;
                return [m.name.replace(/^claude-/, ''), spend(m), tokens(m.input + m.output + m.cacheRead + m.cacheWrite), sent > 0 ? `${Math.round((m.cacheRead / sent) * 100)}%` : '', String(m.turns)];
              })}
            />
            <Table title="By project" head={['Project', 'Spend', 'Tokens', 'Turns']} rows={r.byProject.map((p) => [p.name, spend(p), tokens(p.tokens), String(p.turns)])} />
            <Table title="Threads that cost the most" head={['Thread', 'Spend', 'Tokens', 'Turns']} rows={r.byThread.map((x) => [x.name, spend(x), tokens(x.tokens), String(x.turns)])} hints={r.byThread.map((x) => x.project)} />
            <Table title="By agent" head={['Agent or service', 'Spend', 'Tokens', 'Turns']} rows={r.byAgent.map((a) => [a.name, spend(a), tokens(a.tokens), String(a.turns)])} />
          </div>
        </>
      )}
      <Prices models={r.byModel} onSaved={() => void window.krypt.usageReport(Number(days)).then(setR)} />
      <div className="mt-5 space-y-1.5 text-[11px] leading-relaxed text-white/35">
        <p>
          Every figure is an estimate at list prices, not a bill: published API prices, an agent&apos;s own figure where it gives one, and the prices you enter for other services. On a subscription it is what the same work would cost on the API. Local and free models cost
          nothing. &quot;No price&quot; is work nobody gives a price for, such as an agent on its own plan: it counts tokens only, and a plus behind a figure means some of that is left out.
        </p>
        <p>
          Prompts sent: messages you typed here, on your phone or to the bots, never what an automation or Kip sent. The ones from before Kip counted them come from the threads you still have.
        </p>
        <p>
          How savings are counted, each only where a price is known. Prompt cache: tokens read from the cache instead of sent fresh, less what writing the cache cost. Auto model: routed turns against the model they were routed
          away from. Free, local and cheaper models: those turns against {ref} at its list price. Trim: characters cut from tool output, at four to a token, counted once at the input price, though the shorter text is carried
          again on every later request. Nothing is counted twice. Cache breaks: a turn that wrote more to the cache than it read, after the
          thread had already run on that model; what it wrote above the thread&apos;s usual, at the write price less the read price.
          Tokens saved are counted, not worked out from dollars: tokens read from the cache (a cache read still costs a little on most services), the rest of a turn that ran on a free, local or cheaper model, and what Trim kept out. Each token counts once.
          {r.since ? ` Counting since ${new Date(r.since).toLocaleDateString()}.` : ''}
        </p>
      </div>
    </>
  );
}

/** Turns that wrote the conversation to the prompt cache again instead of reading it (usage.ts, cacheBreaks). */
function CacheBreaksCard({ b }: { b: CacheBreaks }) {
  const fixTtl = b.expired.lost > b.changed.lost && b.ttlMin < 60;
  const go = (): void => {
    useApp.getState().setShowActivity(false);
    useApp.getState().openSettings('tokens');
  };
  return (
    <div className="glass-card mt-4 rounded-xl px-4 py-3">
      <div className="flex items-start gap-4">
        <div className="shrink-0">
          <div className="text-[11px] text-krypt-muted">Lost to cache breaks</div>
          <div className="text-xl font-bold tracking-tight text-white">{money(b.lost)}</div>
          <div className="text-[11px] text-white/45">
            {b.count} break{b.count === 1 ? '' : 's'}
          </div>
        </div>
        <div className="min-w-0 flex-1">
          {b.count === 0 ? (
            <div className="pt-1 text-xs leading-relaxed text-white/55">
              No breaks in this span: every warm thread read its conversation from the cache instead of sending it again.
            </div>
          ) : (
            <>
              <div className="flex h-2 overflow-hidden rounded-full bg-white/[0.06]">
                <div className="h-full bg-krypt-gradient" style={{ width: `${b.lost > 0 ? (b.expired.lost / b.lost) * 100 : 0}%` }} />
                <div className="h-full bg-white/30" style={{ width: `${b.lost > 0 ? (b.changed.lost / b.lost) * 100 : 0}%` }} />
              </div>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-white/55">
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-krypt-gradient" /> Expired: {b.expired.count}, {money(b.expired.lost)}. The thread sat longer than the cache lasts ({b.ttlMin} min).
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-white/30" /> Prompt changed: {b.changed.count}, {money(b.changed.lost)}. A new tool list, a compaction or an edited history.
                </span>
              </div>
            </>
          )}
        </div>
        {fixTtl && (
          <button className={cls(BTN, 'shrink-0')} onClick={go} title="Settings, Token use: how long the cache lasts">
            Make it last an hour
          </button>
        )}
      </div>
      {b.worst.length > 0 && (
        <div className="mt-3 divide-y divide-white/[0.05] border-t border-white/[0.06]">
          {b.worst.map((w) => (
            <div key={`${w.tid}:${w.at}`} className="flex items-center gap-3 py-1.5 text-xs">
              <span className="min-w-0 flex-1 truncate text-white/80" title={w.title}>
                {w.title || 'Untitled thread'}
              </span>
              <span className="shrink-0 text-white/45">{modelName(w.model)}</span>
              <span className="w-40 shrink-0 text-right text-white/45">
                {w.why === 'expired' ? `idle ${w.gapMin >= 120 ? `${Math.round(w.gapMin / 60)} h` : `${w.gapMin} min`}` : 'prompt changed'} · {tokens(w.tokens)} again
              </span>
              <span className="w-16 shrink-0 text-right font-semibold text-white">{money(w.lost)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Claude model ids read as names: claude-opus-5-5 → Opus 5.5. */
function modelName(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(id);
  if (!m) return id;
  return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}`;
}

/** The figure the page leads with: what was saved in the span, against what the same work would have cost, and where it came from. */
function SavedHero({ r, days, refName, unit }: { r: UsageReport; days: number; refName: string; unit: 'cost' | 'tokens' }) {
  const tok = unit === 'tokens';
  const trimTokens = r.savings.trimTokens;
  const sv = tok ? r.savings.tokens : r.savings;
  const used = r.total.input + r.total.output + r.total.cacheRead + r.total.cacheWrite;
  // Dollars: what it came to. Tokens: the ones paid for at the full price.
  const spent = tok ? Math.max(0, used - (sv.total - sv.trim)) : r.total.cost;
  const without = spent + sv.total;
  const share = without > 0 ? sv.total / without : 0;
  const fmt = tok ? tokens : money;
  // Under a cent, "$0.000 saved, 100% less" is a big figure about nothing.
  if (tok ? used === 0 : without < 0.01)
    return (
      <div data-saved-empty className="glass-card rounded-2xl p-6">
        <div className="text-base font-semibold text-white">{used === 0 ? 'Nothing to add up yet' : !r.total.noPrice ? 'Under a cent so far' : without > 0 ? 'Under a cent so far, where a price is known' : 'No known price for this work'}</div>
        <div className="mt-1 text-sm text-white/60">{used === 0 ? 'What you spent and what the app saved you shows here once your threads have done some work.' : `${tokens(used)} tokens used. Switch to Tokens to see them.`}</div>
      </div>
    );
  const sources: Array<{ name: string; value: number; note: string }> = [
    { name: 'Prompt cache', value: Math.max(0, sv.cache), note: 'kept warm: a stable tool list and system prompt, one cache length per thread' },
    { name: 'Free, local and cheaper models', value: sv.models, note: tok ? 'turns run on one of these instead' : `against ${refName}` },
    { name: 'Auto model', value: Math.max(0, sv.routing), note: 'easy turns sent to a smaller model' },
    { name: 'Trim', value: sv.trim, note: trimTokens > 0 ? `${tokens(trimTokens)} tokens of tool output kept out` : 'long tool output shortened before the model reads it' },
  ];
  const top = Math.max(...sources.map((x) => x.value), 0);
  return (
    <div className="glass-card rounded-2xl p-6">
      <div className="grid grid-cols-[1fr_1.1fr] gap-8">
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">{tok ? 'Not paid at full price' : 'Saved'} {days ? `in the last ${days} days` : 'since you started'}</div>
          <div className="mt-1 text-[56px] font-bold leading-none tracking-tight text-white">{tok ? (share >= 0.005 || share === 0 ? `${Math.round(share * 100)}%` : 'Under 1%') : bigMoney(sv.total)}</div>
          <div className="mt-3 text-sm text-white/75">
            {tok ? (
              <>
                <span className="font-semibold text-white">{tokens(sv.total)} tokens</span> were read from the cache, ran on free, local or cheaper models, or were trimmed away.
              </>
            ) : without > 0 && share >= 0.005 ? (
              <>
                <span className="font-semibold text-white">{Math.round(share * 100)}% less</span> than the same work would have cost: {money(without)} down to {money(r.total.cost)}.
              </>
            ) : without > 0 ? (
              // Under half a percent rounds to 0%, and "$9.38 down to $9.38" reads as nothing: say it plainly.
              <>Under 1% of what this work cost ({money(r.total.cost)}). The cache, Auto model, free models and Trim add to it as they are used.</>
            ) : (
              'Nothing to compare yet: savings show up after the first turns.'
            )}
          </div>
          {/* The whole the saving came out of: what it came to, then what was saved, end to end. */}
          {without > 0 && (
            <div className="mt-4" role="img" aria-label={`${tok ? 'Full price' : 'Spent'} ${fmt(spent)}, saved ${fmt(sv.total)}`}>
              <div className="flex h-2 w-full gap-[2px] overflow-hidden rounded-full">
                {spent > 0 && <div className="h-full rounded-full bg-white/25" style={{ width: `${(spent / without) * 100}%` }} />}
                {sv.total > 0 && <div className="h-full rounded-full bg-krypt-gradient" style={{ width: `${share * 100}%` }} />}
              </div>
              <div className="mt-1.5 flex justify-between text-[11px] text-white/45">
                <span>{tok ? 'Full price' : 'Spent'} {fmt(spent)}</span>
                <span>Saved {fmt(sv.total)}</span>
              </div>
            </div>
          )}
          <div className="mt-4 text-xs text-white/45">
{!days ? (r.since ? `Counting since ${new Date(r.since).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}.` : '') : (<>{tok ? `${tokens(r.lifetime.savedTokens)} tokens saved and ${tokens(r.lifetime.tokens)} used` : `${bigMoney(r.lifetime.saved)} saved`} since you started{r.since ? `, ${new Date(r.since).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}.</>)}
          </div>
        </div>
        <div className="min-w-0">
          <div className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Where it came from</div>
          <div className="mt-3 space-y-3">
            {sources.map((x) => (
              <div key={x.name} title={x.note}>
                <div className="flex items-baseline gap-2 text-xs">
                  <span className="truncate text-white/85">{x.name}</span>
                  <span className="ml-auto shrink-0 font-mono text-white">{fmt(x.value)}</span>
                </div>
                <div className="mt-1 h-1.5 w-full rounded-full bg-white/[0.06]">
                  {x.value > 0 && top > 0 && <div className="h-full rounded-full bg-krypt-gradient" style={{ width: `${Math.max(2, (x.value / top) * 100)}%` }} />}
                </div>
                <div className="mt-0.5 truncate text-[10.5px] text-white/35">{x.note}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** One share against its whole: the fill in the accent, the rest a step lighter. */
function Meter({ share }: { share: number }) {
  return (
    <div className="h-2 w-full rounded-full bg-white/[0.07]">
      {share > 0 && <div className="h-full rounded-full bg-krypt-gradient" style={{ width: `${Math.min(100, Math.max(1.5, share * 100))}%` }} />}
    </div>
  );
}

/** Models on other servers that nobody has a price for: the person can give one, and their turns (earlier ones too) are priced with it. */
function Prices({ models: all, onSaved }: { models: UsageReport['byModel']; onSaved: () => void }) {
  const prices = useApp((s) => s.settings.prices);
  const save = useApp((s) => s.saveSettings);
  // Ones with no price, and ones the person priced (so a price can be corrected).
  const models = all.filter((m) => m.unpriced || !!prices?.[`${m.provider}::${m.name}`]);
  if (!models.length) return null;
  const set = (key: string, field: 'input' | 'output', v: string): void => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return;
    const cur = prices?.[key] ?? { input: 0, output: 0 };
    void save({ prices: { ...(prices ?? {}), [key]: { ...cur, [field]: n } } }).then(onSaved);
  };
  return (
    <div className="glass-card mt-4 rounded-xl px-4 py-3">
      <div className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Your prices</div>
      <div className="mt-1 text-xs text-white/55">Nobody publishes a price the app can read for these, so they count tokens only. Enter what the service charges per million tokens and their turns are priced, the earlier ones too.</div>
      <div className="mt-2 space-y-1.5">
        {models.map((m) => {
          const key = `${m.provider}::${m.name}`;
          return (
            <div key={key} className="flex items-center gap-2 text-xs">
              <div className="min-w-0 flex-1 truncate text-white/85" title={key}>
                {m.name} <span className="text-white/35">· {m.provider}</span>
              </div>
              <span className="text-white/40">$ in</span>
              <input type="number" min={0} step={0.01} defaultValue={prices?.[key]?.input || ''} placeholder="per 1M" className="input w-[84px] py-1 text-xs" onBlur={(e) => set(key, 'input', e.target.value)} />
              <span className="text-white/40">$ out</span>
              <input type="number" min={0} step={0.01} defaultValue={prices?.[key]?.output || ''} placeholder="per 1M" className="input w-[84px] py-1 text-xs" onBlur={(e) => set(key, 'output', e.target.value)} />
            </div>
          );
        })}
      </div>
    </div>
  );
}

const PLANS: Array<[number, string]> = [
  [0, 'None: I pay per token'],
  [20, '$20 a month'],
  [100, '$100 a month'],
  [200, '$200 a month'],
];

/** What an AI sold as a plan did this month at API prices (Claude, Codex, any agent), set against what the person pays for it. */
function PlanCard() {
  const price = useApp((s) => s.settings.planPrice);
  const save = useApp((s) => s.saveSettings);
  const [r, setR] = useState<PlanReport | null>(null);
  const [custom, setCustom] = useState(!PLANS.some(([p]) => p === price));
  useEffect(() => void window.krypt.usagePlan().then(setR), []);
  if (!r?.provider) return null;
  const who = r.choices.find((c) => c.id === r.provider)?.name ?? r.provider;
  const month = new Date().toLocaleDateString(undefined, { month: 'long' });
  const times = price > 0 ? r.projected / price : 0;
  // Tokens and no dollars: an agent that gives no price for its turns. There is nothing to hold a plan against.
  const unknown = r.month === 0 && r.noPrice;
  let line: string;
  if (unknown) line = `${who} gives no price for its turns, so its plan can't be compared in dollars.`;
  else if (r.month === 0 && r.tokens > 0) line = `The ${who} turns in ${month} ran on free models, so there is no cost to compare.`;
  else if (price > 0) {
    line =
      r.month === 0
        ? `No ${who} turns counted in ${month} yet.`
        : r.projected >= price
          ? `At this pace the same work would cost about ${money(r.projected)} on the API this month: your plan saves about ${money(r.projected - price)}.`
          : `At this pace the same work would cost about ${money(r.projected)} on the API this month, ${money(price - r.projected)} less than your plan.`;
  } else line = r.apiKey && r.provider === 'claude' ? `You pay per token: ${money(r.month)} so far in ${month}, about ${money(r.projected)} by the end of it at this pace.` : 'Pick your plan to see what it is worth to you.';
  if (!unknown && r.noPrice) line += ' Turns with no known price are left out.';
  return (
    <div className="glass-card mt-3 rounded-xl px-4 py-3">
      <div className="flex items-center gap-3">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Your plan</div>
        {r.choices.length > 1 ? (
          <select aria-label="Whose plan" className="input w-[150px] py-1 text-xs" value={r.provider} onChange={(e) => void save({ planProvider: e.target.value }).then(() => window.krypt.usagePlan().then(setR))}>
            {r.choices.map((c) => (
              <option key={c.id} value={c.id} className="bg-krypt-panel">
                {c.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="text-xs text-white/70">{who}</span>
        )}
        <div data-private className="ml-auto flex items-center gap-2">
          <select
            className="input w-[210px] py-1 text-xs"
            value={custom ? 'custom' : String(price)}
            onChange={(e) => {
              if (e.target.value === 'custom') return setCustom(true);
              setCustom(false);
              void save({ planPrice: Number(e.target.value) });
            }}
          >
            {PLANS.map(([p, l]) => (
              <option key={p} value={p} className="bg-krypt-panel">
                {l}
              </option>
            ))}
            <option value="custom" className="bg-krypt-panel">
              Another price
            </option>
          </select>
          {custom && (
            <input
              type="number"
              min={0}
              step={1}
              defaultValue={price || ''}
              placeholder="$ a month"
              className="input w-[90px] py-1 text-xs"
              onBlur={(e) => {
                const n = Number(e.target.value);
                if (Number.isFinite(n) && n >= 0) void save({ planPrice: n });
              }}
            />
          )}
        </div>
      </div>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {unknown ? (
          <Tile label={`Tokens in ${month}`} value={tokens(r.tokens)} note={`${who} turns so far`} />
        ) : (
          <>
            <Tile label={price > 0 ? 'Plan worth, at API prices' : `${month} at API prices`} value={price > 0 && r.month > 0 ? `${times >= 10 ? times.toFixed(0) : times.toFixed(1)}×` : money(r.month)} note={price > 0 ? `${money(r.projected)} of work on pace for ${money(price)}` : `${who} turns so far`} />
            <Tile label="On pace for" value={money(r.projected)} note={`by the end of ${month}`} />
          </>
        )}
        <Tile label={`Saved in ${month}`} value={money(r.saved)} note="every source, every model" />
        {!unknown && (
          <Tile
            label={price > 0 ? 'Of your plan’s price' : 'Last month'}
            value={price > 0 ? `${Math.round((r.saved / price) * 100)}%` : money(r.lastMonth)}
            note={price > 0 ? `what it saved this month, against ${money(price)}` : 'at API prices'}
          />
        )}
      </div>
      {price > 0 && r.projected > 0 && (
        <div className="mt-3" role="img" aria-label={`${money(r.projected)} of API-priced work against a ${money(price)} plan`}>
          <div className="relative h-2 w-full rounded-full bg-white/[0.07]">
            <div className="h-full rounded-full bg-krypt-gradient" style={{ width: `${Math.min(100, (r.projected / Math.max(r.projected, price)) * 100)}%` }} />
            {/* Where the plan's price sits on the same scale. */}
            <div className="absolute -top-1 h-4 w-[2px] rounded-full bg-white" style={{ left: `calc(${(price / Math.max(r.projected, price)) * 100}% - 1px)` }} />
          </div>
          <div className="mt-1 flex justify-between text-[11px] text-white/45">
            <span>$0</span>
            <span>The white mark is your plan&apos;s price</span>
            <span>{money(Math.max(r.projected, price))}</span>
          </div>
        </div>
      )}
      <div className="mt-2 text-xs text-white/60">{line}</div>
    </div>
  );
}

function Tile({ label, value, note, spark }: { label: string; value: string; note?: string; spark?: number[] }) {
  return (
    <div className="glass-card rounded-xl px-3.5 py-3">
      <div className="truncate text-[11px] text-krypt-muted">{label}</div>
      <div className="mt-0.5 flex items-end gap-2">
        <div className="text-xl font-bold tracking-tight text-white">{value}</div>
        {spark && <Spark values={spark} />}
      </div>
      {note && <div className="truncate text-[10.5px] text-white/35" title={note}>{note}</div>}
    </div>
  );
}

/** One of the four figures at the top. */
function Big({ label, value, exact, note, spark }: { label: string; value: string; exact: number; note: string; spark: number[] }) {
  return (
    <div className="glass-card rounded-2xl px-4 py-4">
      <div className="truncate text-xs font-semibold text-white/60">{label}</div>
      <div className="mt-1 flex items-end gap-2">
        <div className="text-[34px] font-bold leading-none tracking-tight text-white" title={Math.round(exact).toLocaleString()}>
          {value}
        </div>
        <span className="ml-auto max-[900px]:hidden">
          <Spark values={spark} />
        </span>
      </div>
      <div className="mt-2 text-[10.5px] leading-snug text-white/40">{note}</div>
    </div>
  );
}

/** A trend in the corner of a tile: the days in a quiet grey, today's point in the accent. */
function Spark({ values }: { values: number[] }) {
  const max = Math.max(...values, 0);
  if (max <= 0 || values.length < 2) return null;
  const W = 72;
  const H = 22;
  const pts = values.map((v, i) => [(i / (values.length - 1)) * (W - 4) + 2, H - 3 - (v / max) * (H - 6)] as const);
  const last = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mb-1 ml-auto h-[22px] w-[72px] shrink-0" aria-hidden>
      <polyline points={pts.map((p) => p.join(',')).join(' ')} fill="none" stroke="rgb(var(--k-ink) / 0.28)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
      <circle cx={last[0]} cy={last[1]} r={2.5} style={{ fill: 'rgb(var(--k-a2))' }} />
    </svg>
  );
}

function Table({ title, head, rows, hints }: { title: string; head: string[]; rows: string[][]; hints?: string[] }) {
  return (
    <div>
      <div className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">{title}</div>
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-white/40">
            {head.map((h, i) => (
              <th key={h} className={cls('pb-1.5 font-semibold', i > 0 && 'text-right')}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, n) => (
            <tr key={n} title={hints?.[n]} className="border-t border-white/[0.05]">
              {r.map((c, i) => (
                <td key={i} className={cls('py-1.5', i === 0 ? 'max-w-[180px] truncate text-white/85' : 'text-right font-mono text-white/70')}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Per day as columns on one baseline: in dollars, what it came to with what was saved stacked on top (2px apart, 4px rounded top); in tokens, one column. A tooltip per column. */
function DayBars({ days, measure }: { days: UsageReport['days']; measure: 'cost' | 'tokens' }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 820;
  const H = 180;
  const left = 44;
  const bottom = 22;
  const low = (d: UsageReport['days'][number]): number => (measure === 'cost' ? d.cost : d.fullTokens);
  const high = (d: UsageReport['days'][number]): number => (measure === 'cost' ? d.saved : d.savedTokens);
  const vals = days.map((d) => low(d) + high(d));
  const max = useMemo(() => {
    const m = Math.max(...vals, 0);
    if (m <= 0) return 1;
    const p = 10 ** Math.floor(Math.log10(m));
    return [1, 2, 2.5, 5, 10].map((k) => k * p).find((x) => x >= m) ?? m;
  }, [vals]);
  const fmt = measure === 'cost' ? money : tokens;
  const plotW = W - left;
  const slot = plotW / days.length;
  const barW = Math.min(24, Math.max(2, slot - 2));
  const top = 12;
  const y = (v: number): number => top + (H - bottom - top) * (1 - v / max);
  const ticks = [0, max / 2, max];
  const every = Math.ceil(days.length / 10);
  const h = hover != null ? days[hover] : null;
  /** A column from y0 down to y1, its top rounded only when it is the top of the stack. */
  const col = (x: number, y0: number, y1: number, round: boolean): string => {
    const hgt = y1 - y0;
    const r = round ? Math.min(4, barW / 2, hgt) : 0;
    return `M${x},${y1} V${y0 + r} Q${x},${y0} ${x + r},${y0} H${x + barW - r} Q${x + barW},${y0} ${x + barW},${y0 + r} V${y1} Z`;
  };
  return (
    <div className="relative mt-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" onMouseLeave={() => setHover(null)} role="img" aria-label={measure === 'cost' ? 'Spent and saved per day' : 'Tokens per day, at full price and saved'}>
        <defs>
          <linearGradient id="k-saved" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0" style={{ stopColor: 'rgb(var(--k-a1))' }} />
            <stop offset="1" style={{ stopColor: 'rgb(var(--k-a3))' }} />
          </linearGradient>
        </defs>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={left} x2={W} y1={y(v)} y2={y(v)} stroke="rgb(var(--k-ink) / 0.07)" strokeWidth={1} />
            <text x={left - 6} y={y(v) + 3} textAnchor="end" fontSize={10} fill="rgb(var(--k-ink) / 0.45)">
              {fmt(v)}
            </text>
          </g>
        ))}
        {days.map((d, i) => {
          const x = left + i * slot + (slot - barW) / 2;
          const base = H - bottom;
          const dim = hover == null || hover === i ? 1 : 0.45;
          const [a, b] = [low(d), high(d)];
          const spentTop = y(a);
          const savedTop = y(a + b);
          // Saved sits on spent with a 2px gap, unless one of them is too thin to show.
          const gap = a > 0 && b > 0 && spentTop - savedTop > 3 ? 2 : 0;
          const marks = (
            <>
              {a > 0 && <path d={col(x, spentTop, base, b <= 0 || gap === 0)} fill="rgb(var(--k-ink) / 0.3)" opacity={dim} />}
              {b > 0 && <path d={col(x, savedTop, (a > 0 ? spentTop : base) - gap, true)} fill="url(#k-saved)" opacity={dim} />}
            </>
          );
          return (
            <g key={d.date} onMouseEnter={() => setHover(i)}>
              {/* The hit area is the whole column, not just the bar. */}
              <rect x={left + i * slot} y={0} width={slot} height={H - bottom} fill="transparent" />
              {marks}
              {i % every === 0 && (
                <text x={left + i * slot + slot / 2} y={H - 6} textAnchor="middle" fontSize={10} fill="rgb(var(--k-ink) / 0.4)">
                  {dayLabel(d.date)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {h && hover != null && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-lg border border-white/10 bg-black/90 px-2.5 py-1.5 text-[11px] shadow-xl"
          style={{ left: `${((left + hover * slot + slot / 2) / W) * 100}%`, transform: 'translate(-50%, -105%)' }}
        >
          <div className="font-semibold text-white">{dayLabel(h.date, true)}</div>
              <div className="flex items-center gap-1.5 text-white/70">
                <span className="h-[2px] w-2.5 rounded bg-white/40" />
                <span className="font-semibold text-white">{fmt(low(h))}</span> {measure === 'cost' ? 'spent' : 'at full price'}
              </div>
              <div className="flex items-center gap-1.5 text-white/70">
                <span className="h-[2px] w-2.5 rounded bg-krypt-gradient" />
                <span className="font-semibold text-white">{fmt(high(h))}</span> saved
              </div>
              <div className="text-white/45">
                {tokens(h.tokens)} tokens used · {h.turns} turn{h.turns === 1 ? '' : 's'}
              </div>
        </div>
      )}
    </div>
  );
}

// ── Log ───────────────────────────────────────────────────────────────────
const STATUS: Record<ActivityEntry['status'], string> = {
  done: 'text-white/45',
  error: 'text-rose-300',
  allowed: 'text-emerald-300',
  denied: 'text-amber-200',
  blocked: 'text-rose-300',
};

function Log() {
  const [q, setQ] = useState('');
  const [list, setList] = useState<ActivityEntry[]>([]);
  const [view, setView] = useState<'all' | 'decisions' | 'declined'>('all');
  const select = useApp((s) => s.selectThread);
  useEffect(() => {
    const t = setTimeout(() => void window.krypt.activity({ q, limit: 500 }).then(setList), 150);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(
    () =>
      window.krypt.onActivity((e) => {
        const needle = q.trim().toLowerCase();
        if (needle && !`${e.tool} ${e.line} ${e.thread} ${e.project} ${e.status} ${e.by ?? ''}`.toLowerCase().includes(needle)) return;
        setList((l) => [e, ...l].slice(0, 500));
      }),
    [q],
  );
  // Declined: the times a model's provider stopped a reply on its own safety check (electron/safeguard.ts).
  const shown = view === 'declined' ? list.filter((e) => e.tool === 'safeguard') : view === 'decisions' ? list.filter((e) => e.status === 'allowed' || e.status === 'denied' || e.status === 'blocked') : list;
  let lastDay = '';
  return (
    <>
      <div className="mb-3 flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/35" />
          <input className="input py-1.5 pl-8 text-sm" placeholder="Search commands, files, threads" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <GlassSegmented<'all' | 'decisions' | 'declined'> size="xs" value={view} onChange={setView} options={[{ value: 'all', label: 'Everything' }, { value: 'decisions', label: 'Approvals' }, { value: 'declined', label: 'Model declined', title: "The times a model's provider stopped a reply on its own safety check" }]} />
      </div>
      {shown.length === 0 && <div className="py-8 text-center text-sm text-krypt-muted">{q ? 'Nothing matches.' : view === 'declined' ? 'No model has declined anything. When a provider stops a reply on its safety check, it is listed here and shown in the thread.' : 'Nothing yet. Every tool call and approval shows up here.'}</div>}
      <div className="space-y-0.5">
        {shown.map((e, i) => {
          const day = new Date(e.at).toDateString();
          const head = day !== lastDay;
          lastDay = day;
          return (
            <div key={`${e.at}:${i}`}>
              {head && <div className="pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/35">{new Date(e.at).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</div>}
              <button
                onClick={() => {
                  if (!useApp.getState().threads.some((t) => t.id === e.tid)) return useApp.getState().toast('warn', 'That thread was deleted.');
                  useApp.getState().setShowActivity(false);
                  void select(e.tid);
                }}
                className="flex w-full items-baseline gap-3 rounded-lg px-2 py-1 text-left text-xs hover:bg-white/[0.04]"
              >
                <span className="w-[68px] shrink-0 whitespace-nowrap font-mono text-white/35">{new Date(e.at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                <span className="w-[170px] shrink-0 truncate text-white/50" title={`${e.thread} · ${e.project}`}>
                  {e.thread}
                </span>
                <span className="min-w-0 flex-1 truncate text-white/85" title={e.line}>
                  {e.line}
                </span>
                <span className={cls('shrink-0', e.tool === 'safeguard' ? 'text-amber-200' : STATUS[e.status])}>
                  {e.status === 'done' ? '' : e.tool === 'safeguard' ? 'declined' : e.status}
                  {e.by && e.status !== 'done' ? ` · ${e.by}` : ''}
                </span>
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}
