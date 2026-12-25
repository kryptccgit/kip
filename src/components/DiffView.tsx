import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { ChevronDown, MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { anchorOf, cells, parseDiff, type DiffRow } from '../lib/diff';
import { cls } from '../lib/format';
import { NO_COMMENTS, proveMessage, reviewMessage, unproven, useReview, whereOf, type DiffComment } from '../state/review';
import { useApp } from '../state/store';
import { ConfirmDelete } from './ui';

// One file's diff, with line numbers, and comments on its lines. Hover a line and click its
// gutter to comment on it; comments wait in state/review.ts until ReviewBar sends them to the
// agent as one message.

const keyOf = (side: 'new' | 'old', line: number): string => `${side}:${line}`;
const num = (n: number | undefined, pad: number): string => (n === undefined ? '' : String(n)).padStart(pad);

const SMALL = 'rounded px-1.5 py-0.5 text-[10.5px] font-semibold text-white/45 hover:bg-white/10 hover:text-white';

/** Write or change a comment. Enter keeps it, Shift+Enter is a new line, Esc drops the edit. */
function CommentEditor({ initial, existing, note, onType, onSave, onCancel }: { initial: string; /** Changing one that is there. */ existing?: boolean; note?: string; onType: (text: string) => void; onSave: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(initial);
  const save = (): void => {
    if (text.trim()) onSave(text.trim());
    else onCancel();
  };
  return (
    <div>
      <textarea
        autoFocus
        value={text}
        rows={Math.min(8, Math.max(2, text.split('\n').length))}
        onChange={(e) => {
          setText(e.target.value);
          onType(e.target.value);
        }}
        onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            save();
          } else if (e.key === 'Escape') {
            // Drops the edit only: the running turn carries on.
            e.preventDefault();
            e.stopPropagation();
            onCancel();
          }
        }}
        placeholder="What should change on this line?"
        className="input block w-full resize-none py-1.5 text-xs"
      />
      <div className="mt-1.5 flex items-center gap-1.5">
        <button onClick={save} disabled={!text.trim()} className="glass-chip rounded-md px-2 py-0.5 text-[11px] font-semibold text-white/85 hover:text-white disabled:opacity-35">
          {existing ? 'Save' : 'Add comment'}
        </button>
        <button onClick={onCancel} className={SMALL}>
          Cancel
        </button>
        <span className="ml-auto truncate text-[10px] text-white/25">{note ?? 'Enter to keep · Shift+Enter for a new line'}</span>
      </div>
    </div>
  );
}

/** One line of the diff. The gutter (numbers and the + that shows on hover) is what you click to comment. */
const DiffLine = memo(function DiffLine({ i, kind, text, old, now, pad, marked }: { i: number; kind: DiffRow['kind']; text: string; old?: number; now?: number; /** How wide a line number is. */ pad: number; marked: boolean }) {
  if (kind === 'meta') return <div className="whitespace-pre px-3 text-white/35">{text || ' '}</div>;
  if (kind === 'hunk') return <div className="whitespace-pre bg-white/[0.03] px-3 text-krypt-purple/80">{text}</div>;
  return (
    <div className={cls('group/row flex', kind === 'add' && 'bg-emerald-500/10 text-emerald-200/90', kind === 'del' && 'bg-rose-500/10 text-rose-200/90', kind === 'ctx' && 'text-white/55')}>
      <span
        data-row={i}
        title="Comment on this line"
        className={cls('sticky left-0 z-[1] flex shrink-0 cursor-pointer select-none whitespace-pre pr-1.5 text-white/25 hover:text-white/60', kind === 'add' ? 'bg-[#0c1613]' : kind === 'del' ? 'bg-[#190e12]' : 'bg-[#0c0c10]')}
      >
        <span className={cls('mx-1 inline-block w-3.5 rounded text-center font-semibold', marked ? 'bg-white/15 text-white' : 'bg-white/15 text-white opacity-0 group-hover/row:opacity-100')}>{marked ? '•' : '+'}</span>
        {num(old, pad)} {num(now, pad)}
      </span>
      <span className="whitespace-pre pl-2 pr-3">
        {kind === 'add' ? '+' : kind === 'del' ? '-' : ' '}
        {text}
      </span>
    </div>
  );
});

function CommentCard({ c, editing, onEdit, onRemove }: { c: DiffComment; /** The editor to show in its place while it is being changed. */ editing: JSX.Element | null; onEdit: () => void; onRemove: () => void }) {
  if (editing) return editing;
  return (
    <div className="rounded-lg border border-white/10 border-l-white/40 bg-white/[0.04] px-2.5 py-1.5">
      <div className="select-text whitespace-pre-wrap break-words text-xs leading-relaxed text-white/85">{c.text}</div>
      <div className="-ml-1.5 mt-0.5 flex items-center gap-0.5">
        <button onClick={onEdit} className={SMALL}>
          Edit
        </button>
        <button onClick={onRemove} className={SMALL}>
          Remove
        </button>
      </div>
    </div>
  );
}

/** Rows drawn at once: more than any screen shows. */
const FIRST = 200;
/** Rows kept together: adding more leaves those that are there alone, and a block out of sight is not laid out. */
const BLOCK = 50;
/** How long adding some may hold the window up. */
const SLICE_MS = 30;

/** How many of the rows to draw now: a screenful at once, the rest bit by bit. Drawing 10,000 in one go froze the window for 2 seconds. */
function useGrowing(of: string, total: number): number {
  const [grown, setGrown] = useState({ of, rows: FIRST });
  const step = useRef({ rows: BLOCK, at: 0 });
  // Another file begins again, also one that was all there before.
  const rows = grown.of === of ? grown.rows : FIRST;
  if (grown.of !== of) setGrown({ of, rows });
  useEffect(() => {
    if (rows >= total) return;
    const s = step.current;
    // As many as this computer gets done in time, by how long the ones before took.
    if (s.at) s.rows = Math.min(1000, Math.max(BLOCK, Math.round((s.rows * SLICE_MS) / Math.max(1, performance.now() - s.at) / BLOCK) * BLOCK));
    s.at = 0;
    const t = setTimeout(() => {
      s.at = performance.now();
      setGrown({ of, rows: rows + s.rows });
    });
    return () => clearTimeout(t);
  }, [of, rows, total]);
  return Math.min(rows, total);
}

type Draft =
  /** A new comment, on the line that reads `code` at this place. */
  | { side: 'new' | 'old'; line: number; code: string }
  /** A change to a comment that is there. */
  | { id: string };

/** Kept as it is while a reply streams beside it: the panel is drawn again for every piece of text, and a big diff is the dearest thing on it. */
export const DiffView = memo(function DiffView({ tid, path, text }: { tid: string; path: string; text: string }) {
  const rows = useMemo(() => parseDiff(text), [text]);
  const pad = useMemo(() => Math.max(3, String(rows.reduce((m, r) => Math.max(m, r.old ?? 0, r.now ?? 0), 0)).length), [rows]);
  // Blocks out of sight have no width, so the longest line is worked out: else the sideways scroll would change on the way down.
  const wide = useMemo(() => `max(100%, calc(${rows.reduce((m, r) => (r.text.length * 4 + 1 > m ? Math.max(m, cells(` ${r.text}`)) : m), 0) + 2 * pad + 1}ch + 48px))`, [rows, pad]);
  const all = useReview((s) => s.byThread[tid] ?? NO_COMMENTS);
  const { add, update, remove } = useReview.getState();
  // What is being written. The diff is redrawn under it whenever the agent edits the file, so the draft is held by
  // what the line says (not by where it is on screen), and its text is kept here, outside the editor.
  const [draft, setDraft] = useState<Draft | null>(null);
  const typed = useRef('');
  const begin = (d: Draft, from = ''): void => {
    typed.current = from;
    setDraft(d);
  };
  const end = (): void => setDraft(null);
  useEffect(() => setDraft(null), [tid, path]);

  // This file's comments by where they sit. One shows under its line only while that line still reads the
  // same; after the diff moved on it stays in the bar below, where it can still be read, sent or removed.
  const placed = useMemo(() => {
    const m = new Map<string, DiffComment[]>();
    for (const c of all) {
      if (c.path !== path) continue;
      const k = keyOf(c.side, c.line);
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return m;
  }, [all, path]);

  // The row a new comment is being written under. -1: the line is gone from the diff (the editor moves to the top).
  const writingAt = useMemo(() => {
    if (!draft || 'id' in draft) return -1;
    return rows.findIndex((r) => {
      const at = anchorOf(r);
      return !!at && at.side === draft.side && at.line === draft.line && r.text === draft.code;
    });
  }, [draft, rows]);

  const onClick = (e: MouseEvent<HTMLDivElement>): void => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-row]');
    const r = el ? rows[Number(el.dataset.row)] : undefined;
    const at = r && anchorOf(r);
    if (!r || !at) return;
    // The line already being written on: leave what is typed alone.
    if (draft && !('id' in draft) && draft.side === at.side && draft.line === at.line && draft.code === r.text) return;
    begin({ ...at, code: r.text });
  };

  const newComment = (note?: string): JSX.Element | null =>
    draft && !('id' in draft) ? (
      <CommentEditor
        initial={typed.current}
        note={note}
        onType={(t) => (typed.current = t)}
        onSave={(t) => {
          add(tid, { path, side: draft.side, line: draft.line, code: draft.code, text: t });
          end();
        }}
        onCancel={end}
      />
    ) : null;

  const shown = useGrowing(`${tid} ${path}`, rows.length);
  // Another file begins at its top: the place in the last one means nothing in it, and may not be drawn yet.
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = 0;
  }, [tid, path]);
  // The same element again is not drawn again: what is there stays as it is while more is added.
  const blocks = useMemo(() => new Map<number, JSX.Element>(), [rows, pad, placed, draft, writingAt, tid, path]);

  // Pinned to the visible width, so a long line scrolled sideways doesn't take the comment with it.
  const SHELF = 'sticky left-0 w-[100cqw] space-y-1.5 border-y border-white/[0.06] bg-[#0e0e12] px-3 py-2 font-sans';

  const row = (r: DiffRow, i: number): JSX.Element => {
    const at = anchorOf(r);
    const filed = at ? placed.get(keyOf(at.side, at.line)) : undefined;
    const here = filed ? filed.filter((c) => c.code === r.text) : NO_COMMENTS;
    const writing = writingAt === i;
    return (
      <Fragment key={i}>
        <DiffLine i={i} kind={r.kind} text={r.text} old={r.old} now={r.now} pad={pad} marked={here.length > 0} />
        {(here.length > 0 || writing) && (
          <div onClick={(e) => e.stopPropagation()} className={SHELF}>
            {here.map((c) => (
              <CommentCard
                key={c.id}
                c={c}
                editing={
                  draft && 'id' in draft && draft.id === c.id ? (
                    <CommentEditor
                      initial={typed.current}
                      existing
                      onType={(t) => (typed.current = t)}
                      onSave={(t) => {
                        update(tid, c.id, t);
                        end();
                      }}
                      onCancel={end}
                    />
                  ) : null
                }
                onEdit={() => begin({ id: c.id }, c.text)}
                onRemove={() => remove(tid, c.id)}
              />
            ))}
            {writing && newComment()}
          </div>
        )}
      </Fragment>
    );
  };
  const block = (n: number): JSX.Element => {
    const from = n * BLOCK;
    const to = Math.min(rows.length, from + BLOCK);
    // A line is 1.625 high (leading-relaxed).
    const el = blocks.get(n) ?? <div key={n} style={{ contentVisibility: 'auto', containIntrinsicHeight: `auto ${(to - from) * 1.625}em` }}>{rows.slice(from, to).map((r, i) => row(r, from + i))}</div>;
    blocks.set(n, el);
    return el;
  };

  return (
    <div ref={box} className="min-h-0 flex-1 overflow-auto bg-black/30 font-mono text-[11.5px] leading-relaxed [container-type:inline-size]">
      <div className="w-max py-2" style={{ minWidth: wide }} onClick={onClick}>
        {draft && !('id' in draft) && writingAt < 0 && (
          <div onClick={(e) => e.stopPropagation()} className={SHELF}>
            {newComment(`${path}:${draft.line} changed while you wrote. The comment still quotes the line as it was.`)}
          </div>
        )}
        {Array.from({ length: Math.ceil(shown / BLOCK) }, (_, n) => block(n))}
      </div>
    </div>
  );
});

/**
 * The thread's waiting comments: how many, the list on request, and Send to agent, which turns them into
 * one message through the same send the composer uses (so a busy agent gets it when its turn ends).
 * Nothing shows while there are none.
 */
export function ReviewBar({ tid, onOpen }: { tid: string; /** Show this file's diff. */ onOpen: (path: string) => void }) {
  const list = useReview((s) => s.byThread[tid] ?? NO_COMMENTS);
  const { remove, clear } = useReview.getState();
  const running = useApp((s) => !!s.running[tid]);
  const toast = useApp((s) => s.toast);
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [tid]);
  if (!list.length) return null;
  const toProve = unproven(list);
  const notProven = list.filter((c) => c.proof?.state === 'not proven');
  const waiting = list.some((c) => c.proof?.state === 'asked');

  // The working thread writes a failing test for each security finding and says which it could prove; nothing is fixed yet.
  const prove = (): void => {
    const text = proveMessage(toProve);
    void window.krypt.send(tid, text, [], 'queue').catch((e: Error) => toast('error', `Not sent: ${e.message}`));
    useReview.getState().asked(tid, toProve.map((c) => c.id));
    toast('ok', `${toProve.length === 1 ? 'The security finding' : `${toProve.length} security findings`} went to the agent to prove with failing tests${running ? ' when this turn ends' : ''}. Each is marked when it answers.`);
  };

  const send = (): void => {
    const text = reviewMessage(list);
    const count = list.length;
    // Not waited for to the end: with some agents the send comes back only when the whole turn is over.
    // 'queue': a review is a new piece of work, so a busy agent gets it after its turn, like a queued message.
    void window.krypt.send(tid, text, [], 'queue').catch((e: Error) => toast('error', `Not sent: ${e.message}`));
    clear(tid);
    setOpen(false);
    toast('ok', running ? `${count === 1 ? 'Comment' : `${count} comments`} queued. The agent gets ${count === 1 ? 'it' : 'them'} when this turn ends.` : `${count === 1 ? 'Comment' : `${count} comments`} sent to the agent.`);
  };

  return (
    <div className="shrink-0 border-t border-white/[0.06] bg-white/[0.02]">
      {open && (
        <div className="max-h-44 overflow-y-auto border-b border-white/[0.06] py-1">
          {[...list]
            .sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line)
            .map((c) => (
              <div key={c.id} className="group flex items-start gap-2 px-4 py-1 text-[11.5px] hover:bg-white/[0.04]">
                <button onClick={() => onOpen(c.path)} title="Show this file" className="min-w-0 flex-1 text-left">
                  <span className="block truncate font-mono text-white/50">
                    {whereOf(c)}
                    {c.side === 'old' && <span className="text-white/30"> removed</span>}
                  </span>
                  <span className="block truncate text-white/80">{c.text}</span>
                  {c.proof && (
                    <span
                      title={c.proof.why}
                      className={cls(
                        'mt-0.5 block truncate text-[10.5px]',
                        c.proof.state === 'proven' ? 'text-rose-300' : c.proof.state === 'asked' ? 'text-white/40' : 'text-white/45',
                      )}
                    >
                      {c.proof.state === 'proven' ? 'Proven by a failing test' : c.proof.state === 'asked' ? 'Being proven…' : 'Not proven'}
                      {c.proof.why ? `: ${c.proof.why}` : ''}
                    </span>
                  )}
                </button>
                <button onClick={() => remove(tid, c.id)} className={cls(SMALL, 'shrink-0 opacity-0 focus-visible:opacity-100 group-hover:opacity-100')}>
                  Remove
                </button>
              </div>
            ))}
        </div>
      )}
      <div className="flex items-center gap-2 px-3 py-2">
        <button onClick={() => setOpen(!open)} aria-expanded={open} title={open ? 'Hide them' : 'Show them'} className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-xs font-semibold text-white/80 hover:bg-white/10 hover:text-white">
          <MessageSquare className="h-3.5 w-3.5 text-white/50" />
          {list.length} {list.length === 1 ? 'comment' : 'comments'}
          <ChevronDown className={cls('h-3 w-3 text-white/40 transition-transform', open && 'rotate-180')} />
        </button>
        <ConfirmDelete onConfirm={() => clear(tid)} question="Remove all?" className={SMALL} title="Remove every comment">
          Clear
        </ConfirmDelete>
        {notProven.length > 0 && (
          <button onClick={() => notProven.forEach((c) => remove(tid, c.id))} className={SMALL} title="Remove the security findings the agent could not show with a test">
            Drop {notProven.length} not proven
          </button>
        )}
        {toProve.length > 0 && (
          <button
            onClick={prove}
            disabled={waiting}
            title="The agent writes a failing test for each security finding and runs it, before anything is fixed. You see which ones are real."
            className="glass-chip ml-auto flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white/80 hover:text-white disabled:opacity-35"
          >
            <ShieldAlert className="h-3.5 w-3.5" /> Prove {toProve.length} security
          </button>
        )}
        <button
          onClick={send}
          disabled={waiting}
          title={running ? 'One message with every comment. The agent is busy: it gets it when this turn ends.' : 'One message with every comment'}
          className={cls('glass-chip flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-white/90 hover:text-white disabled:opacity-35', !toProve.length && 'ml-auto')}
        >
          <Send className="h-3.5 w-3.5" /> Send to agent
        </button>
      </div>
    </div>
  );
}
