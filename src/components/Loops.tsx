import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { useApp } from '../state/store';
import { cls } from '../lib/format';

// Short animations that show how something works. Drawn with the app's own parts, so they follow the person's colours and never go out of date like a video.
// They show the idea, not a result: no figures in them. With reduced motion on, each one stands still at its last step.

/** Which step a loop is on: every `ms`, round and round. `hold` keeps the last one up for that many extra steps. */
export function useStep(count: number, ms: number, hold = 3): number {
  const [n, setN] = useState(0);
  const [still] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    if (still) return;
    const iv = setInterval(() => !document.hidden && setN((x) => (x + 1) % (count + hold)), ms);
    return () => clearInterval(iv);
  }, [count, ms, hold, still]);
  return still ? count - 1 : Math.min(n, count - 1);
}

const FRAME = 'rounded-xl border border-white/10 bg-black/30 p-4';

/** Tuning: the same tasks on leaner and leaner settings; the cheapest that still passes them all wins. */
export function TuneLoop() {
  const rows = [
    { name: 'Everything', size: 100, pass: [true, true, true] },
    { name: 'Balanced', size: 78, pass: [true, true, true] },
    { name: 'Lean', size: 56, pass: [true, true, true] },
    { name: 'Saver', size: 38, pass: [true, true, false] },
  ];
  const n = useStep(rows.length + 2, 1100);
  const done = n > rows.length;
  return (
    <div className={FRAME} role="img" aria-label="The same tasks run on each preset. The cheapest preset that passes all of them is picked." data-loop="tune">
      <div className="space-y-2.5">
        {rows.map((r, i) => {
          const ran = n > i;
          const best = done && r.name === 'Lean';
          return (
            <div key={r.name} className={cls('flex items-center gap-3 rounded-lg px-2 py-1 transition duration-500', best ? 'bg-white/[0.08]' : done && 'opacity-45')}>
              <span className="w-[74px] shrink-0 text-xs font-semibold text-white/85">{r.name}</span>
              <span className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                <span className={cls('block h-full rounded-full transition-[width] duration-700', best ? 'bg-krypt-gradient' : 'bg-white/35')} style={{ width: ran ? `${r.size}%` : '0%' }} />
              </span>
              <span className="flex w-[58px] shrink-0 justify-end gap-1">
                {r.pass.map((ok, j) => (
                  <span key={j} className={cls('flex h-4 w-4 items-center justify-center rounded-full transition duration-300', ran ? (ok ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/25 text-rose-300') : 'bg-white/[0.05] text-transparent')} style={{ transitionDelay: ran ? `${300 + j * 150}ms` : '0ms' }}>
                    {ok ? <Check className="h-2.5 w-2.5" /> : <X className="h-2.5 w-2.5" />}
                  </span>
                ))}
              </span>
            </div>
          );
        })}
      </div>
      <div className={cls('mt-2.5 px-2 text-xs text-white/60 transition duration-500', done ? 'opacity-100' : 'opacity-0')}>Lean is the cheapest that still passes.</div>
    </div>
  );
}

/** Free rotation: a free model runs out, the next one takes the same conversation on. */
export function RotateLoop() {
  // 0-1 the first model writes, 2 it runs out, 3 the next takes over, 4-5 it carries on.
  const n = useStep(6, 1100, 2);
  const at = n >= 3 ? 1 : 0;
  const lines = [88, 64, 0, 0, 76, 52];
  return (
    <div className={FRAME} role="img" aria-label="A free model reaches its limit. The next free model carries on in the same conversation." data-loop="rotate">
      <div className="flex gap-2">
        {['Free model 1', 'Free model 2', 'Free model 3'].map((name, i) => {
          const out = i === 0 && n >= 2;
          return (
            <span key={name} className={cls('min-w-0 flex-1 truncate rounded-lg border px-2 py-1.5 text-center text-[11px] font-semibold transition duration-500', out ? 'border-amber-400/30 text-amber-200/80' : i === at ? 'border-krypt-purple/60 bg-krypt-purple/20 text-white' : 'border-white/10 text-white/50')}>
              {out ? 'Limit reached' : name}
            </span>
          );
        })}
      </div>
      <div className="mt-3 h-[84px] space-y-2.5">
        {lines.map((w, i) =>
          w ? (
            <div key={i} className="flex h-3 items-center gap-2">
              <span className={cls('h-2 w-2 shrink-0 rounded-full transition duration-500', n >= i ? (i < 2 ? 'bg-white/35' : 'bg-krypt-purple') : 'bg-transparent')} />
              <span className="h-2 rounded-full bg-white/20 transition-[width] duration-700" style={{ width: n >= i ? `${w}%` : '0%' }} />
            </div>
          ) : null,
        )}
      </div>
      <div className="mt-2.5 text-xs text-white/60">{n < 2 ? 'Working on a free model.' : n === 2 ? 'It runs out partway.' : 'The next one carries on, in the same thread.'}</div>
    </div>
  );
}

/** Mark a tip as seen, for good. */
export const seeTip = (id: string): void => {
  const { settings, saveSettings } = useApp.getState();
  if (!settings.tipsSeen?.includes(id)) void saveSettings({ tipsSeen: [...(settings.tipsSeen ?? []), id] });
};

/** Under the first "Free rotation" line in a thread, until Got it: what just happened. */
export function RotateTip() {
  const seen = useApp((s) => !!s.settings.tipsSeen?.includes('rotate'));
  if (seen) return null;
  return (
    <div data-tip="rotate" className="mt-2 max-w-md rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <div className="mb-2 text-sm font-semibold text-white">Your free model ran out, so the next one took over</div>
      <RotateLoop />
      <div className="mt-2.5 flex items-center gap-3">
        <span className="min-w-0 flex-1 text-xs leading-relaxed text-white/60">Nothing to do: it happens by itself, in the same thread.</span>
        <button onClick={() => seeTip('rotate')} className="shrink-0 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/85 hover:bg-white/10">
          Got it
        </button>
      </div>
    </div>
  );
}

/** Esc closes the dialog on top and nothing under it: it can sit over the setup guide, which listens for Esc too. */
export function useTopEscape(close: () => void): void {
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });
}

/** A small dialog over everything, the setup guide included. */
export function TopDialog({ title, close, width = 480, children }: { title: string; close: () => void; width?: number; children: React.ReactNode }) {
  useTopEscape(close);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={title} className="fixed inset-0 z-[97] flex animate-fade-in items-center justify-center bg-black/65 p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="max-h-full overflow-y-auto rounded-2xl border border-white/10 bg-krypt-panel p-6 shadow-2xl shadow-black/60" style={{ width }}>
        <div className="mb-4 flex items-start gap-3">
          <h2 className="min-w-0 flex-1 text-xl font-bold tracking-tight text-white">{title}</h2>
          <button onClick={close} title="Close" aria-label="Close" className="-mr-1 -mt-0.5 rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

/** Help, See how it works: every loop, with a line each. */
export function HowDialog() {
  const show = useApp((s) => s.showHow);
  const close = (): void => useApp.setState({ showHow: false });
  if (!show) return null;
  return (
    <TopDialog title="See how it works" close={close} width={760}>
      <div className="grid grid-cols-2 gap-5">
        <div className="flex flex-col">
          <TuneLoop />
          <div className="mt-3 text-sm font-semibold text-white">Tune my setup</div>
          <p className="mt-1 flex-1 text-xs leading-relaxed text-white/60">Your own model does a few small tasks on different settings. You see the cost before it starts, and choose what to do with the result.</p>
          <button
            onClick={() => {
              close();
              useApp.setState({ showTune: {} });
            }}
            className="mt-3 self-start rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/85 hover:bg-white/10"
          >
            Tune my setup
          </button>
        </div>
        <div className="flex flex-col">
          <RotateLoop />
          <div className="mt-3 text-sm font-semibold text-white">Free models take turns</div>
          <p className="mt-1 text-xs leading-relaxed text-white/60">Free models have limits. When one runs out, the thread moves to the next free one by itself and says so.</p>
        </div>
      </div>
    </TopDialog>
  );
}
