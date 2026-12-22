import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Loader2, Search, X } from 'lucide-react';
import type { PastSession } from '@shared/types';
import { useApp } from '../state/store';
import { timeAgo } from '../lib/format';
import { GlassPanel } from './glass/GlassPanel';
import { GLASS_TINTS } from './glass/glassPresets';
import { BTN_PRIMARY } from './settings/parts';
import { useEscape } from './ui';

// Bring in earlier sessions of every coding agent on this computer (electron/sessions.ts): each comes in as a thread in
// a project for its folder, and carries on with the agent it was with, or any other.

export function ImportModal() {
  const show = useApp((s) => s.showImport);
  if (!show) return null;
  return createPortal(<Import />, document.body);
}

function Import() {
  const close = (): void => useApp.getState().setShowImport(false);
  const [list, setList] = useState<PastSession[] | null>(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [who, setWho] = useState('');
  const adopt = useApp((s) => s.adopt);
  const toast = useApp((s) => s.toast);
  const projectId = useApp((s) => s.threads.find((t) => t.id === s.activeThreadId)?.projectId ?? s.projects.find((p) => !p.scratch && !p.scan)?.id);
  useEffect(() => {
    window.krypt.pastSessions().then(setList, (e: Error) => setErr(e.message));
  }, []);
  useEscape(close);

  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const m = new Map<string, PastSession[]>();
    for (const s of list ?? []) {
      if (who && s.agent !== who) continue;
      if (needle && !`${s.title} ${s.cwd} ${s.agent}`.toLowerCase().includes(needle)) continue;
      m.set(s.cwd, [...(m.get(s.cwd) ?? []), s]);
    }
    return [...m.entries()].sort((a, b) => b[1][0].at - a[1][0].at);
  }, [list, q, who]);
  const agents = useMemo(() => {
    const m = new Map<string, number>();
    for (const s of list ?? []) m.set(s.agent, (m.get(s.agent) ?? 0) + 1);
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [list]);

  const bring = async (s: PastSession): Promise<void> => {
    setBusy(s.id);
    const r = await window.krypt.importSession(s.id, projectId);
    setBusy(null);
    if (!r.meta) return toast('warn', r.error ?? 'Could not bring it in.');
    setList((l) => l?.map((x) => (x.id === s.id ? { ...x, imported: true } : x)) ?? null);
    close();
    await adopt(r.meta, r.project);
    toast('ok', 'Brought in. Your next message carries on from there.');
  };

  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-[90] flex animate-fade-in items-center justify-center bg-black/55 p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <GlassPanel preset="modal" tint={GLASS_TINTS.modal} className="w-full max-w-[760px] rounded-3xl">
        <div className="flex h-[78vh] flex-col">
          <div className="flex items-center gap-4 px-7 pb-2 pt-6">
            <h2 className="glass-title text-2xl font-bold tracking-tight">Bring in earlier sessions</h2>
            <button onClick={close} className="ml-auto rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="px-7 pb-3 text-xs text-krypt-muted">From every coding agent on this computer. One comes in as a thread in its folder&apos;s project. Carry on with the agent it was with, or pick any other.</div>
          {agents.length > 1 && (
            <div className="flex flex-wrap gap-1.5 px-7 pb-3">
              {[['', list?.length ?? 0] as [string, number], ...agents].map(([a, n]) => (
                <button key={a} data-from={a || 'all'} aria-pressed={who === a} onClick={() => setWho(a)} className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${who === a ? 'bg-white/[0.12] text-white' : 'text-krypt-muted hover:text-white'}`}>
                  {a || 'All'} <span className="font-normal text-white/40">{n}</span>
                </button>
              ))}
            </div>
          )}
          <div className="px-7 pb-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/35" />
              <input autoFocus className="input py-1.5 pl-8 text-sm" placeholder="Search titles and folders" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-7">
            {err && <div className="text-sm text-rose-300">{err}</div>}
            {!list && !err && (
              <div className="flex items-center gap-2 text-sm text-krypt-muted">
                <Loader2 className="h-4 w-4 animate-spin" /> Looking for sessions…
              </div>
            )}
            {list && groups.length === 0 && <div className="text-sm text-krypt-muted">{q ? 'Nothing matches.' : 'No earlier sessions found on this computer.'}</div>}
            {groups.map(([cwd, items]) => (
              <div key={cwd} className="mb-4">
                <div className="mb-1 truncate font-mono text-[11px] text-white/45" title={cwd}>
                  {cwd || 'Folder not recorded: comes into the project you have open'}
                </div>
                <div className="space-y-1">
                  {items.map((s) => (
                    <div key={s.id} className="glass-card flex items-center gap-3 rounded-xl px-3 py-2">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold text-white">{s.title}</div>
                        <div className="text-[11px] text-white/40">
                          {s.agent} · {timeAgo(new Date(s.at).toISOString())}
                          {s.branch ? ` · ${s.branch}` : ''}{s.size === 0 ? '' : ' · '}{s.size === 0 ? '' : s.size > 1048576 ? `${(s.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(s.size / 1024))} KB`}
                        </div>
                      </div>
                      {s.imported ? (
                        <span className="flex items-center gap-1 text-xs text-emerald-300">
                          <Check className="h-3.5 w-3.5" /> Here
                        </span>
                      ) : (
                        <button disabled={!!busy} onClick={() => void bring(s)} className={BTN_PRIMARY}>
                          {busy === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Bring in'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </GlassPanel>
    </div>
  );
}
