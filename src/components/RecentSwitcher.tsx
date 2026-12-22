import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { KIP } from '@shared/types';
import { useApp } from '../state/store';
import { cls, timeAgo } from '../lib/format';
import { closeLooks, modalInFront } from '../lib/front';
import { matchKey } from '../lib/keys';

/**
 * Ctrl+Tab: back to the thread you were on before. Hold Ctrl and press Tab again to go further back (Shift goes the
 * other way); letting go of Ctrl opens the one marked. Escape leaves you where you were. The order is the order threads
 * were opened in this window (`recent` in the store), then every other thread by when it last changed.
 * A list over the page while Ctrl is held: portaled to body, so it is no-drag and no glass panel clips it.
 */
export function RecentSwitcher() {
  const [open, show] = useState<{ ids: string[]; at: number } | null>(null);
  // The handlers read this, set at once: two presses can arrive before the next draw.
  const state = useRef(open);
  const setOpen = (v: { ids: string[]; at: number } | null): void => {
    state.current = v;
    show(v);
  };
  const threads = useApp((s) => s.threads);
  const projects = useApp((s) => s.projects);

  useEffect(() => {
    const list = (): string[] => {
      const s = useApp.getState();
      const live = s.threads.filter((t) => !t.side && !t.settledAt);
      const known = new Set(live.map((t) => t.id));
      const seen = s.recent.filter((id) => known.has(id));
      const rest = live.filter((t) => !seen.includes(t.id)).sort((a, b) => b.updatedAt - a.updatedAt).map((t) => t.id);
      return [...seen, ...rest].slice(0, 9);
    };
    const go = (id: string | undefined): void => {
      setOpen(null);
      if (!id || id === useApp.getState().activeThreadId) return;
      closeLooks();
      void useApp.getState().selectThread(id);
    };
    const down = (e: KeyboardEvent): void => {
      const keys = useApp.getState().settings.keys;
      const fwd = matchKey(e, 'recentThread', keys);
      const back = !fwd && matchKey(e, 'recentThreadBack', keys);
      const cur = state.current;
      if (!fwd && !back) {
        if (cur && e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setOpen(null);
        }
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const by = fwd ? 1 : -1;
      if (cur) return setOpen({ ids: cur.ids, at: (cur.at + by + cur.ids.length) % cur.ids.length });
      if (modalInFront()) return;
      const ids = list();
      if (!ids.length) return;
      // The first press lands on the thread before this one; from the home screen, on the last one opened.
      const here = ids.indexOf(useApp.getState().activeThreadId ?? '');
      const at = here < 0 ? (by > 0 ? 0 : ids.length - 1) : (here + by + ids.length) % ids.length;
      // A key of the person's own with no Ctrl or Cmd in it has nothing to let go of: it switches at once.
      if (!e.ctrlKey && !e.metaKey) return go(ids[at]);
      setOpen({ ids, at });
    };
    const up = (e: KeyboardEvent): void => {
      const cur = state.current;
      if (cur && (e.key === 'Control' || e.key === 'Meta')) go(cur.ids[cur.at]);
    };
    // The window lost the keyboard with Ctrl still down: its release never arrives.
    const blur = (): void => setOpen(null);
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
      window.removeEventListener('blur', blur);
    };
  }, []);

  if (!open) return null;
  const rows = open.ids.map((id) => threads.find((t) => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t);
  return createPortal(
    <div className="no-drag pointer-events-none fixed inset-0 z-[95] flex items-start justify-center pt-[16vh]">
      <div role="listbox" aria-label="Recent threads" data-recent-switcher className="glass-card pointer-events-auto w-[420px] max-w-[90vw] rounded-2xl p-1.5">
        <div className="px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">Recent threads</div>
        {rows.map((t, i) => (
          <div
            key={t.id}
            role="option"
            aria-selected={i === open.at}
            onMouseDown={(e) => {
              e.preventDefault();
              setOpen(null);
              void useApp.getState().selectThread(t.id);
            }}
            className={cls('flex cursor-pointer items-center gap-2 rounded-lg px-3 py-1.5 text-[13px]', i === open.at ? 'bg-white/[0.09] text-white' : 'text-white/70')}
          >
            <span className="min-w-0 flex-1 truncate">{t.title}</span>
            <span className="shrink-0 text-[11px] text-white/35">{t.projectId === KIP ? 'Kip' : (projects.find((p) => p.id === t.projectId)?.name ?? '')}</span>
            <span className="w-14 shrink-0 text-right font-mono text-[10px] text-white/30">{timeAgo(new Date(t.updatedAt).toISOString())}</span>
          </div>
        ))}
        <div className="px-3 pb-1 pt-1.5 text-[11px] text-white/35">Tab again goes further back. Let go to open it, Esc to stay.</div>
      </div>
    </div>,
    document.body,
  );
}
