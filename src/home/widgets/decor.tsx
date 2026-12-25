import { useState, type DragEvent } from 'react';
import { ImagePlus } from 'lucide-react';
import type { WidgetOpt } from '@shared/profile';
import { BACKDROP_FILE } from '@shared/look';
import { KIP } from '@shared/types';
import { sameProfile } from '../../components/settings/customize/live';
import { Head } from '../../kip/Head';
import { Kip, KipFace } from '../../kip/Kip';
import { useAppActive } from '../../lib/appActive';
import { backdropUrl, isVideo } from '../../lib/backdrop';
import { cls } from '../../lib/format';
import { useApp } from '../../state/store';
import { FOCUS, HEX, num, oneOf, str, useOnce, useSize, useStill, type BodyProps, type SetOpts } from './kit';
import { ALIGN, ALIGNS } from './start';

// Decoration: Kip, a picture, words and a line.

export const KINDS = ['head', 'body', 'face'] as const;
export function KipBody({ w }: BodyProps) {
  const [box, { w: wide, h }] = useSize<HTMLButtonElement>();
  const busy = useApp((s) => s.threads.some((t) => t.projectId === KIP && !t.side && s.running[t.id]));
  const active = useAppActive();
  const still = useStill();
  const moves = active && !still;
  const [once, go] = useOnce();
  const kind = oneOf(w.opts.kind, KINDS);
  const side = Math.min(wide, h);
  return (
    <button ref={box} disabled={once} onClick={() => go(() => useApp.getState().openKip())} title={busy ? 'Kip is working. Press to open his thread.' : 'Talk to Kip'} aria-label="Talk to Kip" className={cls('flex h-full w-full items-center justify-center overflow-hidden rounded-2xl transition hover:brightness-110', FOCUS)}>
      {side > 0 && (kind === 'body' ? <Kip mood={busy ? 'thinking' : 'idle'} size={Math.floor(Math.min(wide / 1.316, h / 1.2))} moves={moves} /> : kind === 'face' ? <span style={{ zoom: Math.max(1, Math.min(wide / 32, h / 28)) }}><KipFace busy={busy} className={moves ? undefined : '[&>span]:[animation:none]'} /></span> : <Head size={Math.floor(side * 0.92)} busy={busy && moves} />)}
    </button>
  );
}
/** Picks a picture, or takes one that was dropped, and keeps it in the widget. */
export function usePicture(set: SetOpts): { busy: boolean; pick: () => void; drop: { onDragOver: (e: DragEvent) => void; onDragLeave: () => void; onDrop: (e: DragEvent) => void }; over: boolean } {
  const [busy, go] = useOnce();
  const [over, setOver] = useState(false);
  const keep = (r: { file?: string; video?: boolean; error?: string }, here: (so: string) => boolean): void => {
    if (r.error) return useApp.getState().toast('warn', r.error);
    if (r.video) return useApp.getState().toast('warn', 'That is a video. This widget shows pictures and GIFs.');
    if (r.file && here('the picture was not used')) set({ file: r.file } as Record<string, WidgetOpt>);
  };
  const files = (e: DragEvent): boolean => e.dataTransfer.types.includes('Files');
  return {
    busy,
    over,
    pick: () =>
      go(async () => {
        const here = sameProfile();
        keep(await window.krypt.backdrops.pick('image'), here);
      }),
    drop: {
      onDragOver: (e) => {
        if (!files(e)) return;
        e.preventDefault();
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e) => {
        setOver(false);
        if (!files(e)) return;
        e.preventDefault();
        e.stopPropagation();
        const f = e.dataTransfer.files[0];
        if (!f) return;
        go(async () => {
          const here = sameProfile();
          keep(await window.krypt.backdrops.add(f.name, await f.arrayBuffer()), here);
        });
      },
    },
  };
}
export function Picture({ w, set }: BodyProps) {
  const file = str(w.opts.file);
  const p = usePicture(set);
  const [bad, setBad] = useState('');
  const round = w.opts.round !== false && 'rounded-2xl';
  const ok = BACKDROP_FILE.test(file) && !isVideo(file) && bad !== file;
  return (
    <div {...p.drop} className={cls('h-full w-full overflow-hidden', round, p.over && 'ring-2 ring-inset ring-krypt-purple')}>
      {ok ? (
        <img src={backdropUrl(file)} alt={w.title || 'Picture'} draggable={false} onError={() => setBad(file)} className={cls('h-full w-full', w.opts.fit === 'contain' ? 'object-contain' : 'object-cover')} />
      ) : (
        <button onClick={p.pick} disabled={p.busy} className={cls('flex h-full w-full flex-col items-center justify-center gap-1.5 overflow-hidden border border-dashed border-white/20 bg-black/20 px-2 text-center text-white/60 transition hover:border-white/40 hover:text-white', round, FOCUS)}>
          <ImagePlus className="h-5 w-5 shrink-0" />
          <span className="text-[12px] font-semibold [@container_(max-width:110px)]:sr-only [@container_(max-height:56px)]:sr-only">{file ? 'That picture is gone' : 'Pick a picture'}</span>
          <span className="text-[11px] text-white/40 [@container_(max-height:110px)]:hidden">or drop one here</span>
        </button>
      )}
    </div>
  );
}

export function Words({ w }: BodyProps) {
  const color = str(w.opts.color);
  return (
    <div className="flex h-full overflow-hidden px-1">
      <div className={cls('my-auto w-full whitespace-pre-wrap break-words leading-[1.2] [text-shadow:0_1px_12px_rgb(0_0_0/calc(0.4*var(--k-lit,1)))]', ALIGN[oneOf(w.opts.align, ALIGNS)], w.opts.bold !== false && 'font-bold')} style={{ fontSize: `min(${num(w.opts.size, 24, 8, 200)}px, 83cqh)`, color: HEX.test(color) ? color : undefined }}>
        {str(w.opts.text) || <span className="text-white/30">Your text</span>}
      </div>
    </div>
  );
}

export function Line({ w }: BodyProps) {
  return (
    <div role="separator" aria-orientation={w.opts.dir === 'down' ? 'vertical' : 'horizontal'} className="flex h-full items-center justify-center">
      <div className={cls('rounded-full bg-white/20', w.opts.dir === 'down' ? 'h-full w-px' : 'h-px w-full')} />
    </div>
  );
}
