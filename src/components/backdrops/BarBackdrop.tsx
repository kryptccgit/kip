import { bgVars, useLookNow } from '../../lib/look';
import { BackdropView } from './BackdropView';

/** The sidebar's and the bar's own backdrop (look.barBg), inside their glass and under what they hold, with as much of the panel's colour over it as reading takes. */
export function BarBackdrop() {
  const look = useLookNow((s) => s.look);
  const light = useLookNow((s) => s.light);
  const bg = look.barBg;
  if (!bg || bg.kind === 'plain') return null;
  return (
    <div aria-hidden data-bar-bg className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <BackdropView bg={bg} />
      <div className="absolute inset-0" style={{ background: `rgb(var(--k-chrome-1) / ${bgVars(look, bg, light)['--k-veil'] || 0})` }} />
    </div>
  );
}
