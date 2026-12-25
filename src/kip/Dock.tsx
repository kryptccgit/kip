import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppWindow, ArrowLeftToLine, ArrowRightToLine, ChevronLeft, ChevronRight, PanelRight, Pin, PinOff } from 'lucide-react';
import type { DockState, DockThread } from '@shared/types';
import { AskCard, DOT } from './Island';

// The thread dock along the edge of the screen (its own transparent window, see electron/dock.ts).
// Closed it is a slim rail: a tile per thread with its state. The mouse on it opens the panel, where each tile
// gets its title and what it is doing, approvals can be answered, and a click opens the thread in the app.

const cls = (...c: Array<string | false | null | undefined>): string => c.filter(Boolean).join(' ');
const LEAVE_MS = 380;
const RAIL = 56;
const PANEL = 340;

const DOCK_DOT: Record<DockThread['status'], string> = { ...DOT, idle: 'bg-white/25' };

/** Two letters for a tile: the first of the first two words, or the first two of one word. */
function initials(title: string): string {
  const words = title.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  const two = words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2);
  return two.toUpperCase();
}

function Tile({ t }: { t: DockThread }) {
  return (
    <span
      className={cls(
        'relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border text-[11px] font-bold tracking-wide',
        t.status === 'needs' ? 'border-amber-400/50 bg-amber-500/10 text-amber-200' : t.status === 'working' ? 'border-krypt-purple/45 bg-krypt-purple/10 text-white' : 'border-white/10 bg-white/[0.04] text-white/70',
      )}
    >
      {initials(t.title)}
      <span className={cls('absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[rgb(var(--k-card-1))]', DOCK_DOT[t.status])} />
      {t.unread && t.status !== 'needs' && <span className="absolute -bottom-0.5 -right-0.5 h-2 w-2 rounded-full border-2 border-[rgb(var(--k-card-1))] bg-white" />}
    </span>
  );
}

const STATE: Record<DockThread['status'], string> = { working: 'working', needs: 'needs you', done: 'done', failed: 'failed', idle: 'idle' };

function Row({ t, open }: { t: DockThread; open: boolean }) {
  return (
    <div className="group relative">
      <button
        onClick={() => void window.krypt.dock.open(t.id)}
        title={open ? undefined : t.title}
        className="flex w-full items-center gap-3 rounded-xl px-[10px] py-1 text-left transition hover:bg-white/[0.06]"
      >
        <Tile t={t} />
        <span className={cls('min-w-0 flex-1 transition-opacity duration-150', open ? 'opacity-100' : 'opacity-0')}>
          <span className="flex items-baseline gap-2">
            {t.pinned && <Pin className="h-2.5 w-2.5 shrink-0 self-center text-white/35" />}
            <span className="truncate text-[12.5px] font-semibold text-white">{t.title}</span>
            <span className={cls('ml-auto shrink-0 text-[10px]', t.status === 'needs' ? 'text-amber-300' : t.status === 'failed' ? 'text-rose-300/80' : 'text-white/35')}>{STATE[t.status]}</span>
          </span>
          <span className="block truncate text-[11px] text-white/45">
            {t.line && t.status !== 'idle' ? t.line : [t.project, t.agent].filter(Boolean).join(' · ')}
          </span>
        </span>
      </button>
      {open && t.pinned && (
        <button
          title="Unpin: leaves the dock once it is idle"
          onClick={() => void window.krypt.pinThread(t.id, false)}
          className="absolute right-1 top-1 rounded p-0.5 text-white/30 opacity-0 transition hover:text-white group-hover:opacity-100"
        >
          <PinOff className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

export function Dock() {
  const [s, setS] = useState<DockState | null>(null);
  const [hover, setHover] = useState(false);
  /** Just tucked or untucked with the mouse still over it: hover doesn't open the panel until the mouse has left. */
  const [held, setHeld] = useState(false);
  const leave = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void window.krypt.dock.get().then(setS);
    const offs = [
      window.krypt.dock.onState(setS),
      window.krypt.dock.onHover((over) => {
        if (leave.current) window.clearTimeout(leave.current);
        leave.current = null;
        if (over) setHover(true);
        else {
          setHeld(false);
          leave.current = window.setTimeout(() => setHover(false), LEAVE_MS);
        }
      }),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  const threads = s?.threads ?? [];
  const asks = s?.asks ?? [];
  const left = s?.side === 'left';
  const tucked = !!s?.tucked;
  const open = hover && !held && !tucked;
  // Tucked (auto-hide): out of sight at the edge until the mouse touches it, unless something new waits on the person.
  const sliver = !!s?.autoHide && !open && asks.length === 0;

  // Main lets the dock take the mouse only over this box. Width and height change (no transforms), so the observer sees every move.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const send = (): void => {
      const r = el.getBoundingClientRect();
      window.krypt.dock.rect({ x: r.x, y: r.y, w: r.width, h: r.height });
    };
    const ro = new ResizeObserver(send);
    ro.observe(el);
    send();
    return () => ro.disconnect();
  }, []);

  const working = threads.filter((t) => t.status === 'working').length;

  return (
    <div className={cls('flex h-full w-full select-none items-center', left ? 'justify-start' : 'justify-end')}>
      <div
        ref={box}
        className={cls(
          'flex max-h-full flex-col overflow-hidden border border-white/10 bg-black text-white shadow-[0_18px_50px_-12px_rgb(0_0_0/calc(0.9*var(--k-shade,1)))] transition-[width,border-radius,opacity] duration-150',
          left ? 'rounded-r-2xl border-l-0' : 'rounded-l-2xl border-r-0',
          sliver && !tucked && 'border-0 opacity-0',
          tucked && !asks.length && !hover && 'opacity-0',
          tucked && asks.length > 0 && 'border-amber-400/60',
        )}
        style={{ width: tucked ? 14 : sliver ? 1 : open ? PANEL : RAIL, transitionTimingFunction: 'cubic-bezier(0.2, 0.9, 0.3, 1.05)' }}
      >
        {tucked ? (
          // Tucked by its eye button: only this arrow, seen under the mouse (or in amber while something waits); a click brings the dock back.
          <div
            role="button"
            title="Bring the dock back"
            onClick={() => void window.krypt.dock.tuck(false)}
            className={cls(
              'flex h-12 cursor-pointer items-center justify-center transition-opacity duration-150',
              asks.length ? 'text-amber-300 opacity-100' : hover ? 'text-white/80 opacity-100' : 'opacity-0',
            )}
          >
            {left ? <ChevronRight className="h-3 w-3" /> : <ChevronLeft className="h-3 w-3" />}
          </div>
        ) : sliver ? (
          <div style={{ height: 320 }} />
        ) : (
          <>
            {/* The head: what the dock is, and its two buttons. */}
            <div className="flex shrink-0 items-center gap-3 px-[10px] pb-1.5 pt-2.5" style={{ width: PANEL }}>
              <button
                title="Open Kip"
                onClick={() => void window.krypt.dock.open()}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white/60 transition hover:bg-white/[0.06] hover:text-white"
              >
                <PanelRight className={cls('h-4 w-4', left && '-scale-x-100')} />
              </button>
              <span className={cls('min-w-0 flex-1 transition-opacity duration-150', open ? 'opacity-100' : 'opacity-0')}>
                <span className="block text-[12.5px] font-semibold">Threads</span>
                <span className="block text-[10.5px] text-white/40">
                  {asks.length ? `${asks.length} waiting on you` : working ? `${working} working` : threads.length ? 'nothing running' : 'nothing here yet'}
                </span>
              </span>
              {open && (
                <>
                  <button title="Open Kip" onClick={() => void window.krypt.dock.open()} className="rounded-lg p-1.5 text-white/40 transition hover:bg-white/[0.06] hover:text-white">
                    <AppWindow className="h-3.5 w-3.5" />
                  </button>
                  <button
                    title="Tuck away: a small arrow at the edge, under the mouse, brings it back"
                    onClick={() => {
                      setHeld(true);
                      void window.krypt.dock.tuck(true);
                    }}
                    className="rounded-lg p-1.5 text-white/40 transition hover:bg-white/[0.06] hover:text-white"
                  >
                    {s?.side === 'left' ? <ArrowLeftToLine className="h-3.5 w-3.5" /> : <ArrowRightToLine className="h-3.5 w-3.5" />}
                  </button>
                </>
              )}
            </div>

            {open && asks.length > 0 && (
              <div className="shrink-0 space-y-1.5 px-2.5 pb-2" style={{ width: PANEL }}>
                {asks.slice(0, 3).map((a) => (
                  <AskCard key={`${a.tid}:${a.itemId}`} ask={a} open={(tid) => void window.krypt.dock.open(tid)} />
                ))}
                {asks.length > 3 && <div className="px-1 text-[10.5px] text-white/40">{asks.length - 3} more in the app</div>}
              </div>
            )}

            <div className="min-h-0 overflow-y-auto overflow-x-hidden pb-2" style={{ width: PANEL }}>
              {threads.map((t) => (
                <Row key={t.id} t={t} open={open} />
              ))}
              {!threads.length && open && <div className="px-4 py-2 text-[11.5px] leading-relaxed text-white/45">Threads show here while they work, wait on you or just finished. Pin a thread in the sidebar to keep it here.</div>}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
