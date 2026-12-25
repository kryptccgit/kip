import { useRef } from 'react';
import { ENTERS, HOVERS, type Look } from '@shared/look';
import { cls } from '../../../lib/format';
import { playIn } from '../../../lib/enter';
import { useLookNow } from '../../../lib/look';
import { GlassSegmented } from '../../glass/GlassSegmented';
import { Heading, Row } from '../parts';
import { setLook, useLook } from './live';
import { FOCUS, Slide, Switch } from './ui';

const ENTER: Record<NonNullable<Look['enter']>, string> = { none: 'None', fade: 'Fade', rise: 'Rise', slide: 'Slide', zoom: 'Zoom', blur: 'Blur' };
const HOVER: Record<NonNullable<Look['hover']>, string> = { none: 'None', lift: 'Lift', grow: 'Grow', glow: 'Glow' };

export function MotionTab() {
  const look = useLook();
  const still = useLookNow((s) => s.still);
  const enter = look.enter ?? 'none';
  const card = useRef<HTMLDivElement>(null);
  const show = (e = enter, pace = look.pace): void => playIn(card.current, { enter: e, pace });
  return (
    <>
      <Row label="Animations" hint="Reduced stops transitions and moving parts, the backdrop too. Follow the computer uses its own reduce-motion setting.">
        <GlassSegmented
          size="xs"
          value={look.motion}
          onChange={(v) => setLook({ motion: v })}
          options={[
            { value: 'system', label: 'Follow the computer' },
            { value: 'full', label: 'Full' },
            { value: 'reduced', label: 'Reduced' },
          ]}
        />
      </Row>
      {still && (
        <div role="status" className="mt-2 text-xs text-amber-200/90">
          Motion is reduced {look.motion === 'reduced' ? 'here' : 'on this computer'}, so nothing below plays.
        </div>
      )}
      <Heading note="Point at one to see it.">Pages and messages come in</Heading>
      <div className="grid grid-cols-3 gap-2 min-[1180px]:grid-cols-6">
        {ENTERS.map((e) => (
          <button key={e} aria-pressed={enter === e} onPointerEnter={() => show(e)} onFocus={() => show(e)} onClick={() => (setLook({ enter: e === 'none' ? undefined : e }), show(e))} className={cls('glass-tile rounded-xl px-2.5 py-2.5 text-center text-xs font-semibold text-white/85 transition', FOCUS, enter === e ? 'ring-1 ring-white/50' : 'opacity-80 hover:opacity-100')}>
            {ENTER[e]}
          </button>
        ))}
      </div>
      <div className="mt-3 overflow-hidden rounded-xl border border-white/10 bg-black/20 p-4">
        <div ref={card} className="glass-card mx-auto max-w-[360px] rounded-xl px-4 py-3 text-sm text-white/85">
          The discount is applied after tax. Moving it one line up fixes the test.
        </div>
      </div>
      <div className="divide-y divide-white/[0.06]">
        {enter !== 'none' && (
          <Slide
            label="How fast"
            hint="1 is normal, 2 twice as fast."
            value={look.pace ?? 1}
            min={0.4}
            max={2.5}
            step={0.1}
            show={`${(look.pace ?? 1).toFixed(1)}x`}
            onChange={(v, more) => {
              setLook({ pace: v === 1 ? undefined : v }, more);
              if (!more) show(enter, v);
            }}
          />
        )}
        <Row label="Under the pointer" hint="What buttons, cards, icons and threads do when you point at them.">
          <GlassSegmented size="xs" value={look.hover ?? 'none'} onChange={(v) => setLook({ hover: v === 'none' ? undefined : v })} options={HOVERS.map((h) => ({ value: h, label: HOVER[h] }))} />
        </Row>
        <Row label="Moving accent" hint="Your accent colours drift across the main buttons.">
          <Switch name="Moving accent" on={!!look.flow} onChange={(on) => setLook({ flow: on || undefined })} />
        </Row>
      </div>
    </>
  );
}
