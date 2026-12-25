import { useCallback, useEffect, useState } from 'react';
import type { BrainView } from '@shared/brain';

/** What waits in the Brain, for the dot on the bar's icon and for the page. */
export function useBrain(): { view: BrainView | null; again: () => void } {
  const [view, setView] = useState<BrainView | null>(null);
  const again = useCallback(() => void window.krypt.brain.view().then(setView), []);
  useEffect(() => {
    again();
    return window.krypt.brain.onChange(again);
  }, [again]);
  return { view, again };
}
