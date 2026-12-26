import { useEffect, useRef } from 'react';
import { ChevronLeft, X } from 'lucide-react';
import { useApp } from '../state/store';
import { askAhead } from '../lib/asked';
import { cls } from '../lib/format';
import { useEscape } from './ui';
import { TopButtons } from './HomeTop';
import { PluginsSection } from './PluginsPage';
import { SettingsSection } from './SettingsModal';
import { SettingsOverview, SettingsSearch } from './SettingsOverview';
import { LIST, OVERVIEW, RAIL_PAGES, SIMPLE_NAV, SIMPLE_HOME, itemOf, type HubId, type HubItem } from './hubNav';
import { SimpleSettings } from './settings/SimpleSettings';
import { ExperienceSwitch } from './SimpleStart';
import { useSimple } from '../lib/simple';
import { usePlateInUse } from '../lib/plates';

// Settings and the add-ons as pages in the main pane, in a thread's place. Settings has a list of its sections down
// the left, each one a page of its own; a page the rail has an icon for (Plugins, Agents, Connectors) fills
// the pane with no list, so no section is offered twice. Opened by the sidebar's gear, the palette and every "open Settings" link
// (showSettings with settingsTab, or showPlugins, in the store); picking a thread or Esc leaves it.
// Frosted, not live glass: these pages are outside the glass budget.

export function HubPage() {
  const plugins = useApp((s) => s.showPlugins);
  const tab = useApp((s) => s.settingsTab);
  // Left for a page that is still loading, this one stands a moment longer (App.tsx): on the section it was on.
  const open = useApp((s) => s.showSettings || s.showPlugins);
  const last = useRef<HubId>(plugins ? 'plugins' : tab);
  if (open) last.current = plugins ? 'plugins' : tab;
  const cur = last.current;
  const simple = useSimple();
  const plainKeys = useApp((s) => s.keysPlain);
  // Opened from the rail: the whole pane, no Settings list beside it.
  const own = RAIL_PAGES.includes(cur);
  const item = simple && cur === 'overview' ? SIMPLE_HOME : itemOf(cur);
  const find = useApp((s) => s.settingsFind);
  const go = (id: HubId, words?: string): void => {
    if (id === 'plugins') useApp.getState().openPlugins();
    else useApp.getState().openSettings(id);
    if (words) useApp.setState({ settingsFind: words });
  };
  // A line of the Overview or a search result named words on the page: scroll to them and mark them for a moment.
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!find) return;
    const t = setTimeout(() => {
      useApp.setState({ settingsFind: null });
      const want = find.trim().toLowerCase();
      const el = [...(page.current?.querySelectorAll<HTMLElement>('div, span, label, button, h2') ?? [])].find((e) => e.children.length === 0 && e.textContent?.trim().toLowerCase() === want);
      if (!el) return;
      el.scrollIntoView({ block: 'center' });
      el.classList.add('hub-found');
      setTimeout(() => el.classList.remove('hub-found'), 1800);
    }, 80);
    return () => clearTimeout(t);
  }, [find, cur]);
  // What Models, Token use and General draw above the rest of their page: there before the page is.
  useEffect(() => askAhead('usage', 'scan', 'free', 'home'), []);
  const close = (): void => {
    // Fields here save when they lose focus, and a page taken away by Esc never gives its field that event.
    (document.activeElement as HTMLElement | null)?.blur();
    useApp.setState({ showSettings: false, showPlugins: false });
  };
  // Esc leaves, unless a dialog in front has it. The Plugins section steps back from an opened plugin first, so it keeps its own.
  // The plate dialog keeps its state outside the store (lib/plates.ts), so it is read on its own.
  const plate = usePlateInUse();
  const blocked = useApp((s) => s.showPalette || s.showActivity || s.showBoard || s.showAutomations || s.showImport || s.showServers || s.showComputers || s.showIssue || s.showOnboarding) || !!plate;
  useEscape(close, !plugins && !blocked);

  return (
    <div className="relative flex h-full flex-col">
      {/* The window's own buttons sit over this strip on Windows and Linux; Usage and Help sit left of them (--win-r, lib/shell.ts). */}
      <div className="drag h-10 shrink-0" />
      <TopButtons className="absolute right-[max(1rem,var(--win-r,150px))] top-1.5 z-20" />
      <div className="no-drag flex min-h-0 flex-1">
        {/* Under 1240 px the list is icons only, so the page keeps its room. */}
        {!own && (
        <nav className="w-[212px] shrink-0 overflow-y-auto border-r border-white/[0.06] px-3 pb-8 max-[1240px]:w-[60px] max-[1240px]:px-2">
          <div className="glass-title px-2.5 pb-3 text-lg font-bold tracking-tight max-[1240px]:hidden">Settings</div>
          <div className="mb-4">
            <NavButton i={simple ? SIMPLE_HOME : OVERVIEW} on={cur === 'overview'} go={go} />
          </div>
          {(simple ? SIMPLE_NAV : LIST).map((g) => (
            <div key={g.group} className="mb-4">
              <div className="px-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.18em] text-white/35 max-[1240px]:hidden">{g.group}</div>
              <div className="space-y-0.5 max-[1240px]:border-t max-[1240px]:border-white/[0.06] max-[1240px]:pt-2 max-[1240px]:first:border-0">
                {g.items.map((i) => (
                  <NavButton key={i.id} i={i} on={cur === i.id} go={go} />
                ))}
              </div>
            </div>
          ))}
          {simple && (
            <div className="px-2.5 text-[11px] leading-relaxed text-white/35 max-[1240px]:hidden">
              Everything else is in Advanced.{' '}
              <button onClick={() => void useApp.getState().saveSettings({ experience: 'advanced' })} className="font-semibold text-white/60 hover:text-white">
                Switch
              </button>
            </div>
          )}
        </nav>
        )}
        {/* Keyed by section: each page starts at its top. The steps inside Plugins see to it themselves (lib/stepScroll.ts). */}
        <div key={cur} ref={page} data-hub-scroll className="relative min-w-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
          <button onClick={close} title="Close (Esc)" className="absolute right-5 top-1 z-10 rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
          <div className={cls('mx-auto w-full px-10 pb-14 max-[1240px]:px-6', own ? 'max-w-[1120px]' : 'max-w-[1000px]')} data-hub-page={cur}>
            {cur === 'plugins' ? (
              <PluginsSection />
            ) : (
              <SettingsSearch at={cur} go={go} focus={cur === 'overview' && !simple}>
                {simple && cur !== 'overview' && !SIMPLE_NAV.some((g) => g.items.some((i) => i.id === cur)) && (
                  <button onClick={() => go('overview')} className="mb-2 flex items-center gap-1 text-xs font-semibold text-white/55 hover:text-white">
                    <ChevronLeft className="h-3.5 w-3.5" /> Back to your settings
                  </button>
                )}
                <div className="flex items-center gap-4 pr-10">
                  <h1 className="glass-title min-w-0 flex-1 text-3xl font-bold tracking-tight">{item.label}</h1>
                  {!simple && cur === 'overview' && <ExperienceSwitch size="xs" />}
                </div>
                <div className="mb-6 mt-1 pr-10 text-sm text-krypt-muted">{item.note}</div>
                {plainKeys && (
                  <div role="status" className="mb-5 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100">
                    This computer has no keyring, so the keys and tokens you save here are not encrypted. Install GNOME Keyring or KWallet, sign in again and restart the app: it encrypts them then.
                  </div>
                )}
                {cur === 'overview' ? simple ? <SimpleSettings /> : <SettingsOverview go={go} /> : <SettingsSection tab={cur} />}
              </SettingsSearch>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function NavButton({ i, on, go }: { i: HubItem; on: boolean; go: (id: HubId) => void }) {
  return (
    <button
      onClick={() => go(i.id)}
      title={i.label}
      aria-current={on ? 'page' : undefined}
      className={cls('flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] max-[1240px]:justify-center max-[1240px]:px-0 max-[1240px]:py-2', on ? 'bg-white/[0.08] font-semibold text-white' : 'text-white/65 hover:bg-white/[0.04] hover:text-white')}
    >
      <i.icon className={cls('h-4 w-4 shrink-0', on ? 'text-krypt-purple' : 'text-white/45')} />
      <span className="min-w-0 flex-1 truncate max-[1240px]:hidden">{i.label}</span>
    </button>
  );
}
