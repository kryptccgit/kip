import { create } from 'zustand';
import { cleanHomes, CLASSIC, COLS, DEFAULT_HOMES, MAX_HOMES, MAX_ROWS, MAX_WIDGETS, ROW, widgetDef, type Homes, type HomeScreen, type ProfileState, type Widget, type WidgetCard, type WidgetOpt, type WidgetType } from '@shared/profile';
import type { Backdrop } from '@shared/look';
import { useApp } from '../state/store';
import { boxOf, clampBox, firstFree, landsOn, moveBy, type Box, type Guide } from './grid';
import { classicWidgets } from './templates';

// The home screens as the window has them, a moment ahead of what is saved. `draft` holds changes not saved yet, and all
// of an edit session; without one, settings.homes is what there is. Everything that changes a home goes through
// `change`, so a widget's own save (a tick on a list) and the editor never write over each other.

/** Saved this long after the last change. A drop, Done, a press outside and leaving the window save at once. */
const WAIT = 350;
const STEPS = 100;

interface Step {
  before: Homes;
  after: Homes;
  /** Steps with the same key close together are one: typing in a field, a held arrow key. */
  key?: string;
  at: number;
}
interface HomeState {
  draft: Homes | null;
  /** The widgets picked while editing, on the home on screen. */
  sel: string[];
  past: Step[];
  future: Step[];
  /** The widget whose settings are open. */
  open: string | null;
  /** What is open beside the canvas: the catalogue, or this home's backdrop. */
  panel: 'add' | 'backdrop' | null;
}
export const useHome = create<HomeState>(() => ({ draft: null, sel: [], past: [], future: [], open: null, panel: null }));

/** What moves right now, apart from the rest: only the widgets named here draw again on a pointer move. */
interface LiveState {
  /** Pixels a widget is carried from its place, or a box in parts of cells while it is resized. */
  carry: { ids: string[]; dx: number; dy: number } | null;
  size: { id: string; box: Box } | null;
  /** Where it all lands, in cells. */
  land: Box[];
  guides: Guide[];
  /** The box drawn over the empty canvas, in cells. */
  marquee: Box | null;
}
const STILL: LiveState = { carry: null, size: null, land: [], guides: [], marquee: null };
export const useLive = create<LiveState>(() => STILL);
export const rest = (): void => useLive.setState(STILL, true);

/**
 * What puts back the thing that is carried now, or null. Set from the press on, by the canvas, the drawer and the tabs:
 * the keys (homeKeys.ts) do nothing else while it is.
 */
export const held: { cancel: (() => void) | null } = { cancel: null };

// ── What is saved ──

const jsonOf = (raw: unknown): string => JSON.stringify(cleanHomes(raw));
let seen: { raw: unknown; json: string; homes: Homes } = { raw: undefined, json: JSON.stringify(DEFAULT_HOMES), homes: DEFAULT_HOMES };
/** Cleaned, and the very same object while nothing in it changed: any save in the app hands the window new settings. */
export function homesOf(raw: unknown): Homes {
  if (raw === seen.raw) return seen.homes;
  const homes = cleanHomes(raw);
  const json = JSON.stringify(homes);
  seen = json === seen.json ? { ...seen, raw } : { raw, json, homes };
  return seen.homes;
}
const profileNow = (s: ProfileState): string => (s.profiles?.find((p) => p.id === s.profileId) ?? s.profiles?.[0])?.id ?? 'main';

let timer: ReturnType<typeof setTimeout> | null = null;
let dirty = false;
/** The profile the draft belongs to. */
let owner = 'main';
/** What settings.homes may be while the draft stands: what it was, then each of our own saves on their way back. */
let known: string[] = [];

export const homesNow = (): Homes => useHome.getState().draft ?? homesOf(useApp.getState().settings.homes);
export function useHomes(): Homes {
  const raw = useApp((s) => s.settings.homes);
  const draft = useHome((s) => s.draft);
  return draft ?? homesOf(raw);
}

function drop(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  dirty = false;
  known = [];
  rest();
  useHome.setState({ draft: null, sel: [], past: [], future: [], open: null, panel: null });
}
/** Nothing is waiting and nobody is editing: settings are the truth again. */
function settle(): void {
  const { draft } = useHome.getState();
  if (!draft || dirty || useApp.getState().editHome) return;
  const raw = useApp.getState().settings.homes;
  const json = jsonOf(raw);
  if (jsonOf(draft) !== json) return;
  // The draft's own objects stay, so no widget is drawn again for being saved.
  if (JSON.stringify(draft) === json) seen = { raw, json, homes: draft };
  known = [];
  useHome.setState({ draft: null });
}

/** Save what is waiting, now. */
export function flushHomes(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  const { draft } = useHome.getState();
  if (!dirty || !draft) return;
  dirty = false;
  // Another profile is in use: this home is not its home.
  if (profileNow(useApp.getState().settings) !== owner) return drop();
  const homes = cleanHomes(draft);
  known.push(JSON.stringify(homes));
  void useApp
    .getState()
    .saveSettings({ homes })
    .then(settle, () => {
      // Still here, and tried again with the next change or on leaving.
      dirty = true;
      useApp.getState().toast('warn', 'Could not save your home screen. It is kept here until the next try.');
    });
}

useApp.subscribe((s, was) => {
  if (s.editHome !== was.editHome && !s.editHome) {
    flushHomes();
    rest();
    useHome.setState({ sel: [], past: [], future: [], open: null, panel: null });
    settle();
  }
  if (s.settings === was.settings) return;
  if (profileNow(s.settings) !== profileNow(was.settings)) {
    // Swapped elsewhere. What waited was saved by the press that did it (below), or belongs to nobody on screen now.
    drop();
    if (s.editHome) s.setEditHome(false);
    return;
  }
  if (!useHome.getState().draft || s.settings.homes === was.settings.homes) return;
  const theirs = homesOf(s.settings.homes);
  const at = known.indexOf(JSON.stringify(theirs));
  if (at < 0) {
    // Only another home put on screen (the palette): what is being edited stays.
    const last = JSON.parse(known[known.length - 1]) as Homes;
    if (!dirty && JSON.stringify(last.list) === JSON.stringify(theirs.list)) {
      known = [JSON.stringify(theirs)];
      useHome.setState((h) => ({ draft: { ...h.draft!, at: theirs.at }, sel: [], open: null }));
      return settle();
    }
    // Written by something else (a reset, a file): that is what the person asked for last.
    return drop();
  }
  known = known.slice(at);
  settle();
});

if (typeof window !== 'undefined') {
  // Whatever the press or key does next (swap a profile, close the window), what waited is saved before it.
  window.addEventListener('pointerdown', flushHomes, true);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || ((e.ctrlKey || e.metaKey) && !['Control', 'Meta'].includes(e.key))) flushHomes();
  }, true);
  window.addEventListener('blur', flushHomes);
  window.addEventListener('pagehide', flushHomes);
}

// ── Changing ──

/** Every change of a home. In an edit session it can be undone. `now`: save at once. */
export function change(next: Homes, o: { key?: string; now?: boolean; quiet?: boolean } = {}): void {
  const before = homesNow();
  if (next === before) return;
  const st = useHome.getState();
  if (!st.draft) {
    owner = profileNow(useApp.getState().settings);
    known = [jsonOf(useApp.getState().settings.homes)];
  }
  dirty = true;
  if (useApp.getState().editHome && !o.quiet) {
    const last = st.past[st.past.length - 1];
    const now = Date.now();
    // On the same home too: widgets of two homes can have the same id.
    const joins = !!o.key && last?.key === o.key && last.after.at === next.at && now - last.at < 900 && !st.future.length;
    const past = joins ? [...st.past.slice(0, -1), { ...last, after: next, at: now }] : [...st.past, { before, after: next, key: o.key, at: now }].slice(-STEPS);
    useHome.setState({ draft: next, past, future: [] });
  } else useHome.setState({ draft: next });
  if (timer) clearTimeout(timer);
  if (o.now) flushHomes();
  else timer = setTimeout(flushHomes, WAIT);
}

/** Undo or redo a step, on the home it was made on. */
export function travel(back: boolean): void {
  const { past, future } = useHome.getState();
  const step = back ? past[past.length - 1] : future[0];
  if (!step) return;
  change(back ? step.before : step.after, { quiet: true });
  useHome.setState(back ? { past: past.slice(0, -1), future: [step, ...future] } : { past: [...past, step], future: future.slice(1) });
  const has = new Set(shown().widgets.map((w) => w.id));
  useHome.setState((s) => ({ sel: s.sel.filter((id) => has.has(id)), open: s.open && has.has(s.open) ? s.open : null }));
}

const simple = (): boolean => useApp.getState().settings.experience === 'simple';
const asCanvas = new Map<boolean, Widget[]>([true, false].map((v) => [v, classicWidgets(v)]));
/** A screen as the editor shows it: the classic one as the widgets its first change turns it into. */
export const canvasOf = (h: HomeScreen, simpleOn: boolean): HomeScreen => (h.kind === 'classic' ? { ...h, kind: 'canvas', widgets: asCanvas.get(simpleOn)! } : h);
const current = (homes = homesNow()): HomeScreen => homes.list.find((h) => h.id === homes.at) ?? homes.list[0];
/** The home on screen, as the editor shows it. */
export const shown = (): HomeScreen => canvasOf(current(), simple());

/** Changes to a home's name, kind or backdrop: they leave a classic screen classic. */
export function patchHome(id: string, patch: Partial<HomeScreen>, o?: { key?: string; now?: boolean }): void {
  const homes = homesNow();
  change({ ...homes, list: homes.list.map((h) => (h.id === id ? { ...h, ...patch } : h)) }, o);
}
export function setBackdrop(id: string, bg: Backdrop | undefined, key?: string): void {
  patchHome(id, { bg }, { key });
}
function setWidgets(widgets: Widget[], o?: { key?: string; now?: boolean }): void {
  patchHome(current().id, { kind: 'canvas', widgets }, o);
}
const patchWidgets = (ids: string[], fn: (w: Widget) => Widget, o?: { key?: string; now?: boolean }): void => setWidgets(shown().widgets.map((w) => (ids.includes(w.id) ? fn(w) : w)), o);

/** A widget's own options, from its body in daily use or its settings while editing. */
export function setOpts(homeId: string, id: string, patch: Partial<Record<string, WidgetOpt>>): void {
  const homes = homesNow();
  const h = homes.list.find((x) => x.id === homeId);
  if (!h) return;
  const from = canvasOf(h, simple());
  if (!from.widgets.some((w) => w.id === id)) return;
  const widgets = from.widgets.map((w) => (w.id === id ? { ...w, opts: { ...w.opts, ...patch } as Widget['opts'] } : w));
  patchHome(homeId, { kind: 'canvas', widgets }, { key: `opts:${id}:${Object.keys(patch).join()}` });
}
export const setTitle = (id: string, title: string): void => patchWidgets([id], ({ title: _t, ...w }) => (title ? { ...w, title: title.slice(0, 80) } : w), { key: `title:${id}` });
export function setCard(ids: string[], card: WidgetCard): void {
  if (shown().widgets.some((w) => ids.includes(w.id) && w.card !== card)) patchWidgets(ids, (w) => ({ ...w, card }), { now: true });
}
/** `drop`: put down with the mouse. What it was carried over stays under it. */
export function place(boxes: Map<string, Box>, o: { key?: string; now?: boolean; drop?: boolean } = { now: true }): void {
  const { widgets } = shown();
  const next = widgets.map((w) => (boxes.has(w.id) ? { ...w, ...boxOf(boxes.get(w.id)!) } : w));
  const front = o.drop && landsOn([...boxes.values()], widgets.filter((w) => !boxes.has(w.id)));
  setWidgets(front ? stacked(next, [...boxes.keys()], true) : next, o);
}

/** Front or back: the order is written again from 0, so it never climbs. */
function stacked(widgets: Widget[], ids: string[], front: boolean): Widget[] {
  const order = [...widgets].sort((a, b) => a.z - b.z);
  const mine = order.filter((w) => ids.includes(w.id));
  const rest = order.filter((w) => !ids.includes(w.id));
  const z = new Map((front ? [...rest, ...mine] : [...mine, ...rest]).map((w, i) => [w.id, i]));
  return widgets.map((w) => ({ ...w, z: z.get(w.id)! }));
}
export const restack = (ids: string[], front: boolean): void => setWidgets(stacked(shown().widgets, ids, front), { now: true });
export function removeWidgets(ids: string[]): void {
  if (!ids.length) return;
  setWidgets(shown().widgets.filter((w) => !ids.includes(w.id)), { now: true });
  useHome.setState({ sel: [], open: null });
}
const freshId = (taken: Set<string>, stem: string): string => {
  let n = 1;
  while (taken.has(`${stem}${n}`)) n++;
  taken.add(`${stem}${n}`);
  return `${stem}${n}`;
};
const topOf = (list: Widget[]): number => list.reduce((n, w) => Math.max(n, w.z + 1), 0);
function roomFor(n: number): boolean {
  if (shown().widgets.length + n <= MAX_WIDGETS) return true;
  useApp.getState().toast('warn', `That is ${MAX_WIDGETS} widgets, the most one home holds. Remove some first.`);
  return false;
}
/** At a place, or at the first free one between these rows. */
export function addWidget(type: WidgetType, at: { x: number; y: number } | { from: number; to: number; right?: number }): string | null {
  if (!roomFor(1)) return null;
  const { widgets } = shown();
  const def = widgetDef(type);
  const size = { w: def.w, h: def.h };
  const spot = 'x' in at ? at : firstFree(widgets, size, at.from, at.to, at.right);
  const id = freshId(new Set(widgets.map((w) => w.id)), 'w');
  setWidgets([...widgets, { id, type, ...clampBox({ ...spot, ...size }), z: topOf(widgets), card: def.card, opts: structuredClone(def.opts) }], { now: true });
  useHome.setState({ sel: [id], open: null });
  return id;
}
export function duplicate(ids: string[]): void {
  const { widgets } = shown();
  const from = widgets.filter((w) => ids.includes(w.id));
  if (!from.length || !roomFor(from.length)) return;
  // One cell down and right of itself, or up and left where there is no more canvas.
  const by = moveBy(from, 1, 1);
  const off = by.dx || by.dy ? by : moveBy(from, -1, -1);
  const taken = new Set(widgets.map((w) => w.id));
  const top = topOf(widgets);
  const more = from.map((w, i) => ({ ...structuredClone(w), id: freshId(taken, 'w'), x: w.x + off.dx, y: w.y + off.dy, z: top + i }));
  setWidgets([...widgets, ...more], { now: true });
  useHome.setState({ sel: more.map((w) => w.id), open: null });
}

// ── Homes ──

/** Another home on screen. Not a step to undo: nothing was changed. */
export function goHome(id: string): void {
  const homes = homesNow();
  if (homes.at === id || !homes.list.some((h) => h.id === id)) return;
  // Boxes save when they lose focus, and one taken away never does.
  (document.activeElement as HTMLElement | null)?.blur();
  rest();
  change({ ...homesNow(), at: id }, { quiet: true, now: true });
  useHome.setState({ sel: [], open: null });
}
export function stepHome(by: number): void {
  const { list, at } = homesNow();
  goHome(list[(list.findIndex((h) => h.id === at) + by + list.length) % list.length].id);
}
const freeName = (list: HomeScreen[], name: string): string => {
  let n = name;
  for (let i = 2; list.some((h) => h.name.toLowerCase() === n.toLowerCase()); i++) n = `${name.slice(0, 36)} ${i}`;
  return n;
};
export function addHome(from: Pick<HomeScreen, 'name' | 'kind' | 'widgets' | 'bg'>, after?: string): void {
  const homes = homesNow();
  if (homes.list.length >= MAX_HOMES) return useApp.getState().toast('warn', `That is ${MAX_HOMES} homes, the most a profile holds. Delete one first.`);
  const home: HomeScreen = { ...structuredClone(from), id: freshId(new Set(homes.list.map((h) => h.id)), 'home'), name: freeName(homes.list, from.name) };
  const i = after ? homes.list.findIndex((h) => h.id === after) + 1 : homes.list.length;
  change({ list: [...homes.list.slice(0, i), home, ...homes.list.slice(i)], at: home.id }, { now: true });
  useHome.setState({ sel: [], open: null });
}
export const copyHome = (h: HomeScreen): void => addHome({ ...h, name: `${h.name.slice(0, 32)} copy` }, h.id);
export function moveHome(id: string, to: number): void {
  const homes = homesNow();
  const h = homes.list.find((x) => x.id === id);
  const from = homes.list.findIndex((x) => x.id === id);
  if (!h || to === from || to < 0 || to >= homes.list.length) return;
  const list = homes.list.filter((x) => x.id !== id);
  list.splice(to, 0, h);
  change({ ...homes, list }, { now: true });
}
export function removeHome(id: string): void {
  const homes = homesNow();
  const i = homes.list.findIndex((h) => h.id === id);
  if (homes.list.length < 2 || i < 0) return;
  const gone = homes.list[i];
  const list = homes.list.filter((h) => h.id !== id);
  const pid = profileNow(useApp.getState().settings);
  change({ list, at: homes.at === id ? list[Math.max(0, i - 1)].id : homes.at }, { now: true });
  useHome.setState({ sel: [], open: null });
  useApp.getState().toast('ok', `${gone.name} is deleted.`, {
    label: 'Undo',
    run: () => {
      if (profileNow(useApp.getState().settings) !== pid) return useApp.getState().toast('warn', 'That home was in another profile. Go back to it and undo there.');
      const now = homesNow();
      if (now.list.some((h) => h.id === id)) return;
      if (now.list.length >= MAX_HOMES) return useApp.getState().toast('warn', `That is ${MAX_HOMES} homes, the most a profile holds. Delete one first.`);
      change({ list: [...now.list.slice(0, i), gone, ...now.list.slice(i)], at: id }, { now: true });
    },
  });
}
/** The app's own home card again. */
export function backToClassic(id: string): void {
  patchHome(id, { kind: CLASSIC.kind, widgets: [] }, { now: true });
  useHome.setState({ sel: [], open: null });
}

// ── Where the canvas is ──

/** The canvas being edited and the page it scrolls in, for what is drawn outside them (the drawer, the settings). */
export const stage: { page: HTMLElement | null; canvas: HTMLElement | null } = { page: null, canvas: null };
export const colWidth = (): number => (stage.canvas?.clientWidth ?? COLS * 40) / COLS;
/** The rows on screen, for a new widget's place, and the columns left of a panel that starts at `edge` px. */
export function inView(edge = Infinity): { from: number; to: number; right?: number } {
  if (!stage.page || !stage.canvas) return { from: 0, to: MAX_ROWS };
  const page = stage.page.getBoundingClientRect();
  const { top, left } = stage.canvas.getBoundingClientRect();
  // Under the edit bar, which lies over the page's top.
  return { from: Math.max(0, Math.ceil((page.top + BAR - top) / ROW)), to: Math.floor((page.bottom - top) / ROW), right: Math.min(COLS, Math.max(0, Math.floor((edge - left) / colWidth()))) };
}
/** The edit bar's height with the space around it: as much as the canvas leaves free at its top. */
export const BAR = 56;
/** Bring a widget on screen after it was added or moved with the keyboard. */
export const reveal = (id: string): void => void requestAnimationFrame(() => stage.canvas?.querySelector(`[data-wid="${id}"]`)?.scrollIntoView({ block: 'nearest' }));
/** How fast the page scrolls with something carried this near its top or bottom, in px a frame. */
export function edgeSpeed(y: number): number {
  if (!stage.page) return 0;
  const r = stage.page.getBoundingClientRect();
  const up = r.top + BAR + 24 - y;
  const down = y - (r.bottom - 48);
  return up > 0 ? -Math.min(16, up / 4) : down > 0 ? Math.min(16, down / 4) : 0;
}
