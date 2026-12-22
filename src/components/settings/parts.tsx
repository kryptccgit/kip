import { useEffect, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import type { ProviderConfig, ProviderView } from '@shared/types';
import { cls } from '../../lib/format';
import { kept } from '../../lib/kept';
import { useApp } from '../../state/store';
import { Toggle } from '../ui';

export function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    // With large text in a small window the control goes under the words, or they end up one letter wide.
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 py-3">
      <div className="min-w-[min(14rem,100%)] flex-1">
        <div className="text-sm font-semibold text-white">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-krypt-muted [overflow-wrap:anywhere]">{hint}</div>}
      </div>
      <div className="max-w-full shrink-0">{children}</div>
    </div>
  );
}

export function Heading({ children, note }: { children: ReactNode; note?: ReactNode }) {
  return (
    <div className="mb-2 mt-6 first:mt-0">
      <div className="text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">{children}</div>
      {note && <div className="mt-1 text-xs leading-relaxed text-white/45">{note}</div>}
    </div>
  );
}

export function Pill({ tone, children }: { tone: 'ok' | 'warn' | 'off'; children: ReactNode }) {
  return (
    <span
      className={cls(
        'whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider',
        tone === 'ok' ? 'border-emerald-400/40 bg-emerald-500/10 text-emerald-200' : tone === 'warn' ? 'border-amber-400/40 bg-amber-500/10 text-amber-200' : 'border-white/15 bg-white/5 text-white/45',
      )}
    >
      {children}
    </span>
  );
}

export function DocsLink({ href }: { href?: string }) {
  if (!href) return null;
  return (
    <button onClick={() => void window.krypt.openExternal(href)} className="inline-flex items-center gap-1 text-xs text-krypt-purple hover:text-white">
      Docs <ExternalLink className="h-3 w-3" />
    </button>
  );
}

export const BTN = 'krypt-btn-ghost rounded-lg border px-3 py-1.5 text-xs font-semibold text-white/90 disabled:opacity-40';
export const BTN_PRIMARY = 'krypt-btn-primary rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40';
export const BTN_DANGER = 'krypt-btn-danger rounded-lg border px-3 py-1.5 text-xs font-semibold text-rose-200';

/** A collapsible card with a header line that stays visible. `unfold`: a count that opens it each time it goes up. */
export function Card({ title, sub, right, children, defaultOpen = false, unfold = 0 }: { title: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; defaultOpen?: boolean; unfold?: number }) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (unfold) setOpen(true);
  }, [unfold]);
  return (
    <div className="glass-card rounded-xl">
      <div className="flex items-center gap-3 px-3.5 py-2.5">
        <button onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          {open ? <ChevronDown className="h-3.5 w-3.5 shrink-0 text-white/40" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/40" />}
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-white">{title}</div>
            {sub && <div className="truncate text-xs text-krypt-muted">{sub}</div>}
          </div>
        </button>
        <div className="flex shrink-0 items-center gap-2">{right}</div>
      </div>
      {open && <div className="space-y-3 border-t border-white/[0.06] px-3.5 pb-3.5 pt-3">{children}</div>}
    </div>
  );
}

/**
 * Save a change to a provider. One save at a time, each on top of the last saved copy: a field's blur and
 * the click that caused it are two saves, and the second must not put back what the first changed.
 */
let saving: Promise<void> = Promise.resolve();
export function saveProvider(p: ProviderView | ProviderConfig, patch: Partial<ProviderConfig> | ((now: ProviderConfig) => Partial<ProviderConfig>) = {}): Promise<void> {
  saving = saving
    .catch(() => {})
    .then(async () => {
      const { hasKey: _hasKey, ...now } = (useApp.getState().providers.find((x) => x.id === p.id) ?? p) as ProviderView;
      void _hasKey;
      useApp.getState().setProviders(await window.krypt.saveProvider({ ...now, ...(typeof patch === 'function' ? patch(now) : patch) }));
    });
  return saving;
}

export function EnabledToggle({ p }: { p: ProviderView }) {
  return <Toggle on={p.enabled} onChange={(v) => void saveProvider(p, { enabled: v })} />;
}

/** The key field: write-only. The saved key never comes back to this window. */
export function KeyField({ p, label, onSaved }: { p: ProviderView; label: string; /** A key was saved: the card tries it, so a wrong one is said here and not in a thread. */ onSaved?: () => void }) {
  const [draft, setDraft] = useState('');
  const setProviders = useApp((s) => s.setProviders);
  const save = (): void => {
    if (!draft.trim()) return;
    void window.krypt.setProviderKey(p.id, draft).then((l) => {
      setProviders(l);
      setDraft('');
      onSaved?.();
    });
  };
  return (
    <div>
      <div className="mb-1 text-xs font-semibold text-white/80">{label}</div>
      <div className="flex gap-2">
        <input
          type="password"
          className="input flex-1 py-1.5 text-xs"
          placeholder={p.hasKey ? 'Saved. Paste a new one to replace it.' : 'Paste it here'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
        <button disabled={!draft.trim()} onClick={save} className={BTN_PRIMARY}>
          Save
        </button>
        {p.hasKey && (
          <button onClick={() => void window.krypt.setProviderKey(p.id, null).then(setProviders)} className={BTN}>
            Remove
          </button>
        )}
      </div>
      <div className="mt-1 text-[11px] text-white/35">{kept()}. Never shown again here.</div>
    </div>
  );
}

/** Split a command line into words, keeping quoted parts together. */
export function splitArgs(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

export const joinArgs = (argv: string[]): string => argv.map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ');

/** KEY=value lines (or "Name: value" for headers) to a record and back. */
export function parsePairs(text: string, sep: '=' | ':'): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split(/\r?\n/)) {
    const i = line.indexOf(sep);
    if (i <= 0) continue;
    const k = line.slice(0, i).trim();
    if (k) out[k] = line.slice(i + 1).trim();
  }
  return out;
}
export const showPairs = (r: Record<string, string> | undefined, sep: '=' | ':'): string =>
  Object.entries(r ?? {})
    .map(([k, v]) => `${k}${sep === ':' ? ': ' : '='}${v}`)
    .join('\n');
