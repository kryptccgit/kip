import { PLUGINS } from '@shared/plugins';
import type { HubId } from '../components/hubNav';
import { pages } from 'virtual:settings-labels';

// What the settings search looks through: every row label and section heading of the settings pages, read from the
// pages' own source when the app is built (scripts/settings-labels.ts), so a new row is found without anyone listing it.

export interface SettingHit {
  tab: HubId;
  /** The words on the page: the search result scrolls to them. */
  label: string;
  /** More words to match and show: the row's hint or the section's note. */
  more: string;
}

/** Which page a file's rows are on. */
const PAGE: Record<string, HubId> = {
  SettingsModal: 'general',
  UpdatesSection: 'general',
  LogsSection: 'general',
  HomeRow: 'general',
  HideSecrets: 'rules',
  AutoTab: 'auto',
  TokensTab: 'tokens',
  SkillFiles: 'tokens',
  ModelsTab: 'models',
  FreeModels: 'models',
  AgentsTab: 'agents',
  TemplatesTab: 'templates',
  ConnectorsTab: 'connectors',
  BrowserProfiles: 'connectors',
  KipTab: 'kip',
  RulesTab: 'rules',
  PhoneTab: 'phone',
  KeysTab: 'keys',
  EnvTab: 'env',
  AppearanceTab: 'appearance',
  OverlaysTab: 'overlays',
  PlatesTab: 'plates',
  RepingsTab: 'repings',
};

const plain = (s: string): string =>
  s
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();

function build(): SettingHit[] {
  const out: SettingHit[] = [];
  const seen = new Set<string>();
  const add = (tab: HubId, label: string, more = ''): void => {
    const l = plain(label);
    if (!l || l.length > 80 || seen.has(`${tab}|${l}`)) return;
    seen.add(`${tab}|${l}`);
    out.push({ tab, label: l, more: plain(more) });
  };
  for (const [file, labels] of Object.entries(pages)) {
    const tab = PAGE[file];
    if (tab) for (const [label, more] of labels) add(tab, label, more);
  }
  for (const p of PLUGINS) add('plugins', p.name, p.blurb);
  return out;
}

let index: SettingHit[] | null = null;
/** Settings whose label or hint holds every word of the query, labels first. */
export function searchSettings(query: string): SettingHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  index ??= build();
  const hits = index.filter((h) => words.every((w) => `${h.label} ${h.more}`.toLowerCase().includes(w)));
  const inLabel = (h: SettingHit): number => (words.every((w) => h.label.toLowerCase().includes(w)) ? 0 : 1);
  return hits.sort((a, b) => inLabel(a) - inLabel(b)).slice(0, 30);
}
