import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { Loader2, Plus } from 'lucide-react';
import { accountLabel, othersOf } from '@shared/accounts';
import type { AgentProgramState, ProviderView, RegistryAgent } from '@shared/types';
import { useApp } from '../../state/store';
import { ConfirmDelete, Toggle } from '../ui';
import { LimitSource } from './LimitSource';
import { BTN, BTN_DANGER, BTN_PRIMARY, Card, DocsLink, EnabledToggle, Heading, KeyField, Pill, joinArgs, saveProvider, splitArgs } from './parts';

const mb = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;

/**
 * An agent whose program the app can fetch and keep itself (OpenCode): nothing to install, nothing on PATH.
 * Two presses on purpose: the first looks and shows the version, the size and where it comes from; the second fetches.
 */
function AgentProgram({ p }: { p: ProviderView }) {
  const [st, setSt] = useState<AgentProgramState | null>(null);
  // An agent started with npx needs Node.js: the same card then fetches that, on a computer that has none.
  const node = p.command === 'npx';
  const id = node ? 'node' : p.id;
  useEffect(() => {
    void window.krypt.agentProgram.state(id).then(setSt);
    return window.krypt.agentProgram.on((pid, s) => pid === id && setSt(s));
  }, [id]);
  if (!st?.offered || (node && !st.missing && !st.installed)) return null;
  const api = window.krypt.agentProgram;
  const busy = st.status === 'checking' || st.status === 'downloading' || st.status === 'unpacking';
  const newer = st.latest && st.latest.version !== st.installed?.version ? st.latest : null;
  return (
    <div data-agent-program={p.id} className="glass-chip space-y-2 rounded-lg px-3 py-2.5 text-xs leading-relaxed text-white/70">
      {st.installed ? (
        <div>
          <b className="text-white/90">
            {st.name} {st.installed.version}
          </b>
          , Kip's own copy. {node ? `${p.name} and other agents that need it run on this one` : `Threads on ${st.name} run this one`}; nothing was installed on the computer or put on PATH.
        </div>
      ) : (
        <div>
          <b className="text-white/90">{node ? `${p.name} needs Node.js, which is not on this computer.` : 'Nothing to install.'}</b> Kip can fetch {st.name} and keep its own copy. Nothing goes on PATH, and a copy you installed yourself is left alone.
        </div>
      )}
      {newer && !busy && (
        <div className="text-white/85">
          {st.name} {newer.version}, {mb(newer.size)}, from {st.source}. It is checked against the SHA-256 the release states before it is kept.
        </div>
      )}
      {st.latest && !newer && !busy && <div className="text-emerald-300">That is the newest release.</div>}
      {st.status === 'downloading' && <div className="text-white/85">Downloading: {st.percent ?? 0}%</div>}
      {st.status === 'unpacking' && <div className="text-white/85">Unpacking…</div>}
      {st.error && <div className="text-amber-200">{st.error}</div>}
      <div className="flex flex-wrap items-center gap-2">
        {newer && !busy ? (
          <button onClick={() => void api.get(id).then(setSt)} className={BTN_PRIMARY}>
            Download
          </button>
        ) : (
          !busy && (
            <button onClick={() => void api.check(id).then(setSt)} className={st.installed ? BTN : BTN_PRIMARY}>
              {st.installed ? 'Look for a newer one' : `Get ${st.name}`}
            </button>
          )
        )}
        {st.status === 'checking' && (
          <span className="text-krypt-muted">
            <Loader2 className="mr-1 inline h-3 w-3 animate-spin" />
            Looking at {st.source}
          </span>
        )}
        {(st.status === 'downloading' || st.status === 'unpacking') && (
          <button disabled={st.status === 'unpacking'} onClick={() => void api.cancel(id)} className={BTN}>
            Cancel
          </button>
        )}
        {st.installed && !busy && (
          <button onClick={() => void api.remove(id).then(setSt)} className={BTN_DANGER}>
            Remove this copy
          </button>
        )}
      </div>
    </div>
  );
}

/** Whether threads move between the accounts by themselves at a limit. On the card of each account, once there are two. */
function AccountSwitch({ p }: { p: ProviderView }) {
  const on = useApp((s) => !!s.settings.accountSwitch);
  const save = useApp((s) => s.saveSettings);
  const service = useApp((s) => s.providers.find((x) => x.id === p.accountOf)?.name ?? p.name);
  return (
    <div data-account-switch className="space-y-1.5">
      <Toggle frost on={on} onChange={(v) => void save({ accountSwitch: v })} label="Switch accounts at a limit" />
      <div className="text-[11px] leading-relaxed text-white/45">
        When one {service} account hits its limit, its threads carry on by themselves on your next one that is not out, before any other backup. The new account gets the conversation so far as a transcript. Off: you pick the account, in the model menu.
      </div>
      <div className="text-[11px] leading-relaxed text-amber-200/80">
        Your risk: OpenAI&apos;s terms forbid getting around rate limits and do not say whether a second paid account counts. It can suspend accounts that break them.
      </div>
    </div>
  );
}

/** Another ChatGPT account for Codex (electron/accounts.ts), on Codex's own card. */
function AddAccount({ p, onAdded }: { p: ProviderView; onAdded?: (id: string) => void }) {
  const setProviders = useApp((s) => s.setProviders);
  const [name, setName] = useState<string | null>(null);
  const [said, setSaid] = useState('');
  const add = async (): Promise<void> => {
    if (!name?.trim()) return;
    const r = await window.krypt.accounts.add(p.id, name);
    if (r.error) return setSaid(r.error);
    // Before the list has it: its card reads `open` once, when it first shows.
    if (r.id) flushSync(() => onAdded?.(r.id!));
    setProviders(r.providers);
    setName(null);
    setSaid('Added. It has a card of its own under this one.');
  };
  return (
    <div data-add-account className="space-y-2">
      {name === null ? (
        <button
          onClick={() => {
            setName('');
            setSaid('');
          }}
          className={BTN}
        >
          <Plus className="mr-1 inline h-3 w-3" /> Add another account
        </button>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <input autoFocus aria-label="Name of the account" className="input w-[200px] py-1.5 text-xs" placeholder="Name, e.g. Work" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void add()} />
            <button disabled={!name.trim()} onClick={() => void add()} className={BTN_PRIMARY}>
              Add
            </button>
            <button onClick={() => setName(null)} className={BTN}>
              Cancel
            </button>
          </div>
          <div className="text-[11px] leading-relaxed text-white/45">
            It gets its own sign-in, limits and conversations. It starts without the settings, skills and instructions in ~/.codex. You switch between accounts in the model menu, or let threads switch at a limit once it is added.
          </div>
        </>
      )}
      {said && (
        <div role="status" className="text-xs text-krypt-muted">
          {said}
        </div>
      )}
    </div>
  );
}

/** On an added account's card: what it is, its name, and removing it with its folder. */
function AccountRows({ p }: { p: ProviderView }) {
  const setProviders = useApp((s) => s.setProviders);
  const toast = useApp((s) => s.toast);
  const service = useApp((s) => s.providers.find((x) => x.id === p.accountOf)?.name ?? 'this service');
  const now = accountLabel(p.name);
  const [name, setName] = useState(now);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const rename = async (): Promise<void> => {
    if (!name.trim() || name.trim() === now) return setName(now);
    const r = await window.krypt.accounts.rename(p.id, name);
    setProviders(r.providers);
    if (r.error) {
      toast('warn', r.error);
      setName(now);
    }
  };
  const remove = async (): Promise<void> => {
    setBusy(true);
    const r = await window.krypt.accounts.remove(p.id);
    setProviders(r.providers);
    toast(r.error ? 'warn' : 'ok', r.error ?? `${p.name} is removed.`);
  };
  return (
    <>
      <div>
        <div className="mb-1 text-xs font-semibold text-white/80">Name</div>
        <input aria-label="Account name" className="input w-[200px] py-1.5 text-xs" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void rename()} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
      </div>
      {asking ? (
        <div role="alertdialog" aria-label={`Remove ${p.name}`} className="glass-chip space-y-2 rounded-lg px-3 py-2.5 text-xs leading-relaxed text-white/75">
          <div>
            Remove {p.name}? This deletes its folder: its sign-in and its {service} conversations. Threads stay here, but need another agent. Your other accounts are not touched.
          </div>
          <div className="flex gap-2">
            <button disabled={busy} onClick={() => void remove()} className={BTN_DANGER}>
              {busy && <Loader2 className="mr-1 inline h-3 w-3 animate-spin" />}Remove and delete
            </button>
            <button disabled={busy} onClick={() => setAsking(false)} className={BTN}>
              Keep it
            </button>
          </div>
        </div>
      ) : (
        <button onClick={() => setAsking(true)} className={BTN_DANGER}>
          Remove this account
        </button>
      )}
    </>
  );
}

/** One agent's settings. `open`: shown unfolded (the first-run guide shows the one the person picked). */
export function AgentCard({ p, open, onAdded }: { p: ProviderView; open?: boolean; onAdded?: (id: string) => void }) {
  const [line, setLine] = useState(joinArgs([p.command ?? '', ...(p.args ?? [])]));
  const [test, setTest] = useState<{ ok: boolean; message: string } | 'busy' | null>(null);
  const [login, setLogin] = useState('');
  const setProviders = useApp((s) => s.setProviders);
  const isDefault = useApp((s) => s.settings.defaultProvider === p.id);
  const twins = useApp((s) => othersOf(s.providers, p.id).length > 0);
  const save = useApp((s) => s.saveSettings);
  return (
    <Card title={p.name} sub={p.blurb} right={<EnabledToggle p={p} />} defaultOpen={open}>
      {p.enabled && (
        <div className="flex items-center gap-3 text-xs">
          {isDefault ? (
            <span className="text-emerald-300">New threads start on {p.name}.</span>
          ) : (
            <button onClick={() => void save({ defaultProvider: p.id, defaultModel: '' })} className={BTN_PRIMARY}>
              Use {p.name} for new threads
            </button>
          )}
          <span className="text-white/40">Any thread can still switch in its model menu.</span>
        </div>
      )}
      {p.setup && (
        <div className="text-xs leading-relaxed text-white/60">
          {p.setup} <DocsLink href={p.docs} />
        </div>
      )}
      {p.accountOf && (
        <div className="text-xs leading-relaxed text-white/60">
          Start a thread on it and sign in when it asks. The page opens in your browser, on whichever ChatGPT account is signed in there: switch that first. This account starts without the settings, skills and instructions in ~/.codex.
        </div>
      )}
      {(p.preset || p.accountOf) && <AgentProgram p={p} />}
      <LimitSource id={p.id} />
      <div>
        <div className="mb-1 text-xs font-semibold text-white/80">Command</div>
        {p.preset || p.accountOf ? (
          <div className="glass-chip rounded-lg px-2.5 py-1.5 font-mono text-[11px] text-white/70">{line}</div>
        ) : (
          <input
            className="input py-1.5 font-mono text-xs"
            value={line}
            onChange={(e) => setLine(e.target.value)}
            onBlur={() => {
              const [command, ...args] = splitArgs(line);
              if (command) void saveProvider(p, { command, args });
            }}
          />
        )}
        <div className="mt-1 text-[11px] text-white/35">Runs in the project folder and talks ACP over stdin and stdout.</div>
      </div>
      {p.id === 'copilot' && p.preset && (
        <div className="flex items-center gap-3">
          <button onClick={() => void window.krypt.agentLogin(p.id).then((err) => setLogin(err ?? 'Finish signing in in the terminal window.'))} className={BTN}>
            Sign in in a terminal
          </button>
          {login && <span role="status" className="text-xs text-krypt-muted">{login}</span>}
        </div>
      )}
      {p.keyEnv && <KeyField p={p} label={`API key (${p.keyEnv}), optional`} />}
      <div className="flex items-center gap-3">
        <button
          disabled={test === 'busy'}
          onClick={async () => {
            setTest('busy');
            setTest(await window.krypt.testAgent(p.id));
          }}
          className={BTN}
        >
          {test === 'busy' ? <Loader2 className="mr-1 inline h-3 w-3 animate-spin" /> : null}Test
        </button>
        {test === 'busy' && <span className="text-xs text-krypt-muted">{/^(npx|uvx)$/.test(p.command ?? '') ? 'Starting it. The first start downloads it. Some agents are about 170 MB, which can take several minutes on slow internet.' : 'Starting it.'}</span>}
        {test && test !== 'busy' && <span className={test.ok ? 'text-xs text-emerald-300' : 'text-xs text-amber-200'}>{test.message}</span>}
      </div>
      {p.id === 'codex' && p.preset && <AddAccount p={p} onAdded={onAdded} />}
      {p.accountOf && <AccountRows p={p} />}
      {twins && <AccountSwitch p={p} />}
      {!p.preset && !p.accountOf && (
        <ConfirmDelete question="Remove it? Its threads need another agent then." onConfirm={() => void window.krypt.removeProvider(p.id).then(setProviders)} className={BTN_DANGER}>
          Remove this agent
        </ConfirmDelete>
      )}
    </Card>
  );
}

/** Add an agent from the public list as one of the person's own. */
export const registryProvider = (a: RegistryAgent): Parameters<typeof window.krypt.saveProvider>[0] => ({
  id: `acp-${a.id}`,
  kind: 'acp',
  name: a.name,
  enabled: true,
  blurb: a.description,
  docs: a.website || a.repository,
  setup: a.install ?? 'Sign in when it asks.',
  command: a.command ?? '',
  args: a.args,
  env: a.env,
});

/** The package an npx/uvx line runs, without its version: "@google/gemini-cli@0.73.0" -> "@google/gemini-cli". */
export const pkg = (args: string[]): string | undefined => args.find((x) => !x.startsWith('-'))?.replace(/(.)@[^/]*$/, '$1');

function Registry() {
  const providers = useApp((s) => s.providers);
  const setProviders = useApp((s) => s.setProviders);
  const [list, setList] = useState<RegistryAgent[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const load = async (): Promise<void> => {
    setBusy(true);
    setErr('');
    try {
      setList(await window.krypt.agentRegistry());
    } catch (e) {
      setErr((e as Error).message);
    }
    setBusy(false);
  };
  const add = async (a: RegistryAgent): Promise<void> => {
    if (!a.command) return;
    setProviders(await window.krypt.saveProvider(registryProvider(a)));
  };
  if (!list) {
    return (
      <div className="flex items-center gap-3">
        <button onClick={() => void load()} disabled={busy} className={BTN}>
          {busy && <Loader2 className="mr-1 inline h-3 w-3 animate-spin" />}Browse the ACP registry
        </button>
        {err && <span className="text-xs text-amber-200">{err}</span>}
      </div>
    );
  }
  const shown = list.filter((a) => !q || `${a.name} ${a.description}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-2">
      <input className="input py-1.5 text-xs" placeholder={`Search ${list.length} agents`} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="max-h-[320px] space-y-1.5 overflow-y-auto pr-1">
        {shown.map((a) => {
          const added = providers.some((p) => p.id === `acp-${a.id}` || (!!a.command && p.command === a.command && pkg(p.args ?? []) === pkg(a.args)));
          return (
            <div key={a.id} className="flex items-start gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-white">
                  {a.name} <span className="font-mono text-[10px] text-white/35">{a.version}</span>
                </div>
                <div className="line-clamp-2 text-xs text-krypt-muted">{a.description}</div>
                {!a.command && <div className="mt-0.5 text-[11px] text-white/40">{a.install}</div>}
              </div>
              {a.command ? (
                added ? (
                  <span className="text-[11px] text-emerald-300">Added</span>
                ) : (
                  <button onClick={() => void add(a)} className={BTN_PRIMARY}>
                    Add
                  </button>
                )
              ) : (
                <DocsLink href={a.website || a.repository} />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function CustomAgent() {
  const setProviders = useApp((s) => s.setProviders);
  const [name, setName] = useState('');
  const [line, setLine] = useState('');
  const [command, ...args] = splitArgs(line);
  return (
    <div className="glass-card space-y-2 rounded-xl p-3.5">
      <div className="text-sm font-semibold text-white">Any other ACP agent</div>
      <div className="flex gap-2">
        <input className="input w-[180px] py-1.5 text-xs" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input flex-1 py-1.5 font-mono text-xs" placeholder="Command, e.g. my-agent --acp" value={line} onChange={(e) => setLine(e.target.value)} />
        <button
          disabled={!name.trim() || !command}
          onClick={async () => {
            setProviders(await window.krypt.saveProvider({ id: `acp-${crypto.randomUUID().slice(0, 8)}`, kind: 'acp', name: name.trim(), enabled: true, command, args }));
            setName('');
            setLine('');
          }}
          className={BTN}
        >
          <Plus className="mr-1 inline h-3 w-3" /> Add
        </button>
      </div>
    </div>
  );
}

/** The built-in engine (Claude Code), always there: every model that is not an agent of its own runs in it. The models live in the Models tab. */
function ClaudeAgentCard() {
  const setTab = useApp((s) => s.setSettingsTab);
  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          Built-in engine <Pill tone="ok">Ships with the app</Pill>
        </span>
      }
      sub="Runs free, local and hosted models, and Claude. No install and no account of its own."
      defaultOpen
    >
      <div className="text-xs leading-relaxed text-white/60">
        A model on its own can only talk. The engine gives it files, commands, approvals and plan mode, so Ollama, LM Studio, OpenRouter and free models all work as coding agents. It is a copy of Claude Code, run through the Claude Agent SDK. You need a Claude plan or key only for Claude&apos;s own models.
      </div>
      <button onClick={() => setTab('models')} className={BTN}>
        Models
      </button>
    </Card>
  );
}

export function AgentsTab() {
  const providers = useApp((s) => s.providers);
  const [added, setAdded] = useState('');
  const acp = providers.filter((p) => p.kind === 'acp');
  // An added account sits under the agent it is an account of.
  const agents = acp.filter((p) => !p.accountOf).flatMap((p) => [p, ...acp.filter((x) => x.accountOf === p.id)]);
  return (
    <div>
      <Heading
        note={
          <>
            Every coding agent keeps its own models, tools and sign-in. Kip shows its work, answers its permission questions and trims what it sends. They run over the Agent Client
            Protocol. Turn one on and it appears in the model menu under its own name. Your own agents, the ones you start a thread as, are on the Agents page.
          </>
        }
      >
        Agent programs
      </Heading>
      <div className="space-y-2">
        <ClaudeAgentCard />
        {agents.map((p) => (
          <AgentCard key={p.id} p={p} open={p.id === added} onAdded={setAdded} />
        ))}
      </div>
      <Heading note="The public list of ACP agents. Agents published on npm add in one click.">More agents</Heading>
      <Registry />
      <div className="mt-3">
        <CustomAgent />
      </div>
    </div>
  );
}
