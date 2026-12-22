import { useEffect, useMemo, useState } from 'react';
import { Check, Share2 } from 'lucide-react';
import { shown } from '@shared/tune';
import type { ScanResult } from '@shared/types';
import { cash } from '../lib/screen';
import { amounts, drawResultCard, type Shape, type Shown } from '../lib/resultCard';
import { useApp } from '../state/store';
import { GlassSegmented } from './glass/GlassSegmented';
import { TopDialog } from './Loops';
import { BTN, BTN_PRIMARY } from './settings/parts';
import { Toggle } from './ui';

// A tuning result you can take in at a glance, and the
// picture of it to post. Only figures the scan measured (`shown` in shared/tune.ts).

/** 0 to 1 once, over about a second: a timer, so it also ends in a window nobody is looking at. */
function useArrive(): number {
  const [at, setAt] = useState(() => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0));
  useEffect(() => {
    if (at === 1) return;
    const from = Date.now();
    const t = setInterval(() => {
      const x = Math.min(1, (Date.now() - from) / 900);
      setAt(1 - (1 - x) ** 3);
      if (x === 1) clearInterval(t);
    }, 16);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return at;
}

export function ResultPicture({ s }: { s: Shown }) {
  const at = useArrive();
  const a = amounts(s);
  const money = (x: string): string => (s.dollars ? cash(x) : x);
  const bar = (label: string, amount: string, width: number, fill: string): React.ReactNode => (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-white/65">{label}</span>
        <span className="text-base font-bold text-white">{amount}</span>
      </div>
      <div className="mt-1.5 h-3 overflow-hidden rounded bg-white/[0.06]">
        <div className={`h-full rounded ${fill}`} style={{ width: `${Math.max(2, width)}%` }} />
      </div>
    </div>
  );
  return (
    <div data-result-picture>
      <div className="flex items-end gap-3" role="img" aria-label={`${s.saves}% less per task`}>
        <span className="text-7xl font-bold leading-none tracking-tight text-white">{Math.round(s.saves * at)}%</span>
        <span className="pb-1 text-base font-semibold leading-tight text-white/80">
          less
          <br />
          per task
        </span>
      </div>
      <div className="mt-6 space-y-4">
        {bar(s.from, money(a.was), 100, 'bg-white/35')}
        {bar(s.to, money(a.now), 100 - (100 - (s.now / s.was) * 100) * at, 'bg-krypt-gradient')}
      </div>
      <div className="mt-2 text-[11px] text-white/45">{s.dollars ? 'Average for one task, at list prices.' : 'Average for one task, in tokens weighed by type.'}</div>
      <div className="mt-4 flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
        <span className="flex gap-1">
          {Array.from({ length: s.runs > 6 ? 1 : s.runs }, (_, i) => (
            <span key={i} className={`grid h-5 w-5 place-items-center rounded-full bg-emerald-400/15 text-emerald-300 transition-opacity ${at >= (i + 1) / (s.runs + 1) ? '' : 'opacity-20'}`}>
              <Check className="h-3 w-3" />
            </span>
          ))}
        </span>
        <span className="text-sm font-semibold text-white">
          {s.ok}/{s.runs} checks passed
        </span>
      </div>
    </div>
  );
}

/** The picture to post, wide for GitHub, X and YouTube, tall for Instagram. */
export function ShareResult({ s, tasks, name, tile, close }: { s: Shown; tasks: number; /** The line under the figure: the model. A `tile` names what the card is about instead, so the line stays. */ name: string; tile?: string; close: () => void }) {
  const toast = useApp((x) => x.toast);
  const [shape, setShape] = useState<Shape>('wide');
  const [named, setNamed] = useState(true);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void drawResultCard(s, { shape, model: named ? name : undefined, tasks, tile }).then((cv) => live && setUrl(cv.toDataURL('image/png')));
    return () => {
      live = false;
    };
  }, [s, tasks, name, tile, shape, named]);
  return (
    <TopDialog title="Share your result" close={close} width={680}>
      <div className="mb-3 flex items-center gap-4">
        <GlassSegmented<Shape>
          size="xs"
          value={shape}
          onChange={setShape}
          options={[
            { value: 'wide', label: 'Wide' },
            { value: 'tall', label: 'Tall' },
          ]}
        />
        {!tile && (
          <label className="ml-auto flex items-center gap-2 text-xs text-white/65">
            Name the model <Toggle on={named} onChange={setNamed} />
          </label>
        )}
      </div>
      <div className="flex h-[330px] items-center justify-center">{url && <img src={url} alt="Your tuning result" className="max-h-full max-w-full rounded-xl" data-share-picture={shape} />}</div>
      <div className="mt-4 flex items-center gap-2">
        <span className="mr-auto text-xs text-white/50">Nothing is uploaded. You post it yourself.</span>
        <button className={BTN} disabled={!url} onClick={() => url && void window.krypt.copyImage(url).then((ok) => toast(ok ? 'ok' : 'error', ok ? 'Copied the picture.' : 'Could not copy it.'))}>
          Copy
        </button>
        <button className={BTN_PRIMARY} disabled={!url} onClick={() => url && void window.krypt.saveImage(url, `kip-agent-tuned-${shape}.png`).then((f) => f && toast('ok', `Saved ${f}`))}>
          Save picture
        </button>
      </div>
    </TopDialog>
  );
}

/** For the settings page's result: the same picture, one press away. */
export function ShareResultButton({ r, name }: { r: ScanResult; name: string }) {
  const [open, setOpen] = useState(false);
  const s = useMemo(() => shown(r), [r]);
  if (!s) return null;
  return (
    <>
      <button type="button" className={`${BTN} inline-flex items-center gap-1.5`} onClick={() => setOpen(true)}>
        <Share2 className="h-3.5 w-3.5" /> Share
      </button>
      {open && <ShareResult s={s} tasks={r.tasks} name={name} close={() => setOpen(false)} />}
    </>
  );
}
