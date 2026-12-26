import { useState, useEffect } from 'react';
import { Plus, RefreshCw, X } from 'lucide-react';
import { MODELS, claudeLabel, type ProviderView } from '@shared/types';
import { withScheme } from '@shared/serveraddr';
import { ConfirmDelete } from '../ui';
import { useApp } from '../../state/store';
import { modelGroups } from '../../lib/models';
import { TuneChip, TuneList } from '../TuneSetup';
import { FreeModels } from './FreeModels';
import { GlassSegmented } from '../glass/GlassSegmented';
import { LimitSource } from './LimitSource';
import { BTN, BTN_DANGER, Card, DocsLink, EnabledToggle, Heading, KeyField, Pill, saveProvider } from './parts';

function ModelChips({ p }: { p: ProviderView }) {
  const [draft, setDraft] = useState('');
  const models = p.models ?? [];
  const available = (p.available ?? []).filter((m) => !models.includes(m));
  const add = (m: string): void => {
    const v = m.trim();
    if (!v || models.includes(v)) return;
    void saveProvider(p, { models: [...models, v] });
    setDraft('');
  };
  return (
    <div>
      <div className="mb-1 text-xs font-semibold text-white/80">In the model menu</div>
      <div className="flex flex-wrap gap-1.5">
        {models.length === 0 && <span className="text-xs text-white/35">None yet.</span>}
        {models.map((m) => (
          <span key={m} className="glass-chip flex items-center gap-1 rounded-lg py-0.5 pl-2 pr-1 font-mono text-[11px] text-white/80">
            {m}
            <TuneChip k={`${p.id}::${m}`} name={m} />
            <button title="Remove from the menu" onClick={() => void saveProvider(p, { models: models.filter((x) => x !== m) })} className="rounded p-0.5 text-white/40 hover:bg-white/10 hover:text-white">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <input
          list={`models-${p.id}`}
          className="input flex-1 py-1.5 font-mono text-xs"
          placeholder={available.length ? `Add one of ${available.length} listed models, or type an id` : 'Type a model id'}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add(draft)}
        />
        <datalist id={`models-${p.id}`}>
          {available.slice(0, 2000).map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <button disabled={!draft.trim()} onClick={() => add(draft)} className={BTN}>
          Add
        </button>
      </div>
    </div>
  );
}

/** One model server's settings. `open`: shown unfolded (the first-run guide shows the one the person picked). */
export function EndpointCard({ p, open }: { p: ProviderView; open?: boolean }) {
  const [url, setUrl] = useState(p.baseUrl ?? '');
  // The saved address can change under the field (switching what the server speaks adds or drops /v1).
  useEffect(() => setUrl(p.baseUrl ?? ''), [p.baseUrl]);
  const [name, setName] = useState(p.name);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const setProviders = useApp((s) => s.setProviders);
  const n = p.models?.length ?? 0;
  const status = p.keyRefused && p.hasKey ? <Pill tone="warn">Key refused</Pill> : n ? <Pill tone="ok">{n} model{n === 1 ? '' : 's'}</Pill> : p.needsKey && !p.hasKey ? <Pill tone="warn">Needs a key</Pill> : <Pill tone="off">{p.local ? 'Not found' : 'No models'}</Pill>;
  const check = async (): Promise<void> => {
    setBusy(true);
    const r = await window.krypt.probeProvider(p.id);
    setProviders(r.providers);
    setMsg({ ok: r.result.ok, text: r.result.message });
    setBusy(false);
  };
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          {p.name} {status}
        </span>
      }
      sub={p.blurb ?? p.baseUrl}
      right={<EnabledToggle p={p} />}
      defaultOpen={open}
    >
      {p.setup && (
        <div className="text-xs leading-relaxed text-white/60">
          {p.setup} <DocsLink href={p.docs} />
        </div>
      )}
      {!p.preset && (
        <div>
          <div className="mb-1 text-xs font-semibold text-white/80">Name</div>
          <input className="input py-1.5 text-xs" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== p.name && void saveProvider(p, { name: name.trim() })} />
        </div>
      )}
      <div>
        <div className="mb-1 text-xs font-semibold text-white/80">Server address</div>
        <input
          className="input py-1.5 font-mono text-xs"
          placeholder={p.api === 'openai' ? 'https://…/v1' : 'https://… (without /v1)'}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={() => {
            const v = withScheme(url);
            setUrl(v);
            if (v !== (p.baseUrl ?? '')) void saveProvider(p, { baseUrl: v });
          }}
        />
        <div className="mt-1 text-[11px] text-white/35">
          {p.api === 'openai' ? 'The root that /chat/completions hangs off, usually ending in /v1. Kip translates for it on this computer; your key goes only to this address.' : 'Must speak the Anthropic Messages API. /v1/messages is added for you.'}
        </div>
      </div>
      {!p.preset && (
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="text-xs font-semibold text-white/80">It speaks</div>
            <div className="text-[11px] text-white/35">Most servers that are not Anthropic's speak OpenAI chat completions.</div>
          </div>
          <GlassSegmented<'anthropic' | 'openai'>
            size="xs"
            value={p.api ?? 'anthropic'}
            onChange={(api) =>
              void saveProvider(p, (now) => {
                // The two kinds write the address differently: chat completions hang off …/v1, Claude Code adds /v1 itself.
                const base = (now.baseUrl ?? '').trim().replace(/\/+$/, '');
                const bare = /^https?:\/\/[^/]+$/.test(base);
                const baseUrl = api === 'openai' ? (bare ? `${base}/v1` : base) : base.replace(/\/v1$/, '');
                return { api, baseUrl, modelsUrl: api === 'openai' ? '/models' : '/v1/models' };
              })
            }
            options={[
              { value: 'anthropic', label: 'Anthropic Messages' },
              { value: 'openai', label: 'OpenAI chat' },
            ]}
          />
        </div>
      )}
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-xs font-semibold text-white/80">Context window</div>
          <div className="text-[11px] text-white/35">In thousands of tokens. Empty: the engine's own guess. Set it when the model's window is smaller, so the conversation compacts before it overflows.</div>
        </div>
        <input
          type="number"
          min={8}
          className="input w-[84px] py-1.5 text-xs"
          placeholder="200"
          defaultValue={p.contextWindow ? Math.round(p.contextWindow / 1000) : ''}
          onBlur={(e) => {
            const k = parseInt(e.target.value, 10);
            const next = k >= 8 ? k * 1000 : undefined;
            e.target.value = next ? String(k) : '';
            if (next !== p.contextWindow) void saveProvider(p, { contextWindow: next });
          }}
        />
      </div>
      {(p.needsKey || !p.local) && <KeyField p={p} label={p.needsKey ? 'API key' : 'API key (if the server wants one)'} onSaved={() => void check()} />}
      {p.hasKey && <LimitSource id={p.id} />}
      <div className="flex items-center gap-3">
        <button onClick={() => void check()} disabled={busy} className={BTN}>
          <RefreshCw className={`mr-1 inline h-3 w-3 ${busy ? 'animate-spin' : ''}`} /> Check
        </button>
        {msg && <span className={msg.ok ? 'text-xs text-emerald-300' : 'text-xs text-amber-200'}>{msg.text}</span>}
      </div>
      <ModelChips p={p} />
      {!p.preset && (
        <ConfirmDelete question="Remove it and its key? Its threads need another model then." onConfirm={() => void window.krypt.removeProvider(p.id).then(setProviders)} className={BTN_DANGER}>
          Remove this server
        </ConfirmDelete>
      )}
    </Card>
  );
}

/** New models come into every menu by themselves (electron/newmodels.ts); this reads every list now. */
function NewClaudeModels() {
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState('');
  return (
    <div className="flex items-center gap-2 text-[11px] text-white/45">
      <span className="min-w-0 flex-1">New models on Claude, your agents and your model servers come into the menus by themselves once a day. A Claude model removed here stays out.</span>
      {said && <span className="shrink-0 text-white/60">{said}</span>}
      <button
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setSaid('');
          void window.krypt
            .checkModels()
            .then((s) => setSaid(s.newModels?.length ? `${s.newModels.map((n) => n.label).join(', ')}: Usage, top right, has ${s.newModels.length === 1 ? 'it' : 'them'}.` : 'Nothing new.'))
            .catch(() => setSaid('Could not look just now.'))
            .finally(() => setBusy(false));
        }}
        className="shrink-0 rounded-lg border border-white/10 px-2 py-1 font-semibold text-white/70 hover:bg-white/10 hover:text-white disabled:opacity-50"
      >
        {busy ? 'Looking…' : 'Look now'}
      </button>
    </div>
  );
}

function ClaudeCard({ p }: { p: ProviderView }) {
  const extra = (p.models ?? []).filter((m) => !MODELS.some((x) => x.id === m));
  const [draft, setDraft] = useState('');
  return (
    <Card title="Claude" sub="Anthropic's models, on your Claude login or API key." right={p.signedOut ? <Pill tone="off">Not signed in</Pill> : <Pill tone="ok">Built in</Pill>} defaultOpen={!p.signedOut}>
      <div className="text-xs leading-relaxed text-white/60">{p.setup}</div>
      <NewClaudeModels />
      <div className="flex flex-wrap gap-1.5">
        {MODELS.map((m) => (
          <span key={m.id} title={m.note} className="glass-chip flex items-center gap-1 rounded-lg py-0.5 pl-2 pr-1 text-[11px] text-white/75">
            {m.label}
            <TuneChip k={`claude::${m.id}`} name={m.label} />
          </span>
        ))}
        {extra.map((m) => (
          <span key={m} title={m} className="glass-chip flex items-center gap-1 rounded-lg py-0.5 pl-2 pr-1 text-[11px] text-white/80">
            {claudeLabel(m)}
            <TuneChip k={`claude::${m}`} name={claudeLabel(m)} />
            <button onClick={() => void saveProvider(p, { models: extra.filter((x) => x !== m) })} className="rounded p-0.5 text-white/40 hover:bg-white/10 hover:text-white">
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
      </div>
      <div className="flex gap-2">
        <input className="input flex-1 py-1.5 font-mono text-xs" placeholder="Another Claude model id, e.g. claude-opus-4-7" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button
          disabled={!draft.trim()}
          onClick={() => {
            void saveProvider(p, { models: [...extra, draft.trim()] });
            setDraft('');
          }}
          className={BTN}
        >
          Add
        </button>
      </div>
    </Card>
  );
}

export function ModelsTab() {
  const providers = useApp((s) => s.providers);
  const setProviders = useApp((s) => s.setProviders);
  useEffect(() => void window.krypt.lookLocal().catch(() => undefined), []);
  const claude = providers.find((p) => p.id === 'claude');
  const freeProvider = providers.find((p) => p.id === 'free');
  const endpoints = providers.filter((p) => p.kind === 'endpoint' && p.id !== 'free');
  const local = endpoints.filter((p) => p.local);
  // In order of name: none goes first.
  const hosted = endpoints.filter((p) => !p.local).sort((a, b) => a.name.localeCompare(b.name));
  /** The server just added: its card opens, so its address and what it speaks are seen. */
  const [added, setAdded] = useState('');
  const addCustom = async (localServer: boolean, openai = false): Promise<void> => {
    const id = `ep-${crypto.randomUUID().slice(0, 8)}`;
    // Most local servers speak OpenAI chat. Started on the other one, Check passed and every message failed.
    const chat = localServer || openai;
    setAdded(id);
    setProviders(
      await window.krypt.saveProvider({
        id,
        kind: 'endpoint',
        name: localServer ? 'My local server' : openai ? 'My OpenAI-compatible server' : 'My server',
        enabled: true,
        local: localServer,
        baseUrl: localServer ? 'http://localhost:8000/v1' : '',
        ...(chat ? { api: 'openai' as const } : {}),
        ...(openai ? { needsKey: true } : {}),
        modelsUrl: chat ? '/models' : '/v1/models',
        modelsFormat: 'openai',
        placeholderToken: 'local',
        models: [],
      }),
    );
  };
  const claudePart = claude && (
    <>
      <Heading note="Anthropic's own models. The only ones here that need a Claude plan or an Anthropic key.">Claude</Heading>
      <ClaudeCard p={claude} />
    </>
  );
  return (
    <div>
      <div className="text-xs leading-relaxed text-white/55">
        Use any of these, or several. Every model here runs in the app&apos;s built-in engine, so each gets the same tools, approvals, plan mode and connectors. Codex, Gemini CLI and other agents that bring their own are under{' '}
        <button onClick={() => useApp.getState().openSettings('agents')} className="font-semibold text-white/80 underline decoration-white/25 underline-offset-2 hover:text-white">
          Agent programs
        </button>
        .
      </div>
      <TuneList />
      {!claude?.signedOut && claudePart}

      <Heading note="Free models from services that give them away, on your own free key for each (one needs none). When one runs out, the next one answers.">Free</Heading>
      {freeProvider && <FreeModels p={freeProvider} />}
      <ToolPictures />
      <PictureReader />

      <Heading note="Free and private: the model runs on your own computer. Found automatically when the app is running. Small models can struggle with long agent work; pick one made for coding and tool calls.">On this machine</Heading>
      <div className="space-y-2">
        {local.map((p) => (
          <EndpointCard key={p.id} p={p} open={p.id === added} />
        ))}
        <button onClick={() => void addCustom(true)} className={BTN}>
          <Plus className="mr-1 inline h-3 w-3" /> Another local server
        </button>
      </div>

      <Heading note="Other providers, on your own key. Servers that speak OpenAI chat completions and ones that speak the Anthropic Messages API both work. OpenRouter alone reaches GPT, Gemini, Llama, Qwen, Grok and hundreds more with one key.">Hosted</Heading>
      <div className="space-y-2">
        {hosted.map((p) => (
          <EndpointCard key={p.id} p={p} open={p.id === added} />
        ))}
        <div className="flex flex-wrap gap-2">
          <button onClick={() => void addCustom(false)} className={BTN} title="A server that speaks the Anthropic Messages API">
            <Plus className="mr-1 inline h-3 w-3" /> Another server
          </button>
          <button onClick={() => void addCustom(false, true)} className={BTN} title="A server that speaks OpenAI chat completions: OpenAI-compatible gateways, vLLM, LiteLLM, your company's proxy">
            <Plus className="mr-1 inline h-3 w-3" /> An OpenAI-compatible server
          </button>
        </div>
      </div>
      {claude?.signedOut && claudePart}
    </div>
  );
}

/** The picture reader: a model that describes pictures for free models and OpenAI-style servers that refused them. */
function PictureReader() {
  const pick = useApp((s) => s.settings.visionModel ?? '');
  const providers = useApp((s) => s.providers);
  const save = useApp((s) => s.saveSettings);
  // Claude and Anthropic-style servers only: a model behind the app's router would be asked to read its own pictures.
  const groups = modelGroups(providers)
    .map((g) => ({ ...g, options: g.options.filter((o) => { const p = providers.find((x) => x.id === o.value.split('::')[0]); return !!p && p.id !== 'free' && p.kind !== 'acp' && p.api !== 'openai'; }) }))
    .filter((g) => g.options.length);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-krypt-muted">
      <label htmlFor="picture-reader">Picture reader, for models that can't see</label>
      <select id="picture-reader" className="input w-[220px] py-1 text-xs" value={pick} onChange={(e) => void save({ visionModel: e.target.value })}>
        <option value="" className="bg-krypt-panel">
          Off
        </option>
        {groups.map((g) => (
          <optgroup key={g.label} label={g.label} className="bg-krypt-panel">
            {g.options.map((o) => (
              <option key={o.value} value={o.value} className="bg-krypt-panel">
                {o.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      <span className="basis-full text-[11px] leading-relaxed text-white/40">
        When a free model or an OpenAI-style server refuses a picture (one you attached, or a tool's screenshot), this model describes it in words, and
        the words go in its place: all the text in it, the layout, errors. Each picture is described once and costs a call to this model, on the usage page
        under the thread. Off: such a model gets a note saying a picture was there. Haiku reads pictures well and costs little.
      </span>
    </div>
  );
}

/** Screenshots from tools, for free models and servers that speak OpenAI chat completions. */
function ToolPictures() {
  const n = useApp((s) => s.settings.toolPictures);
  const save = useApp((s) => s.saveSettings);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-krypt-muted">
      <label htmlFor="tool-pictures">Screenshots from tools, for free models and OpenAI-style servers</label>
      <select id="tool-pictures" className="input w-[150px] py-1 text-xs" value={String(typeof n === 'number' ? n : 2)} onChange={(e) => void save({ toolPictures: Number(e.target.value) })}>
        <option value="0">Never send</option>
        <option value="1">The latest one</option>
        <option value="2">The latest 2</option>
        <option value="4">The latest 4</option>
        <option value="50">All of them</option>
      </select>
      <span className="basis-full text-[11px] leading-relaxed text-white/40">
        A screenshot a tool took (Preview, Desktop, iPhone, Chrome) goes to these models as a picture, so they can see what happened. Each one is sent again with every later message, so more costs more. A model that reads no pictures refuses once,
        then gets the word "[image]" until the app restarts. Claude and Anthropic-style servers always get every picture.
      </span>
    </div>
  );
}
