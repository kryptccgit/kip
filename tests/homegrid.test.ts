import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanHomes, COLS, MAX_ROWS, MAX_WIDGETS, widgetDef } from '../shared/profile';
import { bounds, clampBox, firstFree, frameFit, guidesOf, HANDLES, hits, landsOn, moveBy, pullHandle, readingOrder, rowsOf, snapMove, snapResize, stack, type Box } from '../src/home/grid';
import { classicWidgets, HOME_TEMPLATES } from '../src/home/templates';

const box = (x: number, y: number, w: number, h: number): Box => ({ x, y, w, h });
const min = { w: 4, h: 3 };

test('a box is brought back onto the canvas', () => {
  assert.deepEqual(clampBox(box(30, -4, 6, 4)), box(18, 0, 6, 4));
  assert.deepEqual(clampBox(box(5, 9999, 99, 4)), box(0, MAX_ROWS - 4, COLS, 4));
});
test('a move lands on whole cells and stays inside', () => {
  const m = snapMove(box(10, 10, 5, 3), 1.4, -2.6, []);
  assert.deepEqual([m.dx, m.dy], [1, -3]);
  const far = snapMove(box(10, 10, 5, 3), 500, -500, []);
  assert.deepEqual([far.dx, far.dy], [COLS - 15, -10]);
});
test('an edge near another goes to it, and not with guides off', () => {
  const other = box(0, 0, 7, 4);
  // 7.6 would round to 8; the other's right edge is at 7.
  assert.equal(snapMove(box(12, 0, 5, 4), -4.4, 0, [other]).dx, -5);
  const off = snapMove(box(12, 0, 5, 4), -4.4, 0, [other], false);
  assert.equal(off.dx, -4);
  assert.deepEqual(off.guides, []);
});
test('the middle of the canvas draws a box and shows its line', () => {
  const m = snapMove(box(0, 0, 6, 4), 8.4, 0, []);
  assert.equal(m.dx, 9);
  assert.deepEqual(m.guides, [{ axis: 'x', at: 12, from: 0, to: 4 }]);
  assert.ok(Number.isInteger(snapMove(box(0, 0, 5, 4), 9.5, 0, []).dx), 'an odd width has no whole cell in the middle');
});
test('guides: edges, centres, and one line for several boxes', () => {
  const g = guidesOf(box(2, 10, 4, 4), [box(2, 0, 9, 3), box(2, 20, 5, 2), box(0, 10, 1, 4)]);
  assert.deepEqual(g.filter((l) => l.axis === 'x'), [{ axis: 'x', at: 2, from: 0, to: 22 }]);
  assert.deepEqual(g.filter((l) => l.axis === 'y').map((l) => l.at).sort((a, b) => a - b), [10, 12, 14]);
});
test('a group stops at the edge as one', () => {
  const list = [box(1, 1, 4, 4), box(10, 6, 6, 4)];
  assert.deepEqual(bounds(list), box(1, 1, 15, 9));
  assert.deepEqual(moveBy(list, -5, -5), { dx: -1, dy: -1 });
  assert.deepEqual(moveBy(list, 50, 2), { dx: 8, dy: 2 });
  assert.deepEqual(moveBy(list, 0, 999), { dx: 0, dy: MAX_ROWS - 10 });
});
test('each handle moves its own edges and leaves the others', () => {
  const b = box(8, 8, 8, 8);
  const want: Record<string, Box> = {
    n: box(8, 10, 8, 6), ne: box(8, 10, 10, 6), e: box(8, 8, 10, 8), se: box(8, 8, 10, 10),
    s: box(8, 8, 8, 10), sw: box(10, 8, 6, 10), w: box(10, 8, 6, 8), nw: box(10, 10, 6, 6),
  };
  for (const h of HANDLES) assert.deepEqual(snapResize(b, h, 2.2, 1.9, min, []).box, want[h], h);
});
test('no handle goes under the least size or off the canvas', () => {
  const b = box(8, 8, 8, 8);
  for (const h of HANDLES)
    for (const d of [-500, 500]) {
      for (const r of [snapResize(b, h, d, d, min, [box(3, 3, 3, 3)]).box, pullHandle(b, h, d, d, min)]) {
        assert.ok(r.w >= min.w && r.h >= min.h, `${h} ${d}`);
        assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= COLS && r.y + r.h <= MAX_ROWS && r.h <= 60, `${h} ${d}`);
        if (h.includes('w')) assert.equal(r.x + r.w, 16);
        if (h.includes('n')) assert.equal(r.y + r.h, 16);
      }
    }
});
test('resizing goes to another’s edge', () => {
  const r = snapResize(box(0, 0, 6, 4), 'e', 2.4, 0, min, [box(9, 6, 5, 4)]);
  assert.equal(r.box.w, 9);
  assert.ok(r.guides.some((g) => g.axis === 'x' && g.at === 9));
  assert.equal(snapResize(box(0, 0, 6, 4), 'e', 2.4, 0, min, [box(9, 6, 5, 4)], false).box.w, 8);
});
test('the first free place: in view, then under it, then above', () => {
  const size = { w: 12, h: 4 };
  assert.deepEqual(firstFree([], size, 5, 20), { x: 0, y: 5 });
  assert.deepEqual(firstFree([box(0, 0, 10, 4)], size), { x: 10, y: 0 });
  assert.deepEqual(firstFree([box(0, 0, 24, 30)], size, 0, 20), { x: 0, y: 30 });
  const wall = [box(0, 20, 24, 60), box(0, 80, 24, 60), box(0, 140, 24, 20)];
  assert.equal(firstFree(wall, size, 30, 50).y, 0);
  assert.deepEqual(firstFree([box(0, 0, 24, 60), ...wall], size, 30, 50), { x: 0, y: 30 }, 'full: at the top of the view');
});
test('one column keeps the heights and the reading order', () => {
  const list = [{ id: 'c', ...box(0, 9, 5, 2) }, { id: 'b', ...box(12, 0, 5, 4) }, { id: 'a', ...box(0, 0, 5, 3) }];
  assert.deepEqual(readingOrder(list).map((w) => w.id), ['a', 'b', 'c']);
  const s = stack(list);
  assert.deepEqual([...s.values()].map((b) => [b.y, b.h, b.w]), [[0, 3, COLS], [3, 4, COLS], [7, 2, COLS]]);
  assert.equal(rowsOf([...s.values()]), 9);
});
test('one column starts with the message box and the heading over it', () => {
  const order = (...list: Array<[string, Box]>): string => [...stack(list.map(([type, b]) => ({ id: type, type, ...b }))).keys()].join();
  assert.equal(order(['title', box(0, 0, 15, 3)], ['ask', box(0, 3, 15, 7)], ['projects', box(0, 10, 15, 7)], ['note', box(16, 0, 8, 8)]), 'title,ask,note,projects');
  assert.equal(order(['status', box(0, 0, 6, 5)], ['usage', box(16, 0, 8, 5)], ['ask', box(0, 5, 12, 7)]), 'ask,status,usage');
  assert.equal(order(['title', box(1, 1, 14, 3)], ['clock', box(16, 1, 7, 4)], ['ask', box(1, 5, 14, 7)]), 'title,ask,clock');
  assert.equal(order(['clock', box(5, 1, 14, 4)], ['ask', box(5, 6, 14, 7)]), 'clock,ask');
});
test('a free place in sight goes before one behind a panel', () => {
  const size = { w: 7, h: 9 };
  const had = [box(0, 0, 12, 7)];
  assert.deepEqual(firstFree(had, size, 0, 30), { x: 12, y: 0 });
  assert.deepEqual(firstFree(had, size, 0, 30, 17), { x: 0, y: 7 });
  assert.deepEqual(firstFree(had, size, 0, 30, 4), { x: 12, y: 0 }, 'too wide for what is in sight');
});
test('dropped on another it goes on top, unless it is the background of one', () => {
  assert.equal(landsOn([box(0, 0, 6, 4)], [box(3, 2, 6, 4)]), true);
  assert.equal(landsOn([box(0, 0, 6, 4)], [box(6, 0, 6, 4)]), false);
  assert.equal(landsOn([box(0, 0, 20, 20)], [box(3, 2, 6, 4), box(18, 2, 6, 4)]), false);
});
test('a low frame gives its card and its heading up before its body', () => {
  assert.deepEqual(frameFit(7, 4, true, false), { pad: 8, title: false }, 'as every card of three rows or more is');
  assert.deepEqual(frameFit(7, 4, true, true), { pad: 8, title: true });
  assert.deepEqual(frameFit(3, 2, true, false), { pad: 8, title: false });
  assert.deepEqual(frameFit(1, 1, true, true), { pad: 0, title: false });
  assert.deepEqual(frameFit(2, 2, true, true), { pad: 0, title: false });
  assert.deepEqual(frameFit(3, 2, true, true), { pad: 4, title: true });
  assert.deepEqual(frameFit(4, 4, true, true), { pad: 8, title: false }, 'at its least height');
  assert.deepEqual(frameFit(3, 2, false, true), { pad: 0, title: true });
});
test('every template is a home the app accepts as it stands', () => {
  assert.ok(HOME_TEMPLATES.length >= 7);
  assert.equal(new Set(HOME_TEMPLATES.map((t) => t.id)).size, HOME_TEMPLATES.length);
  const all = [...HOME_TEMPLATES.map((t) => ({ name: t.name, widgets: t.widgets })), { name: 'classic', widgets: classicWidgets(false) }, { name: 'simple', widgets: classicWidgets(true) }];
  for (const t of all) {
    const [home] = cleanHomes({ list: [{ id: 'a', name: t.name, kind: 'canvas', widgets: t.widgets }], at: 'a' }).list;
    assert.deepEqual(home.widgets, t.widgets, t.name);
    assert.ok(t.widgets.length <= MAX_WIDGETS);
    for (const w of t.widgets) {
      assert.ok(w.w >= widgetDef(w.type).minW && w.h >= widgetDef(w.type).minH, `${t.name}: ${w.type}`);
      for (const o of t.widgets) assert.ok(o === w || !hits(o, w), `${t.name}: ${w.type} on ${o.type}`);
    }
  }
});

// ── The edit session (src/home/useEdit.ts), on a stand-in for main that saves as the real one does ──

test('an edit session: classic until changed, undo and redo, one save per profile', async () => {
  const { keepLive, profileOp, profilesOf } = await import('../shared/profile');
  const saves: unknown[] = [];
  let main: Record<string, unknown> = {};
  const g = globalThis as Record<string, unknown>;
  const cls = { toggle: () => false, contains: () => false };
  g.document = { documentElement: { classList: cls, style: { setProperty: () => undefined, removeProperty: () => undefined } }, activeElement: null, addEventListener: () => undefined };
  g.window = Object.assign(new EventTarget(), {
    krypt: {
      platform: 'win32',
      myProfiles: {
        do: async (op: Parameters<typeof profileOp>[1]) => {
          main = { ...main, ...(profileOp(main, op) as object) };
          return { settings: structuredClone(main) };
        },
      },
      saveSettings: async (p: Record<string, unknown>) => {
        saves.push(p.homes);
        main = { ...main, ...keepLive(main, structuredClone(p)) };
        return structuredClone(main);
      },
    },
  });
  g.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  g.requestAnimationFrame = (f: () => void) => setTimeout(f, 0);
  const { useApp } = await import('../src/state/store');
  const E = await import('../src/home/useEdit');
  const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 5));
  const home = (): { kind: string; widgets: Array<{ id: string; x: number; title?: string }> } => (main.homes as { list: never[] }).list[0];
  const put = (id: string, x: number, key?: string): void => {
    const w = E.shown().widgets.find((v) => v.id === id)!;
    E.place(new Map([[id, { x, y: w.y, w: w.w, h: w.h }]]), key ? { key } : { now: true });
  };

  // In and out with nothing done: classic, nothing saved.
  useApp.setState({ editHome: true });
  assert.equal(E.shown().widgets.length, 5);
  useApp.setState({ editHome: false });
  await tick();
  assert.equal(saves.length, 0);

  useApp.setState({ editHome: true });
  put('w1', 2);
  await tick();
  assert.equal(home().kind, 'canvas');
  assert.equal(home().widgets[0].x, 2);
  // A held arrow key is one step.
  for (let x = 3; x < 8; x++) put('w1', x, 'nudge');
  assert.equal(E.useHome.getState().past.length, 2);
  E.travel(true);
  assert.equal(E.shown().widgets[0].x, 2);
  E.travel(true);
  assert.equal(E.homesNow().list[0].kind, 'classic');
  E.travel(false);
  E.travel(false);
  assert.equal(E.shown().widgets[0].x, 7);
  E.setTitle('w3', 'My box ');
  assert.equal(E.shown().widgets.find((w) => w.id === 'w3')!.title, 'My box ', 'a space at the end can be typed on from');
  useApp.setState({ editHome: false });
  await tick();
  assert.equal(E.useHome.getState().draft, null, 'saved and done: settings are the truth again');
  assert.equal(home().widgets.find((w) => w.id === 'w3')!.title, 'My box');
  const kept = E.homesNow();
  useApp.setState({ settings: structuredClone(useApp.getState().settings) });
  assert.equal(E.homesNow(), kept, 'another save draws no widget again');

  // A change waits, and another profile is put in use before it is saved.
  useApp.setState({ editHome: true });
  put('w1', 9, 'nudge');
  const before = saves.length;
  main = { ...main, ...(profileOp(main, { op: 'add', name: 'Night' }) as object) };
  useApp.setState({ settings: structuredClone(main) as never });
  assert.equal(useApp.getState().editHome, false);
  assert.equal(E.homesNow().list[0].kind, 'classic');
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(saves.length, before, 'the old profile’s home is not written into the new one');

  // Homes: added, put on screen, deleted and brought back.
  E.addHome({ name: 'Focus', kind: 'canvas', widgets: structuredClone(HOME_TEMPLATES[1].widgets) });
  await tick();
  const two = E.homesNow();
  assert.deepEqual(two.list.map((h) => h.name), ['Home', 'Focus']);
  E.stepHome(1);
  assert.equal(E.homesNow().at, 'home');
  E.removeHome(two.at);
  assert.equal(E.homesNow().list.length, 1);
  useApp.getState().toasts.at(-1)!.action!.run();
  assert.equal(E.homesNow().list[1].widgets.length, 2);
  await tick();
  assert.equal(E.useHome.getState().draft, null);

  // Dropped on another, a widget stays on top of it; one key on two homes is two steps.
  useApp.setState({ editHome: true });
  const [under, over] = E.shown().widgets;
  E.place(new Map([[under.id, { x: over.x + 1, y: over.y + 1, w: under.w, h: under.h }]]), { now: true, drop: true });
  const [u, o] = E.shown().widgets;
  assert.ok(u.z > o.z);
  put('w1', 1, 'nudge');
  const first = E.homesNow().at;
  E.stepHome(1);
  assert.notEqual(E.homesNow().at, first);
  put('w1', 3, 'nudge');
  E.travel(true);
  assert.notEqual(E.homesNow().at, first);
  assert.equal(E.homesNow().list.find((h) => h.id === first)!.widgets[0].x, 1, 'the other home is left alone');
  useApp.setState({ editHome: false });
  await tick();

  // Words that leave their field only as another profile is put in use go into the one they were typed in.
  const id = E.addWidget('note', { x: 0, y: 40 })!;
  await tick();
  const from = E.homesNow().at;
  const was = useApp.getState().settings.profileId!;
  (g.document as { activeElement: unknown }).activeElement = {
    blur: () => {
      E.setOpts(from, id, { text: 'typed just now' });
      E.flushHomes();
    },
  };
  await useApp.getState().doProfile({ op: 'use', id: profilesOf(main as never).list.find((p) => p.id !== was)!.id });
  await tick();
  const notes = (p: string): unknown[] => profilesOf(main as never).list.find((x) => x.id === p)!.homes.list.flatMap((h) => h.widgets.filter((v) => v.type === 'note').map((v) => v.opts.text));
  assert.notEqual(useApp.getState().settings.profileId, was);
  assert.deepEqual(notes(was), ['typed just now']);
  assert.deepEqual(notes(useApp.getState().settings.profileId!), []);
  useApp.setState({ toasts: [] });
});
