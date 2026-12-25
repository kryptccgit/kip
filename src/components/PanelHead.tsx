import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cls } from '../lib/format';
import { useShell } from '../lib/shell';

/**
 * The header of a side panel. The window's own buttons sit over a top corner (right on Windows and Linux, left on a
 * Mac), and a panel that reaches it keeps them clear (--win-l and --win-r, set on the panel: `usePanel` in
 * lib/shell.ts); a press on anything that spilled under them would minimize, maximize or close the window. When `tools` don't fit beside `lead`, they move to a row of their own under it; when
 * `lead` alone doesn't fit there, it goes down too and the strip under the window's buttons stays empty. Each comes back
 * once the panel is wide enough for it again. Give a field in `lead` a min width: it is what says it no longer fits.
 */
export function PanelHead({ lead, tools, drag = false }: { lead: ReactNode; tools: ReactNode; drag?: boolean }) {
  /** 0 one row, 1 the tools under the lead, 2 both under the window's buttons. */
  const [level, setLevel] = useState<0 | 1 | 2>(0);
  /** The panel width that would undo each step. */
  const need = useRef([0, 0]);
  const bar = useRef<HTMLDivElement>(null);
  // Another arrangement of the window clears other corners: measured from the start.
  const shell = useShell();
  useLayoutEffect(() => setLevel(0), [shell]);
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
  }, [level, shell]);
  if (level === 2)
    return (
      <>
        {/* Still measured, so it stays where nothing has to be kept clear, with no height. */}
        <div ref={bar} className="drag h-[min(40px,max(var(--win-l,0px),var(--win-r,150px)))] shrink-0" />
        <div className="no-drag flex min-h-[36px] shrink-0 flex-wrap items-center gap-1.5 border-b border-white/[0.06] px-3 py-1">
          {lead}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-0.5">{tools}</div>
        </div>
      </>
    );
  return (
    <>
      <div ref={bar} className={cls(drag && 'drag', 'flex h-[52px] shrink-0 items-center gap-1.5 border-b border-white/[0.06] pl-[max(0.75rem,var(--win-l,0px))] pr-[max(0.75rem,var(--win-r,150px))]')}>
        <div className="flex min-w-0 flex-1 items-center gap-1.5">{lead}</div>
        {level === 0 && <div className="no-drag flex shrink-0 items-center gap-0.5">{tools}</div>}
      </div>
      {level === 1 && <div className="no-drag flex min-h-[36px] shrink-0 flex-wrap items-center justify-end gap-0.5 border-b border-white/[0.06] px-2 py-1">{tools}</div>}
    </>
  );
}
