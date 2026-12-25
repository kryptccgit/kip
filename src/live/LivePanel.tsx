import { PictureInPicture2, Radio, X } from 'lucide-react';
import type { Item, ThreadMeta } from '@shared/types';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { usePanel } from '../lib/shell';
import { PanelHead } from '../components/PanelHead';
import { ResizeHandle, usePanelSize } from '../components/Resize';
import { Stage } from './Stage';
import { useExtras } from './useLive';

/** Live, beside the chat: what this thread's AI is doing. The window shows every thread at once (LiveWindow.tsx). */
export function LivePanel({ meta, items, running, onClose, edge }: { meta: ThreadMeta; items: Item[]; running: boolean; onClose: () => void; edge: boolean }) {
  const [width, setWidth, resetWidth] = usePanelSize('live', Math.min(window.innerWidth * 0.42, 620));
  const panel = usePanel(edge);
  const extras = useExtras(meta.id, items, running);
  const cwd = useApp((s) => meta.worktree?.path ?? s.projects.find((p) => p.id === meta.projectId)?.path);
  const btn = 'rounded-md p-1 text-krypt-muted hover:bg-white/10 hover:text-white';
  return (
    <div data-live-panel style={{ width, ...panel.style }} className={cls('glass-card relative z-10 flex h-full min-w-[min(300px,calc(100%-340px))] shrink flex-col overflow-hidden rounded-none', panel.border)}>
      <ResizeHandle side={panel.handle} size={width} set={setWidth} reset={resetWidth} min={300} max={panel.room} label="Live" />
      <PanelHead
        drag
        lead={
          <>
            <Radio className="h-3.5 w-3.5 shrink-0 text-krypt-purple" />
            <div className="truncate text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">Live</div>
          </>
        }
        tools={
          <>
            <button
              onClick={() => {
                void window.krypt.live.show();
                onClose();
              }}
              className={btn}
              title="In its own window, with every AI that is working"
              aria-label="In its own window"
            >
              <PictureInPicture2 className="h-3.5 w-3.5" />
            </button>
            <button onClick={onClose} className={btn} title="Close" aria-label="Close">
              <X className="h-3.5 w-3.5" />
            </button>
          </>
        }
      />
      <Stage key={meta.id} items={items} running={running} extras={extras} cwd={cwd} />
    </div>
  );
}
