import React, { Component, useEffect, useState, type ReactNode } from 'react';
import { applyLook } from './lib/look';
import ReactDOM from 'react-dom/client';
import App from './App';
import { Island } from './kip/Island';
import { Dock } from './kip/Dock';
import { Float } from './kip/Float';
import { Center } from './kip/Center';
import { useApp } from './state/store';
import type { Sharing } from '@shared/types';
import { mask } from './lib/mask';
import { setSharing } from './lib/screen';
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

// The same page is Kip's island (its own transparent window) when loaded with #island, the thread dock with #dock,
// the command center with #center, and floating Kip with #float.
const island = location.hash === '#island';
const dock = location.hash === '#dock';
const center = location.hash === '#center';
const float = location.hash === '#float';
if (island || dock || center || float) {
  // All four are see-through windows drawn like the island.
  document.documentElement.classList.add('island');
  // The island has no settings of its own: it asks for the look and follows changes to it.
  void window.krypt.look.get().then(applyLook);
  window.krypt.look.onChange(applyLook);
}

/**
 * Any window of the app. Streamer mode hides names, mail and keys in what is drawn (lib/mask.ts), and money and the home
 * folder through plain helpers (lib/screen.ts), so when it changes the whole page is drawn again from nothing: what was
 * drawn before the switch must not stay on screen, nor its dots after it.
 */
function Window({ first }: { first: Sharing }): ReactNode {
  const [s, setS] = useState({ now: first, n: 0 });
  const home = useApp((x) => x.home);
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
  const key = `${s.n}:${home ? 1 : 0}`;
  return island ? <Island key={key} /> : dock ? <Dock key={key} /> : center ? <Center key={key} /> : float ? <Float key={key} /> : <App key={key} />;
}

// Nothing is drawn before the window knows what to hide.
void window.krypt.sharing.get().then((first) => {
  mask(first);
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <RootBoundary>
        <Window first={first} />
      </RootBoundary>
    </React.StrictMode>,
  );
});
