// Where floating Kip sits (electron/float.ts). All figures are screen points.

export const FLOAT_SIZE = { small: 52, medium: 68, large: 92 } as const;
export type FloatSize = keyof typeof FLOAT_SIZE;
export const floatSize = (v: unknown): FloatSize => (v === 'small' || v === 'large' ? v : 'medium');

export interface Pt { x: number; y: number }
export interface Area { x: number; y: number; width: number; height: number }

const GAP = 6;
/** Room around everything in the window, so the head's shadow is not cut off at its edge. */
export const FLOAT_PAD = 16;

/** The nearest spot where the whole head is on the screen. */
export function clampHead(p: Pt, a: Area, size: number): Pt {
  const m = size / 2 + GAP;
  const mid = (v: number, from: number, len: number): number => Math.max(from + m, Math.min(from + len - m, v));
  return { x: mid(p.x, a.x, a.width), y: mid(p.y, a.y, a.height) };
}

/** Which corner of its window the head sits in, and how tall the chat may be, so that it opens toward the screen's middle. */
export function anchorOf(p: Pt, a: Area, size: number, winH: number): { right: boolean; bottom: boolean; room: number } {
  const right = p.x > a.x + a.width / 2;
  const bottom = p.y > a.y + a.height / 2;
  const free = bottom ? p.y - size / 2 - a.y : a.y + a.height - (p.y + size / 2);
  return { right, bottom, room: Math.round(Math.max(160, Math.min(winH - FLOAT_PAD * 2 - size - 10, free - 16))) };
}
