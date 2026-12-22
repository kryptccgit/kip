import { useEffect, useMemo, useState } from 'react';
import type { JournalSummary, JournalTurn } from '@shared/types';
import { useApp } from '../state/store';
import { cls, smallUsd, timeAgo } from '../lib/format';
import { cash } from '../lib/screen';
import { GlassSegmented } from './glass/GlassSegmented';

// Activity's Runs tab: the execution journal (electron/journal.ts). Every turn of every thread, who started it, what
// it used and how it ended, and the totals over a span. Reads only; the journal is written by main.

const money = (n: number): string => cash(n >= 100 ? `$${n.toFixed(0)}` : n >= 1 ? `$${n.toFixed(2)}` : smallUsd(n));
const NO_PRICE = 'Some tokens had no known price (an agent on its own plan, or a model with no listed price), so they are left out.';
/** A cost that leaves out unpriced turns: a dash when nothing was priced, a plus when part was. */
const spent = (cost: number, unpriced: number): string => (unpriced ? (cost ? `${money(cost)}+` : '—') : money(cost));
const toks = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(n));
const span = (ms: number): string => {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};
const STATUS: Record<JournalTurn['status'], { label: string; dot: string }> = {
  running: { label: 'Working', dot: 'animate-pulse bg-krypt-purple' },
  done: { label: 'Done', dot: 'bg-emerald-400' },
  failed: { label: 'Failed', dot: 'bg-rose-500' },
  stopped: { label: 'Stopped', dot: 'bg-white/40' },
  interrupted: { label: 'Cut off', dot: 'bg-amber-400' },
};

type Days = '1' | '7' | '30';
type Who = 'all' | 'person' | 'app';

export function RunsTab() {
  const threads = useApp((s) => s.threads);
  const projects = useApp((s) => s.projects);
  const select = useApp((s) => s.selectThread);
  const close = (): void => useApp.getState().setShowActivity(false);
  const [days, setDays] = useState<Days>('7');
  const [who, setWho] = useState<Who>('all');
  const [sum, setSum] = useState<JournalSummary | null>(null);
  const [list, setList] = useState<JournalTurn[]>([]);
  const [more, setMore] = useState(true);

  // From midnight, as the usage page counts: "Today" is not the last 24 hours.
  const since = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (Number(days) - 1));
    return d.getTime();
  }, [days]);
  useEffect(() => {
    void window.krypt.journalSummary(since).then(setSum);
    void window.krypt.journalTurns({ limit: 100 }).then((l) => (setList(l), setMore(l.length === 100)));
  }, [since]);

  const title = useMemo(() => new Map(threads.map((t) => [t.id, t.title || 'New thread'])), [threads]);
  const project = useMemo(() => new Map(projects.map((p) => [p.id, p.name])), [projects]);
  const shown = list.filter((t) => t.started >= since && (who === 'all' || t.by === who));
  const loadMore = (): void => {
    const before = list[list.length - 1]?.started;
    if (!before) return;
    void window.krypt.journalTurns({ limit: 100, before }).then((l) => (setList((x) => [...x, ...l]), setMore(l.length === 100)));
  };

  if (sum?.off) return <div className="py-10 text-center text-sm text-white/55">The run journal could not open: {sum.off}</div>;
  if (!sum) return null;
  const tokens = sum.input + sum.output + sum.cacheRead + sum.cacheWrite;
  const person = sum.byWho.find((g) => g.key === 'person');
  const app = sum.byWho.find((g) => g.key === 'app');
  const tiles: Array<[string, string, string?]> = [
    ['Turns', String(sum.turns), `${person?.turns ?? 0} by you · ${app?.turns ?? 0} by the app`],
    ['Tool calls', String(sum.tools), sum.turns ? `${(sum.tools / sum.turns).toFixed(1)} a turn` : undefined],
    ['Tokens', toks(tokens), sum.cacheRead ? `${Math.round((sum.cacheRead / Math.max(1, tokens)) * 100)}% read from cache` : undefined],
    ['Spent', sum.unpriced && !sum.cost ? 'Unknown' : money(sum.cost), [`${money(app?.cost ?? 0)} by the app`, sum.unpriced ? `${sum.unpriced} turn${sum.unpriced === 1 ? '' : 's'} unpriced` : ''].filter(Boolean).join(' · ')],
    ['Working time', span(sum.ms)],
    ['Failed or cut off', String(sum.failed + sum.interrupted), sum.interrupted ? `${sum.interrupted} cut off by a close` : undefined],
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <GlassSegmented<Days> size="xs" value={days} onChange={setDays} options={[{ value: '1', label: 'Today' }, { value: '7', label: '7 days' }, { value: '30', label: '30 days' }]} />
        <span className="text-xs text-white/45">Every turn of every thread, from the run journal on this computer.</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {tiles.map(([k, v, sub]) => (
          <div key={k} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">{k}</div>
            <div className="mt-0.5 text-lg font-semibold text-white">{v}</div>
            {sub && <div className="truncate text-[11px] text-white/45">{sub}</div>}
          </div>
        ))}
      </div>
      {sum.byAgent.length > 0 && (
        <div>
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">By agent</div>
          <table className="w-full text-xs">
            <tbody>
              {sum.byAgent.map((g) => (
                <tr key={g.key} className="border-t border-white/[0.06]">
                  <td className="py-1.5 text-white/85">{g.key}</td>
                  <td className="py-1.5 text-right text-white/60">{g.turns} turn{g.turns === 1 ? '' : 's'}</td>
                  <td className="py-1.5 text-right text-white/60">{toks(g.tokens)}</td>
                  <td className="py-1.5 text-right text-white/80" title={g.unpriced ? NO_PRICE : undefined}>{spent(g.cost, g.unpriced)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sum.byModel.length > 0 && (
        <div>
          <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">By model</div>
          <table className="w-full text-xs">
            <tbody>
              {sum.byModel.map((g) => (
                <tr key={g.key} className="border-t border-white/[0.06]">
                  <td className="py-1.5 font-mono text-white/80">{g.key || 'unknown'}</td>
                  <td className="py-1.5 text-right text-white/60">{g.turns} turn{g.turns === 1 ? '' : 's'}</td>
                  <td className="py-1.5 text-right text-white/60">{toks(g.tokens)}</td>
                  <td className="py-1.5 text-right text-white/80" title={g.unpriced ? NO_PRICE : undefined}>{spent(g.cost, g.unpriced)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div>
        <div className="mb-1.5 flex items-center gap-3">
          <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">Turns</div>
          <GlassSegmented<Who> size="xs" value={who} onChange={setWho} options={[{ value: 'all', label: 'All' }, { value: 'person', label: 'Yours' }, { value: 'app', label: 'The app’s' }]} />
        </div>
        {shown.length === 0 && <div className="py-6 text-center text-xs text-white/45">No turns in this time.</div>}
        <div className="divide-y divide-white/[0.05]">
          {shown.map((t) => {
            const st = STATUS[t.status];
            const gone = !title.has(t.tid);
            return (
              <button
                key={t.id}
                disabled={gone}
                onClick={() => (close(), void select(t.tid))}
                className={cls('flex w-full items-center gap-3 px-1 py-2 text-left', gone ? 'opacity-60' : 'hover:bg-white/[0.04]')}
              >
                <span className={cls('h-1.5 w-1.5 shrink-0 rounded-full', st.dot)} title={st.label} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-white/85">{title.get(t.tid) ?? 'Deleted thread'}</span>
                  <span className="block truncate text-[11px] text-white/40">
                    {st.label} · {timeAgo(new Date(t.started).toISOString())}
                    {t.ended ? ` · ${span(t.ended - t.started)}` : ''}
                    {t.project && project.get(t.project) ? ` · ${project.get(t.project)}` : ''}
                    {t.agent ? ` · as ${t.agent}` : ''}
                    {t.by === 'app' ? ' · started by the app' : ''}
                  </span>
                </span>
                <span className="hidden shrink-0 font-mono text-[11px] text-white/45 sm:block">{t.model ?? ''}</span>
                <span className="w-14 shrink-0 text-right text-[11px] text-white/55">{t.tools ? `${t.tools} tool${t.tools === 1 ? '' : 's'}` : ''}</span>
                <span className="w-14 shrink-0 text-right text-[11px] text-white/55">{toks(t.input + t.output + t.cacheRead + t.cacheWrite)}</span>
                <span className="w-14 shrink-0 text-right text-[11px] text-white/80" title={t.unpriced ? NO_PRICE : undefined}>{spent(t.cost, t.unpriced ? 1 : 0)}</span>
              </button>
            );
          })}
        </div>
        {more && list.length > 0 && list[list.length - 1].started >= since && (
          <button onClick={loadMore} className="mt-2 w-full rounded-lg py-1.5 text-xs text-white/55 hover:bg-white/[0.05] hover:text-white/85">
            Older turns
          </button>
        )}
      </div>
    </div>
  );
}
