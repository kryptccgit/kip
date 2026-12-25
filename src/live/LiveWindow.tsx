import { useEffect, useState } from 'react';
import { ArrowUpRight, LayoutGrid, Maximize2, Pin, Radio } from 'lucide-react';
import type { LiveState } from '@shared/live';
import { cls } from '../lib/format';
import { Stage } from './Stage';
import { useExtras, useThread } from './useLive';

// The Live window (electron/live.ts): a tile for every AI that is working, wherever it works. One alone fills it.

const MAC = window.krypt.platform === 'darwin';
const btn = 'no-drag rounded-md p-1 text-krypt-muted hover:bg-white/10 hover:text-white';
type T = LiveState['threads'][number];

function Tile({ t, alone, focus, many }: { t: T; alone: boolean; focus: () => void; many: boolean }) {
  const v = useThread(t.id);
  const extras = useExtras(t.id, v?.items ?? NONE, !!v?.running);
  return (
    <section data-live-tile={t.id} className={cls('flex min-h-0 min-w-0 flex-col', !alone && 'glass-card overflow-hidden rounded-2xl')}>
      <div className="flex shrink-0 items-center gap-2 px-3 pt-2 text-xs">
        <span className="min-w-0 truncate font-semibold text-white">{t.title}</span>
        <span className="min-w-0 shrink-[2] truncate text-white/40">{[t.agent, t.project].filter(Boolean).join(' · ')}</span>
        <span className="ml-auto flex shrink-0 items-center">
          {many && (
            <button onClick={focus} className={btn} title={alone ? 'All of them' : 'Only this one'} aria-label={alone ? 'All of them' : 'Only this one'}>
              {alone ? <LayoutGrid className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          )}
          <button onClick={() => void window.krypt.live.thread(t.id)} className={btn} title="Open the chat" aria-label="Open the chat">
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </span>
      </div>
      {v && <Stage items={v.items} running={v.running} extras={extras} cwd={t.cwd} onAnswer={() => void window.krypt.live.thread(t.id)} />}
    </section>
  );
}
const NONE: never[] = [];

export function LiveWindow() {
  const [s, setS] = useState<LiveState | null>(null);
  const [only, setOnly] = useState<string | null>(null);
  useEffect(() => {
    void window.krypt.live.get().then(setS);
    const off = window.krypt.live.onState(setS);
    // One that ended a while ago leaves, also when nothing else happens.
    const iv = setInterval(() => void window.krypt.live.get().then(setS), 30_000);
    return () => {
      off();
      clearInterval(iv);
    };
  }, []);
  const all = s?.threads ?? [];
  const busy = all.filter((t) => t.status === 'working' || t.status === 'needs');
  // One that ended stays a minute beside those at work; with nothing at work, the last few stay as they ended.
  const ended = all.filter((t) => !busy.includes(t) && (!busy.length || Date.now() - t.at < 60_000));
  // In one order whatever their state, so no tile jumps when one is done.
  const shown = [...busy, ...ended].slice(0, busy.length ? 6 : 4).sort((a, b) => a.id.localeCompare(b.id));
  const one = only ? all.find((t) => t.id === only) : undefined;
  const list = one ? [one] : shown;
  const n = list.length;
  return (
    <div className="flex h-full flex-col bg-krypt-void text-white">
      <header className={cls('drag flex h-10 shrink-0 items-center gap-2 border-b border-white/[0.06]', MAC ? 'pl-20 pr-2' : 'pl-3 pr-[150px]')}>
        <Radio className="h-3.5 w-3.5 shrink-0 text-krypt-purple" />
        <span className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Live</span>
        <span className="min-w-0 truncate text-xs text-white/40">{busy.length ? `${busy.length} working${busy.length > 6 ? ', the first 6 shown' : ''}` : ''}</span>
        <button
          onClick={() => {
            const on = !s?.pinned;
            void window.krypt.live.pin(on);
            setS((x) => x && { ...x, pinned: on });
          }}
          aria-pressed={!!s?.pinned}
          title={s?.pinned ? 'On top of other windows. Click to let it go behind.' : 'Keep it on top of other windows'}
          className={cls(btn, 'ml-auto', s?.pinned && 'bg-krypt-purple/20 text-white')}
        >
          <Pin className="h-3.5 w-3.5" />
        </button>
      </header>
      {s && !n ? (
        <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-white/45">Nothing is working. Start something in any chat and it shows here.</div>
      ) : (
        <main className={cls('grid min-h-0 flex-1 auto-rows-[minmax(0,1fr)]', n > 1 && 'gap-2 p-2')} style={{ gridTemplateColumns: `repeat(auto-fit, minmax(min(100%, ${n > 4 ? 300 : 360}px), 1fr))` }}>
          {list.map((t) => (
            <Tile key={t.id} t={t} alone={n === 1} many={!!one || shown.length > 1} focus={() => setOnly(one ? null : t.id)} />
          ))}
        </main>
      )}
    </div>
  );
}
