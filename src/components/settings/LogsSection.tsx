import { useCallback, useEffect, useState } from 'react';
import type { LogLine } from '@shared/types';
import { cls } from '../../lib/format';
import { DISCORD } from '../../lib/links';
import { useApp } from '../../state/store';
import { Toggle } from '../ui';
import { BTN, BTN_PRIMARY, Heading } from './parts';

// Settings, General (and the Simple page): the app's log (electron/applog.ts), read here, and saved as a zip with what
// the person wrote about it. Nothing is sent: they pick where it goes.

/** The heading, for whoever opens Settings at it (Help, the palette). */
export const LOGS_HEADING = 'Logs and bug reports';
export function openLogs(): void {
  useApp.getState().openSettings('general');
  useApp.setState({ settingsFind: LOGS_HEADING });
}

const time = (at: string): string => new Date(at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });

export function LogsPanel() {
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [problems, setProblems] = useState(true);
  const [lines, setLines] = useState<LogLine[] | null>(null);
  const read = useCallback(() => void window.krypt.recentLogs(problems).then(setLines), [problems]);
  useEffect(() => {
    if (open) read();
  }, [open, read]);
  const save = (): void => {
    setBusy(true);
    setError(null);
    void window.krypt
      .exportLogs(note)
      .then((p) => p && setSaved(p))
      .catch((e: Error) => setError(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')))
      .finally(() => setBusy(false));
  };
  return (
    <div data-logs className="glass-card space-y-3 rounded-xl px-4 py-3.5">
      <textarea
        aria-label="What went wrong"
        className="input h-[72px] w-full resize-y py-2 text-sm"
        maxLength={5000}
        placeholder="What went wrong, or what would you change? What did you do just before? (optional)"
        value={note}
        onChange={(e) => (setNote(e.target.value), setSaved(null))}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button className={BTN_PRIMARY} disabled={busy} onClick={save}>
          {busy ? 'Saving…' : 'Export logs as zip'}
        </button>
        <button className={BTN} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide logs' : 'View logs'}
        </button>
        <button className={BTN} onClick={() => void window.krypt.openLogs()}>
          Open folder
        </button>
      </div>
      {error && <div className="text-xs text-rose-200">Could not save it: {error}</div>}
      {saved && (
        <div data-logs-saved className="flex flex-wrap items-center gap-2 text-xs text-white/75">
          <span className="min-w-0 break-all">Saved to {saved}. Look through it, then attach it in Discord.</span>
          <button className={BTN} onClick={() => void window.krypt.showExportedLogs()}>
            Show the file
          </button>
          <button className={BTN} onClick={() => void window.krypt.openExternal(DISCORD)}>
            Open Discord
          </button>
        </div>
      )}
      <div className="text-xs leading-relaxed text-white/45">
        The zip holds what you wrote above, the last 7 days of logs, which settings are switched on, and your scan results. Not your conversations, though an error can quote a file name, a command or a line an agent printed. Keys and tokens are hidden, and your home folder and account name are replaced. Nothing is sent: you choose who gets it.
      </div>
      {open && (
        <div className="border-t border-white/[0.06] pt-3">
          <div className="mb-2 flex items-center gap-3 text-xs text-white/60">
            <Toggle on={problems} onChange={setProblems} />
            <span>Only warnings and errors</span>
            <button className={cls(BTN, 'ml-auto')} onClick={read}>
              Refresh
            </button>
          </div>
          <div data-logs-lines className="max-h-[320px] overflow-auto rounded-lg border border-white/[0.07] bg-black/30 p-2 font-mono text-[11px] leading-relaxed">
            {lines && !lines.length && <div className="px-1 py-2 text-white/45">{problems ? 'No warnings or errors in the last two weeks.' : 'Nothing logged yet.'}</div>}
            {lines?.map((l, i) => (
              <div key={i} className="whitespace-pre-wrap break-words px-1 py-0.5 text-white/65">
                <span className="text-white/35">{time(l.at)}</span>{' '}
                <span className={l.level === 'error' ? 'text-rose-300' : l.level === 'warn' ? 'text-amber-200' : 'text-white/45'}>{l.level}</span> <span className="text-white/40">[{l.source}]</span> {l.text}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function LogsSection() {
  return (
    <>
      <Heading note="Something broke, or could be better? Save the logs here and send them to us.">Logs and bug reports</Heading>
      <LogsPanel />
    </>
  );
}
