import { useMemo, type CSSProperties } from 'react';
import { create } from 'zustand';
import { cleanShell, DEFAULT_SHELL, type Shell } from '@shared/profile';
import { useApp } from '../state/store';
import { savedSize } from '../components/Resize';
import { useSafeLook } from './ownCss';
import { mainInsets, panelRoom, RAIL, windowInsets, type Insets } from './shellLayout';

// How the window is arranged (settings.shell, part of a profile), for the components that draw its frame. The window's own
// buttons are kept clear in one way only: --win-l and --win-r say how much of the top left and top right they cover. The
// page's root has the window's own numbers (for what is portaled to body), and the main pane, the thread column and each
// side panel set theirs over it: 0 where they do not reach that corner. A header is `pr-[max(1rem,var(--win-r,150px))]`.
// --win-t is the height of a bar along the top.

const mac = (): boolean => window.krypt.platform === 'darwin';

/** Every save hands the window new settings objects: the same shell stays the same object, or each save would redraw the frame. */
let last: { key: string; shell: Shell } | null = null;
function steady(raw: unknown): Shell {
  if (!raw) return DEFAULT_SHELL;
  const key = JSON.stringify(raw);
  if (last?.key !== key) last = { key, shell: cleanShell(raw) };
  return last.shell;
}

/** The arrangement in use; the app's own while the safe look is on. */
export function useShell(): Shell {
  const raw = useApp((s) => s.settings.shell);
  const safe = useSafeLook();
  return useMemo(() => (safe ? DEFAULT_SHELL : steady(raw)), [raw, safe]);
}

type Vars = CSSProperties & Record<`--win-${'l' | 'r'}`, string>;
const vars = (i: Insets): Vars => ({ '--win-l': `${i.l}px`, '--win-r': `${i.r}px` }) as Vars;
export const mainVars = (s: Shell): Vars => vars(mainInsets(s, mac()));

/** The page's root: what a dialog or a drawer over the whole window keeps clear. */
export function setWindowVars(s: Shell): void {
  const w = windowInsets(mac());
  const root = document.documentElement.style;
  root.setProperty('--win-l', `${w.l}px`);
  root.setProperty('--win-r', `${w.r}px`);
  root.setProperty('--win-t', s.rail === 'top' ? `${RAIL}px` : '0px');
}

/** Clears the variables for an edge of the main pane this column does not reach. */
export const notAt = (left: boolean, right: boolean): CSSProperties => ({ ...(left && { '--win-l': '0px' }), ...(right && { '--win-r': '0px' }) }) as CSSProperties;

/**
 * A side panel's frame, on whichever side of the thread the panels open. `edge`: it is the outermost one, so its header
 * may run under the window's own buttons.
 */
export function usePanel(edge = true): { border: string; handle: 'left' | 'right'; style: CSSProperties; room: () => number } {
  const shell = useShell();
  return useMemo(() => {
    const left = shell.panels === 'left';
    return {
      border: left ? 'border-y-0 border-l-0' : 'border-y-0 border-r-0',
      handle: left ? 'right' : 'left',
      style: notAt(!left || !edge, left || !edge),
      room: () => panelRoom(shell, window.innerWidth, savedSize('sidebar', 268)),
    };
  }, [shell, edge]);
}

/** The list while the sidebar is hidden: slid over the page or not. `keys`: opened from the keyboard, so the focus goes in. */
export const useSideList = create<{ open: boolean; keys: boolean; show(open: boolean, keys?: boolean): void }>((set) => ({
  open: false,
  keys: false,
  show: (open, keys = false) => set({ open, keys }),
}));
