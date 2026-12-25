import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { linksIn, localUrl } from '@shared/termlink';
import { lookVar, useLookNow } from '../lib/look';
import { SquareTerminal, X } from 'lucide-react';
import { useApp } from '../state/store';
import { ResizeHandle, usePanelSize } from './Resize';
import { keyLabel, winsInTerminal } from '../lib/keys';

// A real shell in the thread's folder (its worktree, or the project). The shell
// lives in the main process and outlives this panel: closing the panel only
// hides it, and opening it again replays what it printed.

const TERM_THEME = {
  background: '#0a0911',
  foreground: '#e9e6f5',
  cursor: '#a855f7',
  cursorAccent: '#0a0911',
  selectionBackground: 'rgba(255,255,255,0.22)',
  black: '#1b1826',
  red: '#fb7185',
  green: '#34d399',
  yellow: '#fbbf24',
  blue: '#818cf8',
  magenta: '#c084fc',
  cyan: '#67e8f9',
  white: '#e5e7eb',
  brightBlack: '#4b4660',
  brightRed: '#fda4af',
  brightGreen: '#6ee7b7',
  brightYellow: '#fde68a',
  brightBlue: '#a5b4fc',
  brightMagenta: '#e9d5ff',
  brightCyan: '#a5f3fc',
  brightWhite: '#ffffff',
};

const TERM_LIGHT: typeof TERM_THEME = {
  background: '#fbfbfd',
  foreground: '#23232b',
  cursor: '#7c3aed',
  cursorAccent: '#fbfbfd',
  selectionBackground: 'rgba(22,22,29,0.18)',
  black: '#23232b',
  red: '#be123c',
  green: '#047857',
  yellow: '#92600a',
  blue: '#4338ca',
  magenta: '#7e22ce',
  cyan: '#0e7490',
  white: '#6b6b78',
  brightBlack: '#6b6b78',
  brightRed: '#9f1239',
  brightGreen: '#065f46',
  brightYellow: '#7c4a03',
  brightBlue: '#3730a3',
  brightMagenta: '#6b21a8',
  brightCyan: '#155e75',
  brightWhite: '#3f3f4a',
};
/** A terminal's colours as the look is now, and again whenever it changes. Returns the way to stop. */
export function dressTerminal(term: Terminal): () => void {
  const put = (): void => {
    const { light } = useLookNow.getState();
    term.options.theme = { ...(light ? TERM_LIGHT : TERM_THEME), cursor: lookVar('--k-a2-hex', '#a855f7') };
    // A program that prints a pale colour of its own still reads on paper.
    term.options.minimumContrastRatio = light ? 4.5 : 1;
  };
  put();
  return useLookNow.subscribe((s, was) => (s.light !== was.light || s.look !== was.look) && put());
}

export function TerminalPanel({ tid, onClose }: { tid: string; onClose: () => void }) {
  const [height, setHeight, resetHeight] = usePanelSize('terminal', 280);
  const host = useRef<HTMLDivElement>(null);
  const [actions, setActions] = useState<Array<{ name: string; command: string }>>([]);
  const toast = useApp((s) => s.toast);
  useEffect(() => {
    void window.krypt.projectActions(tid).then(setActions);
  }, [tid]);
  const act = async (name: string): Promise<void> => {
    const r = await window.krypt.projectAction(tid, name);
    if (r.ok && r.command) useApp.getState().setTermCommand(r.command);
    else if (r.message !== 'Not allowed.') toast('warn', r.message);
  };
  const hideKey = useApp((s) => keyLabel('terminal', s.settings.keys, window.krypt.platform === 'darwin'));

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const term = new Terminal({
      fontFamily: lookVar('--k-font-mono', '"JetBrains Mono", "Cascadia Mono", Consolas, monospace'),
      fontSize: 12.5,
      lineHeight: 1.15,
      cursorBlink: true,
      scrollback: 5000,
    });
    const undress = dressTerminal(term);
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    try { fit.fit(); } catch { /* not laid out yet */ }

    // Copy and paste, off a Mac (Cmd does both there). With text selected Ctrl+C copies it; with none it stops the
    // program, as in any terminal. Ctrl+V stays with the shell on Linux, where programs use it: Ctrl+Shift+V pastes.
    // The app's own shortcuts are not typed into the shell: App.tsx gets them. On a Mac they are Cmd, and Ctrl is the shell's.
    const mac = window.krypt.platform === 'darwin';
    term.attachCustomKeyEventHandler((e) => {
      if (e.type === 'keydown' && !(mac && e.ctrlKey) && winsInTerminal(e, useApp.getState().settings.keys)) return false;
      if (mac || e.type !== 'keydown' || !e.ctrlKey || e.altKey || e.metaKey) return true;
      // By keyCode, as xterm reads it: on a Russian or Greek keyboard `key` is another letter, and ^C went out all the same.
      const k = e.keyCode === 67 ? 'c' : e.keyCode === 86 ? 'v' : '';
      if (k === 'c' && (e.shiftKey || term.hasSelection())) {
        e.preventDefault();
        if (term.hasSelection()) {
          void navigator.clipboard.writeText(term.getSelection());
          term.clearSelection();
        }
        return false;
      }
      // Not sent as ^V: the browser's own paste follows.
      return !(k === 'v' && (e.shiftKey || window.krypt.platform === 'win32'));
    });

    // Web addresses in the output: Ctrl or Cmd and a click opens one. A site on this computer (a dev server's
    // "http://localhost:5173") opens in this thread's preview; any other https address in the person's browser.
    // A plain click does nothing: the output is outside text, and a click there is usually a selection.
    const tip = 'Ctrl+click to open';
    const links = term.registerLinkProvider({
      provideLinks(y, done) {
        const buf = term.buffer.active;
        // A long address wraps over rows: read the whole wrapped line. Columns are counted one per character,
        // so after a wide character (CJK, an emoji) the underline can sit a cell off; the address is still right.
        let first = y - 1;
        while (first > 0 && buf.getLine(first)?.isWrapped) first--;
        let last = y - 1;
        while (buf.getLine(last + 1)?.isWrapped) last++;
        let text = '';
        for (let i = first; i <= last; i++) text += buf.getLine(i)?.translateToString(i === last) ?? '';
        const cols = term.cols;
        const at = (i: number): { x: number; y: number } => ({ x: (i % cols) + 1, y: first + Math.floor(i / cols) + 1 });
        const found = linksIn(text)
          .map((l) => ({
            range: { start: at(l.start), end: at(l.end - 1) },
            text: l.url,
            activate: (e: MouseEvent, url: string): void => {
              if (!e.ctrlKey && !e.metaKey) return;
              const local = localUrl(url);
              if (local) {
                void window.krypt.setPreview(tid, local).then(() => useApp.getState().setShowPreview(true));
              } else void window.krypt.openExternal(url);
            },
            hover: (): void => void (el.title = tip),
            leave: (): void => void (el.title = ''),
          }))
          .filter((l) => l.range.start.y <= y && l.range.end.y >= y);
        done(found.length ? found : undefined);
      },
    });

    let key: string | null = null;
    let dead = false;
    let exited = false;
    // Output that arrives before we learn the shell's key: kept, then shown.
    const early: Array<[string, string]> = [];

    const start = (): void => {
      exited = false;
      void window.krypt.termOpen(tid, term.cols, term.rows).then((r) => {
        if (dead || !r) return;
        key = r.key;
        if (r.backlog) term.write(r.backlog);
        for (const [k, d] of early.splice(0)) if (k === key) term.write(d);
        // A command asked for from elsewhere (Settings: run Freebuff), typed once the shell is up.
        const cmd = useApp.getState().termCommand;
        // The cursor goes in the shell when the person opened it, not when they went to another thread with it open:
        // the message they type next would run as a command.
        const mine = useApp.getState().termOpened || !!cmd || el.contains(document.activeElement);
        useApp.setState({ termOpened: false });
        if (cmd) {
          useApp.getState().setTermCommand(null);
          const k = key;
          setTimeout(() => window.krypt.termWrite(k, `${cmd}\r`), 400);
        }
        if (mine) term.focus();
      });
    };
    start();

    // Already open: type it now.
    const offCmd = useApp.subscribe((st) => {
      if (!st.termCommand || !key) return;
      // The shell was closed (exit): a new one, which types the waiting command once it is up.
      if (exited) {
        key = null;
        start();
        return;
      }
      const cmd = st.termCommand;
      st.setTermCommand(null);
      window.krypt.termWrite(key, `${cmd}\r`);
      term.focus();
    });
    const offData = window.krypt.onTermData((k, d) => {
      if (key === null) early.push([k, d]);
      else if (k === key) term.write(d);
    });
    const offExit = window.krypt.onTermExit((k, code) => {
      if (k !== key) return;
      exited = true;
      term.write(`\r\n\x1b[2m[The shell exited with code ${code}. Press any key for a new one.]\x1b[0m\r\n`);
    });
    const input = term.onData((d) => {
      if (exited) {
        key = null;
        start();
      } else if (key) window.krypt.termWrite(key, d);
    });
    const ro = new ResizeObserver(() => {
      try {
        fit.fit();
        if (key) window.krypt.termResize(key, term.cols, term.rows);
      } catch {
        /* hidden */
      }
    });
    ro.observe(el);
    return () => {
      dead = true;
      offCmd();
      offData();
      offExit();
      input.dispose();
      links.dispose();
      ro.disconnect();
      undress();
      term.dispose();
    };
  }, [tid]);

  return (
    // Gives way in a short window before the conversation above does, down to its floor (App.tsx).
    <div style={{ height }} className="relative flex min-h-[120px] shrink-[99999] flex-col border-t border-white/[0.06] bg-[#0a0911] [html.look-light_&]:bg-[#fbfbfd]">
      <ResizeHandle side="top" size={height} set={setHeight} reset={resetHeight} min={120} max={() => window.innerHeight - 260} label="Terminal" />
      <div className="flex h-8 shrink-0 items-center gap-2 px-4 text-[11px] font-semibold uppercase tracking-[0.16em] text-krypt-muted">
        <SquareTerminal className="h-3.5 w-3.5" /> Terminal
        <span className="normal-case tracking-normal text-white/25">{hideKey} to hide</span>
        {actions.map((a) => (
          <button key={a.name} onClick={() => void act(a.name)} title={`From krypt.json: ${a.command}`} className="rounded-md border border-white/10 px-2 py-0.5 normal-case tracking-normal text-white/70 hover:bg-white/10 hover:text-white">
            {a.name}
          </button>
        ))}
        <button onClick={onClose} title="Hide (the shell keeps running)" className="ml-auto rounded-md p-1 hover:bg-white/10 hover:text-white">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div ref={host} className="min-h-0 flex-1 px-3 pb-2" />
    </div>
  );
}
