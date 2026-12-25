import { createElement, type ComponentType, type ReactElement } from 'react';
import { useApp } from '../state/store';
import { once, useOnce, type Once } from './once';

/** A part of the main window whose code comes when it is first drawn. Nothing stands in its place until then. */
export type Later<P> = ComponentType<P> & { code: Once<ComponentType<P>> };

// A missing file (the app was replaced while it ran): say so, and offer the one thing that helps.
const missing = (): void =>
  useApp.getState().toast('warn', 'This part of Kip did not load. Loading the window again brings it back.', { label: 'Load again', run: () => location.reload() });

export function later<P extends object>(get: () => Promise<ComponentType<P>>): Later<P> {
  const code = once(get);
  function Later(props: P): ReactElement | null {
    const C = useOnce(code, true, missing);
    return C && createElement(C, props);
  }
  return Object.assign(Later, { code });
}

const none = once(() => Promise.resolve(null));
/**
 * Whether a part can be drawn (nothing always can), which fetches it when it cannot. For what takes the place of something
 * or makes it smaller: the one who asks is drawn again with it, so the page before stays and a transcript keeps its end.
 */
export function useHere(part: { code: Once<unknown> } | null): boolean {
  return !!useOnce(part?.code ?? none, !!part, missing) || !part;
}
