import { useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cleanLook, PLAIN, type Backdrop } from '@shared/look';
import type { HomeScreen } from '@shared/profile';
import { BackdropTiles } from '../components/settings/customize/BackdropTab';
import { openCustomize } from '../components/settings/customize/tabs';
import { Colour } from '../components/settings/customize/ui';
import { cls } from '../lib/format';
import { useApp } from '../state/store';
import { setBackdrop, useHome } from './useEdit';

const SLIDERS: Array<{ key: 'dim' | 'blur' | 'speed'; label: string; min: number; max: number; step: number; show: (v: number) => string }> = [
  { key: 'dim', label: 'Dim', min: 0, max: 0.9, step: 0.01, show: (v) => `${Math.round(v * 100)}%` },
  { key: 'blur', label: 'Blur', min: 0, max: 40, step: 1, show: (v) => `${v} px` },
  { key: 'speed', label: 'Speed', min: 0.1, max: 3, step: 0.1, show: (v) => `${v.toFixed(1)}x` },
];

/** What is behind this home: the profile's backdrop, or one of its own. The Customize page has the finer controls. */
export function BackdropPanel({ home, right, top }: { home: HomeScreen; right: number; top: number }) {
  const look = useApp((s) => s.settings.look);
  const bg = home.bg ?? cleanLook(look).bg ?? PLAIN;
  // Read when a change lands: the system's file dialog can be open for a long time.
  const now = useRef(bg);
  now.current = bg;
  const id = useRef(home.id);
  const change = (patch: Partial<Backdrop>): void => {
    now.current = { ...now.current, ...patch };
    setBackdrop(id.current, now.current, `bg:${id.current}:${Object.keys(patch).join()}`);
  };
  const file = bg.kind === 'image' || bg.kind === 'video';
  const moves = bg.kind === 'live' || bg.kind === 'video';
  const has = { dim: bg.kind !== 'plain', blur: file || bg.kind === 'live', speed: moves };
  return createPortal(
    <div role="dialog" aria-label={`Backdrop of ${home.name}`} data-own-keys style={{ right, top, maxHeight: `calc(100vh - ${top + 12}px)` }} className="no-drag fixed z-[44] flex w-[420px] max-w-[calc(100vw-24px)] animate-fade-in flex-col rounded-2xl border border-white/10 bg-krypt-panel shadow-2xl shadow-black/70">
      <div className="flex shrink-0 items-center justify-between py-2 pl-4 pr-2">
        <span className="truncate text-sm font-semibold">Backdrop of {home.name}</span>
        <button onClick={() => useHome.setState({ panel: null })} aria-label="Close" title="Close (Esc)" className="rounded-lg p-1.5 text-white/60 hover:bg-white/10 hover:text-white">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 overflow-y-auto px-4 pb-4">
        <div role="group" aria-label="Whose backdrop" className="grid grid-cols-2 gap-1 rounded-xl bg-white/[0.05] p-1 text-xs font-semibold">
          {([false, true] as const).map((own) => (
            <button
              key={String(own)}
              aria-pressed={!!home.bg === own}
              onClick={() => !!home.bg !== own && setBackdrop(home.id, own ? bg : undefined)}
              className={cls('rounded-lg px-2 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-krypt-purple', !!home.bg === own ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white')}
            >
              {own ? 'Its own' : 'Same as the profile'}
            </button>
          ))}
        </div>
        {home.bg && (
          <>
            <div className="mt-4">
              <BackdropTiles bg={bg} change={change} />
            </div>
            {(bg.kind === 'color' || bg.kind === 'gradient' || bg.kind === 'live') && (
              <div className="mt-4 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-white/80">{bg.kind === 'color' ? 'Colour' : 'Colours'}</span>
                <span className="flex gap-1.5">
                  {(bg.kind === 'color' ? bg.colors.slice(0, 1) : bg.colors).map((c, i) => (
                    <Colour key={i} hex={false} name={`Colour ${i + 1}`} value={c} onChange={(v) => change({ colors: now.current.colors.map((x, n) => (n === i ? v : x)) })} />
                  ))}
                </span>
              </div>
            )}
            {SLIDERS.filter((s) => has[s.key]).map((s) => (
              <label key={s.key} className="mt-3 flex items-center gap-3 text-xs font-semibold text-white/80">
                <span className="w-12">{s.label}</span>
                <input type="range" className="krypt-range min-w-0 flex-1" min={s.min} max={s.max} step={s.step} value={bg[s.key]} aria-valuetext={s.show(bg[s.key])} onChange={(e) => change({ [s.key]: Number(e.target.value) })} />
                <span className="w-12 text-right font-mono font-normal text-white/60">{s.show(bg[s.key])}</span>
              </label>
            ))}
          </>
        )}
        <button onClick={() => openCustomize('backdrop', home.bg ? home.id : '')} className="mt-4 text-xs font-semibold text-white/70 underline decoration-white/30 underline-offset-4 hover:text-white">
          {home.bg ? 'All its controls' : "Change the profile's backdrop"}
        </button>
      </div>
    </div>,
    document.body,
  );
}
