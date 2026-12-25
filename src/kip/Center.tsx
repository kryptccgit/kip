import { useEffect, useMemo, useRef, useState } from 'react';
import { AppWindow, CornerDownLeft, Loader2, Pin, Search } from 'lucide-react';
import type { CenterState, DockThread } from '@shared/types';
import { centerKeyText } from '@shared/center';
import { unmark } from '@shared/unmark';
import { AskCard, DOT } from './Island';
import { KipFace } from './Kip';

// The command center in the middle of the screen (its own see-through window, see electron/center.ts). One box:
// type to find a thread or to ask Kip. Under it, what waits on you, then the threads that are doing something.
// Arrows move, Enter does the marked line, Esc puts it away.

const cls = (...c: Array<string | false | null | undefined>): string => c.filter(Boolean).join(' ');
const MAC = /Mac/i.test(navigator.platform);
const STATE: Record<DockThread['status'], string> = { working: 'working', needs: 'needs you', done: 'done', failed: 'failed', idle: 'idle' };
const DOTS: Record<DockThread['status'], string> = { ...DOT, idle: 'bg-white/25' };

type Line = { kind: 'kip' } | { kind: 'thread'; t: DockThread };

export function Center() {
  const [s, setS] = useState<CenterState | null>(null);
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void window.krypt.center.get().then(setS);
    const offState = window.krypt.center.onState(setS);
    const offShown = window.krypt.center.onShown(() => {
      setText('');
      setAt(0);
      setErr('');
      input.current?.focus();
    });
    return () => {
      offState();
      offShown();
    };
  }, []);

  const q = text.trim();
  // Any thread by name, asked of main a moment after the typing stops: the state holds only the ones at work.
  const [older, setOlder] = useState<DockThread[]>([]);
  useEffect(() => {
    if (!q) {
      setOlder([]);
      return;
    }
    let live = true;
    const t = setTimeout(() => void window.krypt.center.find(q).then((r) => live && setOlder(r)), 110);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  const lines = useMemo<Line[]>(() => {
    const threads = s?.threads ?? [];
    if (!q) return threads.map((t) => ({ kind: 'thread', t }));
    const want = q.toLowerCase();
    const active = threads.filter((t) => `${t.title} ${t.project} ${t.agent}`.toLowerCase().includes(want));
    const found = [...active, ...older.filter((o) => !active.some((a) => a.id === o.id))].slice(0, 8);
    // A thread whose name matches comes first; asking Kip is always there to fall back on.
    return [...found.map((t): Line => ({ kind: 'thread', t })), { kind: 'kip' }];
  }, [s, q, older]);
  const mark = Math.min(at, Math.max(0, lines.length - 1));

  useEffect(() => {
    list.current?.querySelector('[data-marked="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [mark, lines.length]);

  const askKip = async (): Promise<void> => {
    if (!q || sending) return;
    setSending(true);
    setErr('');
    try {
      await window.krypt.askKip(q);
      setText('');
      setAt(0);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSending(false);
    }
  };
  const run = (l: Line | undefined): void => {
    if (!l) return;
    if (l.kind === 'kip') void askKip();
    else void window.krypt.center.open(l.t.id);
  };

  const kip = s?.kip;
  const asks = s?.asks ?? [];
  const said = kip?.asked && (kip.running || kip.reply);

  return (
    // The see-through part around the box is still this window: a click there puts it away, like a click outside.
    <div className="flex h-full w-full select-none items-start justify-center p-3" onMouseDown={(e) => e.target === e.currentTarget && void window.krypt.center.close()}>
      <div data-center className="animate-pop-in flex max-h-full w-full flex-col overflow-hidden rounded-[22px] border border-white/10 bg-black text-white shadow-[0_24px_60px_-18px_rgb(0_0_0/calc(0.95*var(--k-shade,1)))]">
        <div className="flex h-[54px] shrink-0 items-center gap-3 border-b border-white/[0.07] px-4">
          <Search className="h-4 w-4 shrink-0 text-white/40" />
          <input
            ref={input}
            autoFocus
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setAt(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') void window.krypt.center.close();
              else if (e.key === 'ArrowDown') {
                e.preventDefault();
                setAt(Math.min(mark + 1, lines.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setAt(Math.max(mark - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(lines[mark]);
              }
            }}
            placeholder="Find a thread, or ask Kip"
            className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-white outline-none placeholder:text-white/35"
          />
          {s?.key && <span className="shrink-0 rounded-md border border-white/10 px-1.5 py-0.5 font-mono text-[10px] text-white/40">{centerKeyText(s.key, MAC)}</span>}
        </div>

        <div ref={list} className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {said && (
            <div className="flex gap-2.5 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-2.5">
              <KipFace busy={!!kip?.running} className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[11px] text-white/40">You: {kip?.asked}</div>
                {kip?.running ? (
                  <div className="mt-1 flex items-center gap-1.5 text-[12.5px] text-white/70">
                    <Loader2 className="h-3 w-3 animate-spin" /> <span className="truncate">{kip.line || 'Kip is working'}</span>
                  </div>
                ) : (
                  <div className="mt-1 max-h-32 select-text overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] text-[13px] leading-snug text-white/90">{unmark(kip?.reply ?? '')}</div>
                )}
              </div>
            </div>
          )}

          {asks.length > 0 && !q && (
            <div className="space-y-2">
              <div className="px-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-amber-200/70">Waiting on you</div>
              {asks.slice(0, 3).map((a) => (
                <AskCard key={a.itemId} ask={a} open={(tid) => void window.krypt.center.open(tid)} />
              ))}
              {asks.length > 3 && <div className="px-1 text-[11px] text-white/40">And {asks.length - 3} more in the app.</div>}
            </div>
          )}

          <div>
            {!q && lines.length > 0 && <div className="px-1 pb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35">Threads</div>}
            {lines.map((l, i) =>
              l.kind === 'kip' ? (
                <button
                  key="kip"
                  data-marked={i === mark}
                  onMouseEnter={() => setAt(i)}
                  onClick={() => run(l)}
                  disabled={sending}
                  className={cls('flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left transition', i === mark ? 'bg-white/[0.08]' : 'hover:bg-white/[0.05]')}
                >
                  <KipFace className="shrink-0" busy={sending} />
                  <span className="min-w-0 flex-1 truncate text-[13px] text-white">
                    <span className="text-white/45">Ask Kip:</span> {q}
                  </span>
                  {i === mark && <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-white/35" />}
                </button>
              ) : (
                <button
                  key={l.t.id}
                  data-marked={i === mark}
                  onMouseEnter={() => setAt(i)}
                  onClick={() => run(l)}
                  className={cls('flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition', i === mark ? 'bg-white/[0.08]' : 'hover:bg-white/[0.05]')}
                >
                  <span className={cls('h-2 w-2 shrink-0 rounded-full', DOTS[l.t.status])} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline gap-2">
                      {l.t.pinned && <Pin className="h-2.5 w-2.5 shrink-0 self-center text-white/35" />}
                      <span className="truncate text-[13px] font-semibold text-white">{l.t.title}</span>
                      <span className="shrink-0 truncate text-[10.5px] text-white/40">{[l.t.project, l.t.agent].filter(Boolean).join(' · ')}</span>
                    </span>
                    {l.t.line && l.t.status !== 'idle' && <span className={cls('block truncate text-[11.5px]', l.t.status === 'failed' ? 'text-rose-300/80' : 'text-white/55')}>{l.t.line}</span>}
                  </span>
                  <span className={cls('shrink-0 text-[10px]', l.t.status === 'needs' ? 'text-amber-300' : l.t.status === 'failed' ? 'text-rose-300/80' : 'text-white/35')}>{STATE[l.t.status]}</span>
                </button>
              ),
            )}
            {!lines.length && <div className="px-2 py-6 text-center text-[12.5px] text-white/45">Nothing is running. Type what you want done and Kip starts it.</div>}
          </div>
          {err && <div className="px-1 text-[11px] text-rose-300">{err}</div>}
        </div>

        <div className="flex h-9 shrink-0 items-center gap-3 border-t border-white/[0.07] px-4 text-[10.5px] text-white/40">
          <span>Enter does the marked line</span>
          <span>Esc closes</span>
          <button onClick={() => void window.krypt.center.open()} className="ml-auto flex items-center gap-1.5 transition hover:text-white">
            <AppWindow className="h-3 w-3" /> Open Kip
          </button>
        </div>
      </div>
    </div>
  );
}
