import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useApp } from '../state/store';

/** Under this the agent's own instructions and tools leave a model too little to work with (Ollama's docs ask for 64k). */
const ENOUGH = 32_000;
const SIZES = [
  { tokens: 65_536, label: '64k' },
  { tokens: 32_768, label: '32k' },
];

/**
 * A thread on a model on this computer that its server gives too small a window, or that cannot call tools: said before
 * the first message, with the way out. The server is asked when the thread opens and after each turn (localwindow.ts).
 */
export function SmallWindow({ tid }: { tid: string }) {
  const meta = useApp((s) => s.threads.find((t) => t.id === tid));
  const p = useApp((s) => s.providers.find((x) => x.id === meta?.provider));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const model = meta?.model ?? '';
  const pid = p?.kind === 'endpoint' && p.local && p.enabled ? p.id : '';
  const known = p?.windows?.[model];
  const turns = useApp((s) => (pid ? (s.views[tid]?.items.reduce((n, i) => n + (i.kind === 'result' ? 1 : 0), 0) ?? 0) : 0));
  useEffect(() => {
    setErr('');
    // Not known yet: the model may have to start for the server to say. The first message would start it anyway.
    if (pid && model) void window.krypt.modelWindow(pid, model, known === undefined).catch(() => undefined);
    // `known` is what this finds: not a reason to look again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid, model, turns]);
  if (!p || !pid || !model) return null;
  const small = known !== undefined && known < ENOUGH;
  const mute = !!p.noTools?.includes(model);
  if (!small && !mute) return null;
  const k = known ? (known >= 1000 ? `${Math.round(known / 1024)}k` : String(known)) : '';
  const make = async (tokens: number): Promise<void> => {
    setBusy(true);
    setErr('');
    try {
      const name = await window.krypt.roomierModel(pid, model, tokens);
      const why = await window.krypt.setProvider(tid, pid, name);
      if (why) setErr(why);
    } catch (e) {
      setErr((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
    setBusy(false);
  };
  return (
    <div role="status" data-small-window className="mx-auto mt-4 max-w-xl rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-left text-xs leading-relaxed text-white/70">
      <div className="text-sm font-semibold text-white">{mute ? `${model} can only talk` : `${p.name} gives ${model} too little room`}</div>
      <div className="mt-1">
        {mute
          ? `${p.name} says this model cannot call tools, so it can't read files, edit or run commands. Pick one that can in the model menu.`
          : `It runs with ${k} tokens. The agent's instructions, your files and its replies all have to fit in that, so it will lose track or answer nonsense. ${
              p.modelsFormat === 'ollama' ? 'Make a copy with a bigger window: it uses the same files on disk, and more memory while it runs.' : `Load it again in ${p.name} with a context length of 64k, or 32k if memory is short.`
            }`}
      </div>
      {!mute && p.modelsFormat === 'ollama' && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {SIZES.map((s, i) => (
            <button
              key={s.tokens}
              disabled={busy}
              onClick={() => void make(s.tokens)}
              className={`${i ? 'krypt-btn-ghost border text-white/90' : 'krypt-btn-primary text-white'} flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold disabled:opacity-50`}
            >
              {busy && !i && <Loader2 className="h-3 w-3 animate-spin" />} {i ? `${s.label}, for less memory` : `Make a ${s.label} copy`}
            </button>
          ))}
        </div>
      )}
      {err && <div className="mt-1.5 text-amber-200/90">{err}</div>}
    </div>
  );
}
