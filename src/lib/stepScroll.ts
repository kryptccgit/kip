import { useLayoutEffect, useRef } from 'react';

/**
 * A page of HubPage.tsx that swaps what it shows without a new scroll box: each step starts at its top, and a list
 * (`keep`) gone back to is where it was left. `step` names what is shown.
 */
export function useStepScroll(step: string, keep: boolean): void {
  const left = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const box = document.querySelector<HTMLElement>('[data-hub-scroll]');
    if (!box) return;
    box.scrollTop = (keep && left.current.get(step)) || 0;
    // Written down as it moves: by the time a step goes, its place is lost with it.
    const on = (): void => void left.current.set(step, box.scrollTop);
    box.addEventListener('scroll', on, { passive: true });
    return () => box.removeEventListener('scroll', on);
  }, [step, keep]);
}
