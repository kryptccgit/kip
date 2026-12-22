// Which icons sit on the left bar and which wait behind its three dots. Home, the dots and Settings are fixed, and
// so are Krypt's own links (krypt.cc, Discord, X) at the bottom: they are never in this list, so nothing unpins them.

/** Every icon that can be pinned, in the order the menu lists them. */
export const RAIL_IDS = ['search', 'brain', 'automations', 'workflows', 'activity', 'board', 'plugins', 'agents', 'repings', 'plates', 'models', 'connectors', 'overlays', 'computers'] as const;
export type RailId = (typeof RAIL_IDS)[number];

/** On the bar until the person changes it. */
export const RAIL_DEFAULT: RailId[] = ['search', 'brain', 'automations', 'board', 'activity', 'plugins', 'agents'];

/** Simple's bar until the person changes it: Home, the Brain and Settings. Its other pages wait behind the dots. */
export const RAIL_SIMPLE: RailId[] = ['brain'];

/** What Simple leaves out everywhere; a pin on one is kept for when the person goes back to Advanced. */
const ADVANCED: RailId[] = ['workflows', 'agents', 'repings', 'plates', 'models', 'connectors', 'overlays'];

/** Icons that came after people had pinned theirs: on the bar until they are unpinned, first in line. */
const LATER: RailId[] = ['brain'];

const pinsOf = (saved: string[] | undefined, seen: string[] = [], simple = false): RailId[] =>
  saved ? [...new Set([...LATER.filter((id) => !seen.includes(id) && !saved.includes(id)), ...saved])].filter((id): id is RailId => (RAIL_IDS as readonly string[]).includes(id)) : simple ? RAIL_SIMPLE : RAIL_DEFAULT;

/** Computers is there only while linked computers are on, and then on the bar until it is unpinned. */
const withFar = (pins: RailId[], seen: string[] | undefined, linked: boolean): RailId[] => (linked ? (pins.includes('computers') || seen?.includes('computers') ? pins : [...pins, 'computers']) : pins.filter((id) => id !== 'computers'));

/** The bar's icons in pin order, and the rest in the menu's order. */
export function railSplit(saved: string[] | undefined, simple: boolean, seen?: string[], linked = false): { pinned: RailId[]; rest: RailId[] } {
  const ok = (id: RailId): boolean => (!simple || !ADVANCED.includes(id)) && (linked || id !== 'computers');
  const pins = withFar(pinsOf(saved, seen, simple), seen, linked);
  return { pinned: pins.filter(ok), rest: RAIL_IDS.filter((id) => ok(id) && !pins.includes(id)) };
}

/** Pin or unpin one: a new pin goes last. */
export function railToggle(saved: string[] | undefined, id: RailId, seen?: string[], simple = false, linked = false): RailId[] {
  // Turned off, its pin is kept for when it is on again.
  const pins = linked ? withFar(pinsOf(saved, seen, simple), seen, true) : pinsOf(saved, seen, simple);
  return pins.includes(id) ? pins.filter((x) => x !== id) : [...pins, id];
}
