import React, { Component, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import ReactDOM from 'react-dom/client';
import type { Sharing } from '@shared/types';
import { beat } from './lib/beat';
import { applyLook } from './lib/look';
import { mask } from './lib/mask';
import { setSharing } from './lib/screen';
// The libraries' own styles first: ours, and the person's, go over them. Here and not where they are used, because a
// style sheet that arrives with a page loaded later would come after ours and win.
import '@xterm/xterm/css/xterm.css';
import '@xyflow/react/dist/style.css';
import 'katex/dist/katex.min.css';
import './index.css';

// An error outside a page (the sidebar, the backdrop, the composer) used to take the whole screen down and leave an empty
// window that answers no tool. It is written to the console, and the window loads again by itself: once, and not
// again within two minutes, so an error that comes back on every load shows a message instead of a loop.
const RELOADED = 'agent.reloadedAt';
class RootBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };
  static getDerivedStateFromError(e: Error): { error: string } {
    return { error: e?.message || String(e) };
  }
  componentDidCatch(e: Error, info: { componentStack?: string | null }): void {
    console.error(`[page error] the whole window: ${e?.message || String(e)} ${(info?.componentStack ?? '').split('\n').slice(0, 6).join(' ').replace(/\s+/g, ' ')}`);
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(RELOADED)) || 0;
    } catch {
      /* storage is off: no automatic reload, the message below stays */
      return;
    }
    if (Date.now() - last < 120_000) return;
    try {
      sessionStorage.setItem(RELOADED, String(Date.now()));
    } catch {
      return;
    }
    setTimeout(() => location.reload(), 600);
  }
  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 32, color: '#fecdd3', fontFamily: 'system-ui, sans-serif', fontSize: 14 }}>
        <div style={{ fontWeight: 600 }}>Kip Agent hit an error.</div>
        <div style={{ marginTop: 6, fontFamily: 'monospace', fontSize: 12, opacity: 0.8, wordBreak: 'break-word' }}>{this.state.error}</div>
        <button onClick={() => location.reload()} style={{ marginTop: 12, padding: '6px 12px', borderRadius: 8, border: '1px solid rgba(255,255,255,0.2)', background: 'rgba(255,255,255,0.06)', color: '#fff', fontSize: 12, fontWeight: 600, cursor: 'pointer' }}>
          Load it again
        </button>
      </div>
    );
  }
}

beat(document);

// The mode of last time, before the settings are here: a light app does not open dark first.
if (localStorage.getItem('kip.light')) applyLook({ mode: 'light' });

/** What a window draws. `useHome`: the person's home folder, where the window knows it. */
interface Shown {
  Page: ComponentType;
  useHome?: () => string;
}
// The same page is Kip's island (its own transparent window) when loaded with #island, the thread dock with #dock,
// the command center with #center, and floating Kip with #float. Each loads its own code and no more: an overlay that
// took the whole app with it held the memory of a second one.
const OVERLAYS: Partial<Record<string, () => Promise<Shown>>> = {
  '#island': () => import('./kip/Island').then((m) => ({ Page: m.Island })),
  '#dock': () => import('./kip/Dock').then((m) => ({ Page: m.Dock })),
  '#center': () => import('./kip/Center').then((m) => ({ Page: m.Center })),
  '#float': () => import('./kip/Float').then((m) => ({ Page: m.Float })),
  '#live': () => import('./live/LiveWindow').then((m) => ({ Page: m.LiveWindow })),
};
const overlay = OVERLAYS[location.hash];
if (overlay) {
  // The four around Kip are see-through windows drawn like the island. Live is an ordinary one.
  if (location.hash !== '#live') document.documentElement.classList.add('island');
  // The island has no settings of its own: it asks for the look and follows changes to it.
  void window.krypt.look.get().then(applyLook);
  window.krypt.look.onChange(applyLook);
}

const noHome = (): string => '';

/**
 * Any window of the app. Streamer mode hides names, mail and keys in what is drawn (lib/mask.ts), and money and the home
 * folder through plain helpers (lib/screen.ts), so when it changes the whole page is drawn again from nothing: what was
 * drawn before the switch must not stay on screen, nor its dots after it. The home folder comes with the first threads
 * and settings, in one go, so nothing that names it is drawn before it is known.
 */
function Window({ first, shown: { Page, useHome = noHome } }: { first: Sharing; shown: Shown }): ReactNode {
  const [s, setS] = useState({ now: first, n: 0 });
  const home = useHome();
  useEffect(
    () =>
      window.krypt.sharing.onChange((now) => {
        mask(now);
        // One more name to hide needs no new page: `mask` has just gone over this one.
        setS((was) => ({ now, n: was.n + (now.on !== was.now.on || now.money !== was.now.money || now.own.join() !== was.now.own.join() ? 1 : 0) }));
      }),
    [],
  );
  setSharing(s.now.on, home, s.now.money);
  return <Page key={s.n} />;
}

const draw = (what: ReactNode): void =>
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <RootBoundary>{what}</RootBoundary>
    </React.StrictMode>,
  );
// Nothing is drawn before the window knows what to hide. Switched while the code was still loading: the newer word counts.
let newer: Sharing | null = null;
const off = window.krypt.sharing.onChange((now) => (newer = now));
Promise.all([window.krypt.sharing.get(), overlay ? overlay() : import('./AppWindow')]).then(
  ([got, shown]) => {
    off();
    const first = newer ?? got;
    mask(first);
    draw(<Window first={first} shown={shown} />);
  },
  (e) => {
    // A file of the app is missing: the boundary loads the window again once, then says so. Which one is for the log
    // alone: its path has the person's name in it.
    console.error(`[page error] ${(e as Error)?.message ?? e}`);
    const Failed = (): ReactNode => {
      throw new Error('A part of the app did not load.');
    };
    draw(<Failed />);
  },
);
