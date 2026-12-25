import { useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useApp } from '../../state/store';
import { cls } from '../../lib/format';
import { KEY_ACTIONS, bindingOf, comboOf, comboProblem, conflictsOf, islandKey, setCapturing, shellKeeps, showCombo, withBinding, type KeyActionId, type KeyGroup } from '../../lib/keys';
import { BTN, Heading, Row } from './parts';

// Settings, Keys: every shortcut the app listens for, each rebindable. Click
// one, press the new combination. Only what differs from the defaults is
// saved (settings.keys).

const GROUPS: Array<{ id: KeyGroup; note: string }> = [
  { id: 'Anywhere', note: 'These work wherever the focus is in the window, unless a dialog is waiting for you.' },
  { id: 'Message box', note: 'These work while you type a message.' },
  { id: 'Thread', note: 'For the thread on screen.' },
];

export function KeysTab() {
  const keys = useApp((s) => s.settings.keys);
  const save = useApp((s) => s.saveSettings);
  /** The shortcut waiting for a combination. */
  const [waiting, setWaiting] = useState<KeyActionId | null>(null);
  const [problem, setProblem] = useState<{ id: KeyActionId; text: string } | null>(null);
  const mac = window.krypt.platform === 'darwin';

  useEffect(() => {
    if (!waiting) return;
    // While a combination is being read, no shortcut acts on it (matchKey answers no).
    setCapturing(true);
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return setWaiting(null);
      const combo = comboOf(e);
      // A modifier on its own: still waiting for the key.
      if (!combo) return;
      const why = comboProblem(waiting, combo);
      if (why) return setProblem({ id: waiting, text: `${showCombo(combo, mac)}: ${why}` });
      setProblem(null);
      setWaiting(null);
      void save({ keys: withBinding(keys, waiting, combo) });
    };
    const away = (e: Event): void => {
      if (e.type === 'mousedown' && e.target instanceof Element && e.target.closest('[data-key-capture]')) return;
      setWaiting(null);
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', away, true);
    window.addEventListener('blur', away);
    return () => {
      setCapturing(false);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', away, true);
      window.removeEventListener('blur', away);
    };
  }, [waiting, keys, save, mac]);

  const changed = KEY_ACTIONS.filter((a) => bindingOf(a.id, keys) && bindingOf(a.id, keys) !== a.combo).length;
  const clashing = KEY_ACTIONS.filter((a) => conflictsOf(a.id, keys).length > 0).length;
  // On a Mac these are Cmd, which no shell reads.
  const shells = mac ? [] : KEY_ACTIONS.filter((a) => shellKeeps(a.id, keys)).map((a) => bindingOf(a.id, keys));
  const inShell = shells.length ? ` In the terminal ${shells.length > 1 ? `${shells.slice(0, -1).join(', ')} and ${shells[shells.length - 1]} go` : `${shells[0]} goes`} to the shell.` : '';

  return (
    <>
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1 text-xs leading-relaxed text-krypt-muted">
          Click a shortcut, then press the combination you want. Esc cancels. Hints and tooltips across the app show what is set here.
          {clashing > 0 && <span className="mt-1 block text-amber-200/90">{clashing} shortcuts share a combination. Each is marked below; which one wins depends on where the focus is.</span>}
        </div>
        <button
          disabled={!changed}
          onClick={() => {
            setWaiting(null);
            setProblem(null);
            void save({ keys: {} });
          }}
          className={BTN}
        >
          Reset all
        </button>
      </div>

      {GROUPS.map((g) => (
        // The space above is here: a heading that is first in its box has none of its own.
        <div key={g.id} className="mt-6">
          <Heading note={g.id === 'Anywhere' ? g.note + inShell : g.note}>{g.id}</Heading>
          <div className="divide-y divide-white/[0.06]">
            {KEY_ACTIONS.filter((a) => a.group === g.id).map((a) => {
              const combo = bindingOf(a.id, keys);
              // Empty: a new default whose combination the person already uses for something else.
              const mine = !!combo && combo !== a.combo;
              const clash = conflictsOf(a.id, keys);
              const on = waiting === a.id;
              return (
                <Row key={a.id} label={a.label} hint={a.note}>
                  <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center gap-1.5">
                      {mine && (
                        <button
                          onClick={() => {
                            setProblem(null);
                            void save({ keys: withBinding(keys, a.id, null) });
                          }}
                          title={`Back to ${showCombo(a.combo, mac)}`}
                          className="rounded-lg p-1.5 text-white/45 hover:bg-white/10 hover:text-white"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        data-key-capture
                        onClick={() => {
                          setProblem(null);
                          setWaiting(on ? null : a.id);
                        }}
                        title={on ? 'Press the combination. Esc cancels.' : 'Click, then press a combination'}
                        className={cls(
                          'min-w-[132px] rounded-lg border px-3 py-1.5 text-center font-mono text-xs',
                          on ? 'border-white/40 bg-white/[0.08] text-white' : clash.length ? 'border-amber-400/40 bg-amber-500/10 text-amber-100' : 'krypt-btn-ghost text-white/90',
                        )}
                      >
                        {on ? 'Press keys…' : combo ? showCombo(combo, mac) : 'None'}
                      </button>
                    </div>
                    {clash.length > 0 && <div className="max-w-[260px] text-right text-[11px] text-amber-200/90">Also on: {clash.join(', ')}</div>}
                    {!combo && <div className="max-w-[260px] text-right text-[11px] text-white/45">You use {showCombo(a.combo, mac)} for something else</div>}
                    {problem?.id === a.id && <div className="max-w-[260px] text-right text-[11px] text-rose-200/90">{problem.text}</div>}
                  </div>
                </Row>
              );
            })}
          </div>
        </div>
      ))}

      <div className="mt-6 text-xs leading-relaxed text-white/45">
        In the message box, Shift+Enter starts a new line (Enter does when you send with another key). Not listed: Kip&apos;s island opens with {islandKey(mac)} from anywhere on the computer, and that one is fixed. The command center&apos;s shortcut is picked on the Overlays page. Inside a menu, the palette and the find bar, the arrows, Tab, Enter and Esc do what they always do.
      </div>
    </>
  );
}
