import { useApp } from '../state/store';

// What is in front of the page when an app-wide shortcut arrives. A dialog that only shows things (its root has
// `data-look`: the palette, Activity, the Board, Running servers) closes for whatever is opened next. Any other modal
// dialog (the setup guide, the tour, one with something to fill in) keeps the shortcuts from the page behind it.

/** A dialog that must be answered or closed first is open. */
export const modalInFront = (): boolean => !!document.querySelector('[role="dialog"][aria-modal="true"]:not([data-look])');

/** Close the ones that only show things, so what opens next is not behind them. */
export function closeLooks(): void {
  const s = useApp.getState();
  // Its price boxes save when they lose focus, and a box taken away never says so.
  if (s.showActivity) (document.activeElement as HTMLElement | null)?.blur();
  if (s.showPalette || s.showActivity || s.showBoard || s.showServers) useApp.setState({ showPalette: false, showActivity: false, showBoard: false, showServers: false });
}
