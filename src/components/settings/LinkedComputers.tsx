import { useEffect, useState } from 'react';
import type { LinkState } from '@shared/types';
import { useApp } from '../../state/store';
import { ShareBrain } from '../ShareBrain';
import { BTN, BTN_DANGER, BTN_PRIMARY } from './parts';

// The Linked computers plugin's controls (Plugins): your other computers that run Kip Agent, linked
// over Tailscale by address. Linking and unlinking happen here and nowhere else.

const OFF: LinkState = { on: false, name: '', address: null, listening: false, error: null, reach: 'own', peers: [] };

export function LinkControls() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const toast = useApp((s) => s.toast);
  const [st, setSt] = useState<LinkState>(OFF);
  const [shown, setShown] = useState<{ address: string; code: string; until: number } | null>(null);
  const [left, setLeft] = useState(0);
  const [address, setAddress] = useState('');
  const [code, setCode] = useState('');
  const [mutual, setMutual] = useState(true);
  const [brainToo, setBrainToo] = useState(false);
  const far = useApp((s) => s.far);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [name, setName] = useState(settings.linkName ?? '');
  const [port, setPort] = useState(String(settings.linkPort ?? 47951));

  useEffect(() => {
    void window.krypt.link.state().then(setSt);
    return window.krypt.link.onChange(setSt);
  }, []);
  useEffect(() => {
    if (!shown) return;
    const tick = (): void => {
      const s = Math.max(0, Math.round((shown.until - Date.now()) / 1000));
      setLeft(s);
      if (!s) setShown(null);
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [shown]);
  useEffect(() => void (settings.link && window.krypt.link.far().then((v) => useApp.setState({ far: v }))), [settings.link, st.peers]);
  // A code that was used is gone: the list changing is the sign.
  useEffect(() => setShown(null), [st.peers.length]);

  const showCode = async (): Promise<void> => {
    const r = await window.krypt.link.code();
    if (typeof r === 'string') toast('error', r);
    else setShown(r);
  };
  const pair = async (): Promise<void> => {
    setBusy(true);
    const err = await window.krypt.link.pair(address, code, mutual, brainToo);
    setBusy(false);
    if (err) return toast('error', err);
    setAddress('');
    setCode('');
    toast('ok', brainToo && mutual ? 'Linked. Now turn on Share Kip\'s Brain on the other computer too.' : 'Linked. Send it work from Computers on the left bar, or ask Kip.');
  };
  const check = async (id: string): Promise<void> => {
    setNotes((n) => ({ ...n, [id]: 'Asking…' }));
    const r = await window.krypt.link.ping(id);
    setNotes((n) => ({ ...n, [id]: r }));
  };
  const savePort = (): void => {
    const n = Math.round(Number(port));
    if (n >= 1024 && n <= 65535) void save({ linkPort: n });
    else setPort(String(settings.linkPort ?? 47951));
  };

  return (
    <>
      {!settings.link && <div className="text-white/40">Turn it on to see this computer's address and link another one.</div>}
      {settings.link && (
        <div className="space-y-3 text-xs text-white/70">
          <div className={st.address && !st.error ? 'text-white/55' : 'text-amber-200/90'}>
            {st.error
              ? st.error
              : st.address
                ? `This computer is ${st.address}${st.listening ? '' : ' (not listening yet)'}.`
                : 'This computer has no Tailscale address. Install Tailscale from tailscale.com, sign in with the same account on each computer, and it shows up here within a minute.'}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <label className="flex items-center gap-1.5" title="What the other computers call this one.">
              Name
              <input className="input w-[170px] py-1 text-xs" placeholder={st.name} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onBlur={() => void save({ linkName: name.trim() })} />
            </label>
            <label className="flex items-center gap-1.5" title="The port it listens on, on the Tailscale address only. Change it if something else uses it; computers linked before need linking again.">
              Port
              <input className="input w-[80px] py-1 text-xs" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))} onBlur={savePort} />
            </label>
            <label className="flex items-center gap-1.5" title="What a linked computer may read, message and stop here. It can always start a thread. It can never answer an approval, change a setting or reach Kip's own conversation.">
              They reach
              <select className="input w-[250px] py-1 text-xs" value={settings.linkReach === 'all' ? 'all' : 'own'} onChange={(e) => void save({ linkReach: e.target.value as 'own' | 'all' })}>
                <option value="own">Only threads they started here</option>
                <option value="all">Every recent thread here</option>
              </select>
            </label>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">Link two computers</div>
            <div className="mb-2 text-white/55">On one computer press Show a link code. On the other, type that computer's address and the code. A code works once, for ten minutes.</div>
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => void showCode()} disabled={!st.address} className={BTN}>
                Show a link code
              </button>
              {shown && (
                <span className="font-mono text-sm text-white/90">
                  {shown.address} &nbsp;·&nbsp; {shown.code} <span className="ml-2 font-sans text-[11px] text-white/40">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')} left</span>
                </span>
              )}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input className="input w-[200px] py-1 font-mono text-xs" placeholder="100.101.102.103:47951" value={address} onChange={(e) => setAddress(e.target.value)} />
              <input className="input w-[90px] py-1 font-mono text-xs" placeholder="Code" value={code} maxLength={6} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && address.trim() && code.length === 6 && void pair()} />
              <button disabled={busy || !address.trim() || code.length !== 6} onClick={() => void pair()} className={BTN_PRIMARY}>
                {busy ? 'Linking…' : 'Link'}
              </button>
              <label className="flex items-center gap-1.5" title="On: each computer's Kip can work on the other. Off: only this computer's Kip can work on that one.">
                <input type="checkbox" checked={mutual} onChange={(e) => setMutual(e.target.checked)} />
                Both ways
              </label>
              <label className={mutual ? 'flex items-center gap-1.5' : 'flex items-center gap-1.5 opacity-40'} title="One Brain for both: notes, lessons and what Kip remembers. It starts once the other computer turns it on too.">
                <input type="checkbox" checked={mutual && brainToo} disabled={!mutual} onChange={(e) => setBrainToo(e.target.checked)} />
                Share Kip&apos;s Brain
              </label>
            </div>
          </div>

          <div className="space-y-1">
            {st.peers.length === 0 && <div className="py-1 text-white/40">No computer linked yet. Three or more: link each one to the computer you sit at. The others need a link between them only if they should send each other work.</div>}
            {st.peers.length > 0 && (
              <button onClick={() => useApp.getState().setShowComputers(true)} className={BTN_PRIMARY}>
                Open Computers
              </button>
            )}
            {st.peers.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/[0.04]">
                <span className="text-sm text-white/90">{p.name}</span>
                {p.address && <span className="font-mono text-[11px] text-white/40">{p.address}</span>}
                <span className="text-[11px] text-white/45">{p.out && p.in ? 'Both ways' : p.out ? 'Kip here can work there' : 'It can work here'}</span>
                {notes[p.id] && <span className="min-w-0 flex-1 text-[11px] text-white/55">{notes[p.id]}</span>}
                <span className="ml-auto flex gap-2">
                  {p.out && (
                    <button onClick={() => void check(p.id)} className={BTN}>
                      Check
                    </button>
                  )}
                  <button onClick={() => void window.krypt.link.remove(p.id)} className={BTN_DANGER}>
                    Unlink
                  </button>
                </span>
                {far?.list.filter((c) => c.id === p.id).map((c) => <ShareBrain key={c.id} c={c} />)}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
