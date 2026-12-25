import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ExternalLink, Plus, RefreshCw, RotateCcw, Search, SquareTerminal, X } from 'lucide-react';
import { droppedLine, FREE_AUTO, FREE_SOURCES, freeListed, type FreeRouteView, type FreeSource, type FreeSourceView, type FreeState } from '@shared/free';
import { BAD_CALLS } from '@shared/freepick';
import type { ProviderView } from '@shared/types';
import { useAsked } from '../../lib/asked';
import { useApp } from '../../state/store';
import { FreeKeys } from '../FreeKeys';
import { ConfirmDelete } from '../ui';
import { BTN, BTN_DANGER, BTN_PRIMARY, Card, EnabledToggle, Pill } from './parts';

// Settings, Models: free models on the person's own free keys, rotated by the
// router in electron/free.ts. Plus the agents with a free tier, and Freebuff,
// which runs only interactively, in the terminal.

const ago = (t: number): string => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function RouteRow({ r, last, name }: { r: FreeRouteView; last: boolean; name: string }) {
  const dot = r.state === 'ready' ? 'bg-emerald-400' : r.state === 'resting' ? 'bg-amber-300' : 'bg-rose-400';
  const what = r.state === 'ready' ? (last ? 'Answered last' : 'Ready') : r.state === 'resting' ? `Resting until ${ago(r.until ?? 0)}` : r.state === 'refused' ? 'Key refused' : 'Not usable';
  return (
    <div className="flex items-start gap-2 py-1.5 text-xs">
      <span className={`mt-1 h-2 w-2 flex-none rounded-full ${dot}`} />
      <div className="min-w-0 flex-1">
        <div className="truncate">
          <span className="text-white/45">{name} · </span>
          <span className="font-mono text-white/85">{r.model}</span>
        </div>
        {r.note && <div className="truncate text-[11px] text-white/40" title={r.note}>{r.note}</div>}
        {!!r.badCalls && <div className="truncate text-[11px] text-white/40">{r.badCalls} broken tool call{r.badCalls === 1 ? '' : 's'} in the last half hour{r.badCalls >= BAD_CALLS ? '. Tried after the others for now.' : '.'}</div>}
      </div>
      <div className="flex-none text-right text-[11px] text-white/50">
        {what}
        {r.served > 0 && <div className="text-white/35">{r.served} turn{r.served === 1 ? '' : 's'}</div>}
      </div>
    </div>
  );
}

function SourceCard({ src, view, first, lastOne, onState, onMove }: { src: FreeSource; view: FreeSourceView; first: boolean; lastOne: boolean; onState: (s: FreeState) => void; onMove: (dir: -1 | 1) => void }) {
  const [key, setKey] = useState('');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [unfold, setUnfold] = useState(0);
  const models = view.models ?? [];
  const available = (view.available ?? []).filter((m) => !models.includes(m));
  const save = (patch: Partial<FreeSourceView>): void => void window.krypt.free.save(src.id, { enabled: view.enabled, models, available: view.available, contexts: view.contexts, ...patch }).then(onState);
  const run = async (p: Promise<{ ok: boolean; message: string; state: FreeState }>): Promise<void> => {
    setBusy(true);
    const r = await p;
    onState(r.state);
    if (r.message) setMsg({ ok: r.ok, text: r.message });
    setBusy(false);
  };
  const add = (m: string): void => {
    const v = m.trim();
    if (!v || models.includes(v)) return;
    void window.krypt.free.save(src.id, { enabled: true, models: [...models, v] }).then((s) => {
      onState(s);
      // Refused: it could be a paid model.
      const taken = s.sources.find((x) => x.id === src.id)?.models.includes(v);
      setMsg(taken ? null : { ok: false, text: `${v} is not on its list of free models, so it was not added.` });
    });
    setDraft('');
  };
  // A service that needs no key is usable as it stands.
  const usable = view.hasKey || !!src.noKey;
  const listed = !!view.available;
  const status = !usable ? <Pill tone="off">{src.custom ? 'Needs a key' : 'Needs a free key'}</Pill> : !view.enabled ? <Pill tone="off">Off</Pill> : models.length ? <Pill tone="ok">{models.length} model{models.length === 1 ? '' : 's'}</Pill> : <Pill tone="warn">Pick models</Pill>;
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <span className="min-w-0 truncate">{src.name}</span> {status}
          {src.custom && <Pill tone="off">Yours</Pill>}
        </span>
      }
      sub={src.terms}
      unfold={unfold}
      right={
        <span className="flex items-center gap-1">
          <button title="Try earlier" disabled={first} onClick={() => onMove(-1)} className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-white disabled:opacity-20">
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button title="Try later" disabled={lastOne} onClick={() => onMove(1)} className="rounded p-1 text-white/40 hover:bg-white/10 hover:text-white disabled:opacity-20">
            <ArrowDown className="h-3.5 w-3.5" />
          </button>
          <button
            role="switch"
            aria-checked={view.enabled}
            title={view.enabled ? 'In the rotation' : 'Left out'}
            disabled={busy}
            onClick={() => {
              // Without its key it would only look on: the card opens at the key instead.
              if (!view.enabled && !usable) {
                setUnfold((n) => n + 1);
                setMsg({ ok: false, text: 'Paste its key here first. Saving it turns the service on.' });
                return;
              }
              // Turned on with no models yet: list and take its free ones, as the first screen does.
              // Refused or out of reach: the reason is in the card, so it opens.
              if (!view.enabled && usable && !models.length) void run(window.krypt.free.check(src.id).then((r) => (r.ok || setUnfold((n) => n + 1), r)));
              else save({ enabled: !view.enabled });
            }}
            className={`relative ml-1 h-5 w-9 rounded-full transition ${view.enabled ? 'bg-krypt-purple/80' : 'bg-white/15'}`}
          >
            <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${view.enabled ? 'left-[18px]' : 'left-0.5'}`} />
          </button>
        </span>
      }
    >
      {src.privacy && <div className="rounded-lg border border-amber-300/20 bg-amber-300/5 px-2.5 py-1.5 text-[11px] text-amber-100/80">{src.privacy}</div>}
      {src.unconfirmed && <div className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-white/60">Not confirmed: {src.unconfirmed}</div>}
      {src.noKey ? (
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs text-white/60">No key and no account needed.</span>
            <button disabled={busy} onClick={() => void run(window.krypt.free.check(src.id, listed))} className={listed ? BTN : BTN_PRIMARY} title="List the free models it has now">
              <RefreshCw className={`mr-1 inline h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
              {listed ? 'Look again' : 'List its free models'}
            </button>
          </div>
          {msg && <div className={`mt-1 text-[11px] ${msg.ok ? 'text-emerald-300' : 'text-amber-200'}`}>{msg.text}</div>}
        </div>
      ) : (
        <div>
          <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-white/80">
            API key
            {src.keyUrl && (
              <button onClick={() => void window.krypt.openExternal(src.keyUrl!)} className="flex items-center gap-1 text-[11px] font-normal text-krypt-purple hover:underline">
                {src.custom ? 'Its site' : 'Get a free one'} <ExternalLink className="h-3 w-3" />
              </button>
            )}
            {src.keyId === 'openrouter' && <span className="text-[11px] font-normal text-white/35">The same key as on OpenRouter&apos;s other card, under Hosted.</span>}
          </div>
          <div className="flex gap-2">
            <input
              type="password"
              className="input flex-1 py-1.5 text-xs"
              placeholder={view.hasKey ? 'Saved. Paste a new one to replace it.' : 'Paste it here'}
              value={key}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && key.trim() && void run(window.krypt.free.setKey(src.id, key)).then(() => setKey(''))}
            />
            <button disabled={!key.trim() || busy} onClick={() => void run(window.krypt.free.setKey(src.id, key)).then(() => setKey(''))} className={BTN_PRIMARY}>
              Save
            </button>
            {view.hasKey && (
              <>
                <button disabled={busy} onClick={() => void run(window.krypt.free.check(src.id, listed))} className={BTN} title={freeListed(src) ? 'List the free models it has now' : 'List the models it has now'}>
                  <RefreshCw className={`inline h-3 w-3 ${busy ? 'animate-spin' : ''}`} />
                </button>
                <button onClick={() => void run(window.krypt.free.setKey(src.id, null))} className={BTN}>
                  Remove
                </button>
              </>
            )}
          </div>
          {msg && <div className={`mt-1 text-[11px] ${msg.ok ? 'text-emerald-300' : 'text-amber-200'}`}>{msg.text}</div>}
        </div>
      )}
      {usable && (!src.noKey || listed) && (
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-2 text-xs font-semibold text-white/80">
            Models, in the order to try them
            {view.auto ? (
              <span className="text-[11px] font-normal text-white/40">Kip keeps this list: every free one likely to manage code. Change it and it is yours.</span>
            ) : freeListed(src) && !!view.available?.length ? (
              <button onClick={() => void window.krypt.free.save(src.id, { enabled: true, models, auto: true }).then(onState)} className="text-[11px] font-normal text-krypt-purple hover:underline" title="Puts every free model likely to manage code in the rotation, and keeps the list up to date">
                Use every good free one
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {models.length === 0 && <span className="text-xs text-white/35">None yet.</span>}
            {models.map((m) => (
              <span key={m} className="glass-chip flex items-center gap-1 rounded-lg py-0.5 pl-2 pr-1 font-mono text-[11px] text-white/80">
                {m}
                <button title="Leave this one out" onClick={() => save({ models: models.filter((x) => x !== m) })} className="rounded p-0.5 text-white/40 hover:bg-white/10 hover:text-white">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            <input
              list={`free-${src.id}`}
              className="input flex-1 py-1.5 font-mono text-xs"
              placeholder={available.length ? (freeListed(src) ? `Add one of ${available.length} more free models` : `Add one of ${available.length} models, or type an id`) : freeListed(src) ? 'Every free model it lists is already picked' : 'Type a model id'}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && add(draft)}
            />
            <datalist id={`free-${src.id}`}>
              {available.slice(0, 1000).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            <button disabled={!draft.trim()} onClick={() => add(draft)} className={BTN}>
              Add
            </button>
          </div>
          {view.checkedAt && <div className="mt-1 text-[11px] text-white/35">List read {new Date(view.checkedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.{freeListed(src) ? ' Read again every 6 hours while it is on.' : ' It does not say which of its models are free, so check before you add one.'}</div>}
        </div>
      )}
      {src.custom && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2">
          <label className="flex items-center gap-2 text-[11px] text-white/60" title="Off: only models its list marks free (a free flag, an id ending in :free or -free, or a zero price) can be picked.">
            <input type="checkbox" checked={!!src.open} onChange={(e) => void window.krypt.free.customOpen(src.id, e.target.checked).then(onState)} />
            Let me pick any model here. The service may bill it, and the app will still count it as free.
          </label>
          <ConfirmDelete question="Remove it and its key?" onConfirm={() => void window.krypt.free.removeCustom(src.id).then(onState)} className={BTN_DANGER}>
            Remove gateway
          </ConfirmDelete>
        </div>
      )}
    </Card>
  );
}

/** Add a gateway by hand, or from what the finder saw in a public price list. */
function MoreGateways({ st, onState }: { st: FreeState; onState: (s: FreeState) => void }) {
  const settings = useApp((s) => s.settings);
  const saveSettings = useApp((s) => s.saveSettings);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const found = st.found;
  const add = async (input: { name: string; baseUrl: string; docs?: string }): Promise<void> => {
    const r = await window.krypt.free.addCustom(input);
    onState(r.state);
    setMsg({ ok: r.ok, text: r.message });
    if (r.ok) {
      setName('');
      setUrl('');
    }
  };
  const look = async (): Promise<void> => {
    setBusy(true);
    onState(await window.krypt.free.find());
    setBusy(false);
  };
  // Leads already added by the person drop out of the list.
  const mine = new Set(st.custom.map((c) => c.baseUrl));
  const leads = (found?.items ?? []).filter((f) => !mine.has(f.baseUrl));
  return (
    <Card title="More gateways" sub="Add any service that speaks OpenAI chat completions, or let the app look for new ones. Each one you add is one more allowance in the rotation.">
      <div className="text-xs leading-relaxed text-white/60">
        A gateway you add gets the prompts and code of every thread it answers. The app has not checked it. Only models its own list marks free can be picked, unless you say otherwise on its card. One account and one key per service.
      </div>
      <div className="flex flex-wrap gap-2">
        <input className="input w-40 py-1.5 text-xs" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input min-w-[220px] flex-1 py-1.5 font-mono text-xs" placeholder="https://api.example.com/v1" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && url.trim() && void add({ name, baseUrl: url })} />
        <button disabled={!url.trim()} onClick={() => void add({ name, baseUrl: url })} className={BTN_PRIMARY}>
          <Plus className="mr-1 inline h-3 w-3" /> Add gateway
        </button>
      </div>
      {msg && <div className={`text-[11px] ${msg.ok ? 'text-emerald-300' : 'text-amber-200'}`}>{msg.text}</div>}
      {st.proposed.length > 0 && (
        <div className="border-t border-white/5 pt-2">
          <div className="text-xs font-semibold text-white/80">Proposed by Kip</div>
          <div className="mt-1 text-[11px] leading-relaxed text-white/45">Kip found these and wrote the notes. Nothing has been sent to them. Check the service's own pages before you add one.</div>
          <div className="mt-1 divide-y divide-white/5">
            {st.proposed.map((f) => (
              <div key={f.id} className="flex items-start gap-2 py-1.5 text-xs">
                <div className="min-w-0 flex-1">
                  <div className="truncate">
                    <span className="text-white/85">{f.name}</span>
                    <span className="font-mono text-[11px] text-white/40"> · {f.baseUrl}</span>
                  </div>
                  <div className="text-[11px] leading-relaxed text-white/55">{f.why}</div>
                </div>
                {f.docs && (
                  <button onClick={() => void window.krypt.openExternal(f.docs!)} className="flex flex-none items-center gap-1 pt-1 text-[11px] text-krypt-purple hover:underline">
                    Its pages <ExternalLink className="h-3 w-3" />
                  </button>
                )}
                <button onClick={() => void add({ name: f.name, baseUrl: f.baseUrl, docs: f.docs })} className={`${BTN} flex-none`}>
                  Add
                </button>
                <button title="Dismiss" onClick={() => void window.krypt.free.dismissProposal(f.id).then(onState)} className="flex-none rounded p-1.5 text-white/40 hover:bg-white/10 hover:text-white">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="border-t border-white/5 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold text-white/80">Found in a public price list</div>
          <div className="flex items-center gap-3">
            <label className="flex items-center gap-1.5 text-[11px] text-white/55" title="Reads models.dev once a week while free models are in use. Nothing of yours is sent.">
              <input type="checkbox" checked={settings.freeFinder} onChange={(e) => void saveSettings({ freeFinder: e.target.checked })} />
              Look every week
            </label>
            <button disabled={busy} onClick={() => void look()} className={BTN}>
              <Search className={`mr-1 inline h-3 w-3 ${busy ? 'animate-pulse' : ''}`} /> {busy ? 'Looking' : 'Look now'}
            </button>
          </div>
        </div>
        <div className="mt-1 text-[11px] leading-relaxed text-white/45">
          Services that models.dev shows with a tool-calling model priced at zero, and that are not in the list above. A zero in a price list is a lead, not a promise: read the service's own terms first.
          {found && ` Last looked ${new Date(found.at).toLocaleDateString([], { month: 'short', day: 'numeric' })}.`}
        </div>
        {found?.error && <div className="mt-1 text-[11px] text-amber-200">Could not read the list: {found.error}</div>}
        {found && !found.error && leads.length === 0 && <div className="mt-1 text-[11px] text-white/45">Nothing new.</div>}
        <div className="mt-1 divide-y divide-white/5">
          {leads.map((f) => (
            <div key={f.id} className="flex items-center gap-2 py-1.5 text-xs">
              <div className="min-w-0 flex-1">
                <div className="truncate">
                  <span className="text-white/85">{f.name}</span>
                  <span className="text-white/40"> · {f.count} model{f.count === 1 ? '' : 's'} at zero</span>
                </div>
                <div className="truncate font-mono text-[11px] text-white/40" title={f.models.join(', ')}>{f.models.join(', ')}</div>
              </div>
              {f.docs && (
                <button onClick={() => void window.krypt.openExternal(f.docs!)} className="flex flex-none items-center gap-1 text-[11px] text-krypt-purple hover:underline">
                  Its pages <ExternalLink className="h-3 w-3" />
                </button>
              )}
              <button onClick={() => void add({ name: f.name, baseUrl: f.baseUrl, docs: f.docs })} className={`${BTN} flex-none`}>
                Add
              </button>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

/** What a thread on free models moves through when one runs out (electron/freerotate.ts), and a press for each part that is off. */
function LineUp({ st, onState }: { st: FreeState; onState: (s: FreeState) => void }) {
  const providers = useApp((s) => s.providers);
  const setProviders = useApp((s) => s.setProviders);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [keysOpen, setKeysOpen] = useState(false);
  const run = (id: string, fn: () => Promise<void>) => (): void => {
    setBusy(id);
    setMsg(null);
    void fn()
      .catch((e) => setMsg((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')))
      .finally(() => setBusy(null));
  };
  const kilo = !!st.sources.find((v) => v.id === 'kilo')?.enabled;
  // Kilo's agent draws on Kilo Gateway's allowance: it adds nothing here.
  const others = providers.filter((q) => q.kind === 'acp' && q.enabled && q.id !== 'opencode' && q.id !== 'kilo' && q.agentModels?.some((m) => m.free));
  const oc = !!providers.find((q) => q.id === 'opencode')?.enabled;
  const here = providers.filter((q) => q.kind === 'endpoint' && q.local && q.enabled && q.models?.length);
  const keyed = FREE_SOURCES.filter((s) => !s.noKey).length;
  const keys = st.sources.filter((v) => v.enabled && v.hasKey).length;
  const rows: Array<{ id: string; on: boolean; name: string; note: string; act?: { label: string; go: () => void }; more?: boolean }> = [
    {
      id: 'kilo',
      on: kilo,
      name: 'Kilo Gateway',
      note: 'No key, no account. 200 requests an hour.',
      act: {
        label: 'Turn on',
        go: run('kilo', async () => {
          const r = await window.krypt.free.check('kilo');
          if (!r.ok) throw new Error(r.message);
          onState(await window.krypt.free.state());
          setProviders((await window.krypt.boot()).providers);
        }),
      },
    },
    {
      id: 'opencode',
      on: oc,
      name: "OpenCode's free models",
      note: 'No key, no account, and an allowance of their own. Runs OpenCode, about 130 MB.',
      act: { label: 'Get and turn on', go: run('opencode', async () => setProviders(await window.krypt.aiAdd(['opencode']))) },
    },
    ...others.map((a) => ({ id: a.id, on: true, name: `${a.name}'s free models`, note: 'Whichever it marks free.' })),
    { id: 'keys', on: keys > 0, name: `Free keys: ${keys} of ${keyed}`, note: 'One account and one key per service. Each adds its own allowance.', act: { label: 'Add keys, one at a time', go: () => setKeysOpen(true) }, more: keys < keyed },
    {
      id: 'local',
      on: here.length > 0,
      name: here.length ? `On this computer: ${here.map((h) => h.name).join(', ')}` : 'A model on this computer',
      note: here.length ? 'No limit at all: the last stop when everything above is resting.' : 'No limit at all: the last stop when everything above is resting. Set up Ollama or LM Studio further down this page.',
    },
  ];
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold text-white/80">What keeps you going for free</div>
      <div className="divide-y divide-white/5">
        {rows.map((r) => (
          <div key={r.id} className="flex items-center gap-2 py-1.5 text-xs">
            <span className={`h-2 w-2 flex-none rounded-full ${r.on ? 'bg-emerald-400' : 'bg-white/20'}`} />
            <div className="min-w-0 flex-1">
              <div className="text-white/85">{r.name}</div>
              <div className="text-[11px] text-white/45">{r.note}</div>
            </div>
            {r.on && !(r.more && !keysOpen) ? (
              <span className="flex-none text-[11px] text-white/50">On</span>
            ) : r.act && !(r.id === 'keys' && keysOpen) ? (
              <button disabled={!!busy} onClick={r.act.go} className={BTN}>
                {busy === r.id ? 'Working…' : r.act.label}
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {keysOpen && <FreeKeys st={st} onState={onState} onDone={() => setKeysOpen(false)} />}
      <div className="text-[11px] leading-relaxed text-white/45">
        When one runs out, the thread moves down this list by itself, never to a paid model unless you listed one as a backup. With everything resting it waits, then carries on by itself.
      </div>
      {msg && <div className="text-[11px] text-amber-200/90">{msg}</div>}
    </div>
  );
}

export function FreeModels({ p }: { p: ProviderView }) {
  const [st, setSt] = useAsked('free');
  const [checking, setChecking] = useState(false);
  const openSettings = useApp((s) => s.openSettings);
  const activeThreadId = useApp((s) => s.activeThreadId);
  useEffect(() => window.krypt.free.onChange(setSt), [setSt]);
  if (!st) return null;
  // The order the router tries them in.
  const all = [...FREE_SOURCES, ...st.custom];
  const sorted = st.sources.map((v) => all.find((s) => s.id === v.id)).filter((s): s is FreeSource => !!s);
  // One switched on without its key answers nothing.
  const inUse = st.sources.filter((v) => v.enabled && (v.hasKey || all.find((s) => s.id === v.id)?.noKey)).length;
  const move = (id: string, dir: -1 | 1): void => {
    const ids = sorted.map((s) => s.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    void window.krypt.free.order(ids).then(setSt);
  };
  const ready = st.routes.filter((r) => r.state === 'ready').length;
  const name = (id: string): string => all.find((s) => s.id === id)?.name ?? id;
  const runFreebuff = (): void => {
    const s = useApp.getState();
    s.setTermCommand('npx -y freebuff');
    s.setShowSettings(false);
    s.setShowTerminal(true);
  };
  return (
    <div className="space-y-2">
      <Card
        title={
          <span className="flex items-center gap-2">
            Free models {st.routes.length ? <Pill tone={ready ? 'ok' : 'warn'}>{ready} of {st.routes.length} ready</Pill> : <Pill tone="off">Not set up</Pill>}
          </span>
        }
        sub={`Pick "Free models" in a thread's model menu. "${FREE_AUTO}" answers with whichever free model is up, and moves to the next when one runs out.`}
        right={<EnabledToggle p={p} />}
        defaultOpen
      >
        <div className="text-xs leading-relaxed text-white/60">
          Every model gets the same tools and approvals as any other here. The app rotates between services and models on your one key for each (or none, where a service asks for none); it never juggles accounts. Free models are smaller than the big paid ones: fine for everyday changes, weaker on long jobs. A model you pick in the menu is tried first, then the rest.
        </div>
        <LineUp st={st} onState={setSt} />
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/50">
          <span>
            {inUse} of {sorted.length} services in use. Where a service says which models are free, the app reads its list again every 6 hours and drops any that stopped being free.
          </span>
          <button disabled={checking || !inUse} onClick={() => { setChecking(true); void window.krypt.free.refresh().then(setSt).finally(() => setChecking(false)); }} className={BTN}>
            <RefreshCw className={`mr-1 inline h-3 w-3 ${checking ? 'animate-spin' : ''}`} /> Check all now
          </button>
        </div>
        {st.sources.map((v) =>
          v.dropped?.length ? (
            <div key={v.id} className="flex items-start gap-2 rounded-lg border border-amber-300/20 bg-amber-300/5 px-2.5 py-1.5 text-[11px] text-amber-100/80">
              <span className="min-w-0 flex-1 break-words">
                {droppedLine(name(v.id), v.dropped)}
                {!v.models.length && ` ${name(v.id)} has no models picked now: pick others on its card below.`}
              </span>
              <button title="Dismiss" onClick={() => void window.krypt.free.save(v.id, { enabled: v.enabled, models: v.models }).then(setSt)} className="flex-none rounded p-0.5 text-white/40 hover:bg-white/10 hover:text-white">
                <X className="h-3 w-3" />
              </button>
            </div>
          ) : null,
        )}
        {st.routes.length > 0 && (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="text-xs font-semibold text-white/80">Rotation</span>
              {st.routes.some((r) => r.state !== 'ready') && (
                <button onClick={() => void window.krypt.free.retry().then(setSt)} className="flex items-center gap-1 text-[11px] text-white/50 hover:text-white">
                  <RotateCcw className="h-3 w-3" /> Try all again now
                </button>
              )}
            </div>
            <div className="divide-y divide-white/5">
              {st.routes.map((r) => (
                <RouteRow key={r.id} r={r} last={st.last === r.id} name={name(r.source)} />
              ))}
            </div>
          </div>
        )}
      </Card>
      {sorted.map((src, i) => {
        const view = st.sources.find((s) => s.id === src.id)!;
        return <SourceCard key={src.id} src={src} view={view} first={i === 0} lastOne={i === sorted.length - 1} onState={setSt} onMove={(d) => move(src.id, d)} />;
      })}
      <MoreGateways st={st} onState={setSt} />
      <Card title="Agents with a free tier" sub="Whole agents, not models: each runs its own way and keeps its own history.">
        <div className="space-y-1.5 text-xs leading-relaxed text-white/65">
          <div>
            <b className="text-white/85">Antigravity</b>: Google's agent, free with a Google account, on a weekly allowance Google does not publish.
          </div>
          <div>
            <b className="text-white/85">OpenCode</b>: its own free models, whichever are free this month. They are free only inside OpenCode: turn it on in Settings, Agent programs and they show in the model menu, marked Free.
          </div>
          <div>
            <b className="text-white/85">Codex</b>: sign in with a free ChatGPT account. OpenAI sets how much Codex a free account gets.
          </div>
          <div>
            <b className="text-white/85">Kilo</b>: the agent behind Kilo Gateway, with the same free models and the same hourly limit. Turn it on for the agent itself, not for more free use.
          </div>
        </div>
        <button onClick={() => openSettings('agents')} className={BTN}>
          Turn them on in Agent programs
        </button>
      </Card>
      <Card title="Freebuff" sub="A free coding agent paid for by text ads. It runs only in a terminal you type into.">
        <div className="text-xs leading-relaxed text-white/60">
          Freebuff has no way for another app to drive it, so it can't be a thread here. It runs in the thread's terminal instead, on Freebuff's servers, with its own sign-in and its ads. First start downloads it with npx.
        </div>
        <button disabled={!activeThreadId} onClick={runFreebuff} className={BTN} title={activeThreadId ? '' : 'Open a thread first: it runs in that thread’s folder'}>
          <SquareTerminal className="mr-1 inline h-3 w-3" /> Open Freebuff in the terminal
        </button>
      </Card>
    </div>
  );
}
