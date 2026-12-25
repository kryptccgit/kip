import { tokenPresetOf, type TokenPresetId } from './tokenPresets';
import type { Settings, ThreadMeta } from './types';

// Whether agents carry the desktop tools (electron/desktop.ts). No imports from electron or the window: both sides and the
// tests read it here, so the button, the tool list and the plugin page never disagree.

export type DeskReach = 'off' | 'look' | 'act';
type Has = Pick<Settings, 'desktopTools' | 'desktopSaver'>;

/** What the person chose; never chosen, it is on where it was tried on a real computer: Windows. */
export const deskChosen = (s: Has, os: string): DeskReach => s.desktopTools ?? (os === 'win32' ? 'act' : 'off');
/** Saver leaves the tools out until the person turns them on while they are on Saver. `pin`: a thread's own preset. */
export const deskSaved = (s: Settings, os: string, pin?: TokenPresetId | null): boolean => deskChosen(s, os) !== 'off' && !s.desktopSaver && (pin ?? tokenPresetOf(s)) === 'saver';
export const deskReach = (s: Settings, os: string, pin?: TokenPresetId | null): DeskReach => (deskSaved(s, os, pin) ? 'off' : deskChosen(s, os));

/** What a press on an "on" or "off" saves. `pin`: pressed in a thread with a preset of its own. */
export function deskPatch(s: Settings, to: DeskReach, pin?: TokenPresetId | null): Partial<Settings> {
  return { desktopTools: to, ...(to !== 'off' && (pin ?? tokenPresetOf(s)) === 'saver' ? { desktopSaver: true } : {}) };
}

/** The Token use preset a thread has for itself. */
export const pinned = (t: ThreadMeta | undefined): TokenPresetId | undefined => t?.preset ?? t?.tuned ?? undefined;
