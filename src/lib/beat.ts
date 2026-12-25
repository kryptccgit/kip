/**
 * The dots that say "at work" are drawn 8 times a second instead of at the screen's rate. A frame of a moving dot has the
 * whole window put together again, 60 times a second for as long as an agent works, and an animation that runs asks for
 * every frame, also one with steps. So the stylesheet's animation is held, and one timer moves all of them on together:
 * ten threads at work cost what one does. What the dots look like stays in tailwind.config.js.
 */
const EVERY = 125;
const DOTS = new Set(['pulse', 'ping-slow']);

/** Endless only: a ring that sounds five times has an end to get to, and with less motion every loop ends at once. */
const endless = (a: Animation): boolean => a.effect?.getComputedTiming().iterations === Infinity;

export function beat(doc: Document): void {
  const held = new Set<Animation>();
  let timer = 0;
  const step = (): void => {
    if (doc.hidden) return;
    const now = doc.timeline.currentTime;
    for (const a of held) {
      // Its dot is gone, or the look turned the animation off.
      if (a.playState === 'idle') held.delete(a);
      else a.currentTime = now;
    }
    if (held.size) return;
    window.clearInterval(timer);
    timer = 0;
  };
  doc.addEventListener('animationstart', (e) => {
    if (!DOTS.has(e.animationName) || !(e.target instanceof Element)) return;
    for (const a of e.target.getAnimations()) {
      if (!(a instanceof CSSAnimation) || !DOTS.has(a.animationName) || !endless(a)) continue;
      a.pause();
      a.currentTime = doc.timeline.currentTime;
      held.add(a);
    }
    if (held.size && !timer) timer = window.setInterval(step, EVERY);
  });
}
