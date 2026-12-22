// The command center's shortcut (electron/center.ts). It is taken for the whole computer, so it is one of a short
// list and never free text: a saved value that is not on the list falls back to the first.

export const CENTER_KEYS = ['CommandOrControl+Alt+Space', 'CommandOrControl+Shift+Space', 'Alt+Shift+Space', 'CommandOrControl+Alt+J', 'CommandOrControl+Alt+Enter'] as const;

export const centerKey = (k: unknown): string => ((CENTER_KEYS as readonly string[]).includes(k as string) ? (k as string) : CENTER_KEYS[0]);

/** The shortcut as the person reads it: Ctrl+Alt+Space, and Cmd+Option+Space on a Mac. */
export const centerKeyText = (k: string, mac = false): string => (mac ? centerKey(k).replace('CommandOrControl', 'Cmd').replace('Alt', 'Option') : centerKey(k).replace('CommandOrControl', 'Ctrl'));
