import { useEffect, useRef, useSyncExternalStore, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { fileRef } from '@shared/filelink';
import { useApp } from '../state/store';
import { cls } from './format';
import { useThreadId } from './threadCtx';

// File names in a transcript that open in the person's editor. The window only decides what is
// worth asking about (text that reads as a file name, shared/filelink.ts); whether it is a file
// in the thread's folder is main's answer alone (`file:known`), and main checks again on a click.
//
// A reply re-renders at every delta, so asking is cheap: one answer per thread and text is kept
// here, a text that is already waiting is never asked twice, and what a render pass wants goes
// to main in one call a moment later.

/** How long a render pass is given to add its names before they are sent. */
const FLUSH_MS = 40;
/** Main answers at most this many per call. */
const BATCH = 300;
/** A "no" is asked again after this long: the agent may have made the file since. */
const NO_MS = 30_000;
const CACHE_MAX = 5000;

interface Answer {
  known: boolean;
  at: number;
}

const keyOf = (tid: string, text: string): string => `${tid}\n${text}`;

/** By thread and text, oldest answer first. */
const answers = new Map<string, Answer>();
/** Queued or sent, and not answered yet. */
const asking = new Set<string>();
/** What each thread's next call will ask. */
const queues = new Map<string, Set<string>>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
/** Names on screen now, with how many places show each. */
const shown = new Map<string, number>();
const listeners = new Set<() => void>();

const notify = (): void => listeners.forEach((fn) => fn());
const subscribe = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const idle = (): (() => void) => () => undefined;

function ask(tid: string, text: string, again = false): void {
  const key = keyOf(tid, text);
  if (asking.has(key)) return;
  const a = answers.get(key);
  if (a && (a.known || (!again && Date.now() - a.at < NO_MS))) return;
  watchTurns();
  asking.add(key);
  let q = queues.get(tid);
  if (!q) queues.set(tid, (q = new Set()));
  q.add(text);
  if (!timers.has(tid)) timers.set(tid, setTimeout(() => void flush(tid), FLUSH_MS));
}

async function flush(tid: string): Promise<void> {
  timers.delete(tid);
  const texts = [...(queues.get(tid) ?? [])];
  queues.delete(tid);
  for (let i = 0; i < texts.length; i += BATCH) {
    const part = texts.slice(i, i + BATCH);
    // A call that fails counts as "no" for now, so a broken channel is not asked again at every delta.
    let got: boolean[] = [];
    try {
      got = await window.krypt.filesKnown(tid, part);
    } catch {
      got = [];
    }
    const at = Date.now();
    part.forEach((text, j) => {
      const key = keyOf(tid, text);
      asking.delete(key);
      // Deleted first, so the answer moves to the new end of the map.
      answers.delete(key);
      answers.set(key, { known: got[j] === true, at });
    });
    prune();
    notify();
  }
}

/** Past the cap the oldest answers go, but never one for a name on screen: dropping that would only have it asked again. */
function prune(): void {
  if (answers.size <= CACHE_MAX) return;
  for (const key of answers.keys()) {
    if (answers.size <= CACHE_MAX) break;
    if (!shown.has(key)) answers.delete(key);
  }
}

/** Names on screen that were not files are asked again, whatever the age of the answer. */
function askShownAgain(tid: string): void {
  const prefix = `${tid}\n`;
  for (const key of shown.keys()) if (key.startsWith(prefix)) ask(tid, key.slice(prefix.length), true);
}

// When a thread's turn ends, the files it made exist: a name that was written before its file was is asked about again.
let watching = false;
function watchTurns(): void {
  if (watching) return;
  watching = true;
  useApp.subscribe((s, prev) => {
    if (s.running === prev.running) return;
    for (const tid of Object.keys(prev.running)) if (prev.running[tid] && !s.running[tid]) askShownAgain(tid);
  });
}

/**
 * True once main has said `text` is a file in the thread's folder. False until then, and at
 * once (nothing is asked) with no thread or for text that does not read as a file name.
 * A change of `recheck` asks again about a name that was not a file (a tool card passes its
 * status: the file a Write names is there when the call is done, not when it starts).
 */
export function useFileKnown(tid: string, text: string, recheck?: unknown): boolean {
  const key = tid && fileRef(text) ? keyOf(tid, text) : '';
  const known = useSyncExternalStore(key ? subscribe : idle, () => key !== '' && answers.get(key)?.known === true);
  useEffect(() => {
    if (!key) return;
    shown.set(key, (shown.get(key) ?? 0) + 1);
    return () => {
      const n = (shown.get(key) ?? 1) - 1;
      if (n > 0) shown.set(key, n);
      else shown.delete(key);
    };
  }, [key]);
  // After every render: a lookup when the answer is in or on its way, a request when it is missing or a stale "no".
  const last = useRef(recheck);
  useEffect(() => {
    const again = last.current !== recheck;
    last.current = recheck;
    if (key) ask(tid, text, again);
  });
  return known;
}

const isPage = (text: string): boolean => /\.html?$/i.test(text.trim());

/** Open a file name in the person's editor. Says so only when it did not open there. */
export async function openRef(tid: string, text: string): Promise<void> {
  if (!tid) return;
  const { toast } = useApp.getState();
  try {
    // A web page is for looking at: it opens in the preview, not as code.
    if (isPage(text)) {
      const [page] = await window.krypt.previewPages(tid, text.trim());
      if (page && useApp.getState().activeThreadId === tid) {
        await window.krypt.setPreview(tid, page.url);
        useApp.getState().setShowPreview(true);
        return;
      }
    }
    const r = await window.krypt.openFileRef(tid, text);
    if (!r.ok) {
      // Gone since it was asked about (deleted, moved): it stops looking like a link.
      const key = keyOf(tid, text);
      answers.delete(key);
      answers.set(key, { known: false, at: Date.now() });
      notify();
      toast('warn', r.message);
    } else if (!r.quiet) {
      // No editor was found and the file is shown in its folder instead: worth a line. An editor coming to the front says enough by itself.
      toast('ok', r.message);
    }
  } catch (e) {
    toast('warn', e instanceof Error ? e.message : String(e));
  }
}

/** The quiet look, for a name that already reads as code or as a path. */
const QUIET = 'underline decoration-white/30 decoration-dotted underline-offset-2 hover:text-krypt-purple hover:decoration-krypt-purple';

/**
 * `children`, and once main has said `file` (the name as written, line suffix included) is a
 * file in this thread's folder, a link that opens it in the person's editor. Outside a
 * transcript there is no thread, so it never becomes one. `className` replaces the look.
 */
export function FileName({ file, recheck, className, children }: { file: string; recheck?: unknown; className?: string; children: ReactNode }) {
  const tid = useThreadId();
  const known = useFileKnown(tid, file, recheck);
  if (!known) return <>{children}</>;
  // Never the parent's click as well: a tool card's header opens and closes on one.
  const open = (e: MouseEvent | KeyboardEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    void openRef(tid, file);
  };
  return (
    <span
      role="link"
      tabIndex={0}
      title={isPage(file) ? 'Open this page' : 'Open in your editor'}
      onClick={(e) => {
        // The end of a drag that selected text is not a click on the name.
        const sel = window.getSelection();
        if (sel && !sel.isCollapsed && sel.containsNode(e.currentTarget, true)) return e.stopPropagation();
        open(e);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') open(e);
      }}
      className={cls('cursor-pointer rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-krypt-purple/60', className ?? QUIET)}
    >
      {children}
    </span>
  );
}
