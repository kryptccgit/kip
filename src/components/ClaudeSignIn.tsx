import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { Check, ClipboardPaste, Loader2, LogIn, X } from 'lucide-react';
import type { ClaudeAccount } from '@shared/types';
import { lookVar } from '../lib/look';
import { cls } from '../lib/format';
import { GlassPanel } from './glass/GlassPanel';
import { GLASS_TINTS } from './glass/glassPresets';
import { TERM_THEME } from './TerminalPanel';
import { setClaudeAccount } from './SimpleStart';
import { useEscape } from './ui';
import { useApp } from '../state/store';

// Sign in to Claude without leaving the app: Claude Code's own `auth login`
// runs in a terminal in main, and this shows it. The sign-in itself stays
// Claude Code's: the app reads nothing of it but whether it worked.

type Phase = 'starting' | 'running' | 'checking' | 'done' | 'failed';

function SignIn({ close }: { close: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const keyRef = useRef<string | null>(null);
  const [phase, setPhase] = useState<Phase>('starting');
  const [note, setNote] = useState('');
  const [how, setHow] = useState<'console' | undefined>(undefined);
  const [run, setRun] = useState(0);
  useEscape(close);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const term = new Terminal({
      fontFamily: lookVar('--k-font-mono', '"JetBrains Mono", "Cascadia Mono", Consolas, monospace'),
      fontSize: 12.5,
      lineHeight: 1.15,
      cursorBlink: true,
      scrollback: 2000,
      theme: { ...TERM_THEME, cursor: lookVar('--k-a2-hex', '#a855f7') },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(el);
    try { fit.fit(); } catch { /* not laid out yet */ }
    // Ctrl+V pastes (the code the browser shows) the way a text box does; a terminal would send ^V.
    term.attachCustomKeyEventHandler((e) => !(e.type === 'keydown' && (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'v'));

    let key: string | null = null;
    let dead = false;
    let ended = false;
    const early: Array<[string, string]> = [];
    setPhase('starting');
    setNote('');

    void window.krypt.claudeSignIn(term.cols, term.rows, how).then((r) => {
      if (dead) {
        if (r.key) void window.krypt.claudeSignInEnd(r.key, false);
        return;
      }
      if (!r.key) {
        ended = true;
        setPhase('failed');
        setNote(r.message);
        return;
      }
      key = r.key;
      keyRef.current = key;
      for (const [k, d] of early.splice(0)) if (k === key) term.write(d);
      setPhase((p) => (p === 'starting' ? 'running' : p));
      term.focus();
    });
    const offData = window.krypt.onTermData((k, d) => {
      if (key === null) early.push([k, d]);
      else if (k === key) term.write(d);
    });
    const offExit = window.krypt.onTermExit((k, code) => {
      if (k !== key || ended) return;
      ended = true;
      setPhase('checking');
      void window.krypt.claudeSignInEnd(k, code === 0).then((a: ClaudeAccount) => {
        setClaudeAccount(a);
        if (dead) return;
        // Its own verdict first: a sign-in that gave up did not sign anyone in, whatever was there before it.
        const ok = code === 0 && a.signedIn;
        setPhase(ok ? 'done' : 'failed');
        setNote(
          ok
            ? a.via === 'key'
              ? 'Ready. An API key is set, so Claude threads use the key, not this sign-in.'
              : `Signed in${a.plan ? ` on the ${a.plan} plan` : ''}.`
            : `The sign-in ended without signing in${a.error ? ` (${a.error})` : ''}.${code !== 0 && a.signedIn ? ' What was there before still works.' : ''}`,
        );
      });
    });
    const input = term.onData((d) => {
      if (key && !ended) window.krypt.termWrite(key, d);
    });
    const ro = new ResizeObserver(() => {
      try {
        fit.fit();
        if (key && !ended) window.krypt.termResize(key, term.cols, term.rows);
      } catch {
        /* hidden */
      }
    });
    ro.observe(el);
    return () => {
      dead = true;
      keyRef.current = null;
      offData();
      offExit();
      input.dispose();
      ro.disconnect();
      term.dispose();
      // Closed while it still ran: stop it, and pass on whatever the account says now.
      if (key && !ended) void window.krypt.claudeSignInEnd(key, false).then(setClaudeAccount);
    };
  }, [run, how]);

  const live = phase === 'starting' || phase === 'running';
  return (
    <div role="dialog" aria-modal="true" aria-label="Sign in to Claude" className="no-drag fixed inset-0 z-[95] flex animate-fade-in items-center justify-center bg-black/55 p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <GlassPanel preset="modal" tint={GLASS_TINTS.modal} className="w-full max-w-[720px] rounded-3xl">
        <div className="flex flex-col">
          <div className="flex items-center gap-3 px-7 pb-2 pt-6">
            <LogIn className="h-5 w-5 text-krypt-purple" />
            <h2 className="glass-title text-2xl font-bold tracking-tight">Sign in to Claude</h2>
            <button onClick={close} title="Close" className="ml-auto rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="px-7 pb-3 text-xs leading-relaxed text-krypt-muted">
            This is Claude Code's own sign-in, running here. Your browser opens: approve there. If it shows a code, paste it below and press Enter. Kip never sees your password; Claude Code keeps the sign-in.
          </div>
          <div className="mx-7 overflow-hidden rounded-xl border border-white/10 bg-[#0a0911] p-2">
            <div ref={host} className="h-[280px]" />
          </div>
          <div className="flex items-center gap-2 px-7 pb-6 pt-3 text-xs">
            {phase === 'checking' ? (
              <span className="flex items-center gap-1.5 text-white/60">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking the sign-in
              </span>
            ) : phase === 'done' ? (
              <span className="flex items-center gap-1.5 text-emerald-200">
                <Check className="h-3.5 w-3.5" /> {note}
              </span>
            ) : phase === 'failed' ? (
              <span className="text-amber-100/90">{note}</span>
            ) : (
              <button
                disabled={phase !== 'running'}
                onClick={() => keyRef.current && window.krypt.claudeSignInPaste(keyRef.current)}
                title="Type what is on the clipboard into the sign-in"
                className="krypt-btn-ghost flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold text-white/85 disabled:opacity-40"
              >
                <ClipboardPaste className="h-3.5 w-3.5" /> Paste the code
              </button>
            )}
            <span className="ml-auto flex items-center gap-2">
              {live && (
                <button onClick={() => setHow(how ? undefined : 'console')} className="text-white/45 hover:text-white" title={how ? 'Sign in with a Claude plan (Pro, Max, Team)' : 'Sign in with an Anthropic Console account: usage is billed per token'}>
                  {how ? 'Use a Claude plan instead' : 'Use a Console account instead'}
                </button>
              )}
              {phase === 'failed' && (
                <button onClick={() => setRun((n) => n + 1)} className="krypt-btn-ghost rounded-lg border px-3 py-1.5 font-semibold text-white/90">
                  Try again
                </button>
              )}
              <button onClick={close} className={cls('rounded-lg px-3 py-1.5 font-semibold', phase === 'done' ? 'krypt-btn-primary text-white' : 'krypt-btn-ghost border text-white/90')}>
                {phase === 'done' ? 'Done' : 'Close'}
              </button>
            </span>
          </div>
        </div>
      </GlassPanel>
    </div>
  );
}

/** The sign-in with no button of its own: /login in a message box opens it. */
export function ClaudeSignInDialog() {
  const show = useApp((s) => s.showClaudeSignIn);
  return show ? createPortal(<SignIn close={() => useApp.setState({ showClaudeSignIn: false })} />, document.body) : null;
}

/** A button that opens the sign-in. `onDone` runs when the window closes, whatever happened: check the account again there. */
export function ClaudeSignInButton({ onDone, className, label = 'Sign in to Claude' }: { onDone?: () => void; className?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)} className={className ?? 'krypt-btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold text-white'}>
        <LogIn className="h-3.5 w-3.5" /> {label}
      </button>
      {open &&
        createPortal(
          <SignIn
            close={() => {
              setOpen(false);
              onDone?.();
            }}
          />,
          document.body,
        )}
    </>
  );
}
