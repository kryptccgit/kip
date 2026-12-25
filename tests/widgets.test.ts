import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanWidget } from '../shared/profile';
import { advance, firstDay, FRESH, greeting, Kept, leftOf, makeLink, mmss, monthGrid, moved, niceMax, pageFit, pauseTurn, pickThreads, readLink, readTodos, skipTurn, startTurn, whenNext, writeTodos } from '../src/home/widgets/pure';

test('the greeting follows the clock', () => {
  assert.deepEqual([4, 5, 11, 12, 17, 18, 22, 23, 0].map(greeting), ['Still up?', 'Good morning', 'Good morning', 'Good afternoon', 'Good afternoon', 'Good evening', 'Good evening', 'Still up?', 'Still up?']);
});
test('a month is six whole weeks from the locale’s first day', () => {
  for (const first of [0, 1, 6])
    for (let m = 0; m < 12; m++) {
      const g = monthGrid(2026, m, first);
      assert.ok(g.length === 6 && g.every((w) => w.length === 7));
      assert.equal(new Date(g[0][0].y, g[0][0].m, g[0][0].d).getDay(), first);
      const own = g.flat().filter((d) => d.own);
      assert.deepEqual(own.map((d) => d.d), Array.from({ length: new Date(2026, m + 1, 0).getDate() }, (_, i) => i + 1));
      assert.ok(g[0].some((d) => d.own), 'the first week has a day of the month');
    }
  assert.equal(monthGrid(2027, 0, 1)[0][0].y, 2026);
});
test('first day of the week by locale', () => {
  assert.equal(firstDay('en-US'), 0);
  assert.equal(firstDay('de-DE'), 1);
  assert.equal(firstDay('not a locale'), 1);
});
test('to-do lines go out as they came in', () => {
  const items = ['0|buy a | b', '1|done', '0|'];
  assert.deepEqual(readTodos(items), [{ done: false, text: 'buy a | b' }, { done: true, text: 'done' }, { done: false, text: '' }]);
  assert.deepEqual(writeTodos(readTodos(items)), items);
  assert.deepEqual(readTodos(['no mark']), [{ done: false, text: 'no mark' }]);
  assert.deepEqual(cleanWidget({ type: 'todo', opts: { items } })!.opts.items, items);
});
test('moving one in a list', () => {
  const l = ['a', 'b', 'c'];
  assert.deepEqual(moved(l, 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moved(l, 2, 0), ['c', 'a', 'b']);
  assert.equal(moved(l, 0, -1), l);
  assert.equal(moved(l, 2, 3), l);
});
test('links: the web only, and only what the app will open', () => {
  assert.deepEqual(makeLink('Docs | mine', 'example.com/a'), { item: 'Docs mine|https://example.com/a' });
  assert.deepEqual(makeLink('', 'https://www.example.com'), { item: 'example.com|https://www.example.com/' });
  assert.deepEqual(makeLink('Dev', 'localhost:3000'), { item: 'Dev|http://localhost:3000/' });
  for (const bad of ['', 'javascript:alert(1)', 'file:///c:/x', 'data:text/html,x', 'mailto:a@example.com', 'https://bank.example@evil.example', 'http://example.com', 'two words', 'krypt-att://x/y']) assert.ok('error' in makeLink('x', bad), bad);
  assert.deepEqual(readLink('A|https://example.com/x|y'), { name: 'A', url: 'https://example.com/x|y' });
  assert.deepEqual(readLink('https://example.com/'), { name: 'example.com', url: 'https://example.com/' });
  assert.equal(readLink('A|javascript:alert(1)'), null);
});
test('an address too long to keep whole is refused, not cut', () => {
  assert.deepEqual(makeLink('Wiki', `https://ja.wikipedia.org/wiki/${'\u3042'.repeat(400)}`), { error: 'That address is too long.' });
  const { item } = makeLink('Wiki', `https://example.com/${'a'.repeat(1900)}`) as { item: string };
  assert.deepEqual(cleanWidget({ type: 'links', opts: { items: [item] } })!.opts.items, [item]);
});
test('page buttons: all in sight where they can be, with no hole', () => {
  assert.deepEqual(pageFit(4, 334, 70), { cols: 4, row: 52, names: true });
  assert.deepEqual(pageFit(4, 277, 70), { cols: 4, row: 52, names: true }, 'narrower rather than cut');
  assert.deepEqual(pageFit(4, 219, 70), { cols: 4, row: 32, names: false });
  assert.deepEqual(pageFit(4, 285, 118), { cols: 2, row: 52, names: true }, 'two by two, not three and one');
  assert.equal(pageFit(30, 219, 70).names, true, 'these scroll');
  assert.equal(pageFit(6, 334, 94).names, false, 'two rows with names need 110');
  assert.equal(pageFit(5, 590, 46).names, false, 'one row with names needs 52');
  assert.equal(pageFit(0, 0, 0).cols, 1);
});
test('threads by what was asked for', () => {
  const t = (id: string, updatedAt: number, x: object = {}) => ({ id, projectId: 'p', updatedAt, ...x });
  const all = [t('a', 1), t('b', 5, { pinned: true }), t('c', 9, { side: 'a' }), t('d', 8, { settledAt: 1 }), t('e', 7, { unread: true, projectId: 'q' }), t('f', 6, { snoozeUntil: 200 }), t('g', 4, { scan: {} }), t('h', 3, { snoozeUntil: 50 })];
  const get = (which: Parameters<typeof pickThreads>[1], count = 9): string => pickThreads(all, which, { running: { a: true, b: false }, project: 'q', count, now: 100 }).map((x) => x.id).join('');
  assert.equal(get('recent'), 'ebha');
  assert.equal(get('recent', 2), 'eb');
  assert.equal(get('pinned'), 'b');
  assert.equal(get('unread'), 'e');
  assert.equal(get('working'), 'a');
  assert.equal(get('project'), 'e');
});
test('when something runs next', () => {
  const now = new Date(2026, 5, 10, 12, 0).getTime();
  assert.equal(whenNext(now - 1, now, 'en-GB'), 'due');
  assert.equal(whenNext(new Date(2026, 5, 10, 14, 5).getTime(), now, 'en-GB'), '14:05');
  assert.equal(whenNext(new Date(2026, 5, 11, 9, 0).getTime(), now, 'en-GB'), 'Thu 09:00');
  assert.match(whenNext(new Date(2026, 5, 25, 9, 0).getTime(), now, 'en-GB'), /25/);
});
test('an axis ends on a round number', () => {
  assert.deepEqual([0, 0.03, 1, 3, 4.1, 7, 1200].map(niceMax).map((n) => Number(n.toPrecision(3))), [1, 0.04, 1, 4, 5, 10, 2000]);
});
test('the timer: pause keeps the rest, work goes over into the break, the break ends it', () => {
  const l = { work: 25, rest: 5 };
  const min = 60_000;
  let t = startTurn(FRESH, l, 0);
  assert.equal(leftOf(t, l, 10 * min), 15 * min);
  t = pauseTurn(t, l, 10 * min);
  assert.equal(leftOf(t, l, 99 * min), 15 * min);
  t = startTurn(t, l, 100 * min);
  assert.equal(advance(t, l, 114 * min).ended, null);
  const a = advance(t, l, 115 * min);
  assert.equal(a.ended, 'work');
  assert.deepEqual(a.turn, { phase: 'rest', left: null, ends: 120 * min });
  assert.deepEqual(advance(t, l, 500 * min), { turn: FRESH, ended: 'rest' });
  assert.deepEqual(advance(t, { work: 25, rest: 0 }, 115 * min), { turn: FRESH, ended: 'work' });
  assert.deepEqual(skipTurn(FRESH, l, 0), { phase: 'rest', left: null, ends: null });
  assert.equal(skipTurn(t, l, 0).ends, 5 * min);
  assert.equal(skipTurn(FRESH, { work: 1, rest: 0 }, 0).phase, 'work');
  assert.equal(leftOf({ phase: 'work', left: 25 * min, ends: null }, { work: 10, rest: 5 }, 0), 10 * min);
  assert.deepEqual([mmss(0), mmss(999), mmss(61_000), mmss(6000_000)], ['00:00', '00:01', '01:01', '100:00']);
});
test('typing is never undone by an earlier save coming back', () => {
  const k = new Kept('');
  k.change('a');
  assert.deepEqual(k.take(0), { value: 'a' });
  assert.equal(k.take(0), null, 'saved once');
  k.change('ab');
  assert.equal(k.back('a', 10), false);
  assert.deepEqual(k.take(20), { value: 'ab' });
  assert.equal(k.back('a', 30), false);
  assert.equal(k.value, 'ab');
  assert.equal(k.back('ab', 40), false);
  assert.equal(k.back('from elsewhere', 50), true);
  assert.equal(k.value, 'from elsewhere');
  k.change('x');
  k.take(100);
  assert.equal(k.back('cut short', 9999), true, 'a save that never came back does not block for good');
});
