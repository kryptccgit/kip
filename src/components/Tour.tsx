import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { useApp } from '../state/store';
import { keyLabel } from '../lib/keys';

// The quick tour. It runs once after the setup guide and again from Settings, General. Each step
// lights one real control and says what it is for; a step whose control isn't on screen (Simple hides some) is left out.
// Four stops only: nine, right after five setup pages, was more than anyone reads.
// Usage and Help sit top right on every page (TopButtons), so their steps are there wherever the tour starts.
// Portaled to body as a dialog, so the window's drag zones don't take its clicks. Esc or Skip ends it.

interface Step {
  /** A CSS selector for the control to light. */
  at: string;
  title: string;
  text: string;
}

function steps(mac: boolean, keys: Parameters<typeof keyLabel>[1]): Step[] {
  return [
    { at: '[data-tour="new-thread"]', title: 'Start a thread', text: `A thread is one agent working in one project folder. Pick its model and how much it may do, then type. ${keyLabel('newThread', keys, mac)} starts one from anywhere.` },
    { at: '[data-tour="kip"]', title: 'Kip runs the rest', text: 'Tell Kip what you want done. He starts threads on the right agent, follows them, and brings back what needs you.' },
    { at: '[data-tour="top-usage"]', title: 'Usage', text: 'How much each request carries, from Everything to Saver, and what that saved you. A dot here means a newer model is out.' },
    { at: '[data-tour="help"]', title: 'Help', text: 'Ask Kip, run this tour or the setup guide again, or report a bug. Everything else is behind the three dots on the left bar, where you pick what stays pinned.' },
  ];
}

const PAD = 6;
const CARD_W = 320;

export function Tour() {
  const show = useApp((s) => s.showTour);
  const keys = useApp((s) => s.settings.keys);
  const mac = window.krypt.platform === 'darwin';
  const all = useMemo(() => steps(mac, keys), [mac, keys]);
  // Only the steps whose control is on screen now, decided when the tour opens.
  const [list, setList] = useState<Step[]>([]);
  const [i, setI] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!show) return;
    setList(all.filter((s) => visible(document.querySelector(s.at))));
    setI(0);
  }, [show, all]);

  const step = list[i];
  useLayoutEffect(() => {
    if (!show || !step) return;
    const el = document.querySelector(step.at);
    const place = (): void => setBox(el ? el.getBoundingClientRect() : null);
    el?.scrollIntoView({ block: 'nearest' });
    place();
    window.addEventListener('resize', place);
    const ro = el ? new ResizeObserver(place) : null;
    if (el && ro) ro.observe(el);
    return () => {
      window.removeEventListener('resize', place);
      ro?.disconnect();
    };
  }, [show, step]);

  const end = (): void => {
    useApp.getState().setShowTour(false);
    if (!useApp.getState().settings.tourDone) void useApp.getState().saveSettings({ tourDone: true });
  };
  const next = (): void => (i + 1 >= list.length ? end() : setI(i + 1));
  const back = (): void => setI(Math.max(0, i - 1));

  useEffect(() => {
    if (!show) return;
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); end(); }
      else if (e.key === 'ArrowRight' || e.key === 'Enter') { e.preventDefault(); next(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); back(); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });

  if (!show || !step || !box) return null;
  // The card sits beside the control: to its right when there is room (the sidebar is on the left), else to its left;
  // kept inside the window top and bottom.
  const right = box.right + PAD + 14 + CARD_W < window.innerWidth;
  const left = right ? box.right + PAD + 14 : Math.max(12, box.left - PAD - 14 - CARD_W);
  const top = Math.min(Math.max(12, box.top + box.height / 2 - 70), window.innerHeight - 200);
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Quick tour" className="fixed inset-0 z-[96]" onMouseDown={(e) => e.target === e.currentTarget && next()}>
      {/* The light: a ring round the control, the rest of the window dimmed by its shadow. Clicks pass to the overlay. */}
      <div
        className="pointer-events-none fixed rounded-xl border-2 border-white/80 transition-all duration-200"
        style={{ left: box.left - PAD, top: box.top - PAD, width: box.width + PAD * 2, height: box.height + PAD * 2, boxShadow: '0 0 0 9999px rgba(0,0,0,0.6)' }}
      />
      <div className="glass-card fixed rounded-2xl p-4 text-sm shadow-2xl shadow-black/60 transition-all duration-200" style={{ left, top, width: CARD_W }}>
        <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-white/40">
          Quick tour · {i + 1} of {list.length}
        </div>
        <div className="mt-1.5 text-base font-semibold text-white">{step.title}</div>
        <div className="mt-1.5 leading-relaxed text-white/65">{step.text}</div>
        <div className="mt-4 flex items-center gap-2">
          <button onClick={end} className="text-xs text-white/45 hover:text-white">
            Skip tour
          </button>
          <div className="ml-auto flex items-center gap-1.5">
            {i > 0 && (
              <button onClick={back} title="Back" aria-label="Back" className="rounded-lg border border-white/10 p-1.5 text-white/70 hover:border-white/25 hover:text-white">
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
            )}
            <button onClick={next} className="krypt-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white">
              {i + 1 >= list.length ? 'Done' : 'Next'} {i + 1 < list.length && <ArrowRight className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function visible(el: Element | null): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < window.innerHeight;
}
