import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CornerDownLeft, Monitor, Plus, Square, X } from 'lucide-react';
import type { Far, FarStatus, FarThread } from '@shared/linked';
import { useApp } from '../state/store';
import { cls, timeAgo } from '../lib/format';
import { GlassPanel } from './glass/GlassPanel';
import { compare } from '@shared/release';
import { ShareBrain } from './ShareBrain';
import { GLASS_TINTS } from './glass/glassPresets';
import { useEscape } from './ui';

// The linked computers side by side: which are on, what each works on, and what was sent there from here. Work is started,
// read, answered with a message and stopped from here; an approval is answered at the computer that asks for it.

const SMALL = 'rounded-lg border border-white/10 px-2 py-1 text-[11px] font-semibold text-white/80 hover:bg-white/[0.07] disabled:opacity-40';
const STATE: Record<FarStatus, { dot: string; label: string }> = {
  needs: { dot: 'bg-amber-300', label: 'Needs you there' },
  working: { dot: 'animate-pulse-slow bg-white', label: 'Working' },
  done: { dot: 'bg-emerald-400', label: 'Done' },
  failed: { dot: 'bg-rose-400', label: 'Failed' },
  idle: { dot: 'bg-white/25', label: 'Stopped' },
};
/** Electron puts the channel's name in front of what the app said. */
const why = (e: unknown): string => String((e as Error)?.message ?? e).replace(/^Error invoking remote method '[^']*': (Error: )?/, '');

export function ComputersModal() {
  const show = useApp((s) => s.showComputers);
  // Kept up to date while the window is closed too: the left bar's dot reads it.
  useEffect(() => window.krypt.link.onLooked((far) => useApp.setState({ far })), []);
  useEffect(() => window.krypt.link.onOpen(() => useApp.getState().setShowComputers(true)), []);
  useEffect(() => window.krypt.link.onNews((n) => useApp.getState().toast(n.what === 'done' ? 'ok' : 'warn', `${n.title}. ${n.body}`)), []);
  return show ? createPortal(<Computers />, document.body) : null;
}

function Computers() {
  const close = (): void => useApp.getState().setShowComputers(false);
  const view = useApp((s) => s.far);
  useEscape(close);
  const load = useCallback((): void => void window.krypt.link.far().then((far) => useApp.setState({ far })), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 4000);
    return () => clearInterval(t);
  }, [load]);
  const setUp = (): void => {
    close();
    useApp.getState().openPlugins('link');
  };
  const on = view?.list.filter((c) => c.online).length ?? 0;
  return (
    <div role="dialog" aria-modal="true" aria-label="Computers" data-computers className="fixed inset-0 z-[90] flex animate-fade-in items-center justify-center bg-black/55 p-6" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <GlassPanel preset="modal" tint={GLASS_TINTS.modal} className="w-full max-w-[1120px] rounded-3xl">
        <div className="flex max-h-[84vh] min-h-[420px] flex-col">
          <div className="flex items-center gap-4 px-7 pb-4 pt-6">
            <h2 className="glass-title text-2xl font-bold tracking-tight">Computers</h2>
            {view && view.list.length > 0 && <span className="text-sm text-white/45">{`${on} of ${view.list.length} linked ${on === 1 ? 'is' : 'are'} on`}</span>}
            <button onClick={setUp} className={cls(SMALL, 'ml-auto flex items-center gap-1')}>
              <Plus className="h-3 w-3" /> Link another
            </button>
            <button onClick={close} aria-label="Close" className="rounded-lg p-1.5 text-white/50 hover:bg-white/10 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-7 pb-7">
            {!view ? (
              <div className="py-10 text-center text-sm text-white/40">Looking…</div>
            ) : (
              <div className="grid items-start gap-3 [grid-template-columns:repeat(auto-fit,minmax(320px,1fr))]">
                <div className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
                  <Head name={view.me.name} note="This computer" machine={view.me.machine} busy={view.me.busy} online />
                </div>
                {view.list.map((c) => (
                  <Card key={c.id} c={c} onChanged={load} />
                ))}
                {view.list.length === 0 && (
                  <div className="rounded-2xl border border-dashed border-white/10 p-4 text-sm text-white/55">
                    <div className="font-semibold text-white/85">No other computer linked yet</div>
                    <div className="mt-1">Put Kip and Tailscale on it, turn on Linked computers there, and type its code on the page this button opens. Then you can send it work from this one.</div>
                    <button onClick={setUp} className="krypt-btn-primary mt-3 rounded-lg px-3 py-1.5 text-xs font-semibold text-white">
                      Link a computer
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </GlassPanel>
    </div>
  );
}

function Head({ name, note, machine, busy, online }: { name: string; note?: string; machine?: string; busy?: number; online: boolean }) {
  return (
    <div className="flex items-start gap-3">
      <span className="relative mt-0.5 rounded-xl bg-white/[0.06] p-2">
        <Monitor className="h-5 w-5 text-white/75" />
        <span className={cls('absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full border-2 border-[#14131a]', online ? 'bg-emerald-400' : 'bg-white/30')} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[15px] font-semibold text-white">{name}</div>
        <div className="text-[11px] text-white/45">{[note, machine].filter(Boolean).join(' · ')}</div>
      </div>
      {online && busy !== undefined && <span className="shrink-0 pt-1 text-[11px] text-white/50">{busy ? `${busy} working` : 'Idle'}</span>}
    </div>
  );
}

function Card({ c, onChanged }: { c: Far; onChanged: () => void }) {
  const mine = useApp((s) => s.far?.me.version);
  const toast = useApp((s) => s.toast);
  const [text, setText] = useState('');
  const [project, setProject] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const where = c.projects.includes(project) ? project : c.projects[0] ?? '';
  const start = (): void => {
    if (!text.trim() || !where || busy) return;
    setBusy(true);
    window.krypt.link
      .start(c.id, where, text.trim())
      .then(() => setText(''), (e) => toast('warn', why(e)))
      .finally(() => {
        setBusy(false);
        onChanged();
      });
  };
  const list = [...c.threads].sort((a, b) => Number(b.status === 'needs') - Number(a.status === 'needs') || Number(b.status === 'working') - Number(a.status === 'working') || b.updatedAt - a.updatedAt).slice(0, 12);
  return (
    <div data-computer={c.name} className="rounded-2xl border border-white/[0.07] bg-white/[0.03] p-4">
      <Head name={c.name} machine={c.machine} busy={c.busy} online={c.online} />
      {c.online && c.version && mine && compare(c.version, mine) !== 0 && (
        <div data-version-note className="mt-2 text-[11px] text-white/50">
          {compare(c.version, mine) < 0 ? `Runs ${c.version}, this one ${mine}. They still work together; update ${c.name} for what is new.` : `Runs ${c.version}, newer than this one (${mine}). They still work together; update this one for what is new.`}
        </div>
      )}
      {c.brain && (
        <div className="mt-3 rounded-xl border border-white/[0.07] px-3 py-2">
          <ShareBrain c={c} />
        </div>
      )}
      {!c.out && <div className="mt-3 text-xs text-white/50">Linked one way: it can send work here, not the other way round.</div>}
      {c.out && !c.online && c.unlinked && <div className="mt-3 text-xs text-amber-200/90">That computer no longer knows this one. Unlink it here, then link again.</div>}
      {c.out && !c.online && !c.unlinked && (
        <div className="mt-3 text-xs text-white/50" title={c.error}>
          Not answering{c.seenAt ? `, last seen ${timeAgo(new Date(c.seenAt).toISOString())}` : ''}. It has to be awake, on Tailscale, with Kip open.
        </div>
      )}
      {c.online && c.projects.length === 0 && <div className="mt-3 text-xs text-white/50">No projects there yet. Open a folder in Kip on that computer first.</div>}
      {c.online && c.projects.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <textarea
            rows={2}
            className="input w-full resize-none py-1.5 text-xs"
            placeholder={`What should ${c.name} do?`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey) return;
              e.preventDefault();
              start();
            }}
          />
          <div className="flex items-center gap-1.5">
            <select aria-label="Project" className="input min-w-0 flex-1 py-1 text-xs" value={where} onChange={(e) => setProject(e.target.value)}>
              {[...new Set(c.projects)].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <button disabled={!text.trim() || busy} onClick={start} className="krypt-btn-primary shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
              {busy ? 'Starting…' : 'Start there'}
            </button>
          </div>
        </div>
      )}
      {list.length > 0 && (
        <div className={cls('mt-3 space-y-1', !c.online && 'opacity-50')}>
          {list.map((t) => (
            <Row key={t.id} c={c} t={t} open={open === t.id} onOpen={() => setOpen(open === t.id ? null : t.id)} onChanged={onChanged} />
          ))}
        </div>
      )}
    </div>
  );
}

function Row({ c, t, open, onOpen, onChanged }: { c: Far; t: FarThread; open: boolean; onOpen: () => void; onChanged: () => void }) {
  const toast = useApp((s) => s.toast);
  const [text, setText] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    let gone = false;
    window.krypt.link.read(c.id, t.id).then((x) => !gone && setText(x), (e) => !gone && setText(why(e)));
    return () => {
      gone = true;
    };
  }, [open, c.id, t.id, t.updatedAt, t.status, t.line]);
  const act = (p: Promise<void>): void => {
    setBusy(true);
    p.then(() => setReply(''), (e) => toast('warn', why(e))).finally(() => {
      setBusy(false);
      onChanged();
    });
  };
  const send = (): void => {
    if (reply.trim() && !busy) act(window.krypt.link.send(c.id, t.id, reply.trim()));
  };
  return (
    <div className={cls('rounded-xl border px-2.5 py-2 text-xs', t.status === 'needs' ? 'border-amber-300/30 bg-amber-300/[0.06]' : 'border-white/[0.06] bg-black/20')}>
      <button type="button" aria-expanded={open} disabled={!c.online} onClick={onOpen} className="block w-full text-left">
        <div className="flex items-center gap-2">
          <span className={cls('h-2 w-2 shrink-0 rounded-full', STATE[t.status].dot)} />
          <span className="min-w-0 flex-1 truncate font-semibold text-white">{t.title}</span>
          <span className="shrink-0 text-[10px] text-white/40">{STATE[t.status].label}</span>
        </div>
        <div className="mt-0.5 truncate text-[11px] text-white/40">{[t.project, t.agent, t.yours ? '' : 'Started there'].filter(Boolean).join(' · ')}</div>
        {t.line && !open && <div className="mt-1 line-clamp-2 break-words text-white/65">{t.line}</div>}
      </button>
      {t.status === 'needs' && <div className="mt-1.5 text-[11px] text-amber-100/90">Answer it at {c.name}. For your safety, no other computer can approve for it.</div>}
      {open && c.online && (
        <div className="mt-2 space-y-1.5">
          <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap break-words rounded-lg bg-black/30 p-2 font-mono text-[10.5px] text-white/65">{text ?? 'Reading…'}</pre>
          <div className="flex items-center gap-1.5">
            <input className="input min-w-0 flex-1 py-1 text-xs" placeholder="Send it a message" value={reply} onChange={(e) => setReply(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} />
            <button disabled={!reply.trim() || busy} onClick={send} className={cls(SMALL, 'flex items-center gap-1')}>
              <CornerDownLeft className="h-3 w-3" /> Send
            </button>
            {(t.status === 'working' || t.status === 'needs') && (
              <button disabled={busy} onClick={() => act(window.krypt.link.stop(c.id, t.id))} className={cls(SMALL, 'flex items-center gap-1')}>
                <Square className="h-2.5 w-2.5" /> Stop
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
