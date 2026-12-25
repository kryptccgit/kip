import type { SettingHit } from '../../../lib/settingsIndex';
import { customize } from 'virtual:settings-labels';
import { TABS, type CustomizeTab } from './tabs';

// The settings search for the Customize page. settingsIndex.ts reads one file per page; this page is a file per tab, and
// a result has to know which tab its words are on. Labels are read from the tabs' own source in the same way.

const FILE: Record<string, CustomizeTab> = { ProfilesTab: 'profiles', BackdropTab: 'backdrop', ColoursTab: 'colours', LayoutTab: 'layout', HomesTab: 'homes', TextTab: 'text', MotionTab: 'motion', CssTab: 'css' };

interface Hit extends SettingHit {
  at: CustomizeTab;
}
let index: Hit[] | null = null;
function all(): Hit[] {
  if (index) return index;
  const out: Hit[] = TABS.map((t) => ({ tab: 'appearance', at: t.value, label: t.label, more: t.about }));
  const plain = (s = ''): string => s.replace(/&apos;/g, "'").replace(/\s+/g, ' ').trim();
  const add = (at: CustomizeTab, label: string, more?: string): void => {
    if (!out.some((h) => h.at === at && h.label === plain(label))) out.push({ tab: 'appearance', at, label: plain(label), more: plain(more) });
  };
  for (const [file, labels] of Object.entries(customize)) {
    const at = FILE[file];
    if (at) for (const [label, more] of labels) add(at, label, more);
  }
  return (index = out);
}

/** The Customize settings whose label or hint holds every word of the query. */
export function searchCustomize(query: string): SettingHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return all().filter((h) => words.every((w) => `${h.label} ${h.more}`.toLowerCase().includes(w)));
}

/** The tab these words are on: the one in front when it has them, else the first that does. */
export function tabWith(label: string, now: CustomizeTab): CustomizeTab | null {
  const want = label.trim().toLowerCase();
  const on = all().filter((h) => h.label.toLowerCase() === want).map((h) => h.at);
  return on.includes(now) ? now : (on[0] ?? null);
}
