import { useCallback, type KeyboardEvent } from 'react';
import { ArrowLeftRight, Columns2, Loader2, X } from 'lucide-react';
import { KIP, type Decision } from '@shared/types';
import { useApp } from '../state/store';
import { Transcript } from './Transcript';
import { ResizeHandle, usePanelSize } from './Resize';
import { usePanel } from '../lib/shell';
import { cls } from '../lib/format';
import { matchKey } from '../lib/keys';
import { Composer } from './Composer';

// A second thread beside the one on screen: its transcript and its own message box, so two pieces of work can
// be watched and answered at once. It is the thread itself, not a copy.

export function BesidePanel({ tid, mainTid, onClose }: { tid: string; mainTid: string; onClose: () => void }) {
  const [width, setWidth, resetWidth] = usePanelSize('beside', Math.min(window.innerWidth * 0.46, 640));
  const panel = usePanel();
  const view = useApp((s) => s.views[tid]);
  const running = useApp((s) => !!s.running[tid]);
  const threads = useApp((s) => s.threads);
  const projects = useApp((s) => s.projects);
  const decide = useCallback((itemId: string, d: Decision) => void window.krypt.decide(tid, itemId, d), [tid]);
  const others = threads.filter((t) => t.id !== mainTid && !t.side && !t.settledAt).slice(0, 80);
  const label = (pid: string): string => (pid === KIP ? 'Kip' : projects.find((p) => p.id === pid)?.name ?? '');
  const swap = (): void => {
    const s = useApp.getState();
    void s.selectThread(tid).then(() => s.openBeside(mainTid));
  };
  // Esc and Y / N pressed in this pane are for its own thread: the thread view leaves them alone
  // (keyBelongsElsewhere in App.tsx). The pane takes focus on a click, so a key after one lands here.
  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    // Not a key from something this pane opened over the page (React hands those up too).
    if (e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
    const keys = useApp.getState().settings.keys;
    if (matchKey(e, 'stop', keys)) {
      if (!running) return;
      e.preventDefault();
      void window.krypt.interrupt(tid);
      return;
    }
    const el = e.target as HTMLElement;
    if (e.repeat || el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.isContentEditable) return;
    const pending = [...(view?.items ?? [])].reverse().find((i) => i.kind === 'approval' && i.status === 'pending');
    if (!pending) return;
    if (matchKey(e, 'allow', keys)) decide(pending.id, { kind: 'approval', allow: true });
    else if (matchKey(e, 'deny', keys)) decide(pending.id, { kind: 'approval', allow: false });
  };
  const btn = 'flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-white/60 hover:bg-white/10 hover:text-white';
  return (
    <div data-beside-panel tabIndex={-1} onKeyDown={onKey} style={{ width, ...panel.style }} className={cls('glass-card relative z-10 flex h-full min-w-[320px] shrink flex-col overflow-hidden rounded-none outline-none', panel.border)}>
      <ResizeHandle side={panel.handle} size={width} set={setWidth} reset={resetWidth} min={300} max={panel.room} label="Second thread" />
      <div className="flex h-[52px] shrink-0 items-center gap-2 border-b border-white/[0.06] pl-[max(0.75rem,var(--win-l,0px))] pr-[max(0.75rem,var(--win-r,150px))]">
        <Columns2 className="h-3.5 w-3.5 shrink-0 text-krypt-purple" />
        <select
          className="input min-w-0 flex-1 py-1 text-xs"
          value={tid}
          title="The thread shown beside"
          onChange={(e) => void useApp.getState().openBeside(e.target.value)}
        >
          {others.map((t) => (
            <option key={t.id} value={t.id} className="bg-krypt-panel">
              {t.title} · {label(t.projectId)}
            </option>
          ))}
        </select>
        <button onClick={swap} className={btn} title="Swap the two threads">
          <ArrowLeftRight className="h-3 w-3" />
        </button>
        <button onClick={onClose} title="Close this pane (the thread carries on)" className="rounded-md p-1 text-krypt-muted hover:bg-white/10 hover:text-white">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      {!view ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-sm text-krypt-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Opening…
        </div>
      ) : (
        <>
          {view.items.length === 0 ? <div className="flex flex-1 items-center justify-center px-6 text-center text-sm text-krypt-muted">Nothing in this thread yet.</div> : <Transcript key={tid} items={view.items} running={running} decide={decide} actions={{}} quoteTo={tid} />}
          <div className="[&>div]:px-3 [&>div]:pb-3">
            <Composer meta={view.meta} running={running} side beside />
          </div>
        </>
      )}
    </div>
  );
}
