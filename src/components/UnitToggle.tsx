import type { UsageReport } from '@shared/types';
import { useApp } from '../state/store';
import { GlassSegmented } from './glass/GlassSegmented';

// Dollars or tokens: one choice (settings.usageUnit) for the usage page, the share card and every line that says what
// was saved. Never picked: dollars, unless the span has tokens and no dollar figure at all (a local model, an agent
// whose prices nobody knows).

export type Unit = 'cost' | 'tokens';

export function useUnit(r?: UsageReport | null): Unit {
  const picked = useApp((s) => s.settings.usageUnit);
  return picked ?? (r && r.total.cost === 0 && r.savings.total === 0 && r.total.turns > 0 ? 'tokens' : 'cost');
}

export function UnitToggle({ unit }: { unit: Unit }) {
  const save = useApp((s) => s.saveSettings);
  return (
    <span data-unit-toggle={unit}>
      <GlassSegmented<Unit> size="xs" value={unit} onChange={(v) => void save({ usageUnit: v })} options={[{ value: 'cost', label: 'Dollars' }, { value: 'tokens', label: 'Tokens' }]} />
    </span>
  );
}
