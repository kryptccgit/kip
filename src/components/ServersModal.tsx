import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ExternalLink, Loader2, MonitorPlay, RefreshCw, Server, Square, X } from 'lucide-react';
import type { ServerInfo } from '@shared/types';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { GlassPanel } from './glass/GlassPanel';
import { GLASS_TINTS } from './glass/glassPresets';
import { useEscape } from './ui';

// Dev servers and anything else listening that a thread's agent or terminal
// started, by port: which thread owns it, preview it, open it, stop it.

export function ServersModal() {
  const show = useApp((s) => s.showServers);
  if (!show) return null;
  return createPortal(<Servers />, document.body);
}

/** The address a server answers on, for the preview and the browser. */
export const serverUrl = (s: ServerInfo): string => `http://localhost:${s.port}`;

export function useServers(): { list: ServerInfo[] | null; busy: boolean; refresh: () => Promise<void> } {
  const [list, setList] = useState<ServerInfo[] | null>(null);
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    setBusy(true);
    try {
      setList(await window.krypt.servers());
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);
  return { list, busy, refresh };
}

function Servers() {
  const close = (): void => useApp.getState().setShowServers(false);
  const { list, busy, refresh } = useServers();
  const toast = useApp((s) => s.toast);
  useEscape(close);

  const preview = async (s: ServerInfo): Promise<void> => {
    if (!s.tid) return;
    await window.krypt.setPreview(s.tid, serverUrl(s));
    const st = useApp.getState();
    close();
    await st.selectThread(s.tid);
    st.setShowPreview(true);
  };
  const stop = async (s: ServerInfo): Promise<void> => {
    const ok = await window.krypt.stopServer(s.pid);
    toast(ok ? 'ok' : 'warn', ok ? `Stopped ${s.name} on port ${s.port}.` : 'It was gone already, or not one of these.');
    setTimeout(() => void refresh(), 800);
  };

  const btn = 'rounded-md p-1.5 text-white/55 hover:bg-white/10 hover:text-white';
  return (
    <div role="dialog" aria-modal="true" data-look className="fixed inset-0 z-[90] flex animate-fade-in items-center justify-center bg-black/55 p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <GlassPanel preset="modal" tint={GLASS_TINTS.modal} className="w-full max-w-[680px] rounded-3xl">
        <div className="flex max-h-[72vh] flex-col">
          <div className="flex items-center gap-3 px-7 pb-2 pt-6">
            <Server className="h-5 w-5 text-krypt-purple" />
            <h2 className="glass-title text-2xl font-bold tracking-tight">Running servers</h2>
            <button onClick={() => void refresh()} title="Look again" className="ml-auto rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
              <RefreshCw className={cls('h-4 w-4', busy && 'animate-spin')} />
            </button>
            <button onClick={close} className="rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="px-7 pb-4 text-xs text-krypt-muted">What your threads' agents and terminals started that is listening on a port. Worktree threads each get their own port, so these shouldn't clash. Nothing else on this computer is listed.</div>
          <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-7">
            {!list ? (
              <div className="flex items-center gap-2 text-sm text-krypt-muted">
                <Loader2 className="h-4 w-4 animate-spin" /> Looking…
              </div>
            ) : list.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/10 px-6 py-10 text-center text-sm text-krypt-muted">Nothing running. When an agent starts a dev server, it shows up here.</div>
            ) : (
              <div className="divide-y divide-white/[0.06] rounded-2xl border border-white/[0.06]">
                {list.map((s) => (
                  <div key={`${s.port}:${s.pid}`} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="w-14 shrink-0 font-mono text-sm font-semibold text-white">:{s.port}</span>
                    <div className="min-w-0 flex-1">
                      <button
                        onClick={() => {
                          if (!s.tid) return;
                          close();
                          void useApp.getState().selectThread(s.tid);
                        }}
                        className="block max-w-full truncate text-left text-[13px] text-white/85 hover:text-white"
                      >
                        {s.thread ?? 'A thread'}
                      </button>
                      <div className="truncate font-mono text-[11px] text-white/35">
                        {s.name} · pid {s.pid}
                      </div>
                    </div>
                    <button onClick={() => void preview(s)} title="Preview it beside its thread" className={btn}>
                      <MonitorPlay className="h-3.5 w-3.5" />
                    </button>
                    <button onClick={() => void window.krypt.openExternal(serverUrl(s))} title="Open in your browser" className={btn}>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </button>
                    <button onClick={() => void stop(s)} title="Stop it, and what it started" className="flex items-center gap-1 rounded-md border border-rose-400/30 px-2 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/15">
                      <Square className="h-2.5 w-2.5 fill-current" /> Stop
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </GlassPanel>
    </div>
  );
}
