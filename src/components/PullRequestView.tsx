import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, ExternalLink, GitPullRequest, Loader2, MessageSquareShare, RefreshCw } from 'lucide-react';
import type { PullRequestCheck, PullRequestDetails, PullRequestNote } from '@shared/types';
import { cls, timeAgo } from '../lib/format';
import { useApp } from '../state/store';
import { Markdown, OPENS } from './Markdown';

// The thread's pull request, read in the app: what it is, each CI check, and every review and
// comment, with "Ask the agent" on each. GitHub is read in main (prwatch.details), and asking is
// done there too (prwatch.ask): the window sends only which notes, main reads their text again and
// fences it. The pull request's own diff is the Changes panel's Branch scope.

const CHIP = 'glass-chip flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold text-white/80 hover:text-white disabled:opacity-35';
const HEAD = 'flex items-center gap-2 px-4 pb-1.5 pt-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted';

/** Open a link the way every link in the app opens (main checks it again), or nothing when the app won't open it. */
const opener = (url: string | undefined): (() => void) | undefined => (url && OPENS.test(url) ? () => void window.krypt.openExternal(url) : undefined);

const CHECK: Record<PullRequestCheck['state'], { dot: string; word: string; order: number }> = {
  failing: { dot: 'bg-rose-400', word: 'failing', order: 0 },
  pending: { dot: 'bg-amber-300', word: 'running', order: 1 },
  passing: { dot: 'bg-emerald-400', word: 'passing', order: 2 },
  skipped: { dot: 'bg-white/25', word: 'skipped', order: 3 },
};

function Checks({ list, error }: { list: PullRequestCheck[]; error?: string }) {
  const sorted = [...list].sort((a, b) => CHECK[a.state].order - CHECK[b.state].order || a.name.localeCompare(b.name));
  const tally = (['failing', 'pending', 'passing', 'skipped'] as const).map((s) => ({ s, n: list.filter((c) => c.state === s).length })).filter((x) => x.n);
  return (
    <div>
      <div className={HEAD}>
        Checks
        {tally.length > 0 && <span className="normal-case tracking-normal text-white/35">{tally.map((x) => `${x.n} ${CHECK[x.s].word}`).join(' · ')}</span>}
      </div>
      {error ? (
        <div className="px-4 pb-2 text-xs text-amber-200/80">Checks could not be read. {error}</div>
      ) : sorted.length === 0 ? (
        <div className="px-4 pb-2 text-xs text-white/40">No checks on the newest commit.</div>
      ) : (
        <div className="pb-1">
          {sorted.map((c, i) => {
            const open = opener(c.url);
            return (
              <div key={`${c.name}-${i}`} className="flex items-center gap-2 px-4 py-1 text-xs">
                <span className={cls('h-1.5 w-1.5 shrink-0 rounded-full', CHECK[c.state].dot)} />
                <span className="min-w-0 shrink truncate text-white/85" title={c.name}>{c.name}</span>
                <span className="min-w-0 flex-1 truncate text-white/35" title={c.detail}>{c.detail ?? CHECK[c.state].word}</span>
                {open && (
                  <button onClick={open} title={c.url} className="shrink-0 rounded p-1 text-white/35 hover:bg-white/10 hover:text-white">
                    <ExternalLink className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const VERDICT: Record<NonNullable<PullRequestNote['verdict']>, { word: string; tone: string }> = {
  approved: { word: 'approved', tone: 'text-emerald-300' },
  changes: { word: 'asked for changes', tone: 'text-rose-300' },
  commented: { word: 'reviewed', tone: 'text-white/45' },
};

/** A note's text. It was written on GitHub or GitLab by anyone, so it is drawn by the app's own Markdown (no HTML), and a long one starts folded. */
function NoteBody({ text }: { text: string }) {
  const long = text.length > 700 || text.split('\n').length > 12;
  const [all, setAll] = useState(false);
  return (
    <div className="mt-1">
      <div className={cls('select-text [&>div]:text-[12.5px]', long && !all && 'max-h-36 overflow-hidden [mask-image:linear-gradient(#000_70%,transparent)]')}>
        <Markdown source={text} />
      </div>
      {long && (
        <button onClick={() => setAll(!all)} className="mt-0.5 text-[11px] font-semibold text-white/45 hover:text-white">
          {all ? 'Show less' : 'Show all of it'}
        </button>
      )}
    </div>
  );
}

function Note({ n, busy, sending, onAsk }: { n: PullRequestNote; /** An ask is on its way: no second one meanwhile. */ busy: boolean; /** This note is in it. */ sending: boolean; onAsk: (() => void) | null }) {
  const open = opener(n.url);
  const verdict = n.verdict ? VERDICT[n.verdict] : null;
  return (
    <div className="border-t border-white/[0.05] px-4 py-2.5">
      <div className="flex items-center gap-2 text-[11px]">
        <span className="shrink-0 font-semibold text-white/85">{n.author}</span>
        {n.bot && <span className="shrink-0 rounded border border-white/10 px-1 text-[9px] uppercase tracking-wider text-white/40">bot</span>}
        {verdict && <span className={cls('shrink-0', verdict.tone)}>{verdict.word}</span>}
        {n.path && (
          <span className="min-w-0 truncate font-mono text-white/55" title={`${n.path}${n.line ? `:${n.line}` : ''}`}>
            {n.path}
            {n.line ? `:${n.line}` : ''}
          </span>
        )}
        {n.outdated && <span className="shrink-0 text-white/30" title="The code under this comment has changed since it was written">outdated</span>}
        {n.fresh && <span className="shrink-0 rounded-full border border-white/25 px-1.5 text-[9px] font-semibold uppercase tracking-wider text-white/85" title="The agent has not been told about this one">new</span>}
        {n.at > 0 && (
          <span className="ml-auto shrink-0 text-white/30" title={new Date(n.at).toLocaleString()}>
            {timeAgo(new Date(n.at).toISOString())}
          </span>
        )}
      </div>
      {n.body ? <NoteBody text={n.body} /> : <div className="mt-1 text-xs text-white/35">No text.</div>}
      {(onAsk || open) && (
        <div className="mt-1.5 flex items-center gap-1.5">
          {onAsk && (
            <button onClick={onAsk} disabled={busy} title="Send this one to the thread's agent to look into" className={CHIP}>
              {sending ? <Loader2 className="h-3 w-3 animate-spin" /> : <MessageSquareShare className="h-3 w-3" />} Ask the agent
            </button>
          )}
          {open && (
            <button onClick={open} title={n.url} className="rounded p-1 text-white/35 hover:bg-white/10 hover:text-white">
              <ExternalLink className="h-3 w-3" />
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function PullRequestView({ tid, refreshKey, onDiff }: { tid: string; refreshKey: number; /** Show the pull request's diff (the Branch scope). */ onDiff: () => void }) {
  // PR Watch looks every two minutes while it watches: when it has, read again too.
  const lookedAt = useApp((s) => s.threads.find((t) => t.id === tid)?.pr?.checkedAt);
  const running = useApp((s) => !!s.running[tid]);
  const toast = useApp((s) => s.toast);
  const [details, setDetails] = useState<PullRequestDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  /** A note's id, or 'all'. */
  const [asking, setAsking] = useState<string | null>(null);

  // Only the newest read may land (another thread's answer must not show here).
  const seq = useRef(0);
  const load = useCallback(async () => {
    const my = ++seq.current;
    setLoading(true);
    try {
      const r = await window.krypt.prDetails(tid);
      if (my !== seq.current) return;
      setError(r.error);
      if (r.details) setDetails(r.details);
    } catch (e) {
      if (my === seq.current) setError((e as Error).message);
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [tid]);
  useEffect(() => {
    setDetails(null);
    setError(null);
  }, [tid]);
  useEffect(() => void load(), [load, refreshKey, lookedAt]);

  const ask = async (ids: string[], what: string): Promise<void> => {
    setAsking(what);
    try {
      const r = await window.krypt.prAsk(tid, ids);
      if (r.error) return toast('warn', r.error);
      const many = r.asked === 1 ? 'Comment' : `${r.asked} comments`;
      toast('ok', `${running ? `${many} queued. The agent gets ${r.asked === 1 ? 'it' : 'them'} when this turn ends.` : `${many} sent to the agent.`}${r.left ? ` ${r.left} more did not fit in one message and stay new.` : ''}`);
      void load();
    } catch (e) {
      toast('error', (e as Error).message);
    } finally {
      setAsking(null);
    }
  };

  if (!details) {
    return (
      <div className="min-h-0 flex-1 p-5 text-sm text-krypt-muted">
        {error ? (
          <>
            <div className="text-amber-200/85">{error}</div>
            <button onClick={() => void load()} disabled={loading} className={cls(CHIP, 'mt-3')}>
              <RefreshCw className={cls('h-3 w-3', loading && 'animate-spin')} /> Try again
            </button>
          </>
        ) : (
          <span className="flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading the pull request.
          </span>
        )}
      </div>
    );
  }

  const d = details;
  const openPr = opener(d.url);
  const fresh = d.notes.filter((n) => n.fresh);
  const facts = [
    d.commits !== undefined && `${d.commits} ${d.commits === 1 ? 'commit' : 'commits'}`,
    d.files !== undefined && `${d.files} ${d.files === 1 ? 'file' : 'files'}`,
    d.additions !== undefined && d.deletions !== undefined && `+${d.additions} −${d.deletions}`,
    d.sha && `at ${d.sha}`,
  ].filter(Boolean);
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="border-b border-white/[0.06] px-4 py-3">
        <div className="flex items-start gap-2">
          <GitPullRequest className={cls('mt-0.5 h-4 w-4 shrink-0', d.state === 'open' ? 'text-emerald-300' : d.state === 'closed' ? 'text-rose-300' : 'text-white/70')} />
          <div className="min-w-0 flex-1">
            <div className="select-text text-sm font-semibold leading-snug text-white">
              {d.title} <span className="font-normal text-white/35">{d.host === 'gitlab' ? '!' : '#'}{d.number}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-white/50">
              <span className={cls('font-semibold', d.state === 'open' ? 'text-emerald-300' : d.state === 'closed' ? 'text-rose-300' : 'text-white/80')}>{d.draft && d.state === 'open' ? 'draft' : d.state}</span>
              <span className="flex min-w-0 items-center gap-1 font-mono text-white/70">
                <span className="truncate">{d.head}</span>
                <ArrowRight className="h-3 w-3 shrink-0 text-white/35" />
                <span className="truncate">{d.base}</span>
              </span>
              {d.author && <span>by {d.author}</span>}
              {d.state === 'open' && d.conflicts && <span className="text-rose-300">conflicts with {d.base}</span>}
            </div>
            {facts.length > 0 && <div className="mt-1 text-[11px] text-white/35">{facts.join(' · ')}</div>}
          </div>
          <button onClick={() => void load()} disabled={loading} title="Read it again" className="shrink-0 rounded p-1 text-white/45 hover:bg-white/10 hover:text-white">
            <RefreshCw className={cls('h-3 w-3', loading && 'animate-spin')} />
          </button>
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          <button onClick={onDiff} title="The pull request's diff is this branch against its base" className={CHIP}>
            See the diff
          </button>
          {openPr && (
            <button onClick={openPr} title={d.url} className={CHIP}>
              <ExternalLink className="h-3 w-3" /> Open on {d.host === 'gitlab' ? 'GitLab' : 'GitHub'}
            </button>
          )}
        </div>
        {error && <div className="mt-2 text-[11px] text-amber-200/80">Not refreshed: {error}</div>}
      </div>

      <Checks list={d.checks} error={d.checksError} />

      <div className={cls(HEAD, 'border-t border-white/[0.06]')}>
        Reviews and comments
        {d.notes.length > 0 && (
          <span className="normal-case tracking-normal text-white/35">
            {d.notes.length}
            {fresh.length > 0 && `, ${fresh.length} new`}
          </span>
        )}
        {fresh.length > 0 && (
          <button onClick={() => void ask(fresh.map((n) => n.id), 'all')} disabled={!!asking} title="One message with every review and comment the agent has not been told about" className={cls(CHIP, 'ml-auto normal-case tracking-normal')}>
            {asking === 'all' ? <Loader2 className="h-3 w-3 animate-spin" /> : <MessageSquareShare className="h-3 w-3" />} Ask about all new ones
          </button>
        )}
      </div>
      {d.notes.length === 0 ? (
        <div className="px-4 pb-4 text-xs text-white/40">No reviews or comments yet.</div>
      ) : (
        <div className="pb-2">
          {d.notes.map((n) => (
            <Note key={n.id} n={n} busy={!!asking} sending={asking === n.id || (asking === 'all' && n.fresh)} onAsk={n.body.trim() || n.verdict === 'changes' ? () => void ask([n.id], n.id) : null} />
          ))}
        </div>
      )}
    </div>
  );
}
