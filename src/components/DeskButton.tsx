import { useEffect, useState } from 'react';
import { AppWindow, Monitor, MonitorUp } from 'lucide-react';
import { deskReach, pinned } from '@shared/desk';
import type { DesktopState } from '@shared/types';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { MENU_HEAD, MENU_ITEM, PopMenu } from './PopMenu';

// Handing the desktop to a thread, and taking it back. Shown only while desktop tools are on in Settings.
// Two clicks to hand it over: it is the person's whole screen, and in Act their mouse and keyboard.
// With "Pick a window" on, the first click lists the open windows and the second picks what the agent gets.

export function DeskButton({ tid, compact, acp }: { tid: string; compact: boolean; acp?: boolean }) {
  const reach = useApp((s) => deskReach(s.settings, window.krypt.platform, pinned(s.threads.find((t) => t.id === tid))));
  const pick = useApp((s) => !!s.settings.desktopOneWindow);
  const toast = useApp((s) => s.toast);
  const [st, setSt] = useState<DesktopState | null>(null);
  const [asking, setAsking] = useState(false);
  const [menu, setMenu] = useState<{ rect: DOMRect; list: Array<{ id: number; title: string }> | null } | null>(null);
  useEffect(() => {
    void window.krypt.desktop.state().then(setSt);
    return window.krypt.desktop.onChange(setSt);
  }, []);
  useEffect(() => {
    setAsking(false);
    setMenu(null);
  }, [tid]);
  useEffect(() => {
    if (!asking) return;
    const t = setTimeout(() => setAsking(false), 6000);
    return () => clearTimeout(t);
  }, [asking]);
  if (reach === 'off' || !st) return null;
  const mine = st.armed === tid;
  const acts = reach === 'act' && st.canAct;
  const what = acts ? 'your screen, mouse and keyboard' : 'your screen';
  const hand = (windowId?: number): void => {
    setMenu(null);
    void window.krypt.desktop.arm(tid, windowId).then((no) => no && toast('warn', no));
  };
  const click = (e: React.MouseEvent<HTMLButtonElement>): void => {
    if (mine) return void window.krypt.desktop.release();
    if (pick && st.canPick) {
      if (menu) return setMenu(null);
      const rect = e.currentTarget.getBoundingClientRect();
      setMenu({ rect, list: null });
      void window.krypt.desktop.windows().then((list) => setMenu((m) => (m ? { ...m, list } : m)));
      return;
    }
    if (!asking) return setAsking(true);
    setAsking(false);
    hand();
  };
  return (
    <>
      <button
        data-menu-anchor
        onClick={click}
        className={cls('no-drag glass-chip flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-semibold hover:text-white', mine ? 'border-krypt-purple/50 bg-krypt-purple/20 text-white' : asking ? 'text-amber-200' : 'text-krypt-muted')}
        title={
          mine
            ? `This thread's agent can use ${st.window ? `one window (${st.window})` : what}. Click to take it back. ${st.stopKey} stops it from anywhere.`
            : `Hand ${what} to this thread's agent. Pictures of the screen go to the model's provider. It can't act on Kip's own window, and ${st.stopKey} stops it.${acp && acts ? " This agent asks permission its own way, so its clicks and keys don't wait for this app's approval card: handing it over is the permission." : ''}${st.armed ? ' Another thread has the desktop now: this takes it from that one.' : ''}`
        }
      >
        <MonitorUp className="h-3.5 w-3.5" />
        {mine ? (compact ? 'On' : st.window ? 'One window on: take back' : 'Desktop on: take back') : asking ? `Hand over ${what}? Click again` : compact ? null : 'Desktop'}
      </button>
      {menu && (
        <PopMenu anchor={menu.rect} onClose={() => setMenu(null)} width={300}>
          <div className={MENU_HEAD}>{acts ? 'The agent sees and uses only' : 'The agent sees only'}</div>
          {menu.list === null && <div className="px-2.5 py-1.5 text-white/40">Looking for open windows</div>}
          {menu.list?.length === 0 && <div className="px-2.5 py-1.5 text-white/40">No open window was found.</div>}
          {menu.list?.map((w) => (
            <button key={w.id} role="menuitem" className={MENU_ITEM} onClick={() => hand(w.id)} title={w.title}>
              <AppWindow className="h-3.5 w-3.5 shrink-0 text-white/40" />
              <span className="min-w-0 flex-1 truncate">{w.title}</span>
            </button>
          ))}
          <div className={MENU_HEAD}>Or everything</div>
          <button role="menuitem" className={MENU_ITEM} onClick={() => hand()}>
            <Monitor className="h-3.5 w-3.5 shrink-0 text-white/40" />
            <span>The whole screen{acts ? ', mouse and keyboard' : ''}</span>
          </button>
        </PopMenu>
      )}
    </>
  );
}
