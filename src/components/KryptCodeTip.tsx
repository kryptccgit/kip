import { useState } from 'react';
import { X } from 'lucide-react';
import type { Item, ThreadMeta } from '@shared/types';
import { goesAlong } from '../lib/hold';
import { useApp } from '../state/store';

/** Krypt Code's id among the agents (shared/presets.ts). */
const KRYPT_CODE = 'kryptcode';
const NONE: Item[] = [];
// Closed with the X: gone for that refusal, in every pane, until the app restarts.
const closed = goesAlong<true>('code-tip');

/** The refusal card of the turn the thread is on: the latest one with no message from the person after it. */
function lastDeclined(items: Item[]): string | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'user') return null;
    if (it.kind === 'notice' && it.refusal) return it.id;
  }
  return null;
}

/**
 * After a model's provider declined a reply (electron/safeguard.ts), one line above the message box pointing at
 * Krypt Code, Krypt's own agent, and kept to that one short line. Krypt Code declines
 * requests too, so the line never says or hints at a different answer. Not shown on a Krypt Code thread, nor once the
 * person has turned it off (Settings, General).
 */
export function KryptCodeTip({ meta }: { meta: ThreadMeta }) {
  const items = useApp((s) => s.views[meta.id]?.items) ?? NONE;
  const on = useApp((s) => s.settings.kryptCodeTip !== false);
  const agent = useApp((s) => s.providers.find((p) => p.id === KRYPT_CODE));
  const [, redraw] = useState(0);
  const id = on && meta.provider !== KRYPT_CODE ? lastDeclined(items) : null;
  if (!id || closed.has(id)) return null;
  const link = 'rounded-md px-2 py-1 text-white/70 hover:bg-white/10 hover:text-white';
  return (
    <div role="note" data-krypt-code-tip className="glass-card mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-3 py-2 text-xs">
      <div className="min-w-0 flex-1">
        <span className="font-semibold text-white">Consider checking out Krypt Code.</span>{' '}
        <span className="text-krypt-muted">Krypt&apos;s own coding agent.</span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <button onClick={() => void window.krypt.openExternal('https://krypt.cc')} className="rounded-md bg-krypt-purple/20 px-2.5 py-1 font-semibold text-white hover:bg-krypt-purple/30">
          See Krypt Code
        </button>
        {!agent?.enabled && (
          <button onClick={() => useApp.getState().openSettings('agents')} className={link} title="Settings, Agent programs: turn it on once it is installed">
            Set it up
          </button>
        )}
        <button onClick={() => void useApp.getState().saveSettings({ kryptCodeTip: false })} className={link} title="Turn this line off. Settings, General brings it back.">
          Don&apos;t show again
        </button>
        <button
          onClick={() => {
            closed.set(id, true);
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
