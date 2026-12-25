import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKey, type PointerEvent as ReactPointer, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight, Check, Copy, Home as HomeIcon, Image, LayoutGrid, MoreHorizontal, Pencil, Plus, Redo2, Trash2, Undo2 } from 'lucide-react';
import { MAX_HOMES, type HomeScreen, type Homes } from '@shared/profile';
import { MENU_HEAD, MENU_ITEM, PopMenu } from '../components/PopMenu';
import { cls } from '../lib/format';
import { useLookNow } from '../lib/look';
import { useApp } from '../state/store';
import { AddDrawer, underBar } from './AddDrawer';
import { BackdropPanel } from './BackdropPanel';
import { HomeThumb } from './HomeThumb';
import { fromTemplate, HOME_TEMPLATES } from './templates';
import { addHome, backToClassic, copyHome, goHome, held, moveHome, patchHome, removeHome, travel, useHome } from './useEdit';

const TOOL = 'flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-white/80 outline-none transition hover:bg-white/10 hover:text-white focus-visible:ring-2 focus-visible:ring-krypt-purple disabled:pointer-events-none disabled:opacity-30';

/** Where the main pane is, less what the window's own buttons cover of its top (--win-l and --win-r, lib/shell.ts). */
function useRoom(root: HTMLElement): { left: number; right: number; top: number; width: number } {
  const scale = useLookNow((s) => s.look.scale);
  const [room, setRoom] = useState({ left: 0, right: 0, top: 0, width: 900 });
  useLayoutEffect(() => {
    const read = (): void => {
      const r = root.getBoundingClientRect();
      const css = getComputedStyle(root);
      const px = (name: string, unless: number): number => {
        const v = parseFloat(css.getPropertyValue(name));
        return Number.isFinite(v) ? v : unless;
      };
      const mac = window.krypt.platform === 'darwin';
      // The system draws its buttons in one size whatever the page's own (Customize, Size): never more than they are here.
      const clear = (v: number): number => Math.max(8, Math.min(v, (mac ? 80 : 150) / scale));
      const left = r.left + clear(px('--win-l', mac ? 80 : 0));
      const right = window.innerWidth - r.right + clear(px('--win-r', mac ? 0 : 150));
      setRoom({ left, right, top: r.top, width: window.innerWidth - left - right });
    };
    read();
    const o = new ResizeObserver(read);
    o.observe(root);
    window.addEventListener('resize', read);
    return () => {
      o.disconnect();
      window.removeEventListener('resize', read);
    };
  }, [root, scale]);
  return room;
}

/** The bar over a home being arranged: its homes, what can be put on it, undo, and the way out. */
export function EditBar({ root, homes, home, count }: { root: HTMLElement; homes: Homes; home: HomeScreen; count: number }) {
  const room = useRoom(root);
  const panel = useHome((s) => s.panel);
  const undo = useHome((s) => s.past.length > 0);
  const redo = useHome((s) => s.future.length > 0);
  const [adding, setAdding] = useState<DOMRect | null>(null);
  const words = room.width > 760;
  // A big page in a small window: what is needed least goes into the menu, so the homes and Done stay in reach.
  const tight = room.width < 410;
  const most = homes.list.length >= MAX_HOMES;
  const open = (p: 'add' | 'backdrop'): void => useHome.setState({ panel: panel === p ? null : p, open: null });
  const under = { right: window.innerWidth - root.getBoundingClientRect().right + 12, top: underBar(room.top) };
  // Toasts keep clear of what is open at the right.
  useEffect(() => {
    const root = document.documentElement.style;
    if (panel) root.setProperty('--home-panel', `${Math.max(0, Math.min(panel === 'add' ? 312 : 432, window.innerWidth - 400))}px`);
    return () => void root.removeProperty('--home-panel');
  }, [panel]);
  return (
    <>
      {createPortal(
        <div role="toolbar" aria-label="Edit home screen" style={{ left: room.left, right: room.right, top: room.top + 6 }} className="no-drag fixed z-[45] flex h-10 animate-fade-in items-center gap-1 rounded-xl border border-white/15 bg-krypt-panel px-1 shadow-xl shadow-black/60">
          <Tabs
            homes={homes}
            more={
              tight &&
              ((close, at) => (
                <>
                  <div className="my-1 border-t border-white/[0.07]" />
                  <button role="menuitem" className={MENU_ITEM} disabled={most} onClick={() => (close(), setAdding(at))}>
                    <Plus className="h-3.5 w-3.5" /> New home screen
                  </button>
                  <button role="menuitem" className={MENU_ITEM} onClick={() => (close(), open('backdrop'))}>
                    <Image className="h-3.5 w-3.5" /> Backdrop of this home
                  </button>
                  <button role="menuitem" className={MENU_ITEM} disabled={!undo} onClick={() => (close(), travel(true))}>
                    <Undo2 className="h-3.5 w-3.5" /> Undo
                  </button>
                  <button role="menuitem" className={MENU_ITEM} disabled={!redo} onClick={() => (close(), travel(false))}>
                    <Redo2 className="h-3.5 w-3.5" /> Redo
                  </button>
                </>
              ))
            }
          />
          {!tight && <button data-menu-anchor aria-haspopup="menu" disabled={most} onClick={(e) => setAdding(adding ? null : e.currentTarget.getBoundingClientRect())} className={TOOL} title={most ? `${MAX_HOMES} homes, the most there can be` : 'New home screen'} aria-label="New home screen">
            <Plus className="h-4 w-4" />
          </button>}
          {/* The free part still moves the window. */}
          <span className="drag h-full min-w-2 flex-1" />
          <button aria-pressed={panel === 'add'} onClick={() => open('add')} className={cls(TOOL, panel === 'add' && 'bg-white/15 text-white')} title="Add widget" aria-label="Add widget">
            <LayoutGrid className="h-4 w-4 text-krypt-purple" /> {words && 'Add widget'}
          </button>
          {!tight && <button aria-pressed={panel === 'backdrop'} onClick={() => open('backdrop')} className={cls(TOOL, panel === 'backdrop' && 'bg-white/15 text-white')} title="Backdrop of this home" aria-label="Backdrop of this home">
            <Image className="h-4 w-4" /> {words && 'Backdrop'}
          </button>}
          {!tight && <button disabled={!undo} onClick={() => travel(true)} className={TOOL} title="Undo (Ctrl+Z)" aria-label="Undo">
            <Undo2 className="h-4 w-4" />
          </button>}
          {!tight && <button disabled={!redo} onClick={() => travel(false)} className={TOOL} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
            <Redo2 className="h-4 w-4" />
          </button>}
          <button onClick={() => useApp.getState().setEditHome(false)} className="krypt-btn-primary flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-white outline-none focus-visible:ring-2 focus-visible:ring-white" title="Done (Esc)" aria-label="Done">
            <Check className="h-4 w-4" /> {room.width > 240 && 'Done'}
          </button>
        </div>,
        document.body,
      )}
      {adding && (
        <PopMenu anchor={adding} onClose={() => setAdding(null)} width={440}>
          <div className={MENU_HEAD}>New home screen</div>
          <div className="grid grid-cols-3 gap-1.5 p-1">
            {[{ id: 'classic', name: 'Original', note: "The app's own home." }, ...HOME_TEMPLATES].map((t) => {
              const screen: Pick<HomeScreen, 'name' | 'kind' | 'widgets'> = 'widgets' in t ? fromTemplate(t) : { name: 'Original', kind: 'classic', widgets: [] };
              return (
                <button
                  key={t.id}
                  role="menuitem"
                  title={t.note}
                  onClick={() => {
                    setAdding(null);
                    addHome(screen);
                  }}
                  className="rounded-xl border border-white/10 p-1.5 text-left outline-none hover:border-white/30 hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-krypt-purple"
                >
                  <span className="block overflow-hidden rounded-lg bg-krypt-void">
                    <HomeThumb screen={screen} />
                  </span>
                  <span className="mt-1.5 block truncate px-0.5 font-semibold text-white/85">{t.name}</span>
                </button>
              );
            })}
          </div>
        </PopMenu>
      )}
      {panel === 'add' && <AddDrawer count={count} {...under} />}
      {/* Its own per home: a picture picked late goes to the home it was picked for. */}
      {panel === 'backdrop' && <BackdropPanel key={home.id} home={home} {...under} />}
    </>
  );
}

/** The homes, in order: press for one, double click its name, drag to sort. The dots hold the same for the keyboard. `more`: what the bar has no room for. */
function Tabs({ homes, more }: { homes: Homes; more: false | ((close: () => void, at: DOMRect) => ReactNode) }) {
  const { list, at } = homes;
  const [naming, setNaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  useEffect(() => void box.current?.querySelector(`[data-home="${at}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }), [at, list.length]);

  // More of them than fit: that side fades.
  const [cut, setCut] = useState({ l: false, r: false });
  const names = list.map((h) => h.name).join();
  useLayoutEffect(() => {
    const el = box.current!;
    const read = (): void => {
      const l = el.scrollLeft > 1;
      const r = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setCut((c) => (c.l === l && c.r === r ? c : { l, r }));
    };
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    el.addEventListener('scroll', read, { passive: true });
    return () => {
      o.disconnect();
      el.removeEventListener('scroll', read);
    };
  }, [names, naming]);
  const fade = cut.l || cut.r ? `linear-gradient(90deg, ${cut.l ? 'transparent, #000 24px' : '#000'}, ${cut.r ? '#000 calc(100% - 24px), transparent' : '#000'})` : undefined;

  const order = drag ? (() => {
    const rest = list.filter((h) => h.id !== drag.id);
    rest.splice(drag.to, 0, list.find((h) => h.id === drag.id)!);
    return rest;
  })() : list;

  const press = (e: ReactPointer, id: string): void => {
    if (e.button !== 0 || stop.current || naming) return;
    const x = e.clientX;
    // Where the others stand without this one: how many middles it is past is its new place.
    const others = [...box.current!.querySelectorAll<HTMLElement>('[data-home]')].filter((el) => el.dataset.home !== id).map((el) => el.getBoundingClientRect());
    let to = -1;
    const move = (ev: PointerEvent): void => {
      if (to < 0 && Math.abs(ev.clientX - x) < 6) return;
      to = others.filter((r) => ev.clientX > r.left + r.width / 2).length;
      setDrag((d) => (d?.id === id && d.to === to ? d : { id, to }));
    };
    const end = (keep: boolean): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', lost);
      window.removeEventListener('blur', lost);
      stop.current = held.cancel = null;
      setDrag(null);
      if (keep && to >= 0) moveHome(id, to);
    };
    const up = (): void => end(true);
    const lost = (): void => end(false);
    stop.current = held.cancel = lost;
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', lost);
    window.addEventListener('blur', lost);
  };
  const keys = (e: ReactKey): void => {
    if (naming) return;
    const i = list.findIndex((h) => h.id === at);
    const to = e.key === 'ArrowRight' ? (i + 1) % list.length : e.key === 'ArrowLeft' ? (i - 1 + list.length) % list.length : e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : -1;
    if (e.key === 'F2') setNaming(at);
    else if (to < 0) return;
    else {
      const el = box.current;
      goHome(list[to].id);
      requestAnimationFrame(() => el?.querySelector<HTMLElement>(`[data-home="${list[to].id}"]`)?.focus());
    }
    e.preventDefault();
  };
  const now = list.find((h) => h.id === at) ?? list[0];
  const i = list.indexOf(now);
  const act = (run: () => void) => () => {
    setMenu(null);
    run();
  };
  return (
    <>
      <div ref={box} role="tablist" aria-label="Home screens" data-own-keys onKeyDown={keys} onWheel={(e) => void (e.deltaX || (e.currentTarget.scrollLeft += e.deltaY))} style={{ maskImage: fade, WebkitMaskImage: fade }} className="flex min-w-[56px] items-center gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {order.map((h) =>
          naming === h.id ? (
            <Rename key={h.id} home={h} onDone={() => setNaming(null)} />
          ) : (
            <button
              key={h.id}
              data-home={h.id}
              role="tab"
              aria-selected={h.id === at}
              tabIndex={h.id === at ? 0 : -1}
              onPointerDown={(e) => press(e, h.id)}
              onClick={() => goHome(h.id)}
              onDoubleClick={() => setNaming(h.id)}
              title={`${h.name}. Double click to rename, drag to sort.`}
              className={cls('h-8 max-w-[150px] shrink-0 truncate rounded-lg px-2.5 text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-krypt-purple', h.id === at ? 'bg-white/15 text-white' : 'text-white/60 hover:bg-white/[0.07] hover:text-white', drag?.id === h.id && 'cursor-grabbing ring-1 ring-krypt-purple')}
            >
              {h.name}
            </button>
          ),
        )}
      </div>
      <button data-menu-anchor aria-haspopup="menu" onClick={(e) => setMenu(menu ? null : e.currentTarget.getBoundingClientRect())} className={cls(TOOL, 'px-1.5')} title={`More for ${now.name}`} aria-label={`More for ${now.name}`}>
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {menu && (
        <PopMenu anchor={menu} onClose={() => setMenu(null)} width={220}>
          <div className={cls(MENU_HEAD, 'truncate')}>{now.name}</div>
          <button role="menuitem" className={MENU_ITEM} onClick={act(() => setNaming(now.id))}>
            <Pencil className="h-3.5 w-3.5" /> Rename
          </button>
          <button role="menuitem" className={MENU_ITEM} disabled={list.length >= MAX_HOMES} onClick={act(() => copyHome(now))}>
            <Copy className="h-3.5 w-3.5" /> Duplicate
          </button>
          <button role="menuitem" className={MENU_ITEM} disabled={i === 0} onClick={act(() => moveHome(now.id, i - 1))}>
            <ArrowLeft className="h-3.5 w-3.5" /> Move left
          </button>
          <button role="menuitem" className={MENU_ITEM} disabled={i === list.length - 1} onClick={act(() => moveHome(now.id, i + 1))}>
            <ArrowRight className="h-3.5 w-3.5" /> Move right
          </button>
          <button role="menuitem" className={MENU_ITEM} disabled={now.kind === 'classic'} title="The app's own home card. Its widgets go. Undo brings them back." onClick={act(() => backToClassic(now.id))}>
            <HomeIcon className="h-3.5 w-3.5" /> Back to the original home
          </button>
          <button role="menuitem" className={cls(MENU_ITEM, 'hover:text-rose-200')} disabled={list.length < 2} title={list.length < 2 ? 'This is the only home of this profile.' : undefined} onClick={act(() => removeHome(now.id))}>
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
          {more && more(() => setMenu(null), menu)}
        </PopMenu>
      )}
    </>
  );
}

function Rename({ home, onDone }: { home: HomeScreen; onDone: () => void }) {
  const [name, setName] = useState(home.name);
  const over = useRef(false);
  const end = (keep: boolean): void => {
    if (over.current) return;
    over.current = true;
    const next = name.trim();
    if (keep && next && next !== home.name) patchHome(home.id, { name: next }, { now: true });
    onDone();
  };
  return (
    <input
      autoFocus
      data-own-esc
      value={name}
      maxLength={40}
      aria-label="Name of this home"
      onFocus={(e) => e.target.select()}
      onChange={(e) => setName(e.target.value)}
      onBlur={() => end(true)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') end(true);
        if (e.key === 'Escape') {
          e.preventDefault();
          end(false);
        }
      }}
      className="input h-8 w-[140px] shrink-0 rounded-lg px-2 py-0 text-xs"
    />
  );
}
