import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Apple, ArrowLeft, Lightbulb, MessagesSquare, AudioLines, Boxes, ChevronRight, CircleDot, CircleUser, Clapperboard, Database, FileSearch, GitMerge, Github, Image as ImageIcon, FileWarning, FlaskConical, ListChecks, type LucideIcon, SquarePen, Timer, Megaphone, Mic, Minimize2, Monitor, Network, RefreshCw, ScanText, Scissors, Search, Share2, Smartphone, Video, Wallet } from 'lucide-react';
import { PLUGINS, PLUGIN_GROUPS, type PluginDef, type PluginStatus } from '@shared/plugins';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { useStepScroll } from '../lib/stepScroll';
import { AddedPlugins, CommunityPlugins } from './CommunityPlugins';
import { useEscape } from './ui';
import { BTN, BTN_PRIMARY } from './settings/parts';
import { SHORT } from '@shared/pluginsetup';
import { needsSetup, PluginPageBody } from './PluginSetup';
import { LabsMark, PluginPill, PluginSwitch, pluginOn, pluginOs } from './settings/PluginsTab';

// Plugins: one section of the pages in HubPage.tsx, under Settings, Add-ons. A list by section, each plugin with its
// icon, a line about it, its state and its switch; a click opens the plugin in full (setup steps, what is still
// missing on this computer, its settings). Frosted, not live glass: the page is outside the glass budget.

/** Each plugin's icon and its own colour: flat colour on a dark tile, no glow. */
const ICONS: Record<PluginDef['id'], { icon: LucideIcon; tone: string }> = {
  kryptpay: { icon: Wallet, tone: 'text-violet-300' },
  kryptbio: { icon: CircleUser, tone: 'text-emerald-300' },
  marketo: { icon: Megaphone, tone: 'text-pink-300' },
  editor: { icon: Clapperboard, tone: 'text-orange-300' },
  databases: { icon: Database, tone: 'text-sky-300' },
  codesearch: { icon: FileSearch, tone: 'text-teal-300' },
  github: { icon: Github, tone: 'text-white/90' },
  gitlab: { icon: GitMerge, tone: 'text-orange-300' },
  issues: { icon: CircleDot, tone: 'text-emerald-300' },
  findings: { icon: Lightbulb, tone: 'text-amber-200' },
  mail: { icon: MessagesSquare, tone: 'text-sky-300' },
  voices: { icon: AudioLines, tone: 'text-violet-300' },
  trim: { icon: Scissors, tone: 'text-amber-300' },
  checks: { icon: FlaskConical, tone: 'text-emerald-300' },
  batch: { icon: ListChecks, tone: 'text-sky-300' },
  fresh: { icon: SquarePen, tone: 'text-violet-300' },
  instr: { icon: FileWarning, tone: 'text-amber-300' },
  cachefit: { icon: Timer, tone: 'text-teal-300' },
  small: { icon: Minimize2, tone: 'text-lime-300' },
  android: { icon: Smartphone, tone: 'text-emerald-300' },
  iphone: { icon: Apple, tone: 'text-white/90' },
  desktop: { icon: Monitor, tone: 'text-sky-300' },
  ocr: { icon: ScanText, tone: 'text-amber-300' },
  images: { icon: ImageIcon, tone: 'text-fuchsia-300' },
  share: { icon: Share2, tone: 'text-orange-300' },
  recording: { icon: Video, tone: 'text-rose-300' },
  docker: { icon: Boxes, tone: 'text-cyan-300' },
  dictation: { icon: Mic, tone: 'text-teal-300' },
  link: { icon: Network, tone: 'text-indigo-300' },
};

/** A plugin's icon on its tile. The tile's rim lights up while the plugin is on. */
function Tile({ p, size = 'md' }: { p: PluginDef; size?: 'md' | 'lg' }) {
  const on = useApp((s) => pluginOn(s.settings, p));
  const { icon: Icon, tone } = ICONS[p.id];
  return (
    <span className={cls('flex shrink-0 items-center justify-center border bg-white/[0.05]', tone, size === 'lg' ? 'h-14 w-14 rounded-2xl' : 'h-11 w-11 rounded-xl', on ? 'border-krypt-purple/60' : 'border-white/10')}>
      <Icon className={size === 'lg' ? 'h-6 w-6' : 'h-5 w-5'} />
    </span>
  );
}

export function PluginsSection() {
  const close = (): void => useApp.getState().setShowPlugins(false);
  const [status, setStatus] = useState<PluginStatus[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState<PluginDef['id'] | null>(null);
  const settings = useApp((s) => s.settings);
  const show = (id: PluginDef['id']): void => setOpenId(id);
  const [query, setQuery] = useState('');
  /** The search on GitHub is open, with what it was asked for. */
  const [finding, setFinding] = useState<{ words?: string; link?: string } | null>(null);
  const leave = useCallback(() => setFinding(null), []);
  // The search, and a step open in it: Esc goes back from it first.
  const back = useRef<(() => void) | null>(null);
  const onBack = useCallback((f: (() => void) | null) => void (back.current = f), []);
  // Looks only, and only when the page opens or on Check again: never on a timer.
  const look = (): void => {
    setBusy(true);
    void window.krypt
      .pluginStatus()
      .then(setStatus)
      .finally(() => setBusy(false));
  };
  // A database added or taken away on the page changes what it says is ready.
  const dbs = useApp((s) => s.settings.dbConnections?.length ?? 0);
  useEffect(look, [dbs]);
  // Esc goes back one step, unless a dialog in front of the page has it.
  const blocked = useApp((s) => s.showSettings || s.showPalette || s.showActivity || s.showBoard || s.showAutomations || s.showImport || s.showServers || s.showComputers);
  useEscape(() => {
    // Fields here save when they lose focus, and one taken away by Esc never does.
    (document.activeElement as HTMLElement | null)?.blur();
    if (openId) setOpenId(null);
    else if (back.current) back.current();
    else close();
  }, !blocked);
  // Opened on one plugin (Link a computer). The page may be there already, behind the window that asked.
  const at = useApp((s) => s.pluginAt);
  useEffect(() => {
    if (!at) return;
    show(at);
    useApp.setState({ pluginAt: null });
  }, [at]);

  useStepScroll(openId ?? (finding ? 'search' : 'list'), !openId && !finding);

  const open = openId ? PLUGINS.find((p) => p.id === openId) : undefined;
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => (q ? PLUGINS.filter((p) => `${p.name} ${SHORT[p.id]} ${p.blurb} ${p.gives}`.toLowerCase().includes(q)) : PLUGINS), [q]);
  const os = pluginOs();

  return (
    <>
          {open ? (
            <>
              <button onClick={() => setOpenId(null)} className="mb-5 flex items-center gap-1.5 text-xs font-semibold text-krypt-muted hover:text-white">
                <ArrowLeft className="h-3.5 w-3.5" /> Plugins
              </button>
              <div className="flex items-center gap-4">
                <Tile p={open} size="lg" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2.5">
                    <h1 className="glass-title truncate text-2xl font-bold tracking-tight">{open.name}</h1>
                    {open.labs && <LabsMark />}
                    <PluginPill p={open} st={status?.find((s) => s.id === open.id)} />
                  </div>
                  <div className="mt-0.5 text-sm text-krypt-muted">{SHORT[open.id]}</div>
                </div>
                <button className={cls(BTN, 'shrink-0')} disabled={busy} onClick={look}>
                  <RefreshCw className={cls('mr-1 inline h-3 w-3', busy && 'animate-spin')} /> {busy ? 'Checking' : 'Check again'}
                </button>
              </div>
              <PluginPageBody key={open.id} p={open} st={status?.find((s) => s.id === open.id)} recheck={look} />
            </>
          ) : (
            <>
              <div className="flex items-start gap-4 pr-10">
                <div className="min-w-0 flex-1">
                  <h1 className="glass-title text-3xl font-bold tracking-tight">Plugins</h1>
                  <div className="mt-1 text-sm text-krypt-muted">{finding ? 'Skills, agents and connectors other people made. Add theirs, share yours.' : 'Extra abilities, built in. Flip a switch, or press Set up and follow along.'}</div>
                </div>
                {!finding && (
                  <button data-plugins-search className={cls(BTN_PRIMARY, 'mt-1 shrink-0 px-4 py-2')} onClick={() => setFinding({})}>
                    <Search className="mr-1.5 inline h-3.5 w-3.5" /> Search plugins
                  </button>
                )}
              </div>
              {finding ? (
                <>
                  <button onClick={leave} className="mt-4 flex items-center gap-1.5 text-xs font-semibold text-krypt-muted hover:text-white">
                    <ArrowLeft className="h-3.5 w-3.5" /> Plugins
                  </button>
                  <CommunityPlugins onBack={onBack} start={finding} leave={leave} />
                </>
              ) : (
                <>
              <div className="mt-5 flex items-center gap-2">
                <label className="input flex flex-1 items-center gap-2 py-2">
                  <Search className="h-4 w-4 shrink-0 text-krypt-muted" />
                  <input className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-white/35" placeholder="Filter these" value={query} onChange={(e) => setQuery(e.target.value)} />
                </label>
                <button className={cls(BTN, 'shrink-0 py-2')} disabled={busy} onClick={look}>
                  <RefreshCw className={cls('mr-1 inline h-3 w-3', busy && 'animate-spin')} /> {busy ? 'Checking' : 'Check again'}
                </button>
              </div>

              {q && (
                <button data-plugins-more onClick={() => setFinding({ words: query.trim() })} className="mt-3 flex w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-left text-sm text-white/85 hover:border-white/25">
                  <Search className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> {shown.length ? '' : 'None here. '}Search GitHub for &quot;{query.trim()}&quot;
                  <ChevronRight className="ml-auto h-4 w-4 text-white/30" />
                </button>
              )}
              {PLUGIN_GROUPS.map((g) => {
                const list = shown.filter((p) => p.group === g.id);
                if (!list.length) return null;
                return (
                  <Fragment key={g.id}>
                  <Section name={g.name} count={list.length} note={g.note}>
                    {list.map((p) => (
                      <div key={p.id} className="group flex items-center gap-3 rounded-xl px-2.5 py-2.5 hover:bg-white/[0.04]">
                        {/* The row opens the plugin; the switch beside it is its own button. */}
                        <button onClick={() => show(p.id)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                          <Tile p={p} />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2">
                              <span className={cls('truncate text-sm font-semibold', p.routes[os] ? 'text-white' : 'text-white/50')}>{p.name}</span>
                              {p.labs && <LabsMark />}
                              <PluginPill p={p} st={status?.find((s) => s.id === p.id)} />
                            </span>
                            <span className="block truncate text-xs text-krypt-muted">{SHORT[p.id]}</span>
                          </span>
                        </button>
                        {status && p.routes[os] && !p.routes[os]!.elsewhere && needsSetup(p, pluginOn(settings, p), status.find((s) => s.id === p.id)) ? (
                          <button data-row-setup={p.id} onClick={() => show(p.id)} className={cls(BTN, 'shrink-0')}>
                            Set up
                          </button>
                        ) : (
                          <PluginSwitch p={p} recheck={look} />
                        )}
                        <button onClick={() => show(p.id)} title={`Open ${p.name}`} className="rounded-lg p-1 text-white/30 hover:bg-white/10 hover:text-white">
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </Section>
                  {g.id === 'krypt' && !q && <AddedPlugins onLook={(link) => setFinding({ link })} />}
                  </Fragment>
                );
              })}
                </>
              )}
            </>
          )}
    </>
  );
}

function Section({ name, count, note, children }: { name: string; count: number; note: string; children: ReactNode }) {
  return (
    <div className="mt-8 border-t border-white/[0.06] pt-6">
      <div className="mb-2 flex items-baseline gap-2 px-2.5">
        <span className="text-sm font-semibold text-white">{name}</span>
        <span className="text-xs text-white/35">{count}</span>
        <span className="ml-2 truncate text-xs text-white/35">{note}</span>
      </div>
      <div className="grid grid-cols-1 gap-x-6 gap-y-0.5 min-[1180px]:grid-cols-2">{children}</div>
    </div>
  );
}
