import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Share2, X } from 'lucide-react';
import type { UsageReport } from '@shared/types';
import { drawSavingsCard } from '../lib/savingsCard';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { BTN } from './settings/parts';
import { UnitToggle, useUnit } from './UnitToggle';

// "Share": the savings card as a picture to copy or save. Figures only; nothing leaves the computer unless the person
// pastes or posts the picture themselves.

/** Under a cent saved is no picture in dollars: the card is in tokens then. */
const noDollars = (r: UsageReport): boolean => r.savings.total < 0.01;

export function ShareSavingsButton({ r, days, className }: { r: UsageReport; days: number; className?: string }) {
  const [open, setOpen] = useState(false);
  if (noDollars(r) && r.top.used < 1) return null;
  return (
    <>
      <button className={cls(BTN, 'flex items-center gap-1.5', className)} onClick={() => setOpen(true)} title="A picture of your numbers, to post wherever you like">
        <Share2 className="h-3.5 w-3.5" /> Share
      </button>
      {open && <ShareDialog r={r} days={days} onClose={() => setOpen(false)} />}
    </>
  );
}

function ShareDialog({ r, days, onClose }: { r: UsageReport; days: number; onClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const toast = useApp((s) => s.toast);
  const picked = useUnit(r);
  const only = noDollars(r);
  const unit = only ? 'tokens' : picked;
  // Opened from the usage window, which is a dialog itself: Escape closes this one only. Caught first and marked
  // used, or the window behind would take the key and close with this inside it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  useEffect(() => {
    let on = true;
    void drawSavingsCard(r, days, unit).then((cv) => on && setUrl(cv.toDataURL('image/png')));
    return () => void (on = false);
  }, [r, days, unit]);
  return createPortal(
    <div className="no-drag fixed inset-0 z-[96] flex items-center justify-center bg-black/70 p-8" onMouseDown={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label="Share your savings">
      <div className="glass-card w-full max-w-[760px] rounded-2xl p-5">
        <div className="mb-3 flex items-center">
          <div className="text-sm font-semibold text-white">Share your numbers</div>
          <div className="ml-auto mr-3">
            {only ? <span className="text-xs text-white/50">In tokens: there is no dollar figure to show yet.</span> : <UnitToggle unit={unit} />}
          </div>
          <button className="rounded-md p-1 text-white/50 hover:text-white" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-black">
          {url ? <img src={url} alt="Your savings card" className="block w-full" /> : <div className="aspect-[1200/630] w-full" />}
        </div>
        <div className="mt-3 flex items-center gap-2">
          <div className="text-xs text-white/50">Figures only: no project, thread or file names. Nothing is uploaded.</div>
          <button className={cls(BTN, 'ml-auto')} disabled={!url} onClick={() => url && void window.krypt.copyImage(url).then((ok) => toast(ok ? 'ok' : 'error', ok ? 'Copied the picture.' : 'Could not copy it.'))}>
            Copy
          </button>
          <button className={BTN} disabled={!url} onClick={() => url && void window.krypt.saveImage(url, `kip-agent-${unit === 'tokens' ? 'tokens' : 'savings'}-${days ? `${days}d` : 'all'}.png`).then((f) => f && toast('ok', `Saved ${f}`))}>
            Save
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
