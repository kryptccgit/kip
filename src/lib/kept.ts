import { useApp } from '../state/store';

/** How a key typed here is kept, in words that are true on this computer: Linux without a keyring encrypts nothing (electron/secrets.ts). */
export const kept = (): string => (useApp.getState().keysPlain ? 'Kept on this computer without encryption, because it has no keyring' : 'Kept encrypted on this computer');

/** A plugin's setup step (shared/plugins.ts) with the same correction. */
export const keptIn = (text: string): string => (useApp.getState().keysPlain ? text.replace('is kept encrypted on this computer', 'is kept on this computer without encryption (it has no keyring)') : text);
