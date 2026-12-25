import { warmMath } from './components/Markdown';
import { ownLook } from './lib/ownLook';
import { useApp } from './state/store';

// The main window: the app, with its look put on before anything is drawn. The overlays never load this.
ownLook();
warmMath();

export { default as Page } from './App';
/** The person's home folder, which streamer mode hides. Known once the app has started; the overlays never ask. */
export const useHome = (): string => useApp((s) => s.home);
