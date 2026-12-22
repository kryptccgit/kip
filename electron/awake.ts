import { powerSaveBlocker } from 'electron';

// While something works, the computer does not fall asleep by itself: a long run stood still from the moment an idle
// computer slept. The screen may still turn off, and a closed lid or a sleep the person asks for still sleeps.

let working: () => boolean = () => false;
let id: number | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

/** Look again: something started, ended or began to wait. */
export function check(): void {
  const on = timer !== null && working();
  if (on && id === null) id = powerSaveBlocker.start('prevent-app-suspension');
  else if (!on && id !== null) {
    powerSaveBlocker.stop(id);
    id = null;
  }
}

/** The timer sees what no event tells: a turn that now waits for an answer, a check command. */
export function start(isWorking: () => boolean): void {
  working = isWorking;
  timer ??= setInterval(check, 30_000);
  timer.unref();
}

export function stop(): void {
  if (timer) clearInterval(timer);
  timer = null;
  check();
}
