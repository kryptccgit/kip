import type { CSSProperties } from 'react';
import type { Look } from '@shared/look';
import type { HomeScreen, Shell } from '@shared/profile';
import { BackdropView } from '../../backdrops/BackdropView';
import { HomeThumb } from '../../../home/templates';
import { cls } from '../../../lib/format';
import { isLight, lookVars } from '../../../lib/look';

// A profile drawn small: its backdrop, its bar and sidebar where they sit, its home screen and its accent.


export function WindowThumb({ look, shell, home, className }: { look: Look; shell: Shell; home: HomeScreen; className?: string }) {
  const light = isLight(look);
  const own = lookVars(look, light).vars;
  const bg = home.bg ?? look.bg;
  const panel: CSSProperties = { background: `rgb(${own['--k-card-1']} / ${look.solid ?? { clear: 0.6, normal: 0.84, solid: 0.97 }[look.glass]})` };
  const barBg = look.barBg && look.barBg.kind !== 'plain' && <span className="absolute inset-0 -z-10"><BackdropView bg={look.barBg} light={light} preview /></span>;
  const line = 'border-white/10';
  // Marks are drawn in the page's own accent and text colour: here, in this profile's.
  const vars = { ...Object.fromEntries(['--k-a1', '--k-a2', '--k-a3', '--k-ink'].map((k) => [k, own[k]])), background: own['--k-bg'] } as CSSProperties;
  const rail = (
    <span className={cls('relative isolate flex shrink-0 items-center gap-[3px]', shell.rail === 'side' ? 'w-[5%] flex-col py-1.5' : cls('h-[8%] w-full px-1.5', line, shell.rail === 'top' ? 'border-b' : 'border-t'))} style={panel}>
      {barBg}
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className={cls('h-[3px] rounded-full', shell.names && shell.rail !== 'side' ? 'w-[9%]' : 'w-[3px]', i ? 'bg-white/35' : 'bg-krypt-gradient')} />
      ))}
      {shell.names && shell.rail !== 'side' && shell.sidebar === 'hidden' && <span className="ml-auto h-[5px] w-[12%] rounded-[2px] bg-krypt-gradient" />}
    </span>
  );
  const right = shell.sidebar === 'right';
  return (
    <span className={cls('relative block aspect-[16/10] w-full overflow-hidden rounded-lg', className)} style={vars} aria-hidden>
      {bg && bg.kind !== 'plain' && <BackdropView bg={bg} light={light} preview />}
      <span className="absolute inset-0 flex flex-col">
        {shell.rail === 'top' && rail}
        <span className={cls('flex min-h-0 flex-1 overflow-hidden', right && 'flex-row-reverse')}>
          {shell.rail === 'side' && rail}
          {shell.sidebar !== 'hidden' && (
            <span className={cls('relative isolate flex w-[19%] shrink-0 flex-col gap-[4px] p-1.5', line, right ? 'border-l' : 'border-r')} style={panel}>
              {barBg}
              <span className="mb-0.5 h-[6px] rounded-[2px] bg-krypt-gradient" />
              {[80, 60, 75, 50].map((w) => (
                <span key={w} className="h-[2px] rounded-full bg-white/25" style={{ width: `${w}%` }} />
              ))}
            </span>
          )}
          <span className="relative min-w-0 flex-1 p-1.5">
            {/* As wide as there is room, so nothing is cut at the sides. A long home runs out at the bottom, as in the window. */}
            <HomeThumb screen={home} className="block w-full" />
          </span>
        </span>
        {shell.rail === 'bottom' && rail}
      </span>
      <span className="absolute inset-x-0 bottom-0 h-[2px] bg-krypt-gradient" />
    </span>
  );
}
