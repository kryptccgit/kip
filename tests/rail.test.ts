import assert from 'node:assert/strict';
import test from 'node:test';
import { RAIL_DEFAULT, RAIL_IDS, railSplit, railToggle } from '../src/lib/rail';

test('a new install: the default pins, and every other icon behind the dots', () => {
  const { pinned, rest } = railSplit(undefined, false);
  assert.deepEqual(pinned, RAIL_DEFAULT);
  assert.equal(new Set([...pinned, ...rest]).size, RAIL_IDS.length - 1, 'Computers waits for linked computers');
});
test('unpin moves one behind the dots, pin puts it last', () => {
  const off = railToggle(undefined, 'board');
  assert.ok(!off.includes('board') && railSplit(off, false).rest.includes('board'));
  assert.equal(railToggle(off, 'board').at(-1), 'board');
});
test('everything unpinned stays unpinned', () => {
  assert.deepEqual(railSplit([], false, ['list', 'brain']).pinned, []);
});
test('an icon added later shows on a bar somebody arranged before, and can be unpinned', () => {
  assert.deepEqual(railSplit(['plugins'], false).pinned, ['list', 'brain', 'plugins']);
  assert.deepEqual(railToggle(['plugins'], 'brain'), ['list', 'plugins']);
});
test('Simple hides the advanced pages, keeps their pins, and a change there does not drop them', () => {
  const { pinned, rest } = railSplit(undefined, true);
  assert.deepEqual(pinned, ['list', 'brain']);
  assert.ok(rest.includes('plugins') && !rest.includes('models'));
  assert.ok(railToggle(undefined, 'search').includes('automations'));
});
test('the links to Krypt are fixed: a pin saved before for one is dropped, never doubled', () => {
  assert.deepEqual(railSplit(['site', 'discord', 'plugins', 'x'], false, ['list', 'brain']).pinned, ['plugins']);
});
test('an icon that no longer exists, or one saved twice, is dropped', () => {
  assert.deepEqual(railSplit(['gone', 'plugins', 'plugins'], false, ['list', 'brain']).pinned, ['plugins']);
});
test('Computers is on the bar while linked computers are on, until it is unpinned', () => {
  assert.ok(!railSplit(['plugins', 'computers'], false, ['list', 'brain']).pinned.includes('computers'));
  assert.equal(railSplit(undefined, false, undefined, true).pinned.at(-1), 'computers');
  assert.ok(railSplit(undefined, true, undefined, true).pinned.includes('computers'), 'Simple too');
  const off = railToggle(undefined, 'computers', undefined, false, true);
  assert.ok(railSplit(off, false, [...RAIL_IDS], true).rest.includes('computers'));
});
test('the threads button stands under Home, comes off, and goes back there', () => {
  assert.equal(railSplit(undefined, false).pinned[0], 'list');
  const off = railToggle(undefined, 'list');
  assert.ok(railSplit(off, false, [...RAIL_IDS]).rest.includes('list'));
  assert.equal(railToggle(off, 'list', [...RAIL_IDS])[0], 'list');
});
