import { useEffect, useLayoutEffect, type RefObject } from 'react';
import type { Look } from '@shared/look';
import { useLookNow } from './look';

// How a page and a new message come in (Settings, Customize, Motion). Played on the element that is there, so nothing is
// drawn again for it, and not at all with less motion.

const FROM: Record<Exclude<NonNullable<Look['enter']>, 'none'>, Keyframe> = {
  fade: { opacity: 0 },
  rise: { opacity: 0, transform: 'translateY(12px)' },
  slide: { opacity: 0, transform: 'translateX(-24px)' },
  zoom: { opacity: 0, transform: 'scale(0.96)' },
  blur: { opacity: 0, filter: 'blur(10px)' },
};
const MS = 260;

export function playIn(el: Element | null | undefined, look: Pick<Look, 'enter' | 'pace'> = useLookNow.getState().look): void {
  const { enter = 'none', pace = 1 } = look;
  if (!el || enter === 'none' || useLookNow.getState().still) return;
  el.animate([FROM[enter], {}], { duration: MS / pace, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)' });
}

/** Whatever is in the box comes in when `page` changes. Not at the start: the window itself has just opened. */
let opened = false;
export function usePageIn(box: RefObject<HTMLElement>, page: string): void {
  useLayoutEffect(() => {
    if (opened) playIn(box.current?.firstElementChild);
    opened = true;
  }, [box, page]);
}

/** A row added to a list comes in. Many at once is a list being opened or filled up, not news. */
export function useRowsIn(list: RefObject<HTMLElement>): void {
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const from = performance.now();
    const mo = new MutationObserver((changes) => {
      const rows = changes.flatMap((c) => [...c.addedNodes]).filter((n): n is Element => n instanceof Element);
      if (performance.now() - from > 400 && rows.length <= 3) for (const r of rows) playIn(r);
    });
    mo.observe(el, { childList: true });
    return () => mo.disconnect();
  }, [list]);
}
