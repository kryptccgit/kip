// Repings: a loop with a driver. One model (the driver) briefs and judges, round after round, until the job is done;
// worker models do the work. Any models in either seat. The driver reads only each worker's short report and the
// evidence the app gathers, so its turns go on deciding, not on reading files. The app carries the messages between them, a round at a time, up to a round limit.
//
// The driver ends every reply with blocks the app reads. Kept here so the window and tests read them the same way.

export const REPING_LIMITS = {
  workers: 6,
  rounds: 20,
  defaultRounds: 6,
  task: 8000,
  check: 500,
  /** Characters of one worker's report passed to the driver. */
  report: 6000,
  /** Lines of changed files passed to the driver. */
  changed: 60,
  /** Characters of the round's diff passed to the driver, so it sees some of the work and not only the reports. */
  diff: 3000,
  runs: 40,
};

export interface DriverSays {
  /** A question only the person can answer: the run waits. */
  ask?: string;
  /** Briefs by worker number (from 1). */
  briefs: Array<{ n: number; text: string }>;
  /** The run is finished: what was done. */
  done?: string;
}

const MARK = /^[ \t]*={2,}[ \t]*(WORKER[ \t]+(\d+)|DONE|ASK)[ \t]*={2,}[ \t]*$/gim;

/** The blocks in a driver's reply. A question comes first, then briefs; "done" counts only when no brief is given. */
export function parseDriver(text: string, workers: number): DriverSays {
  const out: DriverSays = { briefs: [] };
  const marks = [...String(text ?? '').matchAll(MARK)];
  marks.forEach((m, i) => {
    const body = text.slice((m.index ?? 0) + m[0].length, i + 1 < marks.length ? marks[i + 1].index : undefined).trim();
    const kind = m[1].toUpperCase();
    if (kind === 'ASK') out.ask = out.ask ?? body;
    else if (kind === 'DONE') out.done = out.done ?? body;
    else {
      const n = Number(m[2]);
      // A repeated block for one worker: the last one stands.
      if (n >= 1 && n <= workers && body) {
        const at = out.briefs.findIndex((b) => b.n === n);
        if (at >= 0) out.briefs[at] = { n, text: body };
        else out.briefs.push({ n, text: body });
      }
    }
  });
  if (out.ask !== undefined && !out.ask) delete out.ask;
  if (out.briefs.length) delete out.done;
  return out;
}

/** What the driver is told about the blocks. */
export const DRIVER_FORMAT = [
  'End every reply with exactly one of these, each marker on a line of its own:',
  '',
  '=== WORKER 1 ===',
  "<that worker's brief for this round; one block for each worker you use>",
  '',
  '=== DONE ===',
  '<what was done and what is left, for the person>',
  '',
  '=== ASK ===',
  '<a question only the person can answer; the work waits for them>',
].join('\n');

/** The first words of every brief a worker gets: a worker's turn counts for the run only when it answers one. */
export const BRIEF_HEAD = 'Brief from the driver';
