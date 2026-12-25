import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Backdrop } from '@shared/look';
import { cls } from '../../lib/format';
import { applyBackdrop, useLookNow } from '../../lib/look';
import { BackdropView } from '../backdrops/BackdropView';
import { useBackdropFrom } from '../backdrops/useBackdrop';

interface Layer {
  n: number;
  /** What makes it another backdrop. A colour or a dimming changed on the same one is drawn in place, with no fade. */
  key: string;
  bg: Backdrop;
  shown: boolean;
}

const FADE_MS = 300;

/**
 * The backdrop behind the whole app: near-black with one faint neutral light,
 * a faint grid and film grain (no coloured glow), unless the person picked one
 * of their own (Settings; components/backdrops). Glass only reads as glass when
 * there is something behind it to bend, so this layer is what every glass
 * surface is actually showing off.
 *
 * Going from one to another fades the new one in over the old one, once it has
 * something to show. `bg` puts one here in place of the person's.
 *
 * Cost rules: the app's own is static. A moving one is drawn at most 30 times a
 * second, and not at all while nobody is using the window, on Frost
 * (chosen, or the Auto watchdog demoted this machine: that is the "this
 * machine is slow" signal), with less motion, or with `still`. A moving
 * backdrop makes every frosted card blur again on every frame: that, not the
 * drawing, is most of its price (lib/appActive.ts).
 */
export function GlassBackdrop({ bg: given, still = false }: { bg?: Backdrop; still?: boolean }) {
  const mine = useBackdropFrom();
  const bg = given ?? mine.bg;
  const key = `${given ? 'given' : mine.from}|${bg.kind}|${bg.kind === 'live' ? bg.live : (bg.file ?? '')}`;
  const look = useLookNow((s) => s.look);
  const light = useLookNow((s) => s.light);
  const noMotion = useLookNow((s) => s.still);
  const next = useRef(1);
  const [layers, setLayers] = useState<Layer[]>([{ n: 0, key, bg, shown: true }]);

  useLayoutEffect(() => applyBackdrop(look, bg, mine.home), [look, light, bg, mine.home]);

  useLayoutEffect(() => {
    setLayers((was) => {
      const top = was[was.length - 1];
      if (top.key === key) return top.bg === bg ? was : [...was.slice(0, -1), { ...top, bg }];
      // One that never got to show makes way for the newer one.
      return [...was.filter((l) => l.shown).slice(-1), { n: next.current++, key, bg, shown: false }];
    });
  }, [key, bg]);

  const over = layers.length > 1 && layers[layers.length - 1].shown;
  useEffect(() => {
    if (!over) return;
    const t = setTimeout(() => setLayers((was) => was.slice(-1)), noMotion ? 0 : FADE_MS + 20);
    return () => clearTimeout(t);
  }, [over, noMotion]);

  return (
    <div aria-hidden className="glass-backdrop">
      {layers.map((l, i) => (
        <div key={l.n} className={cls('bg-layer', !l.shown && 'bg-layer-wait', l.shown && i > 0 && 'bg-layer-in')}>
          <BackdropView bg={l.bg} still={still || i < layers.length - 1} onReady={() => setLayers((was) => (was.some((x) => x.n === l.n && !x.shown) ? was.map((x) => (x.n === l.n ? { ...x, shown: true } : x)) : was))} />
        </div>
      ))}
    </div>
  );
}
