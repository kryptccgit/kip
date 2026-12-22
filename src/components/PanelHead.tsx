import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cls } from '../lib/format';

/**
 * The header of a side panel. On Windows and Linux the window's own buttons sit over the top right corner, so a panel
 * at the window's edge (`edge`) keeps 150 px clear there; a press on anything that spilled under them would minimize,
 * maximize or close the window. When `tools` don't fit beside `lead`, they move to a row of their own under it; when
 * `lead` alone doesn't fit there, it goes down too and the strip under the window's buttons stays empty. Each comes back
 * once the panel is wide enough for it again. Give a field in `lead` a min width: it is what says it no longer fits.
 */
export function PanelHead({ lead, tools, edge = true, drag = false }: { lead: ReactNode; tools: ReactNode; edge?: boolean; drag?: boolean }) {
  /** 0 one row, 1 the tools under the lead, 2 both under the window's buttons. */
  const [level, setLevel] = useState<0 | 1 | 2>(0);
  /** The panel width that would undo each step. */
  const need = useRef([0, 0]);
  const bar = useRef<HTMLDivElement>(null);
  // Watched anew at each step (the observer reports once as it starts): a step can take away what was watched.
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el) return;
    const check = (): void => {
      if (level > 0 && el.clientWidth >= need.current[level - 1]) return setLevel(level === 2 ? 1 : 0);
      if (level === 2) return;
      const box = el.getBoundingClientRect();
      const limit = box.right - parseFloat(getComputedStyle(el).paddingRight || '0');
      const end = el.lastElementChild?.getBoundingClientRect().right ?? 0;
      // The lead's own words can't always shrink: count what spills out of its box too.
      const lead = el.firstElementChild as HTMLElement | null;
      const spill = Math.max(end - limit, lead ? lead.scrollWidth - lead.clientWidth : 0);
      if (spill > 1) {
        // The width it would take to fit on this row.
        need.current[level] = el.clientWidth + spill + 8;
        setLevel(level === 0 ? 1 : 2);
      }
    };
    const ro = new ResizeObserver(check);
    ro.observe(el);
    for (const c of Array.from(el.children)) ro.observe(c);
    return () => ro.disconnect();
  }, [level]);
  const clear = edge && window.krypt.platform !== 'darwin';
  if (level === 2)
    return (
      <>
        {/* Still measured, so it stays where nothing has to be kept clear, with no height. */}
        <div ref={bar} className={cls('shrink-0', clear && 'drag h-10')} />
        <div className="no-drag flex min-h-[36px] shrink-0 flex-wrap items-center gap-1.5 border-b border-white/[0.06] px-3 py-1">
          {lead}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-0.5">{tools}</div>
        </div>
      </>
    );
  return (
    <>
      <div ref={bar} className={cls(drag && 'drag', 'flex h-[52px] shrink-0 items-center gap-1.5 border-b border-white/[0.06] pl-3', clear ? 'pr-[150px]' : 'pr-3')}>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">{lead}</div>
        {level === 0 && <div className="no-drag flex shrink-0 items-center gap-0.5">{tools}</div>}
      </div>
      {level === 1 && <div className="no-drag flex min-h-[36px] shrink-0 flex-wrap items-center justify-end gap-0.5 border-b border-white/[0.06] px-2 py-1">{tools}</div>}
    </>
  );
}
