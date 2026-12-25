import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { REPORT_FILES, type LogLine, type ReportFile } from '@shared/types';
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

const size = (n: number): string => (n < 1000 ? `${n} B` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);

export function LogsPanel() {
  const [files, setFiles] = useState<ReportFile[]>([]);
  const [over, setOver] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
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
  const add = async (list: File[]): Promise<void> => {
    setSaved(null);
    setError(null);
    const got: ReportFile[] = [];
    const bad: string[] = [];
    // Too big is said before it is read: a long video would only fill the memory.
    for (const f of list) {
      if (f.size > REPORT_FILES.bytes) bad.push(`${f.name} is ${size(f.size)}, and a report takes ${size(REPORT_FILES.bytes)}.`);
      else
        await f.arrayBuffer().then(
          (b) => got.push({ name: f.name, data: new Uint8Array(b) }),
          // A folder ends up here too.
          () => bad.push(`${f.name} could not be read. Add files, not folders.`),
        );
    }
    setFiles((was) => {
      const out = [...was];
      let bytes = out.reduce((n, f) => n + f.data.byteLength, 0);
      for (const f of got) {
        if (out.length >= REPORT_FILES.most || bytes + f.data.byteLength > REPORT_FILES.bytes) break;
        out.push(f);
        bytes += f.data.byteLength;
      }
      return out;
    });
    const all = [...files, ...got];
    if (all.length > REPORT_FILES.most || all.reduce((n, f) => n + f.data.byteLength, 0) > REPORT_FILES.bytes) bad.push(`A report takes up to ${REPORT_FILES.most} files and ${size(REPORT_FILES.bytes)}. The rest was left out.`);
    if (bad.length) setError(bad.join(' '));
  };
  const save = (): void => {
    setBusy(true);
    setError(null);
    void window.krypt
      .exportLogs(note, files)
      .then((p) => p && setSaved(p))
      .catch((e: Error) => setError(`Could not save it: ${e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`))
      .finally(() => setBusy(false));
  };
  return (
    <div
      data-logs
      className={cls('glass-card space-y-3 rounded-xl px-4 py-3.5', over && 'shadow-[0_0_0_1px_rgb(var(--k-ink)_/_0.4)]')}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        setOver(false);
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        void add([...e.dataTransfer.files]);
      }}
    >
      <textarea
        aria-label="What went wrong"
        className="input h-[72px] w-full resize-y py-2 text-sm"
        maxLength={5000}
        placeholder="What went wrong, or what would you change? What did you do just before? (optional)"
        value={note}
        onChange={(e) => (setNote(e.target.value), setSaved(null))}
        onPaste={(e) => {
          // Cells copied from a spreadsheet come with a picture of themselves: those paste as text.
          const list = [...e.clipboardData.files];
          if (!list.length || e.clipboardData.types.includes('text/html')) return;
          e.preventDefault();
          void add(list);
        }}
      />
      {files.length > 0 && (
        <div data-logs-files className="flex flex-wrap gap-2">
          {files.map((f, i) => (
            <span key={i} className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] py-1 pl-2.5 pr-1 text-xs text-white/75">
              <span className="max-w-[260px] truncate" title={f.name}>
                {f.name}
              </span>
              <span className="text-white/40">{size(f.data.byteLength)}</span>
              <button aria-label={`Remove ${f.name}`} title="Remove" className="rounded p-0.5 text-white/45 hover:bg-white/10 hover:text-white" onClick={() => (setFiles(files.filter((x) => x !== f)), setSaved(null), setError(null))}>
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button className={BTN_PRIMARY} disabled={busy} onClick={save}>
          {busy ? 'Saving…' : 'Export logs as zip'}
        </button>
        <button className={BTN} onClick={() => pick.current?.click()}>
          Add files
        </button>
        <input
          ref={pick}
          type="file"
          multiple
          hidden
          aria-label="Files for the report"
          onChange={(e) => {
            const list = [...(e.target.files ?? [])];
            // Emptied, so the same file can be picked again after it was taken out.
            e.target.value = '';
            void add(list);
          }}
        />
        <button className={BTN} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? 'Hide logs' : 'View logs'}
        </button>
        <button className={BTN} onClick={() => void window.krypt.openLogs()}>
          Open folder
        </button>
        <span className="text-xs text-white/45">{over ? 'Let go to add it' : 'Or drop screenshots and notes here'}</span>
      </div>
      {error && <div className="text-xs text-rose-200">{error}</div>}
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
        The zip holds what you wrote and added above, the last 7 days of logs, which settings are switched on, and your scan results. Not your conversations, though an error can quote a file name, a command or a line an agent printed. Keys and tokens are hidden, and your home folder and account name are replaced, in text files you add too. Pictures and other files go in as they are. Nothing is sent: you choose who gets it.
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
