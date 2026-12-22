import { useState } from 'react';
import type { Far } from '@shared/linked';
import { useApp } from '../state/store';
import { timeAgo } from '../lib/format';

// One Brain on two linked computers: the switch for one of them, on Computers and under Plugins, Linked computers.
// It runs once both ends have it on, so what this side waits for is said in words.

function line(c: Far): string {
  const b = c.brain!;
  if (!b.on) return c.sharesBrain ? `${c.name} wants to share. Turn it on to put both Brains together.` : 'Notes, lessons and what Kip remembers, the same on both.';
  if (c.online && (c.level ?? 1) < 2) return `Kip on ${c.name} is older. Update it there first.`;
  if (c.online && !c.sharesBrain) return `Waiting: turn it on on ${c.name} too.`;
  if (b.error && c.online) return b.error;
  const kept = b.held ? ` ${b.held} ${b.held === 1 ? 'note stays' : 'notes stay'} here: a key or token is in ${b.held === 1 ? 'it' : 'them'}.` : '';
  if (!b.at) return `Starting.${kept}`;
  return `Shared. ${b.took} ${b.took === 1 ? 'item' : 'items'} came from it, last looked ${timeAgo(new Date(b.at).toISOString())}.${kept}`;
}

export function ShareBrain({ c }: { c: Far }) {
  const toast = useApp((s) => s.toast);
  const [busy, setBusy] = useState(false);
  if (!c.brain) return null;
  const on = c.brain.on;
  const run = (p: Promise<void>): void => {
    setBusy(true);
    p.catch((e) => toast('warn', String((e as Error).message).replace(/^Error invoking remote method '[^']*': (Error: )?/, ''))).finally(() => setBusy(false));
  };
  return (
    <div data-share-brain={c.name} className="flex w-full items-center gap-3 text-xs">
      <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2" title="Both computers can then read all of the other's Brain. A note removed on one goes to the trash on the other. Turned off, each keeps what it has.">
        <input type="checkbox" className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-violet-400" checked={on} disabled={busy} onChange={(e) => run(window.krypt.link.brain(c.id, e.target.checked))} />
        <span className="min-w-0">
          <span className="font-semibold text-white/85">Share Kip&apos;s Brain</span>
          <span className={!on && c.sharesBrain ? 'block text-violet-200/90' : 'block text-white/50'}>{line(c)}</span>
        </span>
      </label>
      {on && c.sharesBrain && c.online && (
        <button disabled={busy} onClick={() => run(window.krypt.link.syncBrain(c.id))} className="shrink-0 rounded-lg border border-white/10 px-2 py-1 text-[11px] text-white/70 hover:bg-white/[0.05]">
          {busy ? 'Looking…' : 'Sync now'}
        </button>
      )}
    </div>
  );
}
