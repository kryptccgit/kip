import { RefreshCcwDot, Bot, Compass, Cpu, Gauge, Keyboard, Layers, LayoutGrid, Palette, Plug, Puzzle, Route, ShieldCheck, SlidersHorizontal, Smartphone, Sparkles, SquareTerminal, Variable, type LucideIcon } from 'lucide-react';
import type { SettingsTab } from '../state/store';
import { PlateIcon } from './PlateIcon';

// Every page of HubPage.tsx. The Overview and the search read NAV: add a section here and both show it.
// The pages with an icon of their own on the sidebar's rail (RAIL_PAGES) open as whole pages, with no list beside
// them; Settings' own list (LIST) is what is left. Only Models is in both places.

export type HubId = SettingsTab | 'plugins';
export interface HubItem {
  id: HubId;
  label: string;
  icon: LucideIcon;
  /** The line under the page's title. */
  note: string;
}
export const OVERVIEW: HubItem = { id: 'overview', label: 'Overview', icon: LayoutGrid, note: 'Everything at a glance. Click a line to change it, or search for a setting by name.' };
export const NAV: Array<{ group: string; items: HubItem[] }> = [
  {
    group: 'Add-ons',
    items: [
      { id: 'plugins', label: 'Plugins', icon: Puzzle, note: '' },
      { id: 'connectors', label: 'Connectors', icon: Plug, note: 'Tools your agents can call: MCP servers, Chrome, the preview, browser profiles.' },
      // Two ids from before the names changed (2026-12-19): `templates` is the Agents page (the person's own
      // agents), `agents` is the programs that run a thread. Every openSettings('agents') still means the programs.
      { id: 'templates', label: 'Agents', icon: Bot, note: 'Your own agents: a name, instructions, a model, a mode and skills. Start a thread as one.' },
      { id: 'repings', label: 'Repings', icon: RefreshCcwDot, note: 'A loop with a driver: it briefs the workers, checks what they did and sends them back, round after round, until the job is done.' },
      { id: 'plates', label: 'Boilerplate', icon: PlateIcon, note: 'What a job starts with: an opening message with blanks to fill in, and files for the project folder. Write one or load it from any text file.' },
      { id: 'agents', label: 'Agent programs', icon: SquareTerminal, note: 'The coding agents that can run a thread, and their sign-ins: Codex, Gemini CLI, Copilot, OpenCode, Claude Code and more.' },
    ],
  },
  {
    group: 'Models',
    items: [
      { id: 'models', label: 'Models', icon: Cpu, note: 'Models and their keys: free ones, ones on this computer, OpenAI, Claude, OpenRouter and other hosted ones.' },
      { id: 'auto', label: 'Auto model', icon: Route, note: 'How each message is sent to a cheaper or a stronger model.' },
      { id: 'tokens', label: 'Token use', icon: Gauge, note: 'What every request carries: tools, skills, long conversations, idle agents.' },
    ],
  },
  {
    group: 'Safety',
    items: [{ id: 'rules', label: 'Rules and limits', icon: ShieldCheck, note: 'What agents may do without asking, what stops a run, and what it may spend.' }],
  },
  {
    group: 'Away',
    items: [{ id: 'phone', label: 'Phone and bots', icon: Smartphone, note: 'Talk to Kip, answer approvals and follow threads from your phone, Telegram or Discord.' }],
  },
  {
    group: 'App',
    items: [
      { id: 'general', label: 'General', icon: SlidersHorizontal, note: 'Defaults for new threads, voice, notifications, updates and the kip command.' },
      { id: 'overlays', label: 'Overlays', icon: Layers, note: "What the app draws over the rest of your screen: Kip's island, floating Kip, the thread dock and the command center." },
      { id: 'env', label: 'Env variables', icon: Variable, note: 'Variables every thread, agent and terminal starts with, in every project.' },
      // The id is from when the page held the look alone (it was called Appearance).
      { id: 'appearance', label: 'Customize', icon: Palette, note: 'Make it yours: profiles, backdrops, colours, layout, home screens, text and your own CSS.' },
      { id: 'kip', label: 'Kip', icon: Sparkles, note: 'What Kip remembers, his standing jobs and his task list.' },
      { id: 'keys', label: 'Keyboard', icon: Keyboard, note: 'Every shortcut, and your own keys for them.' },
    ],
  },
];
export const ITEMS: HubItem[] = [OVERVIEW, ...NAV.flatMap((g) => g.items)];
/** The pages a sentence may name as "Settings, X", so the words can open them. A fixed list: a website has settings too. */
const NAMED = new Map<string, SettingsTab>([
  ...ITEMS.flatMap((i): Array<[string, SettingsTab]> => (i.id === 'plugins' || i.id === 'overview' ? [] : [[i.label, i.id]])),
  ['Rules', 'rules'],
  ['Keys', 'keys'],
  ['Appearance', 'appearance'],
]);
const NAMED_RE = new RegExp(`(Settings, (?:${[...NAMED.keys()].sort((a, b) => b.length - a.length).join('|')})\\b)`);
/** A text cut at every settings page it names: `tab` on the pieces that are one. */
export const settingsLinks = (text: string): Array<{ text: string; tab?: SettingsTab }> => text.split(NAMED_RE).filter(Boolean).map((t) => ({ text: t, tab: t.startsWith('Settings, ') ? NAMED.get(t.slice(10)) : undefined }));
/** Pages the rail opens (Sidebar.tsx): each fills the pane, without Settings' list. */
export const RAIL_PAGES: HubId[] = ['plugins', 'templates', 'repings', 'plates', 'connectors', 'overlays'];
const pick = (...ids: HubId[]): HubItem[] => ids.map((id) => ITEMS.find((i) => i.id === id)).filter((i): i is HubItem => !!i);
/**
 * Settings' own list: every section the rail has no icon for, and Models. Its icon waits behind the rail's dots, and
 * many messages send people to "Settings, Models": it has to be there by that name.
 */
export const LIST: Array<{ group: string; items: HubItem[] }> = [
  { group: 'Threads', items: pick('models', 'agents', 'auto', 'tokens') },
  { group: 'Safety', items: pick('rules') },
  { group: 'Away', items: pick('phone') },
  { group: 'App', items: pick('general', 'env', 'appearance', 'kip', 'keys') },
];
export const itemOf = (id: HubId): HubItem => ITEMS.find((i) => i.id === id) ?? OVERVIEW;

// Simple (src/lib/simple.ts): one guided page in the Overview's place, and the few pages people look for by name.
// The rest stay reachable from the guided page's links, with a way back.
export const SIMPLE_HOME: HubItem = { id: 'overview', label: 'Your settings', icon: Compass, note: 'The choices that matter, explained. Pick one and it is saved.' };
export const SIMPLE_NAV: Array<{ group: string; items: HubItem[] }> = [
  {
    group: 'More',
    items: pick('models', 'appearance', 'phone', 'kip'),
  },
];
