import { useEffect, useState } from 'react';
import type { SpeechModelState } from '@shared/types';

/** The languages Parakeet TDT 0.6b v3 lists on its own model page (read 2026-12-19), as two-letter codes. */
export const PARAKEET_LANGS = ['bg', 'hr', 'cs', 'da', 'nl', 'en', 'et', 'fi', 'fr', 'de', 'el', 'hu', 'it', 'lv', 'lt', 'mt', 'pl', 'pt', 'ro', 'sk', 'sl', 'es', 'sv', 'ru', 'uk'];
export const megabytes = (n: number): string => `${Math.round(n / 1_000_000)} MB`;

/** Parakeet's speech model as it stands, followed while it downloads. Null until read. */
export function useSpeechModel(): SpeechModelState | null {
  const [m, setM] = useState<SpeechModelState | null>(null);
  useEffect(() => {
    void window.krypt.speech.state().then(setM);
    return window.krypt.speech.on(setM);
  }, []);
  return m;
}
