import { useRef, type MutableRefObject, type ReactNode } from 'react';
import { cls } from '../../lib/format';
import { GlassPanel } from './GlassPanel';
import { GLASS_TINTS } from './glassPresets';
import { useGlideLens } from './useGlideLens';

/**
 * The selection lens itself: a live-glass pill riding ON TOP of the labels
 * (pointer-events off). On top rather than behind is the point: the label
 * under it is refracted through the rim, which is the liquid-glass look; the
 * pill preset keeps frost at 0 and the centre flat so the text stays crisp.
 */
export function GlassLens({
  lensRef, className, tint = GLASS_TINTS.pill, radius, live = true,
}: {
  lensRef: MutableRefObject<HTMLDivElement | null>;
  className?: string;
  tint?: string;
  radius?: number;
  /** Live glass is budgeted (the sidebar, the welcome hero, modals, a button or two): elsewhere the lens is frost. */
  live?: boolean;
}) {
  return (
    <GlassPanel
      ref={lensRef}
      live={live}
      preset="pill"
      tint={tint}
      aria-hidden
      className={cls('glass-lens pointer-events-none', className)}
      style={{
        position: 'absolute', left: 0, top: 0, zIndex: 2, opacity: 0,
        transformOrigin: '50% 50%', willChange: 'transform',
        borderRadius: `calc(${radius ?? 10}px * var(--k-round, 1))`,
      }}
    />
  );
}

export interface SegmentOption<T extends string> {
  value: T;
  label: ReactNode;
  icon?: ReactNode;
  title?: string;
}

/**
 * Segmented control / tab bar: a recessed track with one lens that glides to
 * the selected option. The lens is frost unless `live` is passed: these sit on
 * settings pages, panels and the composer, outside the live-glass budget. Each option stays a plain <button> whose
 * textContent is just its label.
 */
export function GlassSegmented<T extends string>({
  value, onChange, options, size = 'sm', className, wrap, lensTint, live = false,
}: {
  value: T;
  onChange: (v: T) => void;
  options: SegmentOption<T>[];
  size?: 'xs' | 'sm';
  className?: string;
  /** Let a long row of options wrap onto a second line. */
  wrap?: boolean;
  /** A stronger tint for a hero control. */
  lensTint?: string;
  /** Live glass for the lens: only where the budget allows (a hero control). */
  live?: boolean;
}) {
  const track = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLDivElement | null>(null);
  useGlideLens(track, lens, value, 'x', [options.length]);
  return (
    <div
      ref={track}
      role="tablist"
      className={cls(
        'glass-track relative inline-flex items-center gap-0.5 rounded-xl p-[3px]',
        wrap && 'flex-wrap',
        className,
      )}
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={on}
            data-glass-key={o.value}
            title={o.title}
            onClick={() => onChange(o.value)}
            className={cls(
              'relative z-[1] flex items-center gap-1.5 whitespace-nowrap rounded-[calc(10px*var(--k-round,1))] font-medium transition-colors duration-200',
              size === 'xs' ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs',
              on ? 'text-white' : 'text-krypt-muted hover:bg-white/[0.04] hover:text-white',
            )}
          >
            {o.icon}
            {o.label}
          </button>
        );
      })}
      <GlassLens lensRef={lens} tint={lensTint} live={live} />
    </div>
  );
}
