import { darkestOnBlack } from '@shared/look';

/** The letter on a profile's badge: black or white, whichever reads better on the middle of its two colours, where it sits. */
export function badgeInk([a, b]: [string, string]): '#000' | '#fff' {
  const part = (hex: string, i: number): number => parseInt(hex.slice(i, i + 2), 16);
  const mid = `#${[1, 3, 5].map((i) => Math.round((part(a, i) + part(b, i)) / 2).toString(16).padStart(2, '0')).join('')}`;
  // Black and white contrast the same where the colour stands 4.33 to 1 off the near-black `darkestOnBlack` measures by.
  return darkestOnBlack([mid, mid, mid]) > 4.33 ? '#000' : '#fff';
}
