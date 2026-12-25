import { create } from 'zustand';
import { hold } from '../lib/hold';
import { PROVE_HEAD, type ProofResult, type ReviewTourStep } from '@shared/types';

// Comments the person leaves on diff lines in the Changes panel, per thread. They wait here until
// "Send to agent" turns them into one message, so they outlive the panel being closed, another
// thread being opened and the diff being refreshed. They are not saved to disk: quitting the app
// drops them.

export interface DiffComment {
  id: string;
  path: string;
  /** new: the line's number in the file as it is now. old: a removed line, numbered as before the change. */
  side: 'new' | 'old';
  line: number;
  /** The line itself, without its + or - mark: what the comment is about, and how a redrawn diff finds it again. */
  code: string;
  text: string;
  /** A review finding the reviewer marked "Security:", which can be proven with a failing test. */
  security?: boolean;
  /** Asked to prove (its number in that message), and what the thread answered. */
  proof?: { n: number; state: 'asked' | 'proven' | 'not proven'; why?: string };
}

interface ReviewState {
  byThread: Record<string, DiffComment[]>;
  /** The last review's tour of the change, per thread, until dismissed. */
  tours: Record<string, ReviewTourStep[]>;
  setTour(tid: string, steps: ReviewTourStep[] | null): void;
  add(tid: string, c: Omit<DiffComment, 'id'>): void;
  update(tid: string, id: string, text: string): void;
  remove(tid: string, id: string): void;
  clear(tid: string): void;
  /** Mark these comments as sent to be proven, numbered in that order. */
  asked(tid: string, ids: string[]): void;
  /** The thread's answer: proven or not, by number. One it skipped counts as not proven; an answer with no PROOF line at all leaves them unasked. */
  proved(tid: string, results: ProofResult[]): void;
}

let n = 0;

export const useReview = create<ReviewState>((set) => ({
  byThread: {},
  tours: {},
  setTour: (tid, steps) =>
    set((s) => {
      const { [tid]: _old, ...rest } = s.tours;
      return { tours: steps?.length ? { ...rest, [tid]: steps } : rest };
    }),
  add: (tid, c) => set((s) => ({ byThread: { ...s.byThread, [tid]: [...(s.byThread[tid] ?? []), { ...c, id: `dc${Date.now().toString(36)}${++n}` }] } })),
  update: (tid, id, text) => set((s) => ({ byThread: { ...s.byThread, [tid]: (s.byThread[tid] ?? []).map((c) => (c.id === id ? { ...c, text } : c)) } })),
  remove: (tid, id) => set((s) => ({ byThread: { ...s.byThread, [tid]: (s.byThread[tid] ?? []).filter((c) => c.id !== id) } })),
  clear: (tid) =>
    set((s) => {
      const { [tid]: _gone, ...rest } = s.byThread;
      return { byThread: rest };
    }),
  asked: (tid, ids) =>
    set((s) => ({
      byThread: { ...s.byThread, [tid]: (s.byThread[tid] ?? []).map((c) => (ids.includes(c.id) ? { ...c, proof: { n: ids.indexOf(c.id) + 1, state: 'asked' as const } } : c)) },
    })),
  proved: (tid, results) =>
    set((s) => ({
      byThread: {
        ...s.byThread,
        [tid]: (s.byThread[tid] ?? []).map((c) => {
          if (c.proof?.state !== 'asked') return c;
          // No PROOF line at all: the answer was not in the form asked for, so nothing is known. Ready to ask again.
          if (!results.length) return { ...c, proof: undefined };
          const r = results.find((x) => x.n === c.proof!.n);
          return { ...c, proof: { n: c.proof.n, state: r?.proven ? ('proven' as const) : ('not proven' as const), why: r?.why ?? 'No answer for this one.' } };
        }),
      },
    })),
}));

hold(() => {
  const { byThread, tours } = useReview.getState();
  return Object.values(byThread).some((l) => l.length) || Object.keys(tours).length > 0;
});

/** Security findings not yet sent to be proven. */
export const unproven = (list: DiffComment[]): DiffComment[] => list.filter((c) => c.security && !c.proof);

/**
 * The message that asks the working thread to prove security findings with failing tests before anything is fixed.
 * It is the person's own message (sent from the window like comments are); main reads the answer by its first words.
 */
export function proveMessage(list: DiffComment[]): string {
  const parts = list.map((c, i) => {
    const code = c.code.trimEnd();
    return `${i + 1}. \`${whereOf(c)}\`\n${code.trim() ? `> ${code.length > QUOTE_MAX ? `${code.slice(0, QUOTE_MAX)}…` : code}` : '> (a blank line)'}\n${c.text.replace(/^\[review, \w+\]\s*/, '').trim()}`;
  });
  return [
    `${PROVE_HEAD} For each one, write the smallest test that fails because of the flaw, in this project's own test setup, and run it. Don't change the code under test. If a test can't show it, say so instead of guessing.`,
    'When done, answer one line per finding, exactly like this:\nPROOF <number> | proven | <the test file, and what failed>\nPROOF <number> | not proven | <why: what you tried, or what keeps it safe>',
    'Keep the tests that fail: they should pass once the flaw is fixed.',
    parts.join('\n\n'),
  ].join('\n\n');
}

/** No comments: one array for every thread without any, so a selector's answer doesn't change between renders. */
export const NO_COMMENTS: DiffComment[] = [];

/** `path:line`, as the agent reads it. */
export const whereOf = (c: Pick<DiffComment, 'path' | 'line'>): string => `${c.path}:${c.line}`;

const QUOTE_MAX = 240;

/**
 * Every comment as one message: for each, `path:line`, the line it is about, then what the person said.
 * In file order, so the agent can work down each file.
 */
export function reviewMessage(list: DiffComment[]): string {
  const sorted = [...list].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  const parts = sorted.map((c, i) => {
    const code = c.code.trimEnd();
    const quoted = code.trim() ? `> ${code.length > QUOTE_MAX ? `${code.slice(0, QUOTE_MAX)}…` : code}` : '> (a blank line)';
    const proof = c.proof?.state === 'proven' ? `\nProven by a failing test: ${c.proof.why ?? ''}`.trimEnd() : '';
    return `${i + 1}. \`${whereOf(c)}\`${c.side === 'old' ? ' (a line the change removed, numbered as it was before)' : ''}\n${quoted}\n${c.text.trim()}${proof}`;
  });
  const head = sorted.length === 1 ? 'I have a comment on the changes. Look into it:' : `I have ${sorted.length} comments on the changes. Look into each one:`;
  return `${head}\n\n${parts.join('\n\n')}`;
}
