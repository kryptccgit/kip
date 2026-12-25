import { classicWidgets, lay, type HomeScreen, type Widget } from '@shared/profile';

export { HomeThumb } from './HomeThumb';

// Home screens to start from, laid out for the canvas's 24 columns. Each fits a middling window without scrolling far,
// and none names a project, a model or a service: a template has to be right for whoever picks it.

export interface HomeTemplate {
  id: string;
  name: string;
  /** What it is for, for the picker. */
  note: string;
  widgets: Widget[];
}

/** The app's own home card as widgets, and `lay`: shared/profile.ts, where Kip's tools need them too. */
export { classicWidgets };

export const HOME_TEMPLATES: HomeTemplate[] = [
  { id: 'blank', name: 'Blank', note: 'Nothing on it. Build your own.', widgets: [] },
  { id: 'focus', name: 'Focus', note: 'A clock and the message box.', widgets: lay(['clock', 8, 3, 8, 5], ['ask', 5, 9, 14, 7]) },
  {
    id: 'minimal',
    name: 'Minimal',
    note: 'One line, the box, three buttons.',
    widgets: lay(['title', 5, 4, 14, 3, { align: 'center' }], ['ask', 5, 7, 14, 7], ['actions', 5, 14, 14, 2]),
  },
  {
    id: 'dashboard',
    name: 'Dashboard',
    note: 'Your threads on the left, your numbers on the right.',
    widgets: lay(
      ['title', 0, 0, 14, 3],
      ['clock', 18, 0, 6, 3],
      ['ask', 0, 3, 14, 7],
      ['pickup', 0, 10, 14, 12],
      ['status', 14, 3, 5, 4],
      ['brain', 19, 3, 5, 4],
      ['usage', 14, 7, 5, 6],
      ['limits', 19, 7, 5, 6],
      ['chart', 14, 13, 10, 9],
    ),
  },
  {
    id: 'mission',
    name: 'Mission control',
    note: 'What works, what waits, what runs next and what is left.',
    widgets: lay(
      ['status', 0, 0, 7, 5],
      ['limits', 7, 0, 10, 5],
      ['usage', 17, 0, 7, 5],
      ['threads', 0, 5, 8, 17, { count: 12 }],
      ['chart', 8, 5, 16, 9],
      ['automations', 8, 14, 7, 8],
      ['ask', 15, 14, 9, 8],
    ),
  },
  {
    id: 'workbench',
    name: 'Workbench',
    note: 'Folders first, then the threads in them.',
    widgets: lay(
      ['projects', 0, 0, 24, 6, { count: 12 }],
      ['ask', 0, 6, 14, 7],
      ['threads', 14, 6, 10, 17, { count: 12 }],
      ['automations', 0, 13, 8, 10],
      ['brain', 8, 13, 6, 5],
      ['status', 8, 18, 6, 5],
    ),
  },
  {
    id: 'personal',
    name: 'Personal',
    note: 'Clock, calendar, a note, a list and your links.',
    widgets: lay(
      ['title', 0, 0, 16, 3],
      ['clock', 17, 0, 7, 4],
      ['ask', 0, 3, 16, 7],
      ['calendar', 17, 4, 7, 9],
      ['note', 0, 10, 8, 8],
      ['todo', 8, 10, 8, 8],
      ['links', 0, 18, 16, 3],
      ['timer', 17, 13, 7, 8],
    ),
  },
  {
    id: 'studio',
    name: 'Studio',
    note: 'A big picture of yours, Kip and your links.',
    widgets: lay(
      ['image', 0, 0, 14, 16],
      ['kip', 16, 0, 6, 6],
      ['ask', 14, 6, 10, 7],
      ['links', 14, 13, 10, 3],
      ['threads', 0, 16, 14, 8],
      ['pages', 14, 16, 10, 4],
      ['clock', 14, 20, 10, 4],
    ),
  },
];

/** A template as a home screen, its pieces its own. */
export const fromTemplate = (t: HomeTemplate): Pick<HomeScreen, 'name' | 'kind' | 'widgets'> => ({ name: t.id === 'blank' ? 'Home' : t.name, kind: 'canvas', widgets: structuredClone(t.widgets) });
