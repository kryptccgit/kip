import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, Search, Settings2 } from 'lucide-react';
import { useApp } from '../state/store';
import { closedLabel, parsePick, plainLabel, type PickGroup, type PickOption } from '../lib/models';
import { outOf, outText, type Out } from '../lib/waitText';
import { PopMenu } from './PopMenu';

export const MANAGE = '__manage';
/** The Auto choice in a model menu. */
export const AUTO = 'auto::';

const TRIGGER =
  'glass-chip inline-flex min-w-0 max-w-[240px] cursor-pointer items-center gap-1.5 rounded-lg bg-transparent px-2.5 py-1.5 text-xs font-semibold text-white/80 outline-none hover:text-white focus-visible:border-krypt-purple/60';

/** A heading's name without what follows a dot: "Claude · your plan" is "Claude" on its filter chip. */
const short = (label: string): string => label.split(' · ')[0];

/**
 * The model menu: a heading for each thing the person has set up (Claude, a model server, each agent), its models
 * under it, and the free models last. Auto is first when it is offered, with a cog beside the menu that opens its
 * tuning. A search box filters every heading at once; the row of names under it narrows the list to one heading.
 */
export function ModelMenu({ value, groups, onChange, title = 'Model', auto }: { value: string; groups: PickGroup[]; onChange: (v: string) => void; title?: string; auto?: { on: boolean; label?: string } }) {
  const routing = useApp((s) => s.settings.routing?.enabled ?? false);
  const offer = !!auto && routing;
  const simple = useApp((s) => s.settings.experience === 'simple');
  const current = offer && auto.on ? AUTO : value;
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const pick = (v: string): void => {
    setAnchor(null);
    // Simple's first page has every AI found here, agents included, and a button to each kind. Models has no agents.
    if (v === MANAGE) useApp.getState().openSettings(simple ? 'overview' : 'models');
    else if (v !== current) onChange(v);
  };
  const label = offer && auto.on ? (auto.label ? `Auto · ${auto.label}` : 'Auto') : simple ? closedLabel(groups, value).replace(/ · its own pick$/, '') : closedLabel(groups, value);
  const trigger = (
    <>
      <button
        type="button"
        data-menu-anchor
        data-model-menu
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        title={offer && auto.on ? 'Auto: each message goes to the cheapest model that can do it' : title}
        onClick={(e) => {
          // A server started on this computer since the last look comes into the open menu.
          if (!anchor) void window.krypt.lookLocal().catch(() => undefined);
          setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect());
        }}
        className={TRIGGER}
      >
        <span className="truncate">{label}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-white/45" />
      </button>
      {anchor && <Panel anchor={anchor} groups={groups} current={current} auto={offer ? auto : undefined} onPick={pick} onClose={() => setAnchor(null)} />}
    </>
  );
  // Simple keeps Auto in the menu but not its tuning button (that page is Advanced).
  if (!offer || useApp.getState().settings.experience === 'simple') return trigger;
  return (
    // In a narrow message box the name gives way, not the cog.
    <span className="inline-flex min-w-0 max-w-full items-center gap-0.5">
      {trigger}
      <button type="button" title="Tune Auto: tiers, effort, background work, plan limits" onClick={() => useApp.getState().openSettings('auto')} className="shrink-0 rounded-lg p-1.5 text-white/45 transition hover:bg-white/10 hover:text-white">
        <Settings2 className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

interface Row {
  value: string;
  option: PickOption;
  group: string;
}

function Panel({ anchor, groups, current, auto, onPick, onClose }: { anchor: DOMRect; groups: PickGroup[]; current: string; auto?: { on: boolean; label?: string }; onPick: (v: string) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  /** One heading only, picked from the row of names; null shows all of them. */
  const [only, setOnly] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const limits = useApp((s) => s.limits);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);

  // What matches the search: a word may be in the heading or in the model's name.
  const seen = useMemo(() => {
    const hit = (g: PickGroup, o: PickOption): boolean => words.every((w) => `${g.label} ${o.label} ${parsePick(o.value).model}`.toLowerCase().includes(w));
    return groups
      .filter((g) => !only || g.label === only)
      // A long list's rest (Simple) joins when it is searched, or when the menu is down to its heading.
      .map((g) => (g.more && (only || words.length) ? { ...g, options: [...g.options, ...g.more], more: undefined } : g))
      .map((g) => ({ ...g, options: words.length ? g.options.filter((o) => hit(g, o)) : g.options }))
      .filter((g) => g.options.length || (!words.length && g.hint));
  }, [groups, q, only]);
  const autoShown = !!auto && !only && (!words.length || words.every((w) => 'auto'.includes(w)));
  const rows = useMemo<Row[]>(() => seen.flatMap((g) => g.options.filter((o) => !o.disabled).map((o) => ({ value: o.value, option: o, group: g.label }))), [seen]);
  const order = useMemo(() => [...(autoShown ? [AUTO] : []), ...rows.map((r) => r.value)], [rows, autoShown]);
  const [active, setActive] = useState(current);
  useEffect(() => {
    if (!order.includes(active)) setActive(order[0] ?? '');
  }, [order]);

  useEffect(() => {
    // The menu is drawn hidden until it is placed, and a hidden box takes no focus: after it shows.
    const t = setTimeout(() => {
      input.current?.focus();
      list.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'center' });
    }, 30);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    list.current?.querySelector(`[data-pick="${CSS.escape(active)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const move = (by: number): void => {
    if (!order.length) return;
    const i = order.indexOf(active);
    setActive(order[(i < 0 ? 0 : i + by + order.length) % order.length]);
  };
  const narrow = (label: string | null): void => {
    setOnly(label);
    list.current?.scrollTo({ top: 0 });
    input.current?.focus();
  };
  const chip = (on: boolean): string =>
    `shrink-0 rounded-md px-2 py-1 text-[11px] font-semibold transition ${on ? 'bg-white/[0.1] text-white' : 'text-white/50 hover:bg-white/[0.06] hover:text-white'}`;

  /** Grey and still a pick: the person's own message always goes. `all`: its whole account is out, and the heading says until when. */
  const row = (o: PickOption, key: string, all: Out | null = null): JSX.Element => {
    const on = o.value === current;
    const out = outOf(o.value, limits);
    const say = !!out && out.until !== all?.until;
    return (
      <button
        key={key}
        type="button"
        role="menuitemradio"
        aria-checked={on}
        disabled={o.disabled}
        data-pick={o.value}
        data-current={on}
        title={o.disabled ? 'This thread already has history with another agent. Start a new thread to use this one.' : out ? `It is ${outText(out)}. You can still pick it.` : undefined}
        onMouseMove={() => !o.disabled && active !== o.value && setActive(o.value)}
        onClick={() => onPick(o.value)}
        className={`relative flex w-full items-center gap-2 rounded-lg py-1.5 pl-3 pr-2 text-left text-[13px] disabled:opacity-35 ${active === o.value ? 'bg-white/[0.07]' : ''} ${out ? 'text-white/40' : on || active === o.value ? 'text-white' : 'text-white/75'}`}
      >
        {/* The one in use: the accent bar on its left and a tick on its right. */}
        {on && <span className="absolute left-0.5 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full bg-krypt-gradient" />}
        <span className={`min-w-0 truncate ${on ? 'font-semibold' : ''}`}>{plainLabel(o)}</span>
        {o.free && <span className="shrink-0 rounded border border-white/15 px-1 text-[10px] leading-4 text-white/55">Free</span>}
        {say && <span className="ml-auto shrink-0 text-[11px] text-white/40">{outText(out)}</span>}
        {on && <Check className={`${say ? '' : 'ml-auto '}h-3.5 w-3.5 shrink-0 text-white/80`} strokeWidth={2.5} />}
      </button>
    );
  };

  return (
    <PopMenu anchor={anchor} onClose={onClose} width={380}>
      <div data-model-panel className="flex h-[min(440px,70vh)] flex-col">
          <label className="mb-1.5 flex items-center gap-2 rounded-lg border border-white/[0.07] bg-black/25 px-2.5 py-1.5 text-white/50 focus-within:border-krypt-purple/50">
            <Search className="h-3.5 w-3.5 shrink-0" />
            <input
              ref={input}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
                else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
                else if (e.key === 'Enter' && active) { e.preventDefault(); onPick(active); }
              }}
              placeholder="Search models"
              className="w-full bg-transparent text-[13px] text-white outline-none placeholder:text-white/40"
            />
          </label>
          {groups.length > 1 && (
            <div data-model-filters className="mb-1 flex gap-0.5 overflow-x-auto pb-1 [scrollbar-width:none]">
              <button type="button" data-filter="" onClick={() => narrow(null)} className={chip(!only)}>
                All
              </button>
              {groups.map((g) => (
                <button key={g.label} type="button" data-filter={g.label} title={g.label} onClick={() => narrow(only === g.label ? null : g.label)} className={chip(only === g.label)}>
                  {short(g.label)}
                </button>
              ))}
            </div>
          )}
          <div ref={list} className="min-h-0 flex-1 overflow-y-auto pr-0.5">
            {autoShown && (
              <div className="pb-1">
                <div className="px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">Auto</div>
                {row({ value: AUTO, label: auto!.label ? `Auto · ${auto!.label}` : 'Auto' }, 'auto')}
                <div className="px-3 pb-1 pt-0.5 text-[11px] leading-relaxed text-white/35">Each message goes to the cheapest model that can do it.</div>
              </div>
            )}
            {seen.map((g) => {
              // The whole account is out: every one of its models is, until the same time.
              const pid = g.options.length ? parsePick(g.options[0].value).pid : '';
              const out = pid && g.options.every((o) => parsePick(o.value).pid === pid) ? outOf(`${pid}::`, limits) : null;
              return (
              <div key={g.label} data-heading={g.label} className="pb-1">
                <div className="flex items-baseline gap-2 px-3 pb-1 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">
                  <span className="min-w-0 truncate">{g.label}</span>
                  {out && <span className="shrink-0 text-[11px] font-normal normal-case tracking-normal">{outText(out)}</span>}
                  {g.options.length > 1 && <span className="ml-auto shrink-0 font-mono normal-case tracking-normal text-white/25">{g.options.length + (g.more?.length ?? 0)}</span>}
                </div>
                {g.options.map((o) => row(o, o.value, out))}
                {!!g.more?.length && (
                  <button type="button" data-more={g.label} onClick={() => narrow(g.label)} className="flex w-full items-center rounded-lg px-3 py-1.5 text-left text-xs text-white/55 hover:bg-white/[0.07] hover:text-white">
                    {g.more.length} more…
                  </button>
                )}
                {g.hint && !words.length && <div className="px-3 pb-1 pt-0.5 text-[11px] leading-relaxed text-white/35">{g.hint}</div>}
              </div>
              );
            })}
            {!seen.length && !autoShown && <div className="px-2 py-6 text-center text-xs text-white/40">No model matches.</div>}
            <button type="button" onClick={() => onPick(MANAGE)} className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-white/55 hover:bg-white/[0.07] hover:text-white">
              <Plus className="h-3.5 w-3.5" />
              More models and agents…
            </button>
          </div>
      </div>
    </PopMenu>
  );
}
