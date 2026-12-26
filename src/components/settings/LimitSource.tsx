import { useEffect, useState } from 'react';
import type { LimitSourceView } from '@shared/types';
import { Toggle } from '../ui';

// One list for every card that shows a row: read once, shared, and kept in step when a row is switched.
let known: LimitSourceView[] | null = null;
const subs = new Set<(l: LimitSourceView[]) => void>();
const put = (l: LimitSourceView[]): void => {
  known = l;
  for (const f of subs) f(l);
};

/**
 * "Show its limits in the sidebar", on the card of an agent or service whose own usage limits the app can read
 * (electron/agentlimits.ts). On unless the person turns it off, and it says what is read. Nothing is drawn for an
 * agent with no such source.
 */
export function LimitSource({ id }: { id: string }) {
  const [list, setList] = useState<LimitSourceView[] | null>(known);
  useEffect(() => {
    subs.add(setList);
    // Also for an account added since the list was read.
    if (!known?.some((x) => x.id === id)) void window.krypt.limitSources().then(put);
    return () => void subs.delete(setList);
  }, [id]);
  const s = list?.find((x) => x.id === id);
  if (!s) return null;
  return (
    <div data-limit-source={s.id} className="flex items-start justify-between gap-4 rounded-xl border border-white/[0.08] px-3 py-2.5">
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-white/85">Show its limits in the sidebar</span>
        <span className="mt-0.5 block text-[11px] leading-relaxed text-white/45">{s.what}</span>
      </span>
      <Toggle on={s.on} onChange={(v) => void window.krypt.setLimitSource(s.id, v).then(put)} />
    </div>
  );
}
