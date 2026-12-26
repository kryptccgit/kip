import { useMemo } from 'react';
import { Columns3 } from 'lucide-react';
import type { ProviderView, ThreadMeta } from '@shared/types';
import { agentLabel } from '@shared/modelNames';
import { useApp } from '../state/store';
import { cls, smallUsd } from '../lib/format';
import { claudeLabel } from '../lib/models';
import { CompareResultsButton } from './CompareResults';
import { cash } from '../lib/screen';

// Above the transcript of a thread that is one of a compare set (the same
// prompt sent to several models): its siblings, each with its model, how its
// turn stands and what it has cost, to jump between them.

type State = 'working' | 'needs' | 'done' | 'failed' | 'idle';
const DOT: Record<State, string> = { working: 'bg-krypt-purple animate-pulse', needs: 'bg-amber-400', done: 'bg-emerald-400', failed: 'bg-rose-400', idle: 'bg-white/30' };
const WORD: Record<State, string> = { working: 'working', needs: 'needs you', done: 'done', failed: 'failed', idle: 'not started' };

/** "Opus 5.5", an endpoint's model id, or an agent with its model. */
export function compareLabel(t: ThreadMeta, providers: ProviderView[]): string {
  const p = providers.find((x) => x.id === (t.provider ?? 'claude'));
  if (p?.kind === 'acp') {
    const own = t.agent?.options.find((o) => o.category === 'model' || o.id === 'model');
    // Picked by name: the model it is on now. Left to the agent: the agent alone, as it was picked.
    return agentLabel(p.name, t.model && (own?.value || t.model), own?.choices ?? p.agentModels);
  }
  return !p || p.kind === 'claude' ? claudeLabel(t.model) : t.model;
}

const money = (usd: number): string => cash(usd < 1 ? smallUsd(usd) : `$${usd.toFixed(2)}`);

export function CompareBar({ meta }: { meta: ThreadMeta }) {
  const set = meta.compare?.id;
  const threads = useApp((s) => s.threads);
  const running = useApp((s) => s.running);
  const providers = useApp((s) => s.providers);
  const select = useApp((s) => s.selectThread);
  const siblings = useMemo(() => (set ? threads.filter((t) => t.compare?.id === set && !t.side).sort((a, b) => a.compare!.n - b.compare!.n) : []), [threads, set]);
  if (!set || siblings.length < 2) return null;
  return (
    <div className="mx-auto w-full max-w-[860px] px-8 pt-3">
      <div className="glass-card flex items-center gap-1 overflow-x-auto rounded-xl px-2 py-1.5">
        <span className="flex shrink-0 items-center gap-1.5 pl-1 pr-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted" title="The same prompt, sent to each of these models. Each is billed separately.">
          <Columns3 className="h-3 w-3" /> Compare
        </span>
        {siblings.map((t) => {
          const state: State = t.compare!.state === 'needs' ? 'needs' : running[t.id] ? 'working' : t.compare!.state ?? 'idle';
          const here = t.id === meta.id;
          const p = providers.find((x) => x.id === (t.provider ?? 'claude'));
          return (
            <button
              key={t.id}
              onClick={() => !here && void select(t.id)}
              title={[p && p.kind !== 'claude' ? p.name : '', t.worktree ? `Branch ${t.worktree.branch}` : 'In the project folder', t.settledAt ? 'Archived' : ''].filter(Boolean).join(' · ')}
              className={cls(
                'no-drag flex min-w-0 shrink-0 items-center gap-2 rounded-lg px-2.5 py-1 text-xs transition',
                here ? 'bg-white/[0.09] text-white' : 'text-white/60 hover:bg-white/[0.05] hover:text-white',
                !!t.settledAt && 'opacity-60',
              )}
            >
              <span className={cls('h-1.5 w-1.5 shrink-0 rounded-full', DOT[state])} />
              <span className="max-w-[160px] truncate font-semibold">{compareLabel(t, providers)}</span>
              <span className={cls('shrink-0 text-[11px]', state === 'failed' ? 'text-rose-300/90' : state === 'needs' ? 'text-amber-200/90' : 'text-white/40')}>{WORD[state]}</span>
              {t.costUsd > 0 && <span className="shrink-0 font-mono text-[10px] text-white/35">{money(t.costUsd)}</span>}
              {t.unread && !here && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white" title="Unread" />}
            </button>
          );
        })}
        <CompareResultsButton meta={meta} />
      </div>
    </div>
  );
}
