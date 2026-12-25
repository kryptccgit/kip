import { useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { Item, ThreadMeta } from '@shared/types';
import { FRESH_AT, FRESH_AGAIN } from '@shared/tokenPresets';
import { KIP } from '@shared/types';
import { goesAlong } from '../lib/hold';
import { useApp } from '../state/store';

const NONE: Item[] = [];
// Closed with the X: the size the thread had then. The line comes back once it has grown well past that.
const closed = goesAlong<number>('fresh-tip');

const k = (n: number): string => `${Math.round(n / 1000)}k`;

/**
 * Fresh thread offer (Plugins, Spend less): once a thread is long and its turn is over, one line above the message
 * box offers to carry on in a new thread with a short note. Every step of a long thread reads all of it again; a
 * new thread starts from the note. It is the person's choice: nothing is sent, and the old thread stays as it is.
 * Not on Kip, a side chat, a teammate, a review, or a thread in its own worktree (the new one would not be in it).
 */
export function FreshTip({ meta }: { meta: ThreadMeta }) {
  const on = useApp((s) => s.settings.freshOffer !== false);
  const running = useApp((s) => !!s.views[meta.id]?.running);
  const items = useApp((s) => s.views[meta.id]?.items) ?? NONE;
  const fresh = useApp((s) => s.freshThread);
  const [busy, setBusy] = useState(false);
  const [, redraw] = useState(0);
  const used = meta.context?.used ?? 0;
  const last = items[items.length - 1];
  const fits = on && !running && used >= FRESH_AT && meta.projectId !== KIP && !meta.side && !meta.crew && !meta.reviewOf && !meta.worktree && !meta.scan;
  // Only between turns: the last thing in the thread is a finished turn (or what the app said after it).
  const idle = !!last && (last.kind === 'result' || last.kind === 'notice');
  const shut = closed.get(meta.id);
  if (!fits || !idle || (shut !== undefined && used < shut + FRESH_AGAIN)) return null;
  const link = 'rounded-md px-2 py-1 text-white/70 hover:bg-white/10 hover:text-white';
  return (
    <div role="note" data-fresh-tip className="glass-card mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2 text-xs">
      <div className="min-w-0 flex-1">
        <span className="font-semibold text-white">This thread reads about {k(used)} tokens again on every step.</span>{' '}
        <span className="text-krypt-muted">A new job costs less in a new thread.</span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void fresh(meta.id).finally(() => setBusy(false));
          }}
          title="Opens a new thread on the same agent and puts a short note of where this one stands in its message box. The text model writes the note. Nothing is sent until you send it."
          className="flex items-center gap-1.5 rounded-md bg-krypt-purple/20 px-2.5 py-1 font-semibold text-white hover:bg-krypt-purple/30 disabled:opacity-60"
        >
          {busy && <Loader2 className="h-3 w-3 animate-spin" />}
          {busy ? 'Writing the note' : 'New thread with a note'}
        </button>
        <button onClick={() => void useApp.getState().saveSettings({ freshOffer: false })} className={link} title="Turn this line off. Plugins, Fresh thread offer brings it back.">
          Don&apos;t show again
        </button>
        <button
          onClick={() => {
            closed.set(meta.id, used);
            redraw((n) => n + 1);
          }}
          className="rounded-md p-1 text-white/45 hover:bg-white/10 hover:text-white"
          title="Close"
          aria-label="Close"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
