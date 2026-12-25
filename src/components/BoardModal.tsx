import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CornerDownLeft, Square, X } from 'lucide-react';
import type { BoardThread } from '@shared/types';
import { useApp } from '../state/store';
import { cls, smallUsd, timeAgo } from '../lib/format';
import { GlassPanel } from './glass/GlassPanel';
import { GLASS_TINTS } from './glass/glassPresets';
import { GlassSegmented } from './glass/GlassSegmented';
import { useEscape } from './ui';
import { cash } from '../lib/screen';

// The board: every thread by what it is doing, across projects. Working, waiting
// on you, done, failed. Approvals are answered here, a finished thread takes a
// reply, a working one can be stopped; a click opens the thread.

type Col = BoardThread['status'];
const COLS: Array<{ id: Col; label: string; dot: string; empty: string }> = [
  { id: 'needs', label: 'Needs you', dot: 'bg-amber-300', empty: 'Nothing is waiting on you.' },
  { id: 'working', label: 'Working', dot: 'animate-pulse-slow bg-white', empty: 'No agent is working.' },
  { id: 'done', label: 'Done', dot: 'bg-emerald-400', empty: 'Nothing finished in this span.' },
  { id: 'failed', label: 'Failed', dot: 'bg-rose-400', empty: 'Nothing failed.' },
];
const SPANS = [
  { value: '1', label: 'Today' },
  { value: '3', label: '3 days' },
  { value: '7', label: 'Week' },
  { value: '30', label: 'Month' },
] as const;
type Span = (typeof SPANS)[number]['value'];

export function BoardModal() {
  const show = useApp((s) => s.showBoard);
  if (!show) return null;
  return createPortal(<Board />, document.body);
}

function Board() {
  const close = (): void => useApp.getState().setShowBoard(false);
  const days = useApp((s) => s.settings.boardDays ?? 3);
  const save = useApp((s) => s.saveSettings);
  const [list, setList] = useState<BoardThread[] | null>(null);
  useEscape(close);
  const load = useCallback((): void => void window.krypt.board(days).then(setList), [days]);
  useEffect(() => {
    load();
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [load]);
  const open = (tid: string): void => {
    close();
    void useApp.getState().selectThread(tid);
  };
  const span = (SPANS.find((s) => Number(s.value) === days)?.value ?? '3') as Span;
  return (
    <div role="dialog" aria-modal="true" data-look className="fixed inset-0 z-[90] flex animate-fade-in items-center justify-center bg-black/55 p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <GlassPanel preset="modal" tint={GLASS_TINTS.modal} className="w-full max-w-[1240px] rounded-3xl">
        <div className="flex h-[84vh] flex-col">
          <div className="flex items-center gap-4 px-7 pb-4 pt-6">
            <h2 className="glass-title text-2xl font-bold tracking-tight">Board</h2>
            <GlassSegmented<Span> size="xs" value={span} onChange={(v) => void save({ boardDays: Number(v) })} options={SPANS.map((s) => ({ value: s.value, label: s.label }))} />
            <span className="text-xs text-krypt-muted">Every project. Threads at work always show.</span>
            <button onClick={close} className="ml-auto rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-4 gap-3 px-7 pb-7">
            {COLS.map((c) => {
              const mine = (list ?? []).filter((t) => t.status === c.id);
              return (
                <div key={c.id} className="flex min-h-0 flex-col rounded-2xl border border-white/[0.07] bg-black/20">
                  <div className="flex items-center gap-2 px-3.5 py-2.5 text-xs font-semibold text-white/85">
                    <span className={cls('h-2 w-2 rounded-full', c.dot)} />
                    {c.label}
                    <span className="ml-auto font-mono text-[11px] text-white/35">{list ? mine.length : ''}</span>
                  </div>
                  <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-2">
                    {mine.map((t) => (
                      <Card key={t.id} t={t} onOpen={() => open(t.id)} onChanged={load} />
                    ))}
                    {list && mine.length === 0 && <div className="px-2 py-6 text-center text-xs text-white/30">{c.empty}</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </GlassPanel>
    </div>
  );
}

const SMALL = 'rounded-lg border border-white/10 px-2 py-1 text-[11px] font-semibold text-white/80 hover:bg-white/[0.07] disabled:opacity-40';

function Card({ t, onOpen, onChanged }: { t: BoardThread; onOpen: () => void; onChanged: () => void }) {
  const toast = useApp((s) => s.toast);
  const [reply, setReply] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = (p: Promise<unknown>): void => {
    setBusy(true);
    void p.catch((e) => toast('warn', (e as Error).message)).finally(() => {
      setBusy(false);
      onChanged();
    });
  };
  const send = (): void => {
    const body = (reply ?? '').trim();
    if (!body) return;
    setReply(null);
    act(window.krypt.send(t.id, body, []));
  };
  const ask = t.ask;
  return (
    <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-2.5 text-xs">
      <button type="button" onClick={onOpen} className="block w-full text-left" title="Open the thread">
        <div className="flex items-center gap-1.5">
          {t.unread && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-white" title="Not read yet" />}
          <span className="min-w-0 flex-1 truncate font-semibold text-white">{t.title}</span>
          <span className="shrink-0 font-mono text-[10px] text-white/30">{timeAgo(new Date(t.at).toISOString())}</span>
        </div>
        <div className="mt-0.5 truncate text-[11px] text-white/40">
          {t.project} · {t.agent}
          {t.cost > 0 ? ` · ${cash(t.cost < 1 ? smallUsd(t.cost) : `$${t.cost.toFixed(2)}`)}` : ''}
          {t.goal ? ` · goal ${t.goal}` : ''}
          {t.from ? ` · from ${t.from}` : ''}
        </div>
        {(ask?.title || t.line) && <div data-guard={!!ask || undefined} className="mt-1.5 line-clamp-3 break-words text-white/70">{ask?.title || t.line}</div>}
      </button>
      {/* All of it, to scroll: Allow sits right under. The guard takes the height off what it is on, so the limit is inside it. */}
      {ask?.detail && (
        <div data-guard className="mt-1 select-text whitespace-pre-wrap rounded-md bg-black/30 px-1.5 py-1 font-mono text-[10.5px] text-white/60 [overflow-wrap:anywhere]">
          <div className="max-h-24 overflow-y-auto">{ask.detail}</div>
        </div>
      )}
      {ask?.more && <div data-guard className="mt-1 text-[11px] text-amber-200/90">This is longer than shown. Open the thread to read all of it before you allow it.</div>}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {ask?.kind === 'approval' && (
          <>
            <button data-guard type="button" disabled={busy} className={cls(SMALL, 'border-emerald-400/30 text-emerald-100')} onClick={() => act(window.krypt.decide(ask.tid, ask.itemId, { kind: 'approval', allow: true }))}>
              Allow
            </button>
            <button data-guard type="button" disabled={busy} className={cls(SMALL, 'border-rose-400/30 text-rose-100')} onClick={() => act(window.krypt.decide(ask.tid, ask.itemId, { kind: 'approval', allow: false }))}>
              Deny
            </button>
          </>
        )}
        {ask && ask.kind !== 'approval' && (
          <button type="button" className={SMALL} onClick={onOpen}>
            Open to answer
          </button>
        )}
        {t.asks > 1 && <span className="text-[11px] text-white/35">+{t.asks - 1} more</span>}
        {t.status === 'working' && (
          <button type="button" disabled={busy} className={cls(SMALL, 'flex items-center gap-1')} onClick={() => act(t.wait ? window.krypt.cancelWait(t.id) : window.krypt.interrupt(t.id))}>
            <Square className="h-2.5 w-2.5" /> {t.wait ? 'Stop waiting' : 'Stop'}
          </button>
        )}
        {(t.status === 'done' || t.status === 'failed' || t.status === 'working') && reply === null && (
          <button type="button" className={SMALL} onClick={() => setReply('')}>
            {t.status === 'working' ? 'Add a message' : 'Reply'}
          </button>
        )}
      </div>
      {reply !== null && (
        <div className="mt-2 flex items-end gap-1.5">
          <textarea
            autoFocus
            rows={2}
            className="input min-w-0 flex-1 resize-none py-1 text-xs"
            placeholder={t.wait ? 'Goes now, and the wait ends' : t.status === 'working' ? 'Goes in when this turn ends, or steers it (your setting)' : 'Your message'}
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              } else if (e.key === 'Escape') {
                e.stopPropagation();
                setReply(null);
              }
            }}
          />
          <button type="button" disabled={!reply.trim() || busy} className={cls(SMALL, 'flex items-center gap-1')} onClick={send}>
            <CornerDownLeft className="h-3 w-3" /> Send
          </button>
        </div>
      )}
    </div>
  );
}
