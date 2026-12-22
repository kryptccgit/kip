import { useEffect, useState } from 'react';
import { ArrowRight, Loader2, RefreshCw } from 'lucide-react';
import type { AiFound } from '@shared/types';
import { ClaudeSignInButton } from './ClaudeSignIn';
import { GlassButton } from './glass/GlassButton';
import { ServiceLogo } from './ServiceLogo';

// The first screen of a new install: it looks at what this computer has and offers one button. The guide with every
// choice (Onboarding.tsx) is behind "Set it up myself".

// No AI is offered before another. One that can answer is one button; with more, the person picks from equal tiles, by name.
const byName = (a: AiFound, b: AiFound): number => a.name.localeCompare(b.name);

export function QuickStart({ start, more, recheck, close, closeLabel = 'Close, change nothing' }: { closeLabel?: string; /** Turn it on and make it what threads start with. Throws why not. */ start: (r: AiFound) => Promise<void>; more: () => void; recheck: () => void; /** When it was set up before, or the person pressed Skip setup: a first run is asked first. */ close?: () => void }) {
  const [rows, setRows] = useState<AiFound[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const scan = (): void => {
    setRows(null);
    setError('');
    window.krypt.aiScan().then(setRows, (e: Error) => {
      setRows([]);
      setError(e.message);
    });
  };
  useEffect(scan, []);
  const ready = (rows ?? []).filter((r) => r.kind !== 'free' && r.ready && !r.trace).sort(byName);
  const free = (rows ?? []).find((r) => r.kind === 'free');
  const claudeOut = (rows ?? []).find((r) => r.id === 'claude' && r.found && !r.ready);
  // Here and used, but what runs it is not (the Codex app with no Node.js): one press downloads that. Never one that
  // only left a folder, nor OpenCode when it was never here.
  const fetchable = (rows ?? []).filter((r) => r.kind === 'agent' && r.found && !r.ready && !!r.get && !r.trace).sort(byName);
  const missing = (r: AiFound): string => (r.get === 'nodejs.org' ? 'Node.js' : r.name);
  const many = ready.length > 1;
  const main = many ? undefined : (ready[0] ?? free);
  const others = many || !ready.length || !free ? [] : [free];
  const go = async (r: AiFound): Promise<void> => {
    setBusy(r.id);
    setError('');
    try {
      await start(r);
    } catch (e) {
      setError((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
      setBusy(null);
    }
  };
  const name = (r: AiFound): string => (r.kind === 'free' ? 'free models' : r.name);
  return (
    <div data-quick className="mx-auto flex min-h-full w-full max-w-[560px] animate-fade-in flex-col items-center justify-center px-10 py-10 text-center">
      <img src="./kip.png" alt="" className="h-28 w-28 object-contain" onError={(e) => ((e.currentTarget as HTMLImageElement).style.display = 'none')} />
      <h1 className="mt-5 text-4xl font-bold tracking-tight">{rows === null ? 'Looking for your AI' : many || (!ready.length && fetchable.length) ? 'Pick your AI' : ready.length ? `You already have ${ready[0].name}` : 'Start with a free AI'}</h1>
      <p className="mt-3 max-w-[460px] text-base leading-relaxed text-white/60">
        {rows === null
          ? 'Checking what is on this computer. Nothing is sent.'
          : many
            ? 'You can use any of these now. Add the others whenever you like: open the model menu in a thread and press "More models and agents".'
          : ready.length
            ? 'Say what you want done. It asks you before it changes anything.'
          : fetchable.length
            ? `${fetchable.map((r) => r.name).join(', ')} ${fetchable.length > 1 ? 'are on this computer and need' : 'is on this computer and needs'} one download first. Free models work right away, with no account.`
            : 'No account and no card. Say what you want done, and it asks you before it changes anything.'}
      </p>
      <div className="mt-8 flex min-h-[52px] w-full items-center justify-center">
        {rows === null ? (
          <Loader2 className="h-6 w-6 animate-spin text-white/50" />
        ) : many ? (
          <div className="grid w-full grid-cols-2 gap-3">
            {[...ready, ...(free ? [free] : [])].map((r) => (
              <button key={r.id} data-quick-pick={r.id} disabled={!!busy} onClick={() => void go(r)} className="flex items-center gap-3 rounded-2xl border border-white/12 bg-white/[0.03] p-4 text-left text-base font-semibold text-white/90 transition hover:border-white/35 hover:bg-white/[0.07] disabled:opacity-50">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.06]">{busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <ServiceLogo id={r.id} size={18} />}</span>
                <span className="min-w-0 truncate">{r.kind === 'free' ? 'Free models' : r.name}</span>
              </button>
            ))}
          </div>
        ) : main ? (
          <GlassButton variant="primary" data-quick-go={main.id} onClick={() => void go(main)} disabled={!!busy} className="flex items-center gap-2.5 px-9 py-3.5 text-base font-semibold">
            {busy === main.id && <Loader2 className="h-4 w-4 animate-spin" />}
            Start with {name(main)}
            {busy !== main.id && <ArrowRight className="h-4 w-4" />}
          </GlassButton>
        ) : (
          <button onClick={scan} className="flex items-center gap-2 rounded-xl border border-white/15 px-5 py-2.5 text-sm font-semibold hover:bg-white/[0.06]">
            <RefreshCw className="h-4 w-4" /> Look again
          </button>
        )}
      </div>
      {error && (
        <p role="status" className="mt-4 text-sm text-amber-200">
          {error}
        </p>
      )}
      {/* Wherever free models can be picked on this screen, not only as the main button. */}
      {free && <p className="mt-4 text-xs text-white/45">Free models run on other companies&apos; servers, which may keep what you type. Keep private things out.</p>}
      {(others.length > 0 || claudeOut || fetchable.length > 0) && (
        <div className="mt-10 w-full border-t border-white/[0.07] pt-6">
          <div className="text-sm text-white/45">Or use</div>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
            {others.map((r) => (
              <button key={r.id} data-quick-other={r.id} disabled={!!busy} onClick={() => void go(r)} className="flex items-center gap-2 rounded-xl border border-white/12 px-3.5 py-2 text-sm font-semibold text-white/85 hover:bg-white/[0.06] hover:text-white disabled:opacity-50">
                {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <ServiceLogo id={r.id} size={15} />} {r.kind === 'free' ? 'Free models' : r.name}
              </button>
            ))}
            {fetchable.map((r) => (
              <button key={r.id} data-quick-fetch={r.id} disabled={!!busy} onClick={() => void go(r)} className="flex items-center gap-2 rounded-xl border border-white/12 px-3.5 py-2 text-sm font-semibold text-white/85 hover:bg-white/[0.06] hover:text-white disabled:opacity-50">
                {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <ServiceLogo id={r.id} size={15} />} {busy === r.id ? `Downloading ${missing(r)}…` : `${r.name} (downloads ${missing(r)} from ${r.get} first)`}
              </button>
            ))}
            {claudeOut && (
              <ClaudeSignInButton
                className="flex items-center gap-2 rounded-xl border border-white/12 px-3.5 py-2 text-sm font-semibold text-white/85 hover:bg-white/[0.06] hover:text-white"
                onDone={() => {
                  recheck();
                  scan();
                }}
              />
            )}
          </div>
        </div>
      )}
      <button data-quick-more onClick={more} disabled={!!busy} className="mt-10 text-sm text-white/45 underline-offset-4 hover:text-white hover:underline">
        Set it up myself
      </button>
      {close && (
        <button data-quick-close onClick={close} disabled={!!busy} className="mt-4 rounded-xl border border-white/12 px-5 py-2 text-sm font-semibold text-white/75 hover:bg-white/[0.06] hover:text-white disabled:opacity-50">
          {closeLabel}
        </button>
      )}
    </div>
  );
}
