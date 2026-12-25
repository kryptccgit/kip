import { useState } from 'react';
import { Copy, Image, Pencil, SquarePen, Trash2 } from 'lucide-react';
import { MAX_HOMES, type HomeScreen } from '@shared/profile';
import { addHome, copyHome, goHome, moveHome, patchHome, removeHome, useHomes } from '../../../home/useEdit';
import { fromTemplate, HOME_TEMPLATES, HomeThumb } from '../../../home/templates';
import { showHome } from '../../../lib/customKeys';
import { cls } from '../../../lib/format';
import { keyLabel } from '../../../lib/keys';
import { useApp } from '../../../state/store';
import { ConfirmDelete } from '../../ui';
import { BTN, Heading } from '../parts';
import { useCustomizeTab } from './tabs';
import { Arrows, FOCUS, TINY, useSort } from './ui';

/** The home in use, with its widgets loose. */
function edit(id: string): void {
  goHome(id);
  useApp.getState().setEditHome(true);
}

export function HomesTab() {
  const { list, at } = useHomes();
  const keys = useApp((s) => s.settings.keys);
  const [naming, setNaming] = useState<string | null>(null);
  const move = (from: number, to: number): void => moveHome(list[from].id, to);
  const { order, held, item } = useSort(list, move);
  const full = list.length >= MAX_HOMES;
  // Nothing when the person uses its keys for something else.
  const editKey = keyLabel('editHome', keys, window.krypt.platform === 'darwin');
  return (
    <>
      <Heading note={`A home screen is what you see before a thread is open. Have a few and switch between them there.${editKey ? ` ${editKey} edits the one on screen.` : ''}`}>Your home screens</Heading>
      <div role="list" className="space-y-2">
        {order.map((h, i) => (
          <div key={h.id} role="listitem" {...(naming === h.id ? {} : item(i))} className={cls('glass-tile flex flex-wrap items-center gap-3 rounded-xl p-2', h.id === at && 'ring-1 ring-white/50', held === h && 'opacity-50')}>
            <button onClick={() => void showHome(h.id)} title={`Open ${h.name}`} aria-label={`Open ${h.name}`} className={cls('w-40 shrink-0 overflow-hidden rounded-lg bg-black/40', FOCUS)}>
              <HomeThumb screen={h} />
            </button>
            <div className="min-w-[130px] flex-1">
              {naming === h.id ? (
                <Name h={h} done={() => setNaming(null)} />
              ) : (
                <div className="flex items-center gap-1">
                  <span className="truncate text-sm font-semibold text-white">{h.name}</span>
                  <button className={TINY} onClick={() => setNaming(h.id)} title="Rename" aria-label={`Rename ${h.name}`}>
                    <Pencil className="h-3 w-3" />
                  </button>
                </div>
              )}
              <div className="text-xs text-white/50">
                {h.id === at ? 'In use. ' : ''}
                {h.kind === 'classic' ? "The app's own." : `${h.widgets.length} ${h.widgets.length === 1 ? 'widget' : 'widgets'}.`}
                {h.bg ? ' Its own backdrop.' : ''}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <button className={BTN} onClick={() => void showHome(h.id)}>
                Open
              </button>
              <button className={BTN} onClick={() => edit(h.id)}>
                <span className="flex items-center gap-1.5">
                  <SquarePen size={13} /> Edit
                </span>
              </button>
              <button className={TINY} onClick={() => useCustomizeTab.setState({ tab: 'backdrop', bgFor: h.id })} title="Its own backdrop" aria-label={`Backdrop of ${h.name}`}>
                <Image className="h-3.5 w-3.5" />
              </button>
              <button className={TINY} disabled={full} onClick={() => copyHome(h)} title="Duplicate" aria-label={`Duplicate ${h.name}`}>
                <Copy className="h-3.5 w-3.5" />
              </button>
              {list.length > 1 && (
                <>
                  <Arrows at={i} of={list.length} name={h.name} onMove={move} />
                  <ConfirmDelete question="Delete it?" title={`Delete ${h.name}`} className={cls(TINY, 'hover:bg-rose-500/15 hover:text-rose-200')} onConfirm={() => removeHome(h.id)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </ConfirmDelete>
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      <Heading note="Each becomes a new home screen, in use at once. Move, size and swap what is on it as you like.">Add a home screen</Heading>
      <div className="grid grid-cols-2 gap-2 min-[1180px]:grid-cols-4">
        {[{ id: 'classic', name: 'Home', note: "The app's own home card, as it ships.", from: { name: 'Home', kind: 'classic' as const, widgets: [] } }, ...HOME_TEMPLATES.map((t) => ({ ...t, from: fromTemplate(t) }))].map((t) => (
          <button key={t.id} disabled={full} onClick={() => addHome(t.from)} className={cls('glass-tile rounded-xl p-2 text-left opacity-85 transition hover:opacity-100 disabled:opacity-40', FOCUS)}>
            <span className="block overflow-hidden rounded-lg bg-black/40">
              <HomeThumb screen={t.from} />
            </span>
            <span className="mt-1.5 block text-xs font-semibold text-white/90">{t.id === 'classic' ? "The app's own" : t.name}</span>
            <span className="block text-[11px] leading-snug text-white/50">{t.note}</span>
          </button>
        ))}
      </div>
      {full && <div className="mt-2 text-xs text-white/50">That is {MAX_HOMES} home screens, the most a profile holds. Delete one to add another.</div>}
    </>
  );
}

function Name({ h, done }: { h: HomeScreen; done: () => void }) {
  const [name, setName] = useState(h.name);
  const save = (): void => {
    if (name.trim() && name.trim() !== h.name) patchHome(h.id, { name: name.trim() }, { now: true });
    done();
  };
  return (
    <input
      autoFocus
      onFocus={(e) => e.target.select()}
      value={name}
      maxLength={40}
      onChange={(e) => setName(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === 'Enter') save();
        if (e.key === 'Escape') {
          e.preventDefault();
          done();
        }
      }}
      className="input max-w-[220px] py-1 text-sm"
      aria-label="Name of the home screen"
    />
  );
}
