import { useLayoutEffect, useMemo, useReducer, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Check, Copy, GripVertical, LayoutGrid, Link2, ListTodo, Plus, X } from 'lucide-react';
import { profilesOf } from '@shared/profile';
import { badgeInk } from '../../lib/badge';
import { cls } from '../../lib/format';
import { useApp } from '../../state/store';
import { hold } from '../../lib/hold';
import { useHome } from '../useEdit';
import { PAGES } from './goto';
import { Blank, CHIP, FOCUS, HEX, Label, str, useKept, useList, useOnce, useSize, type BodyProps } from './kit';
import { hostOf, makeLink, MAX_TODOS, moved, PAGE_GAP, pageFit, readLink, readTodos, writeTodos } from './pure';

// Personal: the note, the to-do list, links, app pages and the profile switcher.

export function Note({ w, set }: BodyProps) {
  const t = useKept(str(w.opts.text), (text) => set({ text }), 600);
  const tint = str(w.opts.tint);
  return (
    <textarea
      value={t.value}
      onChange={(e) => t.change(e.target.value)}
      onBlur={t.flush}
      maxLength={20_000}
      aria-label={w.title || 'Note'}
      placeholder="Write anything. It saves itself."
      style={HEX.test(tint) ? { backgroundColor: `${tint}26`, boxShadow: `inset 3px 0 0 ${tint}` } : undefined}
      className={cls('block h-full w-full resize-none rounded-lg bg-transparent py-1.5 pr-2 text-[13.5px] leading-relaxed text-white/90 outline-none placeholder:text-white/30', HEX.test(tint) ? 'pl-4' : 'pl-2')}
    />
  );
}

/** What is typed in 'Add one' and not added yet, by profile and widget: there again after another profile was in use. */
const typed = new Map<string, string>();
hold(() => typed.size > 0);

export function TodoList({ w, set }: BodyProps) {
  const items = useList(w.opts.items);
  const kept = useKept(items, (list) => set({ items: list }), 600);
  const list = readTodos(kept.value);
  const box = useRef<HTMLDivElement>(null);
  const key = `${useApp((s) => s.settings.profileId)}:${w.id}`;
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const add = typed.get(key) ?? '';
  const setAdd = (text: string): void => {
    if (text) typed.set(key, text);
    else typed.delete(key);
    draw();
  };
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const done = list.filter((t) => t.done).length;
  const save = (next: typeof list, now = true): void => kept.change(writeTodos(next), now);
  const focus = (i: number): void => void requestAnimationFrame(() => box.current?.querySelectorAll<HTMLInputElement>('[data-todo]')[i]?.focus());
  const go = (i: number, to: number): void => {
    const next = moved(list, i, to);
    if (next === list) return;
    save(next);
    focus(to);
  };
  const drop = (i: number): void => save(list.filter((_, k) => k !== i));
  const keys = (e: KeyboardEvent, i: number): void => {
    if (e.nativeEvent.isComposing) return;
    const by = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (by) {
      e.preventDefault();
      if (e.altKey) go(i, i + by);
      else if (i + by >= 0) i + by < list.length ? focus(i + by) : box.current?.querySelector<HTMLInputElement>('[data-todo-add]')?.focus();
    } else if (e.key === 'Enter') (e.target as HTMLElement).blur();
    else if (e.key === 'Backspace' && !list[i].text) {
      e.preventDefault();
      drop(i);
      if (list.length > 1) focus(Math.max(0, i - 1));
    }
  };
  const submit = (e: FormEvent): void => {
    e.preventDefault();
    const text = add.trim();
    if (!text || list.length >= MAX_TODOS) return;
    save([...list, { done: false, text }]);
    setAdd('');
    requestAnimationFrame(() => box.current?.querySelector('[data-todo-add]')?.scrollIntoView({ block: 'nearest' }));
  };
  const full = list.length >= MAX_TODOS;
  return (
    <div ref={box} className="flex h-full flex-col">
      <Label w={w} right={list.length > 0 && (
        <span className="flex shrink-0 items-center gap-2 text-[11px] text-white/45">
          <span className="tabular-nums">{done} of {list.length}</span>
          {done > 0 && <button onClick={() => save(list.filter((t) => !t.done))} className={cls('rounded px-1.5 py-0.5 hover:bg-white/10 hover:text-white', FOCUS)}>Clear done</button>}
        </span>
      )}>To do</Label>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {!list.length && <div className="flex h-full items-center justify-center gap-2 px-2 text-center text-[12px] text-white/40"><ListTodo className="h-4 w-4 shrink-0" /> Nothing to do. Add the first one.</div>}
        {list.map((t, i) => (
          <div
            key={i}
            onDragOver={(e) => {
              if (!drag) return;
              e.preventDefault();
              if (drag.over !== i) setDrag({ ...drag, over: i });
            }}
            onDrop={(e) => {
              if (!drag) return;
              e.preventDefault();
              e.stopPropagation();
              const next = moved(list, drag.from, i);
              if (next !== list) save(next);
              setDrag(null);
            }}
            className={cls('group flex items-center rounded-lg hover:bg-white/[0.04] focus-within:bg-white/[0.05]', drag?.from === i && 'opacity-40', drag && drag.over === i && drag.from !== i && (drag.over < drag.from ? 'shadow-[inset_0_2px_0_rgb(var(--k-a2))]' : 'shadow-[inset_0_-2px_0_rgb(var(--k-a2))]'))}
          >
            <span
              draggable
              aria-hidden
              title="Drag to move. Alt with the arrow keys moves it too."
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', t.text);
                setDrag({ from: i, over: i });
              }}
              onDragEnd={() => setDrag(null)}
              className="shrink-0 cursor-grab py-1.5 pl-0.5 text-white/0 transition group-focus-within:text-white/25 group-hover:text-white/30"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </span>
            <button role="checkbox" aria-checked={t.done} aria-label={t.text || 'Empty line'} onClick={() => save(list.map((x, k) => (k === i ? { ...x, done: !x.done } : x)))} className={cls('mx-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition', FOCUS, t.done ? 'krypt-btn-primary text-white' : 'border-white/30 hover:border-white/60')}>
              {t.done && <Check className="h-3 w-3" strokeWidth={3} />}
            </button>
            <input
              data-todo
              value={t.text}
              maxLength={1900}
              title={t.text}
              aria-label={`To do ${i + 1}`}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              onChange={(e) => save(list.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)), false)}
              onBlur={kept.flush}
              onKeyDown={(e) => keys(e, i)}
              className={cls('min-w-0 flex-1 truncate bg-transparent px-1 py-1.5 text-[13px] outline-none', t.done ? 'text-white/40 line-through' : 'text-white/90')}
            />
            <button onClick={() => drop(i)} aria-label={`Delete ${t.text || 'this line'}`} title="Delete" className={cls('mr-0.5 shrink-0 rounded-md p-1 text-white/45 opacity-0 transition hover:bg-white/10 hover:text-white focus-visible:opacity-100 group-hover:opacity-100', FOCUS)}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
      <form onSubmit={submit} className="mt-1 flex shrink-0 items-center gap-1 border-t border-white/[0.07] pt-1">
        <Plus className="ml-1.5 h-3.5 w-3.5 shrink-0 text-white/35" />
        <input data-todo-add value={add} onChange={(e) => setAdd(e.target.value)} disabled={full} maxLength={1900} aria-label="Add to the list" placeholder={full ? `${MAX_TODOS} is the most. Clear some first.` : 'Add one'} className="min-w-0 flex-1 rounded bg-transparent px-1.5 py-1.5 text-[13px] text-white outline-none placeholder:text-white/35" />
        {add.trim() && <button aria-label="Add" title="Add (Enter)" className={cls('rounded-md px-2 py-1 text-[11px] font-semibold text-white/80 hover:bg-white/10', FOCUS)}>Add</button>}
      </form>
    </div>
  );
}

/** Two boxes that make one link. Used in the empty widget and in its options. onNo: whether it says what is wrong with them. */
export function AddLink({ onAdd, onNo }: { onAdd: (item: string) => void; onNo?: (no: boolean) => void }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [no, setNo] = useState('');
  useLayoutEffect(() => onNo?.(!!no), [no, onNo]);
  const go = (e: FormEvent): void => {
    e.preventDefault();
    const r = makeLink(name, url);
    if ('error' in r) return setNo(r.error);
    onAdd(r.item);
    setName('');
    setUrl('');
    setNo('');
  };
  return (
    <form onSubmit={go} className="w-full text-left">
      <div className="flex flex-wrap gap-1.5">
        <input value={url} onChange={(e) => (setUrl(e.target.value), setNo(''))} maxLength={20_000} aria-label="Address" aria-invalid={!!no} placeholder="https://" className="input !w-auto min-w-[110px] flex-[2] !px-2.5 !py-1.5 !text-xs" />
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} aria-label="Name" placeholder="Name" className="input !w-auto min-w-[80px] flex-1 !px-2.5 !py-1.5 !text-xs" />
        <button disabled={!url.trim()} className={cls(CHIP, 'h-8 px-3 text-xs disabled:opacity-40')}>Add</button>
      </div>
      {no && <div role="alert" className="mt-1.5 text-[11px] text-amber-200">{no}</div>}
    </form>
  );
}

export function Links({ w, set }: BodyProps) {
  const items = useList(w.opts.items);
  const links = useMemo(() => items.map(readLink).filter((l) => !!l), [items]);
  const [box, { w: wide, h }] = useSize<HTMLDivElement>();
  // Told by the form: a `:has([role=alert])` for it had every row that came into a thread style the whole page anew.
  const [no, setNo] = useState(false);
  const options = (): void => {
    useApp.getState().setEditHome(true);
    useHome.setState({ sel: [w.id], open: w.id, panel: null });
  };
  return (
    <div ref={box} className="h-full overflow-y-auto">
      {links.length ? (
        <div className="grid min-h-full auto-rows-min grid-cols-[repeat(auto-fill,minmax(min(124px,100%),1fr))] content-center gap-1.5">
          {links.map((l, i) => (
            <button key={i} onClick={() => void window.krypt.openExternal(l.url)} title={`${l.name}\n${l.url}\nOpens in your browser`} className={cls('flex min-w-0 items-center gap-2.5 rounded-xl border border-white/[0.07] bg-white/[0.03] px-2 py-1.5 [@container_(max-height:40px)]:border-0 [@container_(max-height:40px)]:py-0 text-left transition hover:border-white/20 hover:bg-white/[0.07]', FOCUS)}>
              <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-white/[0.09] text-[12px] font-bold text-white/85">{[...l.name][0].toUpperCase()}</span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold leading-tight text-white/90">{l.name}</span>
                {l.name !== hostOf(l.url) && <span className="block truncate text-[10.5px] [@container_(max-height:40px)]:hidden leading-tight text-white/40">{hostOf(l.url)}</span>}
              </span>
            </button>
          ))}
        </div>
      ) : (h > 80 && wide > 220) || (h > 62 && wide > 270) ? (
        <div className="flex min-h-full flex-col items-center justify-center gap-2.5 px-1 [@container_(max-height:80px)]:gap-1.5">
          {!no && <div className="flex items-center gap-2 text-[13px] font-semibold text-white/75"><Link2 className="h-4 w-4 text-white/35" /> Add your first link</div>}
          <AddLink onNo={setNo} onAdd={(item) => set({ items: [...items.filter(readLink), item] })} />
        </div>
      ) : (
        <Blank note="A name and an address each." action={{ label: 'Add a link', run: options }}>No links yet</Blank>
      )}
    </div>
  );
}

export function Pages({ w }: BodyProps) {
  const show = useList(w.opts.show);
  const waits = useApp((s) => Object.keys(s.needs).length > 0);
  const list = show.map((id) => PAGES.find((p) => p.id === id)).filter((p) => !!p);
  const [box, { w: wide, h }] = useSize<HTMLDivElement>();
  const fit = pageFit(list.length, wide, h);
  return (
    <div ref={box} className="h-full overflow-y-auto">
      {!list.length && <Blank icon={LayoutGrid}>Pick some pages in this widget&apos;s options.</Blank>}
      <div className="grid min-h-full" style={{ gap: PAGE_GAP, gridTemplateColumns: `repeat(${fit.cols}, minmax(0, 1fr))`, gridAutoRows: `minmax(${fit.row}px, 1fr)` }}>
        {list.map((p) => (
          <button key={p.id} onClick={() => void p.run()} title={p.note ? `${p.name}\n${p.note}` : p.name} aria-label={p.name} className={cls('flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl px-1.5 py-1.5 [@container_(max-height:40px)]:py-0 text-white/75 transition hover:bg-white/[0.07] hover:text-white', FOCUS)}>
            <span className="relative">
              <p.icon className="h-5 w-5" />
              {p.id === 'board' && waits && <span title="A thread needs you" className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-amber-400" />}
            </span>
            {fit.names && <span className="max-w-full truncate text-[11px] font-semibold leading-tight [@container_(max-height:40px)]:hidden">{p.name}</span>}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Profiles() {
  const saved = useApp((s) => s.settings.profiles);
  const id = useApp((s) => s.settings.profileId);
  // Names and badges only: the live settings the one in use is made of don't matter here.
  const { list, at } = useMemo(() => profilesOf({ profiles: saved, profileId: id }), [saved, id]);
  const [busy, go] = useOnce();
  const run = (op: Parameters<ReturnType<typeof useApp.getState>['doProfile']>[0]): void => go(() => useApp.getState().doProfile(op));
  // The one in use is in sight, however low the widget. Only this box scrolls, never the page.
  const [box, { w: wide, h }] = useSize<HTMLDivElement>();
  useLayoutEffect(() => {
    const el = box.current;
    const on = el?.querySelector('[aria-pressed=true]');
    if (!el || !on) return;
    const [a, b] = [el.getBoundingClientRect(), on.getBoundingClientRect()];
    if (b.top < a.top || b.bottom > a.bottom) el.scrollTop += b.top - a.top - Math.max(0, (a.height - b.height) / 2);
  }, [at, wide, h, list.length]);
  return (
    <div ref={box} className="h-full overflow-y-auto">
      <div className={cls('grid min-h-full content-center gap-1.5 p-0.5', list.length < 2 ? 'max-w-[520px] grid-cols-[repeat(auto-fit,minmax(min(120px,100%),1fr))]' : 'grid-cols-[repeat(auto-fill,minmax(min(120px,100%),1fr))]')}>
        {list.map((p) => {
          const on = p.id === at;
          return (
            <button key={p.id} disabled={busy} aria-pressed={on} onClick={() => !on && run({ op: 'use', id: p.id })} title={on ? `${p.name} is in use` : `Switch to ${p.name}`} className={cls('flex min-w-0 items-center gap-2.5 rounded-xl border px-2 py-1.5 [@container_(max-height:40px)]:border-0 [@container_(max-height:40px)]:py-0 text-left transition disabled:opacity-60', FOCUS, on ? 'border-krypt-purple/60 bg-krypt-purple/15' : 'border-white/[0.07] bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.07]')}>
              <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full shadow-[inset_0_0_0_1px_rgb(var(--k-ink)_/_0.2)]" style={{ background: `linear-gradient(135deg, ${p.badge[0]}, ${p.badge[1]})`, color: badgeInk(p.badge) }}>{on && <Check className="h-3.5 w-3.5 drop-shadow" strokeWidth={3} />}</span>
              <span className={cls('truncate text-[13px] font-semibold', on ? 'text-white' : 'text-white/80')}>{p.name}</span>
            </button>
          );
        })}
        {list.length < 2 && (
          <button disabled={busy} onClick={() => run({ op: 'copy', id: at })} title="Makes a second profile that looks like this one, and puts it in use. Change it as you like: this one stays as it is." className={cls('flex min-w-0 items-center gap-2.5 rounded-xl border border-dashed border-white/15 px-2 py-1.5 [@container_(max-height:40px)]:border-0 [@container_(max-height:40px)]:py-0 text-left text-white/60 transition hover:border-white/30 hover:text-white disabled:opacity-60', FOCUS)}>
            <span className="flex h-6 w-6 shrink-0 items-center justify-center"><Copy className="h-4 w-4" /></span>
            <span className="truncate text-[13px] font-semibold">Make a second</span>
          </button>
        )}
      </div>
    </div>
  );
}
