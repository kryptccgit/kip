import assert from 'node:assert/strict';
import test from 'node:test';
import { beat } from '../src/lib/beat';

// The page's animations, as far as beat.ts touches them.
class FakeAnimation {
  playState = 'running';
  currentTime: number | null = 5;
  constructor(public animationName: string, private iterations = Infinity) {}
  effect = { getComputedTiming: () => ({ iterations: this.iterations }) };
  pause(): void {
    this.playState = 'paused';
  }
}
class FakeElement {
  constructor(private list: FakeAnimation[]) {}
  getAnimations(): FakeAnimation[] {
    return this.list;
  }
}

test('dots are held and moved on together by one timer, which stops with the last of them', () => {
  const timers = new Map<number, () => void>();
  let started = 0;
  Object.assign(globalThis, {
    CSSAnimation: FakeAnimation,
    Element: FakeElement,
    window: { setInterval: (fn: () => void) => (timers.set(++started, fn), started), clearInterval: (n: number) => timers.delete(n) },
  });
  let start = (_: unknown): void => undefined;
  const doc = { hidden: false, timeline: { currentTime: 1000 }, addEventListener: (_: string, fn: typeof start) => (start = fn) };
  beat(doc as unknown as Document);
  const show = (...list: FakeAnimation[]): void => start({ animationName: list[0].animationName, target: new FakeElement(list) });
  const tick = (now: number): void => {
    doc.timeline.currentTime = now;
    for (const fn of [...timers.values()]) fn();
  };

  const [a, b, blink, ring] = [new FakeAnimation('pulse'), new FakeAnimation('ping-slow'), new FakeAnimation('kip-look'), new FakeAnimation('ping-slow', 5)];
  show(a);
  show(b, blink);
  show(ring);
  assert.equal(timers.size, 1);
  assert.deepEqual([a, b, blink, ring].map((x) => x.playState), ['paused', 'paused', 'running', 'running'], 'only the endless dots are held');
  tick(1125);
  assert.deepEqual([a, b, blink, ring].map((x) => x.currentTime), [1125, 1125, 5, 5], 'all at the same moment');

  doc.hidden = true;
  tick(1250);
  assert.equal(a.currentTime, 1125, 'nothing is drawn in a window out of sight');
  doc.hidden = false;

  a.playState = 'idle';
  tick(1375);
  assert.deepEqual([a.currentTime, b.currentTime, timers.size], [1125, 1375, 1], 'a dot that went is let go');
  b.playState = 'idle';
  tick(1500);
  assert.equal(timers.size, 0);
  show(new FakeAnimation('pulse'));
  assert.equal(timers.size, 1, 'the next one starts it again');
});
