import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { THEMES, cleanLook } from '@shared/look';
import { profilesOf, type ProfileState } from '@shared/profile';
import { ChevronRight, Search } from 'lucide-react';
import { MODES } from '@shared/types';
import { PLUGINS } from '@shared/plugins';
import { TOKEN_PRESETS, tokenPresetOf } from '@shared/tokenPresets';
import { useApp } from '../state/store';
import { startsOnAuto } from '@shared/agentTiers';
import { autoRunsOn } from '@shared/tune';
import { agentModel } from '../lib/models';
import { searchSettings, type SettingHit } from '../lib/settingsIndex';
import { searchCustomize } from './settings/customize/find';
import { usePlates } from '../lib/plates';
import { cash } from '../lib/screen';
import { useRepings } from '../lib/repings';
import { NAV, itemOf, type HubId } from './hubNav';
import { pluginOn } from './settings/PluginsTab';

// The first page the cog opens: one card per group of settings, each line a thing with its state now. A line opens
// its page (and scrolls to its part of it); the search box, on every page, finds any setting by name. It reads what the window
// already knows and asks main for nothing.

interface Line {
  to: HubId;
  /** What to scroll to on that page. */
  find?: string;
  label: string;
  state: string;
  /** On, or set: the state is drawn brighter. */
  lit?: boolean;
}

const usd = (n: number): string => cash(`$${n % 1 ? n.toFixed(2) : n}`);
const some = (names: string[], none: string): string => (names.length ? `${names.slice(0, 2).join(', ')}${names.length > 2 ? ` and ${names.length - 2} more` : ''}` : none);

function useLines(): Record<string, Line[]> {
  const s = useApp((x) => x.settings);
  const plates = usePlates();
  const repings = useRepings();
  const going = repings.filter((r) => r.status !== 'done' && r.status !== 'paused').length;
  const providers = useApp((x) => x.providers);
  const connectors = useApp((x) => x.connectors);
  const facts = useApp((x) => x.facts);
  return useMemo(() => {
    const plugins = PLUGINS.filter((p) => pluginOn(s, p)).map((p) => p.name);
    const conns = connectors.filter((c) => c.enabled).map((c) => c.name);
    const agents = providers.filter((p) => p.kind === 'acp' && p.enabled).map((p) => p.name);
    // "auto" alone is the free models with no service turned on.
    const servers = providers.filter((p) => p.kind !== 'acp' && p.id !== 'claude' && p.enabled && ((p.hasKey && p.id !== 'free') || (p.models ?? []).some((m) => m !== 'auto'))).map((p) => p.name);
    const def = providers.find((p) => p.id === s.defaultProvider);
    // An agent on its own pick keeps the last model in settings: not one it runs.
    const startModel = def?.kind === 'acp' ? agentModel(def, s.defaultModel) : s.defaultModel;
    const preset = tokenPresetOf(s);
    const rules = s.rules.filter((r) => r.enabled).length;
    const cap = s.spendCap;
    const capText = cap && (cap.day > 0 || cap.month > 0) ? [cap.day > 0 && `${usd(cap.day)} a day`, cap.month > 0 && `${usd(cap.month)} a month`].filter(Boolean).join(', ') : 'none';
    const sandbox = s.sandbox?.mode ?? 'off';
    const kept = facts.filter((f) => !f.proposed).length;
    const keys = Object.keys(s.keys ?? {}).length;
    return {
      'Add-ons': [
        { to: 'plugins', label: 'Plugins', state: some(plugins, 'none on'), lit: plugins.length > 0 },
        { to: 'connectors', label: 'Connectors', state: some(conns, 'none on'), lit: conns.length > 0 },
        { to: 'connectors', find: 'Chrome', label: 'Chrome tools', state: s.browser ? 'on' : 'off', lit: s.browser },
        { to: 'agents', label: 'Agent programs', state: some(agents, 'none turned on'), lit: agents.length > 0 },
        { to: 'templates', label: 'Agents', state: s.templates?.length ? `${s.templates.length} saved` : 'none yet', lit: !!s.templates?.length },
        { to: 'repings', label: 'Repings', state: going ? `${going} going` : repings.length ? `${repings.length} on the list` : 'none yet', lit: going > 0 },
        { to: 'plates', label: 'Boilerplate', state: plates.length ? `${plates.length} saved` : 'none yet', lit: plates.length > 0 },
      ],
      Models: [
        { to: 'general', find: 'Model', label: 'New threads start on', state: startsOnAuto(s, def) ? ['Auto', autoRunsOn(s, providers)].filter(Boolean).join(' · ') : `${def?.name ?? s.defaultProvider}${startModel ? ` · ${startModel}` : ''}`, lit: true },
        { to: 'models', label: 'Model servers', state: some(servers, 'none on'), lit: servers.length > 0 },
        { to: 'auto', label: 'Auto model', state: !s.routing.enabled ? 'off' : s.routing.newThreads ? 'on for new threads' : 'offered in the menus', lit: s.routing.enabled },
        { to: 'tokens', label: 'Token use', state: preset ? (TOKEN_PRESETS.find((p) => p.id === preset)?.label ?? preset) : 'custom', lit: true },
      ],
      Safety: [
        { to: 'general', find: 'Permissions', label: 'New threads may', state: MODES.find((m) => m.id === s.defaultMode)?.label ?? s.defaultMode, lit: true },
        { to: 'rules', find: 'Rules for tool calls', label: 'Approval rules', state: rules ? `${rules} on` : 'none on', lit: rules > 0 },
        { to: 'rules', find: 'Spending ceiling', label: 'Spending ceiling', state: capText, lit: capText !== 'none' },
        { to: 'rules', find: 'Sandbox for commands', label: 'Sandbox for commands', state: sandbox === 'all' ? 'every thread' : sandbox === 'unattended' ? 'unattended threads' : 'off', lit: sandbox !== 'off' },
        { to: 'rules', find: 'Hooks', label: 'Hooks', state: s.hooks?.length ? `${s.hooks.length} set` : 'none', lit: !!s.hooks?.length },
      ],
      Away: [
        { to: 'phone', label: 'Phone page', state: s.phone ? 'on' : 'off', lit: s.phone },
        { to: 'phone', find: 'Telegram', label: 'Telegram bot', state: s.telegram ? 'on' : 'off', lit: s.telegram },
        { to: 'phone', find: 'Discord', label: 'Discord bot', state: s.discordBot ? 'on' : 'off', lit: !!s.discordBot },
        { to: 'plugins', label: 'Linked computers', state: s.link ? (s.linkPeers?.length ? `${s.linkPeers.length} linked` : 'on, none linked') : 'off', lit: !!s.link },
      ],
      App: [
        { to: 'general', label: 'General', state: `effort ${s.defaultEffort}`, lit: true },
        { to: 'appearance', label: 'Customize', state: lookLine(s), lit: true },
        { to: 'overlays', label: 'Overlays', state: some([s.island && 'island', s.float && 'floating Kip', s.dock && 'dock', s.center !== false && 'command center'].filter((x): x is string => !!x), 'none on'), lit: s.island || !!s.float || !!s.dock || s.center !== false },
        { to: 'kip', label: 'Kip remembers', state: kept ? `${kept} ${kept === 1 ? 'fact' : 'facts'}` : 'nothing yet', lit: kept > 0 },
        { to: 'keys', label: 'Keyboard', state: keys ? `${keys} changed` : 'the usual keys', lit: keys > 0 },
      ],
    } satisfies Record<string, Line[]>;
  }, [s, providers, connectors, facts, plates, repings, going]);
}

/**
 * The search over every setting, above each page of Settings (HubPage.tsx). While there are words in it, what matches
 * stands in the page's place; the page itself stays, so nothing half typed in it is lost.
 */
export function SettingsSearch({ at, go, focus, children }: { at: HubId; go: (id: HubId, find?: string) => void; /** On the first page the keys go straight to it. */ focus?: boolean; children: ReactNode }) {
  const [query, setQuery] = useState('');
  // Another page picked from the list: that page, not the old words' matches over it.
  useEffect(() => setQuery(''), [at]);
  const hits = useMemo(() => searchAll(query), [query]);
  const q = query.trim();
  const open = (h: SettingHit): void => {
    setQuery('');
    go(h.tab, h.label);
  };
  return (
    <>
      {/* The page's close button stands at the right of this line. */}
      <div className="mb-6 pr-3 max-[1240px]:pr-8">
        <label className="input flex items-center gap-2 py-2">
          <Search className="h-4 w-4 shrink-0 text-krypt-muted" />
          <input
            autoFocus={focus}
            aria-label="Search settings"
            className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35"
            placeholder="Search settings: ceiling, sandbox, Telegram, effort…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && hits[0]) open(hits[0]);
              // Esc empties the box first; a second one leaves Settings.
              if (e.key === 'Escape' && query) {
                e.preventDefault();
                setQuery('');
              }
            }}
          />
        </label>
      </div>

      {q && (
        <div className="space-y-0.5">
          {hits.length === 0 && <div className="text-sm text-krypt-muted">No setting matches &quot;{q}&quot;.</div>}
          {hits.map((h) => {
            const page = itemOf(h.tab);
            return (
              <button key={`${h.tab}|${h.label}`} onClick={() => open(h)} className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-white/[0.05]">
                <page.icon className="h-4 w-4 shrink-0 text-white/45" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-white">{h.label}</span>
                  {h.more && <span className="block truncate text-xs text-krypt-muted">{h.more}</span>}
                </span>
                <span className="shrink-0 text-[11px] text-white/40">{page.label}</span>
              </button>
            );
          })}
        </div>
      )}
      <div className={q ? 'hidden' : undefined}>{children}</div>
    </>
  );
}

export function SettingsOverview({ go }: { go: (id: HubId, find?: string) => void }) {
  const lines = useLines();
  return (
    <div className="grid grid-cols-1 items-start gap-4 min-[1180px]:grid-cols-2">
      {NAV.map((g) => (
        <div key={g.group} className="glass-card rounded-2xl p-2">
          <div className="flex items-center gap-2 px-3 pb-1.5 pt-2">
            <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/45">{g.group}</span>
          </div>
          {lines[g.group].map((l) => {
            const page = itemOf(l.to);
            return (
              <button key={l.label} onClick={() => go(l.to, l.find)} title={`Open ${page.label}`} className="group flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-white/[0.05]">
                <page.icon className="h-4 w-4 shrink-0 text-white/45 group-hover:text-krypt-purple" />
                <span className="shrink-0 text-sm font-semibold text-white">{l.label}</span>
                <span className={l.lit ? 'min-w-0 flex-1 truncate text-right text-xs text-white/75' : 'min-w-0 flex-1 truncate text-right text-xs text-white/35'}>{l.state}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/25 group-hover:text-white" />
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Customize is a file per tab, with an index of its own (customize/find.ts). Labels before hints, across both. */
function searchAll(query: string): SettingHit[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const inLabel = (h: SettingHit): number => (words.every((w) => h.label.toLowerCase().includes(w)) ? 0 : 1);
  return [...searchSettings(query), ...searchCustomize(query)].sort((a, b) => inLabel(a) - inLabel(b)).slice(0, 30);
}

/** The Overview's line for Customize: the profile once there are some, else the theme; and the size when it is not the usual. */
function lookLine(s: ProfileState): string {
  const l = cleanLook(s.look);
  const { list, at } = profilesOf(s);
  const theme = l.theme === 'custom' ? 'your own colours' : (THEMES.find((t) => t.id === l.theme)?.name ?? 'Krypt');
  const name = list.length > 1 ? list.find((p) => p.id === at)!.name : theme;
  return l.scale !== 1 ? `${name}, ${Math.round(l.scale * 100)}%` : name;
}
