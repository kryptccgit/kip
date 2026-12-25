import type { HeadPart, Shell, SidePart } from '@shared/profile';

// Where the window's own parts sit for a shell (shared/profile.ts), as plain numbers and lists: no React, no store, so
// tests/shell.test.ts reads it as it is. lib/shell.ts hands it to the components.

/** The icon rail's width beside the list, and its height as a bar across the window. */
export const RAIL = 48;
/** What the system draws its own buttons over at the top of the page: Windows and Linux right, a Mac left. */
const BUTTONS = { wide: 150, mac: 80, high: 40 };

export interface Insets {
  /** Pixels to keep clear at the top left and top right. */
  l: number;
  r: number;
}
/** For what reaches the window's own corners: a full-window dialog, a bar along the top. */
export const windowInsets = (mac: boolean): Insets => (mac ? { l: BUTTONS.mac, r: 0 } : { l: 0, r: BUTTONS.wide });

/** The list is out of sight: hidden for good, or put away for now. */
export const listAway = (s: Shell): boolean => s.sidebar === 'hidden' || !!s.closed;

/** For the main pane: only the corners it reaches itself. */
export function mainInsets(s: Shell, mac: boolean): Insets {
  if (s.rail === 'top') return { l: 0, r: 0 };
  const w = windowInsets(mac);
  // With the list out of sight the icons alone stand at that side, narrower than the buttons.
  const icons = s.rail === 'side' ? RAIL : 0;
  const right = s.sidebar === 'right';
  const [left, end] = listAway(s) ? (right ? [0, icons] : [icons, 0]) : right ? [0, w.r] : [w.l, 0];
  return { l: Math.max(0, w.l - left), r: Math.max(0, w.r - end) };
}

/** A sidebar on the right stands under the buttons Windows and Linux draw. */
export const underButtons = (s: Shell, mac: boolean): boolean => !mac && s.sidebar === 'right' && s.rail !== 'top';

/** The empty strip over the list's first part. The name has room of its own above it. */
export function listTop(s: Shell, mac: boolean, first: SidePart): number {
  if (underButtons(s, mac)) return first === 'brand' ? BUTTONS.high : BUTTONS.high + 8;
  if (first === 'brand') return 0;
  return s.rail === 'top' ? 16 : 24;
}

/** Neighbouring parts drawn as one block: the readouts share a footer's spacing, the rest bring their own. */
export interface SideChunk {
  foot: boolean;
  ids: SidePart[];
}
const FOOT: SidePart[] = ['limits', 'status', 'version'];
/** The sidebar's visible parts over and under the list of projects, which takes the room that is left. */
export function sideChunks(side: Shell['side']): { above: SideChunk[]; below: SideChunk[]; first: SidePart } {
  const on = side.filter((p) => p.on).map((p) => p.id);
  const at = on.indexOf('projects');
  const chunks = (ids: SidePart[]): SideChunk[] => {
    const out: SideChunk[] = [];
    for (const id of ids) {
      const foot = FOOT.includes(id);
      const last = out[out.length - 1];
      if (foot && last?.foot) last.ids.push(id);
      else out.push({ foot, ids: [id] });
    }
    return out;
  };
  return { above: chunks(on.slice(0, at)), below: chunks(on.slice(at + 1)), first: on[0] };
}

/** A thread header's visible buttons in order, and the one the More menu takes the place of once they fold into it. */
export function headParts(head: Shell['head']): { on: HeadPart[]; foldAt: HeadPart | null } {
  const on = head.filter((p) => p.on).map((p) => p.id);
  const first = (of: HeadPart[]): HeadPart | undefined => on.find((id) => of.includes(id));
  return { on, foldAt: first(['side', 'live', 'preview', 'terminal']) ?? first(['connectors', 'open']) ?? null };
}

/** The most a side panel may take: the window less what the sidebar takes and the thread column's 340 px. */
export const panelRoom = (s: Shell, windowWidth: number, list: number): number => windowWidth - (listAway(s) ? 0 : list) - (s.rail === 'side' ? RAIL : 0) - 340;

export type RailPlace = 'left' | 'right' | 'top' | 'bottom';
export const railPlace = (s: Shell): RailPlace => (s.rail !== 'side' ? s.rail : s.sidebar === 'right' ? 'right' : 'left');
/** Where a menu opened from the rail hangs: beside it, towards the page. */
export function railMenuAt(place: RailPlace, r: { left: number; right: number; top: number; bottom: number }, width: number): { x: number; y: number } {
  if (place === 'left') return { x: r.right + 8, y: r.top - 4 };
  if (place === 'right') return { x: r.left - 8 - width, y: r.top - 4 };
  return { x: r.left, y: place === 'top' ? r.bottom + 2 : r.top - 2 };
}
