// The app's keyboard shortcuts: one list, their defaults, and the helpers every
// handler and every hint goes through. Settings keep only what the person
// changed (settings.keys: action id -> combination); the rest come from here.
//
// A combination is written "Ctrl+Shift+K": modifiers in that order (Ctrl, Alt,
// Shift), then one key. Ctrl also means Cmd on a Mac, as the handlers always
// took either. The island's Ctrl+Alt+K is a global shortcut in the main
// process and is not in this list.

export type KeyActionId =
  | 'palette'
  | 'newThread'
  | 'settings'
  | 'board'
  | 'streamer'
  | 'nextProfile'
  | 'editHome'
  | 'changes'
  | 'preview'
  | 'live'
  | 'terminal'
  | 'find'
  | 'recentThread'
  | 'recentThreadBack'
  | 'send'
  | 'sendOther'
  | 'stash'
  | 'recallPrev'
  | 'recallNext'
  | 'dictate'
  | 'stop'
  | 'allow'
  | 'deny';

export type KeyGroup = 'Anywhere' | 'Message box' | 'Thread';

export interface KeyAction {
  id: KeyActionId;
  group: KeyGroup;
  label: string;
  note?: string;
  /** The combination it ships with. */
  combo: string;
  /** Added after people had picked keys of their own: it gives way to any of theirs on the same combination. */
  yields?: boolean;
  /** Fires while a text field has the focus: a bare letter would get in the way of typing. */
  typing: boolean;
}

export const KEY_ACTIONS: KeyAction[] = [
  { id: 'palette', group: 'Anywhere', label: 'Search and actions', note: 'Jump to a thread or run an action.', combo: 'Ctrl+K', typing: true },
  { id: 'newThread', group: 'Anywhere', label: 'New thread', note: 'In the project of the thread on screen.', combo: 'Ctrl+N', typing: true },
  { id: 'find', group: 'Anywhere', label: 'Find in thread', note: 'Search your messages and the agent’s text in the thread on screen.', combo: 'Ctrl+F', typing: true },
  { id: 'changes', group: 'Anywhere', label: 'Changes panel', combo: 'Ctrl+D', typing: true },
  { id: 'preview', group: 'Anywhere', label: 'Preview panel', combo: 'Ctrl+P', typing: true },
  { id: 'live', group: 'Anywhere', label: 'Live panel', note: 'What the AI is doing, as it happens.', combo: 'Ctrl+Alt+L', typing: true, yields: true },
  { id: 'terminal', group: 'Anywhere', label: 'Terminal', combo: 'Ctrl+`', typing: true },
  { id: 'settings', group: 'Anywhere', label: 'Settings', combo: 'Ctrl+,', typing: true },
  { id: 'recentThread', group: 'Anywhere', label: 'Previous thread', note: 'The thread you were on before. Hold Ctrl and press Tab again to go further back; let go to open it.', combo: 'Ctrl+Tab', typing: true },
  { id: 'recentThreadBack', group: 'Anywhere', label: 'Previous thread, the other way', combo: 'Ctrl+Shift+Tab', typing: true },
  { id: 'board', group: 'Anywhere', label: 'Board', note: 'Every thread by what it is doing: working, needs you, done, failed.', combo: 'Ctrl+B', typing: true },
  { id: 'streamer', group: 'Anywhere', label: 'Streamer mode', note: 'Hides your name, mail, addresses and keys in the whole app. Press it again to turn it off.', combo: 'Ctrl+Shift+H', typing: true },
  { id: 'nextProfile', group: 'Anywhere', label: 'Next profile', note: 'Swaps to your next profile: look, home screens and layout.', combo: 'Ctrl+Alt+P', typing: true, yields: true },
  { id: 'editHome', group: 'Anywhere', label: 'Edit home screen', note: 'Move, size, add and remove its widgets. Press it again when you are done.', combo: 'Ctrl+Alt+E', typing: true, yields: true },
  { id: 'send', group: 'Message box', label: 'Send', note: 'While the agent works: queue or steer, whichever Settings says.', combo: 'Enter', typing: true },
  { id: 'sendOther', group: 'Message box', label: 'Send the other way', note: 'While the agent works: steer instead of queue, or the reverse.', combo: 'Alt+Enter', typing: true },
  { id: 'stash', group: 'Message box', label: 'Stash the draft', note: 'Puts the draft aside and clears the box. With an empty box, the newest stashed draft comes back.', combo: 'Ctrl+S', typing: true },
  { id: 'recallPrev', group: 'Message box', label: 'Earlier message', note: 'With the box empty or the caret on the first line.', combo: 'Up', typing: true },
  { id: 'recallNext', group: 'Message box', label: 'Later message', note: 'Ends at the draft you had.', combo: 'Down', typing: true },
  { id: 'dictate', group: 'Message box', label: 'Voice input', note: 'Starts and stops dictation.', combo: 'Ctrl+Shift+Space', typing: true },
  { id: 'stop', group: 'Thread', label: 'Stop the turn', combo: 'Esc', typing: true },
  { id: 'allow', group: 'Thread', label: 'Allow the pending approval', note: 'When no text field has the focus.', combo: 'Y', typing: false },
  { id: 'deny', group: 'Thread', label: 'Deny the pending approval', note: 'When no text field has the focus.', combo: 'N', typing: false },
];

export type KeyOverrides = Record<string, string> | undefined;

const BY_ID = new Map<string, KeyAction>(KEY_ACTIONS.map((a) => [a.id, a]));

/** What a key press needs to be read: a KeyboardEvent, or React's copy of one. */
export interface KeyPress {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  getModifierState?(key: string): boolean;
}

/** Keys that Shift or Alt turn into another character: read from where they sit on the keyboard instead. */
const BY_CODE: Record<string, string> = {
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
};

const NAMED: Record<string, string> = {
  Escape: 'Esc',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  ' ': 'Space',
  Spacebar: 'Space',
};

const MODIFIERS = new Set(['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'OS', 'Dead', 'Unidentified', 'Process']);

/** The key of a press, by the name combinations use: "K", "Enter", "Esc", "Up", "Space", "`". Null for a modifier alone. */
export function keyName(e: KeyPress): string | null {
  // Autofill, text expanders and some dictation tools send a press with no key at all (a user's log, 2026-12-26).
  if (!e.key || MODIFIERS.has(e.key)) return null;
  if (e.code === 'Space') return 'Space';
  if (NAMED[e.key]) return NAMED[e.key];
  // A layout with no Latin letters (Russian, Greek, Hebrew, Arabic) gives its own letter even with Ctrl held:
  // read the key's place instead, so Ctrl+K is the same key there. A Latin layout's own letters (é, ö, ğ)
  // and every plain Latin key still follow the layout.
  if (/\p{L}/u.test(e.key) && !/[\p{Script=Latin}\p{Script=Common}]/u.test(e.key)) {
    if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
    if (BY_CODE[e.code]) return BY_CODE[e.code];
  }
  if (e.key.length === 1) {
    // Shift+, is "<" and Alt+K is another letter on a Mac: the key's own place says which key it was.
    if (e.shiftKey || e.altKey) {
      if (/^Key[A-Z]$/.test(e.code)) return e.code.slice(3);
      if (/^Digit\d$/.test(e.code)) return e.code.slice(5);
      if (BY_CODE[e.code]) return BY_CODE[e.code];
    }
    return e.key.toUpperCase();
  }
  // Enter, Tab, Backspace, Delete, Home, End, PageUp, PageDown, F1 to F12…
  return e.key;
}

/** The combination a key press makes, or null for a modifier on its own. */
export function comboOf(e: KeyPress): string | null {
  const key = keyName(e);
  if (!key) return null;
  return `${e.ctrlKey || e.metaKey ? 'Ctrl+' : ''}${e.altKey ? 'Alt+' : ''}${e.shiftKey ? 'Shift+' : ''}${key}`;
}

/** The combination an action is on now: the person's, or the default. Empty for an unknown action, and for a default that gave way to the person's own. */
export function bindingOf(action: string, overrides?: KeyOverrides): string {
  const mine = overrides?.[action];
  if (typeof mine === 'string' && mine) return mine;
  const a = BY_ID.get(action);
  if (!a || (a.yields && Object.entries(overrides ?? {}).some(([id, combo]) => combo === a.combo && BY_ID.has(id)))) return '';
  return a.combo;
}

/** The Keys tab is waiting for a combination: nothing else acts on the keyboard meanwhile. */
let capturing = false;
export function setCapturing(on: boolean): void {
  capturing = on;
}

/** Is this key press the one the action is bound to? */
export function matchKey(e: KeyPress, action: KeyActionId, overrides?: KeyOverrides): boolean {
  if (capturing) return false;
  const want = bindingOf(action, overrides);
  return !!want && comboOf(e) === want && !(want === BY_ID.get(action)?.combo && typesWithAltGr(e));
}

/**
 * AltGr arrives as Ctrl and Alt, and on many keyboards it types: AltGr+E is a euro sign. Such a press is the letter, not
 * a shortcut the app shipped on Ctrl+Alt. One the person picked themselves stays theirs.
 */
function typesWithAltGr(e: KeyPress): boolean {
  return !!e.getModifierState?.('AltGraph') && e.key?.length === 1 && e.key.toUpperCase() !== keyName(e);
}

/**
 * Off a Mac the terminal and the app share Ctrl. The panel shortcuts give way there while they are Ctrl and a letter:
 * Ctrl+D ends the shell's input, Ctrl+P is its last command, Ctrl+F pages in programs. The other app-wide ones win.
 */
export function shellKeeps(action: KeyActionId, overrides?: KeyOverrides): boolean {
  return (action === 'find' || action === 'changes' || action === 'preview') && /^Ctrl\+[A-Z]$/.test(bindingOf(action, overrides));
}

/** Pressed in the terminal: is this one of the app's own shortcuts, not the shell's? Ctrl+C and Ctrl+V never are. */
export function winsInTerminal(e: KeyPress, overrides?: KeyOverrides): boolean {
  const combo = comboOf(e);
  if (!combo || combo === 'Ctrl+C' || combo === 'Ctrl+V') return false;
  return KEY_ACTIONS.some((a) => a.group === 'Anywhere' && !shellKeeps(a.id, overrides) && matchKey(e, a.id, overrides));
}

/**
 * A combination as a hint shows it. On a Mac, Ctrl reads Cmd (either works), but not before Tab or `: macOS keeps
 * Cmd+Tab for switching apps and Cmd+` for switching windows.
 */
export function showCombo(combo: string, mac = false): string {
  return mac ? combo.replace(/^Ctrl\+(?!(?:Alt\+)?(?:Shift\+)?(?:Tab|`)$)/, 'Cmd+') : combo;
}

/** The shortcut that opens Kip's island (SHORTCUT in electron/island.ts), as the person reads it. */
export const islandKey = (mac = false): string => (mac ? 'Cmd+Option+K' : 'Ctrl+Alt+K');

/** The current binding of an action, for a hint. */
export function keyLabel(action: KeyActionId, overrides?: KeyOverrides, mac = false): string {
  return showCombo(bindingOf(action, overrides), mac);
}

/** Why an action can't take this combination, or null when it can. */
export function comboProblem(action: KeyActionId, combo: string): string | null {
  const a = BY_ID.get(action);
  if (!a) return 'Unknown shortcut.';
  const parts = combo.split('+');
  // "Ctrl++" is Ctrl with the plus key.
  const key = combo.endsWith('++') || combo === '+' ? '+' : parts[parts.length - 1];
  const strong = combo.startsWith('Ctrl+') || combo.includes('Alt+');
  if (a.typing && !strong && (key.length === 1 || key === 'Space' || key === 'Backspace' || key === 'Delete')) return 'That would get in the way of typing. Add Ctrl or Alt.';
  if (a.typing && !strong && key === 'Tab') return 'Tab moves between fields. Add Ctrl or Alt.';
  return null;
}

/** Other actions on the same combination as this one, by label. */
export function conflictsOf(action: KeyActionId, overrides?: KeyOverrides): string[] {
  const mine = bindingOf(action, overrides);
  if (!mine) return [];
  return KEY_ACTIONS.filter((a) => a.id !== action && bindingOf(a.id, overrides) === mine).map((a) => a.label);
}

/** The overrides with one action set to a combination: a default is not stored, unless it is taken from another action. */
export function withBinding(overrides: KeyOverrides, action: KeyActionId, combo: string | null): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(overrides ?? {})) if (BY_ID.has(k) && k !== action && typeof v === 'string' && v) next[k] = v;
  if (combo && combo !== bindingOf(action, next)) next[action] = combo;
  return next;
}
