import { useUnit } from './UnitToggle';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRight, BookOpen, Bug, ChevronRight, Command, Download, Gauge, Globe, HelpCircle, Keyboard, MessageCircle, Play, Route, Scissors, Sparkles } from 'lucide-react';
import type { ThreadMeta, UpdateState } from '@shared/types';
import { UPDATES_HEADING } from './settings/UpdatesSection';
import { keyLabel } from '../lib/keys';
import { updateNews } from '../lib/updates';
import { TuneAutoLink } from './TuneAuto';
import { TuneHere } from './TuneSetup';
import { deskChosen } from '@shared/desk';
import { AUTO_REAL, PRESET_REAL, TOKEN_PRESETS, presetSaving, presetStart, tokenPresetOf, tokenPresetPatch, type TokenPresetId } from '@shared/tokenPresets';
import { askAhead, useAsked } from '../lib/asked';
import { useApp } from '../state/store';
import { cls, smallUsd } from '../lib/format';
import { DISCORD, GUIDE_VIDEO, SITE } from '../lib/links';
import { openLogs } from './settings/LogsSection';
import { KipFace } from '../kip/Kip';
import { USE_NOTE } from './ThreadSetup';
import { Toggle } from './ui';
import { NewModelNote } from './NewModel';
import { cash } from '../lib/screen';
import { useShell } from '../lib/shell';

// The home screen's top right: Usage (how much each request carries, as a slider over the token presets, and what
// the app saved) and Help. Both open a small panel portaled to body (no-drag), closed by Escape or a click outside.

const short = (n: number): string => (n >= 1e9 ? `${(n / 1e9).toFixed(1)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));
const money = (n: number): string => cash(n >= 1000 ? `$${Math.round(n).toLocaleString()}` : n >= 1 ? `$${n.toFixed(2)}` : smallUsd(n));

/** A panel under its button, portaled to body so no glass or drag zone sits over it. */
function Pop({ anchor, onClose, width, children }: { anchor: HTMLElement; onClose: () => void; width: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    setPos({ top: r.bottom + 8, left: Math.max(12, Math.min(r.right - width, window.innerWidth - width - 12)) });
  }, [anchor, width]);
  useEffect(() => {
    // Esc closes this panel and nothing else: not the settings page under it, and not a running turn in a thread.
    const key = (e: KeyboardEvent): void => {
      // Pressed on something else, as a click there: its own panel would open over this one.
      if ((e.key === 'Enter' || e.key === ' ') && !ref.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) return onClose();
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    const down = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose();
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('mousedown', down);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('mousedown', down);
    };
  }, [anchor, onClose]);
  if (!pos) return null;
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      style={{ top: pos.top, left: pos.left, width, maxHeight: window.innerHeight - pos.top - 12 }}
      className="no-drag fixed z-[60] overflow-y-auto rounded-2xl border border-white/10 bg-krypt-panel/95 p-4 shadow-2xl shadow-black/60 backdrop-blur-xl"
    >
      {children}
    </div>,
    document.body,
  );
}

const ORDER: TokenPresetId[] = ['full', 'balanced', 'lean', 'saver'];

function UsagePanel({ onClose, thread }: { onClose: () => void; thread?: ThreadMeta }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const openSettings = useApp((s) => s.openSettings);
  const setShowActivity = useApp((s) => s.setShowActivity);
  const current = tokenPresetOf(settings);
  const desk = deskChosen(settings, window.krypt.platform) !== 'off';
  const agent = useApp((s) => s.providers.find((p) => p.id === s.settings.defaultProvider && p.kind === 'acp')?.name);
  // The slider shows where the settings are; a custom mix sits between nothing until it is moved.
  const [at, setAt] = useState<number | null>(current ? ORDER.indexOf(current) : null);
  useEffect(() => setAt(current ? ORDER.indexOf(current) : null), [current]);
  const [r] = useAsked('usage');

  const shown = at === null ? null : TOKEN_PRESETS.find((p) => p.id === ORDER[at])!;
  const pick = (i: number): void => {
    setAt(i);
    void save(tokenPresetPatch(ORDER[i], settings));
  };
  const [more, setMore] = useState(false);
  const without = r ? r.total.cost + r.savings.total : 0;
  const tok = useUnit(r) === 'tokens';

  return (
    <div>
      <div className="flex items-baseline justify-between">
        <div className="text-sm font-semibold text-white">Usage</div>
        <div className="text-[11px] text-white/40">{current ? 'Preset' : 'Custom settings'}</div>
      </div>

      <NewModelNote onGo={onClose} className="mt-3" />
      <div className="mt-3">
        <input
          type="range"
          min={0}
          max={ORDER.length - 1}
          step={1}
          value={at ?? 1}
          onChange={(e) => pick(Number(e.target.value))}
          aria-label="How much each request carries"
          className={cls('krypt-range w-full', at === null && 'opacity-40')}
        />
        <div className="mt-1 grid grid-cols-4 text-center text-[10.5px]">
          {ORDER.map((id, i) => {
            const p = TOKEN_PRESETS.find((x) => x.id === id)!;
            return (
              <button key={id} onClick={() => pick(i)} className={cls('rounded px-0.5 py-0.5 transition', at === i ? 'font-semibold text-white' : 'text-white/45 hover:text-white/80')}>
                {p.label === 'Everything on' ? 'Everything' : p.label}
              </button>
            );
          })}
        </div>
      </div>

      {shown ? (
        <div className="mt-3 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
          <div className="flex items-baseline gap-2">
            {shown.id === 'full' ? (
              <span className="text-xs text-white/55">Nothing left out.</span>
            ) : PRESET_REAL[shown.id] === null ? (
              <span className="text-xs text-white/55">Not measured on real tasks yet.</span>
            ) : (
              <>
                <span className="text-2xl font-bold tracking-tight text-white">{PRESET_REAL[shown.id]}%</span>
                <span className="text-xs text-white/55">less per task in our benchmark</span>
              </>
            )}
          </div>
          <div className="mt-1.5 text-xs leading-relaxed text-white/60">{USE_NOTE[shown.id]}</div>
        </div>
      ) : (
        <div className="mt-3 text-xs leading-relaxed text-white/55">You have tuned Token use by hand. Move the slider to put a preset on, or keep yours.</div>
      )}
      <TuneHere thread={thread} before={onClose} />
      {Object.keys(settings.tuned ?? {}).length > 0 && (
        <div className="mt-2 text-[11px] leading-snug text-white/50">
          {Object.keys(settings.tuned!).length === 1 ? 'One model has' : `${Object.keys(settings.tuned!).length} models have`} a preset of their own from a scan. This slider does not change those.
        </div>
      )}
      <button onClick={() => setMore(!more)} aria-expanded={more} className="mt-2 flex items-center gap-1 text-[11px] text-white/50 hover:text-white">
        <ChevronRight className={cls('h-3 w-3 transition', more && 'rotate-90')} /> Details, and how it was measured
      </button>
      {more && (
        <div className="mt-1.5 space-y-1.5 text-[11px] leading-relaxed text-white/50">
          {shown && <p>{shown.note}</p>}
          {shown?.cost && <p>Gives up: {shown.cost}</p>}
          {shown && (
            <p>
              Starts each request at {presetStart(shown.id, desk) / 1000}k tokens{shown.id === 'full' ? '' : `, ${presetSaving(shown.id, desk)}% smaller`}. Applies when a thread next starts.
            </p>
          )}
          {agent && <p>Presets shape what the built-in engine sends (free, local and hosted models, Claude). {agent} brings its own tools and prompt.</p>}
          <p>The benchmark: three coding tasks, three runs each, on Opus 5.5, against Claude Code without Kip Agent. Other models will differ. Most of a long task&apos;s cost is re-reading the conversation, so the model matters more than the preset.</p>
          <p>Auto model: 24 tasks on Opus 5.5 and Sonnet 5.5. It cost about {AUTO_REAL}% less per finished task than Opus alone, and passed 23 of 24 where Opus passed all 24.</p>
        </div>
      )}

      <div className="mt-3 flex items-center gap-3 border-t border-white/[0.07] pt-3">
        <Route className="h-4 w-4 shrink-0 text-krypt-purple" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-white/90">Auto model for new threads</div>
          <div className="text-[11px] leading-snug text-white/45">
            Picks a small, everyday or big model by how hard each message is. <TuneAutoLink before={onClose}>Tune Auto</TuneAutoLink>
          </div>
        </div>
        <Toggle frost on={settings.routing.enabled && settings.routing.newThreads} onChange={(v) => void save({ routing: { ...settings.routing, enabled: v || settings.routing.enabled, newThreads: v } })} />
      </div>

      <div className="mt-3 flex items-center gap-3 border-t border-white/[0.07] pt-3">
        <Scissors className="h-4 w-4 shrink-0 text-krypt-purple" />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-white/90">Trim long tool output</div>
          <div className="text-[11px] leading-snug text-white/45">Shortens long command output before the model reads it.</div>
        </div>
        <Toggle frost on={!!settings.trim} onChange={(v) => void save({ trim: v })} />
      </div>

      {/* Under a cent there is nothing to say yet. */}
      {r && r.total.turns > 0 && (tok || without >= 0.01) && (
        <div className="mt-3 flex items-center gap-3 border-t border-white/[0.07] pt-3">
          <div className="min-w-0 flex-1">
            <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-white/40">{tok ? 'Tokens saved in 30 days' : 'Saved in 30 days'}</div>
            <div className="text-lg font-bold text-white">
              {tok ? short(r.savings.tokens.total) : money(r.savings.total)}
              {tok && <span className="ml-2 text-xs font-normal text-white/50">{short(r.total.input + r.total.output + r.total.cacheRead + r.total.cacheWrite)} used</span>}
              {!tok && without > 0 && r.savings.total / without >= 0.005 && <span className="ml-2 text-xs font-normal text-white/50">{Math.round((r.savings.total / without) * 100)}% less than {money(without)}</span>}
            </div>
          </div>
        </div>
      )}

      <div className="mt-3 flex gap-2">
        <button
          onClick={() => {
            onClose();
            setShowActivity(true);
          }}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/10 hover:text-white"
        >
          See usage <ArrowRight className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => {
            onClose();
            openSettings('tokens');
          }}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-white/80 transition hover:bg-white/10 hover:text-white"
        >
          Every setting
        </button>
      </div>
    </div>
  );
}

/** A version that can be installed (or, on Linux, fetched), for as long as it waits: the note about it goes after a few seconds (App.tsx). */
function useUpdateNews(): string | null {
  const [u, setU] = useState<UpdateState | null>(null);
  useEffect(() => {
    void window.krypt.updates().then(setU);
    return window.krypt.onUpdates(setU);
  }, []);
  return u && updateNews(u, window.krypt.platform);
}

function HelpPanel({ onClose, update }: { onClose: () => void; update: string | null }) {
  const s = useApp.getState();
  const go = (run: () => void) => () => {
    onClose();
    run();
  };
  const item = (icon: ReactNode, label: string, line: string, run: () => void) => (
    <button onClick={go(run)} className="group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-white/[0.05]">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/[0.05] text-white/70 group-hover:text-white">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm text-white/90">{label}</span>
        <span className="block text-[11px] leading-snug text-white/45">{line}</span>
      </span>
    </button>
  );
  return (
    <div className="-m-1.5">
      {update &&
        item(<Download className="h-3.5 w-3.5 text-emerald-300" />, update, 'Opens Settings at the version', () => {
          s.openSettings(s.settings.experience === 'simple' ? 'overview' : 'general');
          useApp.setState({ settingsFind: UPDATES_HEADING });
        })}
      {item(<KipFace className="scale-75" />, 'Ask Kip', 'He knows the app and can start threads for you', () => void s.openKip())}
      {GUIDE_VIDEO && item(<Play className="h-3.5 w-3.5" />, 'Watch the guide', 'Everything Kip does, in one video', () => void window.krypt.openExternal(GUIDE_VIDEO))}
      {item(<Play className="h-3.5 w-3.5" />, 'See how it works', 'Short animations: tuning, and free models taking turns', () => useApp.setState({ showHow: true }))}
      {item(<Gauge className="h-3.5 w-3.5" />, 'Tune my setup', 'The cheapest settings that still work on your model', () => useApp.setState({ showTune: {} }))}
      {item(<Sparkles className="h-3.5 w-3.5" />, 'Quick tour', 'Each main button lit up, with what it does', () => s.setShowTour(true))}
      {item(<Sparkles className="h-3.5 w-3.5" />, 'Setup guide', 'The first-run setup, again', () => s.setShowOnboarding(true))}
      {item(<Command className="h-3.5 w-3.5" />, 'Search and actions', `Everything the app can do, by name (${keyLabel('palette', s.settings.keys, window.krypt.platform === 'darwin')})`, () => s.setShowPalette(true))}
      {item(<Keyboard className="h-3.5 w-3.5" />, 'Keyboard shortcuts', 'See and change them', () => s.openSettings('keys'))}
      {item(<BookOpen className="h-3.5 w-3.5" />, 'Settings overview', 'Every switch, with search', () => s.openSettings('overview'))}
      <div className="my-1.5 border-t border-white/[0.07]" />
      {item(<Bug className="h-3.5 w-3.5" />, 'Report a bug', 'Say what went wrong and save the logs to send', openLogs)}
      {item(<MessageCircle className="h-3.5 w-3.5" />, 'Krypt Discord', 'Questions, ideas and help from people who use it', () => void window.krypt.openExternal(DISCORD))}
      {item(<Globe className="h-3.5 w-3.5" />, 'krypt.cc', 'News and the other Krypt tools', () => void window.krypt.openExternal(SITE))}
    </div>
  );
}

/** Usage and Help, top right of the home screen, unless the person took them off it. */
export function HomeTop() {
  const { topButtons } = useShell();
  return topButtons ? <TopButtons className="absolute right-[max(1rem,var(--win-r,150px))] top-3 z-20" /> : null;
}

/**
 * Usage and Help: top right of the home screen, settings and other pages, and in a thread's header (compact: icons
 * only, when the header is short of room). A dot on Usage while a newer Claude model waits to be looked at.
 */
export function TopButtons({ className, compact, thread, only }: { className?: string; compact?: boolean; /** One of the two: in a thread's header they can stand apart. */ only?: 'usage' | 'help'; /** In a thread: what Usage offers to tune is its model. */ thread?: ThreadMeta }) {
  const [open, setOpen] = useState<'usage' | 'help' | null>(null);
  const usageRef = useRef<HTMLButtonElement>(null);
  const helpRef = useRef<HTMLButtonElement>(null);
  const preset = useApp((s) => tokenPresetOf(s.settings));
  const news = useApp((s) => !!s.settings.newModels?.length);
  const update = useUpdateNews();
  const simple = useApp((s) => s.settings.experience === 'simple');
  const btn = (on: boolean) =>
    cls('relative glass-chip flex items-center gap-1.5 rounded-xl py-1.5 text-xs font-semibold transition', compact ? 'px-2' : 'px-3', on ? 'text-white' : 'text-white/75 hover:text-white');
  return (
    <div className={cls('no-drag flex shrink-0 items-center gap-2', className)}>
      {only !== 'help' && <button data-tour="top-usage" ref={usageRef} onPointerEnter={() => askAhead('usage', 'scan')} onClick={() => setOpen(open === 'usage' ? null : 'usage')} className={btn(open === 'usage')} title={news ? 'A newer model is out' : 'How much each request carries, and what the app saved'} aria-label="Usage">
        <Gauge className="h-3.5 w-3.5 text-krypt-purple" /> {!compact && 'Usage'}
        {!compact && !simple && <span className="font-normal text-white/45">{preset ? TOKEN_PRESETS.find((p) => p.id === preset)!.label.replace('Everything on', 'Everything') : 'Custom'}</span>}
        {news && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-krypt-purple ring-2 ring-krypt-panel" />}
      </button>}
      {only !== 'usage' && <button data-tour="help" ref={helpRef} onClick={() => setOpen(open === 'help' ? null : 'help')} className={btn(open === 'help')} title={update ?? 'Help'} aria-label="Help">
        <HelpCircle className="h-3.5 w-3.5" /> {!compact && 'Help'}
        {update && <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-krypt-panel" />}
      </button>}
      {open === 'usage' && usageRef.current && <Pop anchor={usageRef.current} width={360} onClose={() => setOpen(null)}><UsagePanel onClose={() => setOpen(null)} thread={thread} /></Pop>}
      {open === 'help' && helpRef.current && <Pop anchor={helpRef.current} width={370} onClose={() => setOpen(null)}><HelpPanel onClose={() => setOpen(null)} update={update} /></Pop>}
    </div>
  );
}
