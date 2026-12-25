import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { LayoutDashboard } from 'lucide-react';
import type { HomeScreen, Homes } from '@shared/profile';
import { useShallow } from 'zustand/react/shallow';
import { cls } from '../lib/format';
import { useSafeLook } from '../lib/look';
import { useApp } from '../state/store';
import { Canvas } from './Canvas';
import { EditBar } from './EditBar';
import { useHomeKeys } from './homeKeys';
import { canvasOf, flushHomes, goHome, useHome, useHomes } from './useEdit';
import { WidgetSettings } from './WidgetSettings';

const FADE = 180;
const still = (): boolean => document.documentElement.classList.contains('look-still');

/**
 * What stands where no thread and no page does: the home screen in use. `classic` is the app's own home card, shown as
 * it is on a home nobody changed. Arranging it (useEdit.ts, Canvas.tsx, EditBar.tsx) happens in place.
 */
export function HomePage({ classic }: { classic: ReactNode }) {
  const safe = useSafeLook();
  const homes = useHomes();
  const [asked, simple] = useApp(useShallow((s) => [s.editHome, s.settings.experience === 'simple']));
  const editing = asked && !safe;
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  // The home left behind stays for the length of the fade.
  const [on, setOn] = useState<{ at: string; was: string | null }>({ at: homes.at, was: null });
  if (on.at !== homes.at) setOn({ at: homes.at, was: still() ? null : on.at });
  useEffect(() => {
    if (!on.was) return;
    const t = setTimeout(() => setOn((o) => ({ ...o, was: null })), FADE);
    return () => clearTimeout(t);
  }, [on]);

  useEffect(() => flushHomes, []);
  useEffect(() => {
    if (!asked || !safe) return;
    useApp.getState().setEditHome(false);
    useApp.getState().toast('warn', 'The safe look is on, so this is the app as it ships. Turn it off to arrange your home screen.');
  }, [asked, safe]);
  useHomeKeys(!safe, editing);

  const home = homes.list.find((h) => h.id === homes.at) ?? homes.list[0];
  const arranged = editing ? canvasOf(home, simple) : home;
  const open = useHome((s) => s.open);
  const opened = editing && open ? arranged.widgets.find((w) => w.id === open) : undefined;
  if (safe) return <div className="relative h-full">{classic}</div>;
  return (
    <div
      ref={setRoot}
      // The strip with the dots is under the page that scrolls, not in it: the wheel moves the page from there too.
      onWheel={(e) => {
        const page = e.currentTarget.querySelector(`[id="home-${homes.at}"] [data-home-scroll]`);
        if (!editing && !e.ctrlKey && page && !page.contains(e.target as Node)) page.scrollTop += e.deltaY;
      }}
      className="relative h-full overflow-hidden"
    >
      {homes.list
        .filter((h) => h.id === homes.at || h.id === on.was)
        .map((h) => (
          <Layer key={h.id} home={h.id === homes.at ? arranged : h} editing={editing && h.id === homes.at} leaving={h.id !== homes.at} fade={!!on.was} many={homes.list.length > 1} classic={classic} />
        ))}
      {!editing && <Extras homes={homes} />}
      {editing && root && <EditBar root={root} homes={homes} home={home} count={arranged.widgets.length} />}
      {opened && <WidgetSettings key={opened.id} w={opened} home={home.id} />}
    </div>
  );
}

/** While it is used, a home ends over the dots and the Customize button: they never lie on a widget. The app's own home alone is as it always was. */
function Layer({ home, editing, leaving, fade, many, classic }: { home: HomeScreen; editing: boolean; leaving: boolean; fade: boolean; many: boolean; classic: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    el.current?.toggleAttribute('inert', leaving);
    if (!fade) return;
    const a = el.current?.animate([{ opacity: leaving ? 1 : 0 }, { opacity: leaving ? 0 : 1 }], { duration: FADE, easing: 'ease-out', fill: leaving ? 'forwards' : 'none' });
    // Come back to before the fade was over: the old one would hold it invisible.
    return () => a?.cancel();
    // Only when it comes or goes, not when the fade is over.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leaving]);
  return (
    <div ref={el} id={`home-${home.id}`} {...(many && !leaving ? { role: 'tabpanel', 'aria-label': home.name } : {})} className={cls('absolute inset-x-0 top-0', !editing && (many || home.kind === 'canvas') ? 'bottom-10' : 'bottom-0', leaving && 'pointer-events-none')}>
      {home.kind === 'classic' ? classic : <Canvas home={home} editing={editing} />}
    </div>
  );
}

/** Over the home while it is used: a dot for each home when there are several, and the quiet way into arranging it. */
function Extras({ homes }: { homes: Homes }) {
  const box = useRef<HTMLDivElement>(null);
  const { list, at } = homes;
  return (
    <>
      {list.length > 1 && (
        <div
          ref={box}
          role="tablist"
          aria-label="Home screens"
          onKeyDown={(e) => {
            const i = list.findIndex((h) => h.id === at);
            const to = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : null;
            if (to === null || e.ctrlKey || e.altKey || e.metaKey) return;
            e.preventDefault();
            const id = list[(to + list.length) % list.length].id;
            goHome(id);
            requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-dot="${id}"]`)?.focus());
          }}
          className="no-drag absolute bottom-2 left-1/2 z-20 flex -translate-x-1/2 items-center rounded-full bg-black/25 px-1 [html.look-bg_&]:bg-black/50"
        >
          {list.map((h) => (
            <button key={h.id} data-dot={h.id} role="tab" aria-selected={h.id === at} aria-controls={h.id === at ? `home-${h.id}` : undefined} aria-label={h.name} tabIndex={h.id === at ? 0 : -1} onClick={() => goHome(h.id)} className="group/dot relative flex h-6 items-center px-1.5 outline-none">
              <span className={cls('h-1.5 rounded-full transition-all group-focus-visible/dot:ring-2 group-focus-visible/dot:ring-white/80', h.id === at ? 'w-4 bg-white/80' : 'w-1.5 bg-white/35 group-hover/dot:bg-white/70')} />
              <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 mb-1 -translate-x-1/2 whitespace-nowrap rounded-lg border border-white/10 bg-krypt-panel px-2 py-1 text-[11px] font-semibold text-white/85 opacity-0 transition-opacity group-hover/dot:opacity-100 group-focus-visible/dot:opacity-100">
                {h.name}
              </span>
            </button>
          ))}
        </div>
      )}
      <button
        onClick={() => useApp.getState().setEditHome(true)}
        aria-label="Customize this home screen"
        className="no-drag group/c absolute bottom-2 right-4 z-20 flex h-8 items-center rounded-lg px-2 text-xs font-semibold text-white/40 outline-none transition [:where(html.look-bg)_&]:bg-black/50 [:where(html.look-bg)_&]:text-white/80 hover:bg-krypt-panel hover:text-white focus-visible:bg-krypt-panel focus-visible:text-white focus-visible:ring-2 focus-visible:ring-krypt-purple"
      >
        <LayoutDashboard className="h-4 w-4" />
        <span className="max-w-0 overflow-hidden whitespace-nowrap opacity-0 transition-all duration-150 group-hover/c:ml-1.5 group-hover/c:max-w-[90px] group-hover/c:opacity-100 group-focus-visible/c:ml-1.5 group-focus-visible/c:max-w-[90px] group-focus-visible/c:opacity-100">Customize</span>
      </button>
    </>
  );
}
