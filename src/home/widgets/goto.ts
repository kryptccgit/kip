import { Activity, Brain, FolderPlus, Gauge, Import, KanbanSquare, MessageSquarePlus, MonitorSmartphone, NotebookPen, Puzzle, Search, Server, Settings, Smile, Workflow, Zap, type LucideIcon } from 'lucide-react';
import { ITEMS } from '../../components/hubNav';
import { newThreadProject } from '../../lib/newThread';
import { useApp, type SettingsTab } from '../../state/store';

// Where the buttons of the "Quick buttons" and "App pages" widgets go, by the ids their options keep.

export interface Goto {
  id: string;
  name: string;
  note?: string;
  icon: LucideIcon;
  run: () => unknown;
}
const s = useApp.getState;
const autos = (tab: 'all' | 'workflows') => (): void => {
  s().setAutomationsTab(tab);
  s().setShowAutomations(true);
};
const search = { icon: Search, run: () => s().setShowPalette(true) };
const board = { id: 'board', name: 'Board', note: 'Every thread by what it is doing', icon: KanbanSquare, run: () => s().setShowBoard(true) };
const automations = { id: 'automations', name: 'Automations', icon: Zap, run: autos('all') };
const activity = { name: 'Activity and usage', icon: Activity, run: () => s().setShowActivity(true) };

export const ACTIONS: Goto[] = [
  { id: 'folder', name: 'Open a folder', icon: FolderPlus, run: () => s().addProject() },
  { id: 'kip', name: 'Ask Kip', icon: Smile, run: () => s().openKip() },
  { id: 'tune', name: 'Tune my setup', note: 'Find the cheapest settings that still work on your own model', icon: Gauge, run: () => useApp.setState({ showTune: {} }) },
  {
    id: 'thread',
    name: 'New thread',
    note: 'In your first project, or a scratch chat when there is none',
    icon: MessageSquarePlus,
    run: () => {
      const pid = newThreadProject(s());
      return pid ? s().newThread(pid) : s().newScratch();
    },
  },
  { id: 'scratch', name: 'Scratch chat', note: 'A chat in an empty folder of its own', icon: NotebookPen, run: () => s().newScratch() },
  { ...search, id: 'palette', name: 'Search' },
  board,
  automations,
  { ...activity, id: 'usage', name: 'Usage' },
];

export const PAGES: Goto[] = [
  board,
  automations,
  { id: 'workflows', name: 'Workflows', icon: Workflow, run: autos('workflows') },
  { ...activity, id: 'activity' },
  { id: 'brain', name: 'Brain', icon: Brain, run: () => s().setShowBrain(true) },
  { ...search, id: 'search', name: 'Search and actions' },
  ...ITEMS.map((i): Goto => {
    if (i.id === 'plugins') return { id: i.id, name: i.label, icon: Puzzle, run: () => s().openPlugins() };
    if (i.id === 'overview') return { id: 'settings', name: 'Settings', icon: Settings, run: () => s().openSettings('overview') };
    const tab: SettingsTab = i.id;
    return { id: tab, name: i.label, note: i.note, icon: i.icon, run: () => s().openSettings(tab) };
  }),
  { id: 'servers', name: 'Running servers', icon: Server, run: () => s().setShowServers(true) },
  { id: 'import', name: 'Import chats', icon: Import, run: () => s().setShowImport(true) },
  { id: 'computers', name: 'Computers', note: 'Your other computers, once they are linked', icon: MonitorSmartphone, run: () => s().setShowComputers(true) },
];
