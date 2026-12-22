import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Square, X } from 'lucide-react';
import type { IslandAsk, KipJob, KipReport } from '@shared/types';
import { useApp } from '../state/store';
import { cls, timeAgo } from '../lib/format';
import { KipTab } from '../components/settings/KipTab';
import { useEscape } from '../components/ui';
import { AskCard } from './Island';

// Kip's desk, at the top of his list on his page: everything waiting on you across threads (answered here, the same
// way the thread answers it), his jobs, and the reports threads sent him.

const KIND: Record<KipReport['kind'], string> = { done: 'Done', stuck: 'Stuck', needs_you: 'Needs you', note: 'Note' };

export function KipDesk({ tasks, taskList }: { tasks: number; taskList: ReactNode }) {
  const select = useApp((s) => s.selectThread);
  const threads = useApp((s) => s.threads);
  const running = useApp((s) => s.running);
  const [asks, setAsks] = useState<IslandAsk[]>([]);
  const [work, setWork] = useState<{ reports: KipReport[]; jobs: KipJob[] }>({ reports: [], jobs: [] });
  useEffect(() => {
    let live = true;
    const read = (): void => void window.krypt.asksAll().then((a) => live && setAsks(a), () => undefined);
    read();
    // Asks come and go with every thread's turn: read again while the page is up.
    const iv = setInterval(read, 2500);
    void window.krypt.kipWork().then((w) => live && setWork(w));
    const off = window.krypt.onKipWork((w) => setWork(w));
    return () => {
      live = false;
      clearInterval(iv);
      off();
    };
  }, [running]);
  const jobs = work.jobs.filter((j) => j.status === 'working' || Date.now() - j.at < 24 * 3600_000).slice(0, 5);
  const reports = work.reports.slice(0, 8);
  const head = 'mb-1 flex items-center gap-2 px-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-krypt-muted';
  const titleOf = (tid: string): string => threads.find((t) => t.id === tid)?.title ?? tid.slice(0, 8);
  return (
    <>
      <div className="mb-4">
        <div className={head}>
          <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> Needs you <span className="text-white/30">{asks.length + tasks || ''}</span>
        </div>
        {/* What threads ask, then what is on his list for you: one heading, it was two that read the same. */}
        {asks.length === 0 ? !tasks && <div className="px-1 text-xs text-white/30">Nothing, in any thread.</div> : <div className="space-y-1.5">{asks.map((a) => <AskCard key={`${a.tid}:${a.itemId}`} ask={a} open={(tid) => void select(tid)} />)}</div>}
        {taskList}
      </div>
      {jobs.length > 0 && (
        <div className="mb-4">
          <div className={head}>
            <span className="h-1.5 w-1.5 rounded-full bg-krypt-purple" /> Kip&apos;s jobs
          </div>
          {jobs.map((j) => (
            <div key={j.id} className="mb-1.5 rounded-lg border border-white/[0.07] bg-white/[0.02] px-2 py-1.5">
              <div className="flex items-center gap-1.5 text-[13px] text-white/85">
                <span className="min-w-0 flex-1 truncate">{j.title}</span>
                <span className={cls('text-[10px] uppercase tracking-wider', j.status === 'working' ? 'text-violet-200' : j.status === 'done' ? 'text-emerald-300' : 'text-white/40')}>{j.status}</span>
                {j.status === 'working' && (
                  <button title="Stop this job" onClick={() => void window.krypt.kipStopJob(j.id).then(setWork)} className="rounded p-0.5 text-white/40 hover:text-rose-300">
                    <Square className="h-3 w-3" />
                  </button>
                )}
              </div>
              {j.tasks.map((t) => (
                <button key={t.tid} onClick={() => void select(t.tid)} className="flex w-full items-center gap-1.5 truncate text-left text-[11px] text-white/45 hover:text-white">
                  <span className={cls('h-1 w-1 shrink-0 rounded-full', t.status === 'done' ? 'bg-emerald-400' : t.status === 'failed' ? 'bg-rose-400' : 'bg-krypt-purple')} />
                  <span className="truncate">{titleOf(t.tid)}</span>
                  <span className="ml-auto shrink-0 text-white/30">{t.agent}</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
      {reports.length > 0 && (
        <div className="mb-4">
          <div className={head}>
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400" /> Reports to Kip
            <button onClick={() => void window.krypt.kipClearReports().then(setWork)} className="ml-auto text-[10px] normal-case tracking-normal text-white/35 hover:text-white">
              Clear
            </button>
          </div>
          {reports.map((r) => (
            <button key={r.id} onClick={() => void select(r.tid)} className="block w-full rounded-lg px-2 py-1 text-left hover:bg-white/[0.04]">
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className={cls('font-semibold', r.kind === 'needs_you' ? 'text-amber-200' : r.kind === 'stuck' ? 'text-rose-200' : r.kind === 'done' ? 'text-emerald-200' : 'text-white/60')}>{KIND[r.kind]}</span>
                <span className="truncate text-white/45">{r.title}</span>
                {!r.read && <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400" title="Kip has not read it yet" />}
              </div>
              <div className="line-clamp-2 text-[12px] text-white/70">{r.text}</div>
              <div className="text-[10px] text-white/25">{timeAgo(new Date(r.at).toISOString())}</div>
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/** Kip's settings over his page: the same page Settings has, with his permissions first. */
export function KipSettingsDrawer({ close }: { close: () => void }) {
  useEscape(close);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Kip settings" className="fixed inset-0 z-[80] flex justify-end bg-black/50" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="glass-card flex h-full w-[min(620px,92vw)] flex-col rounded-none border-y-0 border-r-0">
        {/* Right padding clears the window's own buttons, which Windows draws over the page: the X under them would close the app. */}
        <div className={`flex h-[52px] shrink-0 items-center gap-2 border-b border-white/[0.06] pl-6 ${window.krypt.platform === 'darwin' ? 'pr-6' : 'pr-[150px]'}`}>
          <span className="text-base font-semibold text-white">Kip settings</span>
          <button title="Close" onClick={close} className="ml-auto rounded-md p-1.5 text-white/45 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8">
          <KipTab />
        </div>
      </div>
    </div>,
    document.body,
  );
}
