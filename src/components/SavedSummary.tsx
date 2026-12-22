import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { UsageReport } from '@shared/types';
import { useApp } from '../state/store';
import { ShareSavingsButton } from './ShareSavings';
import { smallUsd } from '../lib/format';
import { cash } from '../lib/screen';
import { useUnit } from './UnitToggle';

// One line of what the app saved in the last 30 days, for the settings pages that change how much is spent.
// The figures are the usage page's own (usage.report); its button opens that page.

const money = (n: number): string => cash(n >= 1000 ? `$${Math.round(n).toLocaleString()}` : n >= 1 ? `$${n.toFixed(2)}` : smallUsd(n));
const tokens = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));

export function SavedSummary() {
  const [r, setR] = useState<UsageReport | null>(null);
  useEffect(() => void window.krypt.usageReport(30).then(setR), []);
  const tok = useUnit(r) === 'tokens';
  if (!r) return null;
  const sv = r.savings;
  const without = r.total.cost + sv.total;
  const all = r.total.input + r.total.output + r.total.cacheRead + r.total.cacheWrite;
  return (
    <div className="glass-card mb-5 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-2xl px-5 py-4">
      <div className="shrink-0">
        <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-krypt-muted">{tok ? 'Tokens saved in 30 days' : 'Saved in 30 days'}</div>
        <div className="mt-0.5 text-3xl font-bold tracking-tight text-white">{tok ? tokens(sv.tokens.total) : money(sv.total)}</div>
      </div>
      <div className="min-w-[12rem] flex-1 text-xs leading-relaxed text-white/60">
        {r.total.turns === 0 ? (
          'Nothing counted yet. Every turn from now on is counted, and so is what these settings save.'
        ) : (
          <>
            {!tok && without > 0 && <span className="font-semibold text-white">{Math.round((sv.total / without) * 100)}% less</span>}
            {!tok && without > 0 && ` than ${money(without)} for the same work. `}
            {tokens(all)} tokens used in {r.total.turns.toLocaleString()} {r.total.turns === 1 ? 'turn' : 'turns'}
            {sv.trimTokens > 0 ? `, ${tokens(sv.trimTokens)} of tool output kept out by Trim` : ''}.
          </>
        )}
      </div>
      <div className="flex shrink-0 gap-2">
        <ShareSavingsButton r={r} days={30} />
        <button
          onClick={() => useApp.getState().setShowActivity(true)}
          className="flex shrink-0 items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/10 hover:text-white"
        >
          See where <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
