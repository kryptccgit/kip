import type { LeftOff } from '@shared/types';
import { useApp } from '../state/store';
import { savedDrafts } from './drafts';
import { held, packAlong } from './hold';

// The window closed to the tray for a while: main asks whether this page can go, to give its memory back, and gets
// what the next page needs to look the same (electron/main.ts, rest). Anything that lives only here keeps the page: a module
// says so with hold() (lib/hold.ts), and a box with words in it, a dialog or a settings page does by itself.

/** What may be open and comes back by itself. Every other `show…` in the store is a page or a dialog, with a state of its own. */
const BACK = ['showChanges', 'showSide', 'showTerminal'];
const FIELDS = 'textarea, [contenteditable="true"], input:not([type]), input:is([type="text"], [type="search"], [type="password"], [type="url"], [type="email"], [type="number"])';

/** Words in a box that nothing has saved. The terminal's and the home widgets' own boxes are kept by main. */
function typed(): boolean {
  const saved = new Set(savedDrafts().map((d) => d.text));
  return [...document.querySelectorAll<HTMLElement>(FIELDS)].some((el) => {
    const text = 'value' in el ? String(el.value) : (el.textContent ?? '');
    return !!text.trim() && !saved.has(text) && !el.closest('.xterm, [data-widget]:not([data-widget="ask"])');
  });
}

const ANCHOR = '[data-user-id], [data-item-id]';
const idOf = (el: HTMLElement): string => el.dataset.userId ?? el.dataset.itemId ?? '';
/** What scrolls in the main pane: the transcript, or the home screen. */
const scroller = (): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('main .overflow-y-auto')].find((el) => el.scrollHeight > el.clientHeight + 1 && el.clientHeight > innerHeight / 3);

/** Where the reader is: by the message at the top of the view, or in pixels where there is none. Nothing at the end of a thread, where it opens anyway. */
function place(tid: string | null): LeftOff['at'] {
  const box = scroller();
  if (!box || (tid && box.scrollHeight - box.scrollTop - box.clientHeight < 80)) return undefined;
  const top = box.getBoundingClientRect().top;
  const el = [...box.querySelectorAll<HTMLElement>(ANCHOR)].find((x) => x.getBoundingClientRect().bottom > top);
  return el ? { id: idOf(el), y: el.getBoundingClientRect().top - top } : { y: box.scrollTop };
}

/** What to come back to, or null: something here would be lost. */
export function leave(): LeftOff | null {
  const s = useApp.getState();
  const open = Object.entries(s).some(([k, v]) => k.startsWith('show') && v && !BACK.includes(k));
  if (!s.ready || open || s.editHome || s.find || s.signingIn || s.draft || s.reviewing.length) return null;
  if (document.querySelector('webview, [role="dialog"]') || held() || typed()) return null;
  packAlong();
  return {
    state: { activeThreadId: s.activeThreadId, besideTid: s.besideTid, recent: s.recent, showChanges: s.showChanges, showSide: s.showSide, showTerminal: s.showTerminal },
    at: place(s.activeThreadId),
  };
}

/** Put the reader back. A long thread draws its end first and more near its top, so it is walked up until the message is there. */
export function backTo(at: NonNullable<LeftOff['at']>): void {
  const until = performance.now() + 4000;
  let steady = 0;
  let gave = false;
  // The reader's own move wins.
  const moves = ['wheel', 'keydown', 'pointerdown'];
  const stop = (): void => void (gave = true);
  for (const ev of moves) addEventListener(ev, stop, { passive: true });
  let box: HTMLElement | undefined;
  // Something else may be asked for right away: the window was opened by a click on a notification.
  const page = (): string => {
    const s = useApp.getState();
    return `${s.activeThreadId} ${s.showSettings || s.showPlugins || s.showAutomations || s.showBrain}`;
  };
  const here = page();
  const step = (): void => {
    if (page() !== here) {
      if (box) box.style.visibility = '';
      for (const ev of moves) removeEventListener(ev, stop);
      return;
    }
    box = scroller() ?? box;
    const el = at.id ? box?.querySelector<HTMLElement>(`[data-user-id="${CSS.escape(at.id)}"], [data-item-id="${CSS.escape(at.id)}"]`) : null;
    const there = !!el || !at.id;
    const over = gave || steady > 20 || performance.now() > until;
    // Not seen while it is on its way there.
    if (box) box.style.visibility = there || over ? '' : 'hidden';
    if (over) {
      for (const ev of moves) removeEventListener(ev, stop);
      return;
    }
    if (box) {
      const was = box.scrollTop;
      // At the top, one pixel to and fro: more is drawn only when it scrolls.
      box.scrollTop = el ? was + el.getBoundingClientRect().top - box.getBoundingClientRect().top - at.y : at.id ? (was ? 0 : 1) : at.y;
      // Pictures and code above it settle a moment later.
      steady = there && Math.abs(box.scrollTop - was) < 1 ? steady + 1 : 0;
    }
    requestAnimationFrame(step);
  };
  step();
}
