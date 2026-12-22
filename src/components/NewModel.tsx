import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { claudeLabel, type NewModel } from '@shared/types';
import { useApp } from '../state/store';
import { cls } from '../lib/format';

// Newer models than ones the person runs, on any agent or server (electron/newmodels.ts): in the Usage panel and on
// the home screen until they switch to one or close it. Switch puts it in place of the older ones of its family on
// that source, in the default, Kip and Auto; open threads keep their model. Tune opens the usage scan on it, since a
// tuned preset is per model; for an agent, which brings its own tools, it compares the new model with the old.

export function NewModelNote({ onGo, className }: { onGo?: () => void; className?: string }) {
  // The list itself, not a fresh [] for none: a new array on every read would make React render forever.
  const notes = useApp((s) => s.settings.newModels);
  if (!notes?.length) return null;
  return (
    <div className={cls('space-y-2', className)}>
      {notes.map((n) => (
        <One key={`${n.provider}::${n.id}`} n={n} onGo={onGo} />
      ))}
    </div>
  );
}

function One({ n, onGo }: { n: NewModel; onGo?: () => void }) {
  const [busy, setBusy] = useState(false);
  const agent = useApp((s) => s.providers.find((p) => p.id === n.provider)?.kind === 'acp');
  const name = (id: string): string => (n.provider === 'claude' ? claudeLabel(id) : id);
  const old = n.replaces.map(name).join(', ');
  const title = n.provider === 'claude' ? `${n.label} is out` : `${n.providerName}: ${n.label} is out`;
  const act = (run: () => Promise<unknown>): void => {
    setBusy(true);
    void run().finally(() => setBusy(false));
  };
  const tune = (): void => {
    const key = `${n.provider}::${n.id}`;
    onGo?.();
    if (!agent) return useApp.setState({ showTune: { key } });
    useApp.setState({ scanPick: { mode: 'find', keys: [key, ...n.replaces.map((r) => `${n.provider}::${r}`)] } });
    useApp.getState().openSettings('tokens');
  };
  const line = n.behind
    ? `You run ${old}. The Claude engine in this copy of Kip does not offer ${n.label} yet: an app update brings it.`
    : n.replaces.length
      ? `You run ${old} on ${n.providerName}. Switch puts ${n.label} there for new threads; open threads keep their model. Tuned settings are per model, so tune it after you switch.`
      : `${n.providerName} lists it now, in the model menu. Your threads on ${n.providerName} use the model it picks, so nothing changes unless you pick this one.`;
  const btn = 'rounded-lg border border-white/10 px-2.5 py-1 font-semibold text-white/80 transition hover:bg-white/10 hover:text-white disabled:opacity-50';
  return (
    <div className="rounded-xl border border-krypt-purple/35 bg-krypt-purple/10 px-3 py-2.5 text-xs">
      <div className="flex items-center gap-1.5 font-semibold text-white">
        <Sparkles className="h-3.5 w-3.5 shrink-0 text-krypt-purple" /> {title}
      </div>
      <div className="mt-1 leading-relaxed text-white/65">{line}</div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {n.behind ? (
          <button
            disabled={busy}
            className={btn}
            onClick={() =>
              act(async () => {
                await window.krypt.checkUpdates();
                onGo?.();
                useApp.getState().openSettings('general');
              })
            }
          >
            Look for an update
          </button>
        ) : (
          <>
            {n.replaces.length > 0 && (
              <button disabled={busy} className="krypt-btn-primary rounded-lg px-2.5 py-1 font-semibold text-white disabled:opacity-50" onClick={() => act(() => window.krypt.switchModel(n.provider, n.id))}>
                Switch to {n.label}
              </button>
            )}
            <button disabled={busy} className={btn} onClick={tune} title={agent ? 'Run the usage scan: the new model against the one you run, on the same tasks' : 'Run the usage scan on it: the best token preset for this model'}>
              {agent ? 'Compare it' : 'Tune for it'}
            </button>
          </>
        )}
        <button disabled={busy} className="ml-auto text-white/45 hover:text-white" onClick={() => act(() => window.krypt.dismissModel(n.provider, n.id))}>
          Not now
        </button>
      </div>
    </div>
  );
}
