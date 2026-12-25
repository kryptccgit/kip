import { useCallback, useMemo } from 'react';
import { CornerUpLeft, Loader2, MessagesSquare, RefreshCw, Trash2, X } from 'lucide-react';
import type { Decision, Item, ThreadMeta } from '@shared/types';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { Transcript } from './Transcript';
import { ResizeHandle, usePanelSize } from './Resize';
import { usePanel } from '../lib/shell';
import { PanelHead } from './PanelHead';
import { Composer } from './Composer';

// A side chat beside its thread: a copy of the conversation up to the last
// finished turn, to ask about without stopping the thread. Its answer can be
// brought back into the thread's composer.

/** The side chat's newest answer: its top-level text after the last question. */
function lastAnswer(items: Item[]): string {
  const out: string[] = [];
  for (let i = items.length - 1; i >= 0; i--) {
    const it = items[i];
    if (it.kind === 'user') break;
    if (it.kind === 'text' && !it.parentToolId && it.text.trim()) out.unshift(it.text.trim());
  }
  return out.join('\n\n');
}

export function SidePanel({ parent, onClose }: { parent: ThreadMeta; onClose: () => void }) {
  const [width, setWidth, resetWidth] = usePanelSize('side', Math.min(window.innerWidth * 0.44, 580));
  const panel = usePanel();
  const sid = parent.sideId;
  const view = useApp((s) => (sid ? s.views[sid] : undefined));
  const running = useApp((s) => (sid ? !!s.running[sid] : false));
  const openSide = useApp((s) => s.openSide);
  const decide = useCallback((itemId: string, d: Decision) => sid && void window.krypt.decide(sid, itemId, d), [sid]);
  const answer = useMemo(() => (view ? lastAnswer(view.items) : ''), [view]);

  const bringBack = (): void => {
    if (!answer) return;
    useApp.getState().setDraft(parent.id, `From a side chat:\n\n${answer}`);
    useApp.getState().toast('ok', "The side chat's answer is in the thread's message box. Edit it, then send or queue it.");
  };
  const discard = async (): Promise<void> => {
    if (sid) await window.krypt.dropSide(sid);
    onClose();
  };

  const btn = 'flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-white/60 hover:bg-white/10 hover:text-white disabled:opacity-35';
  return (
    <div data-side-panel style={{ width, ...panel.style }} className={cls('glass-card relative z-10 flex h-full min-w-[min(300px,calc(100%-340px))] shrink flex-col overflow-hidden rounded-none', panel.border)}>
      <ResizeHandle side={panel.handle} size={width} set={setWidth} reset={resetWidth} min={300} max={panel.room} label="Side chat" />
      <PanelHead
        lead={
          <>
            <MessagesSquare className="h-3.5 w-3.5 shrink-0 text-krypt-purple" />
            <div className="truncate text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Side chat</div>
          </>
        }
        tools={
          <>
          <button onClick={bringBack} disabled={!answer || running} className={btn} title="Put its newest answer in the thread's message box">
            <CornerUpLeft className="h-3 w-3" /> Bring back
          </button>
          <button onClick={() => void openSide(parent.id, undefined, true)} className={btn} title="Start over from where the thread is now">
            <RefreshCw className="h-3 w-3" /> New
          </button>
          <button onClick={() => void discard()} className={btn} title="Throw this side chat away">
            <Trash2 className="h-3 w-3" />
          </button>
          <button onClick={onClose} title="Close (it stays until you start a new one)" className="rounded-md p-1 text-krypt-muted hover:bg-white/10 hover:text-white">
            <X className="h-3.5 w-3.5" />
          </button>
          </>
        }
      />
      {!sid || !view ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-krypt-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Copying the conversation…
        </div>
      ) : (
        <>
          <Transcript key={sid} items={view.items} running={running} decide={decide} actions={{}} quoteTo={sid} />
          <div className="[&>div]:px-3 [&>div]:pb-3">
            <Composer meta={view.meta} running={running} side />
          </div>
        </>
      )}
    </div>
  );
}
