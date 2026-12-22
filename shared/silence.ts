// When a person has stopped talking (src/lib/voice.ts): from how loud the microphone is, a few times a second.
// Nothing here knows words. The room's own noise is learned as it goes, so a fan is not taken for a voice for long.

/** Quiet this long after speech: they are done. Long enough to breathe or think of a word. */
export const QUIET_MS = 1800;
/** Nothing said at all for this long: the microphone closes. */
export const NOTHING_MS = 10_000;
/** Sound shorter than this in all is a click or a cough, not talking. */
const SPOKE_MS = 250;

export type Heard = 'waiting' | 'talking' | 'done' | 'nothing';

/** `step(level, dt)`: `level` is the loudness (RMS, 0 to 1) and `dt` the milliseconds since the last step. */
export function silenceWatch(): (level: number, dt: number) => Heard {
  // Capped at the start, or somebody already talking when the microphone opens would be taken for the room.
  let floor = 0.005;
  let spoke = 0;
  let quiet = 0;
  let total = 0;
  return (level, dt) => {
    total += dt;
    // Down at once, up slowly: the gaps between words keep it at the room's level through a long sentence.
    floor = level < floor ? level : floor + (level - floor) * Math.min(1, dt / 30_000);
    if (level > Math.max(0.008, floor * 2.5)) {
      spoke += dt;
      quiet = 0;
    } else quiet += dt;
    if (spoke < SPOKE_MS) return total >= NOTHING_MS ? 'nothing' : 'waiting';
    return quiet >= QUIET_MS ? 'done' : 'talking';
  };
}
