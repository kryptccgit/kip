import type { ComponentType } from 'react';
import { AlarmClock, AppWindow, BarChart3, Brain, CalendarDays, Clock as ClockIcon, Folder, Gauge, Hand, History, Image, LayoutGrid, Link2, ListTodo, MessageSquare, Minus, MousePointerClick, PencilLine, Radio, Smile, StickyNote, TrendingUp, Type, UserCircle, Zap, type LucideIcon } from 'lucide-react';
import type { Widget, WidgetType } from '@shared/profile';
import { cls } from '../../lib/format';
import { useApp } from '../../state/store';
import { useHomes } from '../useEdit';
import { KipBody, Line, Picture, Words } from './decor';
import { Scope, type BodyProps, type SetOpts } from './kit';
import { Made } from './made';
import { Form } from './options';
import { Links, Note, Pages, Profiles, TodoList } from './personal';
import { Actions, Ask, Title } from './start';
import { Calendar, Clock, Timer } from './time';
import { Chart, Limits, Usage } from './usage';
import { Automations, BrainBody, Pick, Projects, Status, Threads } from './work';

// Every widget of the home screens (shared/profile.ts, WIDGETS): what is in it and its options. The frame around it,
// its place and its card are the home screen's (src/home).

const ALL: Record<WidgetType, { icon: LucideIcon; body: ComponentType<BodyProps> }> = {
  title: { icon: Hand, body: Title },
  ask: { icon: PencilLine, body: Ask },
  actions: { icon: MousePointerClick, body: Actions },
  pickup: { icon: History, body: Pick },
  threads: { icon: MessageSquare, body: Threads },
  projects: { icon: Folder, body: Projects },
  status: { icon: Radio, body: Status },
  automations: { icon: Zap, body: Automations },
  brain: { icon: Brain, body: BrainBody },
  usage: { icon: TrendingUp, body: Usage },
  chart: { icon: BarChart3, body: Chart },
  limits: { icon: Gauge, body: Limits },
  clock: { icon: ClockIcon, body: Clock },
  calendar: { icon: CalendarDays, body: Calendar },
  note: { icon: StickyNote, body: Note },
  todo: { icon: ListTodo, body: TodoList },
  timer: { icon: AlarmClock, body: Timer },
  links: { icon: Link2, body: Links },
  pages: { icon: LayoutGrid, body: Pages },
  profiles: { icon: UserCircle, body: Profiles },
  kip: { icon: Smile, body: KipBody },
  image: { icon: Image, body: Picture },
  text: { icon: Type, body: Words },
  divider: { icon: Minus, body: Line },
  made: { icon: AppWindow, body: Made },
};
export const widgetIcon = (type: WidgetType): LucideIcon => ALL[type].icon;

/** Only to look at: the window can still be dragged by them. */
const SEEN: WidgetType[] = ['title', 'clock', 'text', 'divider'];

/** This copy of the widget. Another profile or home may use the same id: the key keeps what is typed in one out of the other. */
const useKey = (w: Widget): string => {
  const profile = useApp((s) => s.settings.profileId ?? 'main');
  return `${profile}/${useHomes().at}/${w.id}`;
};

/** What is in a widget. While the home screen is arranged it is only a picture of itself: no clicks, no focus. */
export function WidgetBody({ w, editing, set }: { w: Widget; editing: boolean; set: SetOpts }) {
  const key = useKey(w);
  const Body = ALL[w.type].body;
  return (
    // inert is an attribute React 18 doesn't know as a boolean.
    <div {...(editing ? { inert: '' } : {})} data-widget={w.type} className={cls('h-full min-h-0 w-full min-w-0 overflow-hidden [container-type:size]', !SEEN.includes(w.type) && 'no-drag')}>
      <Scope.Provider value={key}>
        <Body key={key} w={w} set={set} />
      </Scope.Provider>
    </div>
  );
}

/** The options only this kind of widget has. */
export function WidgetOptions({ w, set }: { w: Widget; set: SetOpts }) {
  const key = useKey(w);
  return (
    <div data-widget-options={w.type} className="no-drag space-y-4">
      <Form key={key} w={w} set={set} />
    </div>
  );
}
