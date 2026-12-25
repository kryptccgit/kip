import { BrowserWindow, powerMonitor } from 'electron';
import { getHeapStatistics, setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';

// The main process gives memory back to the system. V8 cleans up when it needs room, not when a program goes quiet: what
// a start or a long answer left behind (every version of a reply as it grew, each file as it was written) stayed until
// something else needed the space, which in an app that waits in the tray is hours.

/** Not worth a pause for less than this since the last time. */
const GROWN = 12 * 1024 * 1024;
let last = 0;

function collect(): void {
  // Asked through V8's own function, made for the moment. Not through node:inspector: ending its session while it answers
  // brings the whole app down.
  setFlagsFromString('--expose-gc');
  (runInNewContext('gc') as (o: { type: 'major'; execution: 'sync'; flavor: 'last-resort' }) => void)({ type: 'major', execution: 'sync', flavor: 'last-resort' });
  setFlagsFromString('--no-expose-gc');
  last = getHeapStatistics().total_heap_size;
}

/** The pause is some 20 ms and holds up input to the app's windows too: never while someone types or clicks in one. */
const inUse = (): boolean => BrowserWindow.getFocusedWindow() !== null && powerMonitor.getSystemIdleTime() < 2;

/** `busy`: a turn runs. */
export function start(busy: () => boolean): void {
  const look = (): void => {
    if (getHeapStatistics().total_heap_size - last > GROWN && !inUse() && !busy()) collect();
  };
  setTimeout(look, 8000).unref();
  setInterval(look, 60_000).unref();
}
