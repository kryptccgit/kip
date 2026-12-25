import { useState } from 'react';
import { Check, ExternalLink, Loader2 } from 'lucide-react';
import { FREE_SOURCES, type FreeState } from '@shared/free';
import { useApp } from '../state/store';
import { BTN, BTN_PRIMARY } from './settings/parts';

// Free keys, one service at a time: open its site, make a key there, paste it, next. The person makes each account and
// key themselves. Used by setup and by Settings, Models.

/** The order they are offered in: a standing free allowance first, the two that may want a funded account last. */
const ORDER = ['openrouter', 'gemini', 'aihubmix', 'requesty', 'nvidia', 'vercel', 'zai', 'tokenharbor', 'orcarouter', 'zenmux', 'cheaperinference'];
const KEYED = FREE_SOURCES.filter((s) => !s.noKey).sort((a, b) => (ORDER.indexOf(a.id) + 1 || 99) - (ORDER.indexOf(b.id) + 1 || 99));

export function FreeKeys({ st, onState, onDone }: { st: FreeState; onState: (s: FreeState) => void; onDone: () => void }) {
  // The ones without a key when this opened, so saving one does not shift the rest.
  const [list] = useState(() => KEYED.filter((s) => !st.sources.find((v) => v.id === s.id)?.hasKey));
  const [at, setAt] = useState(0);
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const src = list[at];
  const saved = src ? !!msg?.ok : false;
  const step = (d: number): void => {
    setKey('');
    setMsg(null);
    setAt(at + d);
  };
  if (!src)
    return (
      <div className="flex items-center gap-3 text-xs text-white/70">
        <Check className="h-4 w-4 flex-none text-emerald-300" />
        <span className="flex-1">{list.length ? 'That is all of them.' : 'Every service here has a key.'}</span>
        <button onClick={onDone} className={BTN}>
          Close
        </button>
      </div>
    );
  const save = async (): Promise<void> => {
    if (!key.trim() || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await window.krypt.free.setKey(src.id, key);
      const now = r.state.sources.find((v) => v.id === src.id);
      // A key that did not work is not kept: it would count as set up, and answer nothing.
      if (!r.ok) onState((await window.krypt.free.setKey(src.id, null)).state);
      else onState(r.state);
      setMsg({ ok: r.ok, text: r.ok ? `${now?.models.length ?? 0} of its models are in the rotation.${src.publicList ? ' The key itself is tested by the first message.' : ''}` : r.message });
      setKey('');
      useApp.getState().setProviders((await window.krypt.boot()).providers);
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div data-free-keys className="space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <div className="flex items-center gap-2 text-xs">
        <b className="text-white/90">{src.name}</b>
        <span className="text-white/40">
          {at + 1} of {list.length}
        </span>
        <button onClick={onDone} className="ml-auto text-[11px] text-white/45 hover:text-white">
          Stop here
        </button>
      </div>
      <div className="text-[11px] leading-relaxed text-white/60">{src.terms}</div>
      {src.privacy && <div className="text-[11px] leading-relaxed text-amber-100/70">{src.privacy}</div>}
      {src.unconfirmed && <div className="text-[11px] leading-relaxed text-white/45">Not confirmed: {src.unconfirmed}</div>}
      {!saved && (
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => void window.krypt.openExternal(src.keyUrl!)} className={BTN}>
            1. Make a key <ExternalLink className="ml-1 inline h-3 w-3" />
          </button>
          <input type="password" aria-label={`Key for ${src.name}`} className="input min-w-[160px] flex-1 py-1.5 text-xs" placeholder="2. Paste it here" value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void save()} />
          <button disabled={!key.trim() || busy} onClick={() => void save()} className={BTN_PRIMARY}>
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Save'}
          </button>
        </div>
      )}
      {msg && <div className={`text-[11px] ${msg.ok ? 'text-emerald-300' : 'text-amber-200'}`}>{msg.text}</div>}
      <div className="flex justify-end gap-2">
        {at > 0 && (
          <button disabled={busy} onClick={() => step(-1)} className={BTN}>
            Back
          </button>
        )}
        <button disabled={busy} onClick={() => step(1)} className={saved ? BTN_PRIMARY : BTN}>
          {saved ? 'Next' : 'Skip'}
        </button>
      </div>
    </div>
  );
}
