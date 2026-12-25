import { useEffect, useMemo, useRef, useState } from 'react';
import type { Item, ThreadEvent } from '@shared/types';
import { handsOf, stepsOf, type LiveDraft, type LiveFiles, type LiveFrame } from '@shared/live';

// What the Live view hears about a thread beyond its conversation: calls while they are written, and pictures.

const watched = new Map<string, number>();
const tell = (): void => window.krypt.live.watch([...watched.keys()]);
function watch(tid: string): () => void {
  watched.set(tid, (watched.get(tid) ?? 0) + 1);
  tell();
  return () => {
    const n = (watched.get(tid) ?? 1) - 1;
    if (n > 0) watched.set(tid, n);
    else watched.delete(tid);
    tell();
  };
}

/** Pictures kept while the view is up, so its strip can go back to them. */
const KEEP = 24;
export interface Extras {
  draft: LiveDraft | null;
  frames: ReadonlyMap<string, LiveFrame>;
  /** What commands printed while they ran, and the files that changed meanwhile. */
  outs: ReadonlyMap<string, string>;
  files: ReadonlyMap<string, LiveFiles>;
}
/** With one more, the oldest left out past `most`. */
function put<T>(was: ReadonlyMap<string, T>, id: string, v: T, most: number): Map<string, T> {
  const next = new Map(was);
  next.delete(id);
  next.set(id, v);
  while (next.size > most) next.delete(next.keys().next().value!);
  return next;
}
export function useExtras(tid: string, items: readonly Item[], running: boolean): Extras {
  const [draft, setDraft] = useState<LiveDraft | null>(null);
  const [frames, setFrames] = useState<ReadonlyMap<string, LiveFrame>>(new Map());
  const [outs, setOuts] = useState<Extras['outs']>(new Map());
  const [files, setFiles] = useState<Extras['files']>(new Map());
  const now = useRef(items);
  now.current = items;
  useEffect(() => {
    setDraft(null);
    setFrames(new Map());
    setOuts(new Map());
    setFiles(new Map());
    const offs = [
      watch(tid),
      window.krypt.live.onDraft((d) => d.tid === tid && setDraft(d)),
      window.krypt.live.onFrame((f) => {
        if (f.tid !== tid) return;
        // It belongs to the newest call that uses its hands: that one asked for what the picture shows.
        const of = stepsOf(now.current).reverse().find((s) => s.kind === 'tool' && handsOf(s));
        if (!of) return;
        setFrames((was) => put(was, of.id, f, KEEP));
      }),
      // Its result has the whole of it: only the newest few are at work.
      window.krypt.live.onOut((o) => o.tid === tid && setOuts((was) => put(was, o.id, o.out, 8))),
      window.krypt.live.onFiles((f) => f.tid === tid && setFiles((was) => put(was, f.id, f, 60))),
    ];
    return () => offs.forEach((off) => off());
  }, [tid]);
  // Whole by now: its call is in the conversation.
  const here = !!draft && items.some((i) => i.id === draft.id);
  useEffect(() => {
    if (here || !running) setDraft(null);
  }, [here, running]);
  return useMemo(() => ({ draft: here || !running ? null : draft, frames, outs, files }), [draft, frames, outs, files, here, running]);
}

/** A thread's conversation, for a window without the app's store. */
export function useThread(tid: string): { items: Item[]; running: boolean } | null {
  const [s, setS] = useState<{ items: Item[]; running: boolean } | null>(null);
  useEffect(() => {
    let live = true;
    let got: { items: Item[]; running: boolean } | null = null;
    let early: ThreadEvent[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (): void => {
      timer ??= setTimeout(() => {
        timer = undefined;
        if (live && got) setS({ ...got });
      }, 60);
    };
    const apply = (ev: ThreadEvent): void => {
      if (!got) return;
      if (ev.type === 'running') got.running = ev.running;
      else if (ev.type === 'reset') got.items = ev.items;
      else if (ev.type === 'upsert') {
        const at = got.items.findIndex((i) => i.id === ev.item.id);
        got.items = at < 0 ? [...got.items, ev.item] : got.items.map((i, n) => (n === at ? ev.item : i));
      } else if (ev.type === 'delta') got.items = got.items.map((i) => (i.id === ev.itemId && 'text' in i ? { ...i, text: i.text + ev.text } : i));
      else return;
      show();
    };
    const unwatch = watch(tid);
    const off = window.krypt.onThreadEvent((ev) => {
      if (ev.threadId !== tid) return;
      if (got) apply(ev);
      else early.push(ev);
    });
    void window.krypt.loadThread(tid).then((v) => {
      if (!live || !v) return;
      got = { items: v.items, running: v.running };
      // Words that came meanwhile are in what was read; whole items are safe to put over it.
      early.filter((e) => e.type !== 'delta').forEach(apply);
      early = [];
      setS({ ...got });
    }, () => undefined);
    return () => {
      live = false;
      clearTimeout(timer);
      off();
      unwatch();
    };
  }, [tid]);
  return s;
}
