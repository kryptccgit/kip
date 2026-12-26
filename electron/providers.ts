import type { ProbeResult, ProviderConfig, ProviderView, RegistryAgent } from '../shared/types';
import { canChat } from '../shared/agentTiers';
import { readModels, saysNoKey } from '../shared/modellist';
import { nearby, withScheme } from '../shared/serveraddr';
import * as accounts from './accounts';
import * as agentmodels from './agentmodels';
import * as store from './store';
import * as secrets from './secrets';
import * as free from './free';
import * as envvars from './envvars';

export const keyOf = (pid: string): string | undefined => secrets.get(`key:${pid}`);

export function views(): ProviderView[] {
  const listed = store.settings().agentModels ?? {};
  return store.providers().map((p) => ({ ...p, hasKey: secrets.has(`key:${p.id}`), ...(p.kind === 'claude' && store.settings().claudeOut ? { signedOut: true } : {}), ...(p.kind === 'acp' && listed[p.id]?.models.length ? { agentModels: agentmodels.known(p.id) } : {}) }));
}

/** A server's address, ready to use. One saved before the settings added http:// gets it here. */
const rootOf = (p: ProviderConfig): string => withScheme(p.baseUrl).replace(/\/+$/, '');
/** Its host and port, for a sentence about it. */
export const hostOf = (p: ProviderConfig): string => rootOf(p).replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/\/.*$/, '');

function modelsUrl(p: ProviderConfig): string | null {
  if (!p.baseUrl) return null;
  const u = p.modelsUrl ?? (p.api === 'openai' ? '/models' : '/v1/models');
  return /^https?:\/\//.test(u) ? u : `${rootOf(p)}${u}`;
}

const viaProxy = (): boolean => ['https_proxy', 'HTTPS_PROXY', 'http_proxy', 'HTTP_PROXY'].some((k) => !!process.env[k]);

/**
 * True only when nothing listens at a server's address. Any reply, or none in time, is not that: a busy server is slow.
 * Asked before a message only of a server nearby; `anywhere`: of a hosted one too, after a request to it failed. Behind
 * a proxy this look goes another way than Claude Code's requests do, so it says nothing about a hosted one.
 */
export async function refused(p: ProviderConfig, anywhere = false): Promise<boolean> {
  if (p.kind !== 'endpoint' || !p.baseUrl) return false;
  if (!p.local && !nearby(p.baseUrl) && (!anywhere || viaProxy())) return false;
  try {
    const r = await fetch(modelsUrl(p) ?? rootOf(p), { signal: AbortSignal.timeout(1500) });
    void r.body?.cancel().catch(() => undefined);
    return false;
  } catch (e) {
    return (e as { cause?: { code?: string } }).cause?.code === 'ECONNREFUSED';
  }
}

/** List the models an endpoint serves. Local servers answer in well under a second or not at all. */
export async function probe(p: ProviderConfig, timeoutMs = p.local ? 1500 : 8000): Promise<ProbeResult> {
  if (p.kind !== 'endpoint') return { ok: false, models: [], message: 'Not an endpoint.' };
  if (p.id === 'free') return { ok: true, models: p.models ?? [], message: 'Free models are set up per service.' };
  const url = modelsUrl(p);
  if (!url) return { ok: false, models: [], message: 'Type the server address first.' };
  if (!/^https?:\/\//i.test(url) || !URL.canParse(url)) return { ok: false, models: [], message: 'That is not a web address. It starts with http:// or https://.' };
  const key = keyOf(p.id);
  if (p.needsKey && !key && !/openrouter\.ai/.test(url)) return { ok: false, models: [], message: 'Paste a key first.' };
  const headers: Record<string, string> = { accept: 'application/json' };
  if (key) {
    headers.authorization = `Bearer ${key}`;
    headers['x-api-key'] = key;
  }
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) {
      if ((res.status === 401 || res.status === 403) && !key) return { ok: false, models: [], message: 'It wants a key. Paste one first.' };
      // A 403 can be a key that may not list models, or a firewall: only a 401 is a plain no to the key.
      if (res.status === 401) return { ok: false, models: [], message: free.KEY_WRONG, refused: true };
      if (key && saysNoKey(res.status, await res.text().catch(() => ''))) return { ok: false, models: [], message: free.KEY_WRONG, refused: true };
      const hint = res.status === 403 ? 'The key was refused.' : res.status === 404 ? 'This server has no model list. Add model ids by hand.' : '';
      return { ok: false, models: [], message: `HTTP ${res.status}. ${hint}`.trim() };
    }
    const text = await res.text();
    if (key && saysNoKey(res.status, text)) return { ok: false, models: [], message: free.KEY_WRONG, refused: true };
    const body = JSON.parse(text) as { models?: Array<{ name?: string; model?: string }> };
    const names = p.modelsFormat === 'ollama' ? (body.models ?? []).map((m) => m.name || m.model || '').filter(Boolean) : null;
    // An embedding model cannot answer a message, and by name it is often the first in the list, so threads started on it.
    const { listed, models } = names ? { listed: names.length, models: names.filter(canChat).sort((a, b) => a.localeCompare(b)) } : readModels(body, new URL(url).hostname);
    if (listed && !models.length) return { ok: true, models, message: p.local ? 'Running, but it has no chat model. Download one there, then check again.' : 'It lists no chat models.' };
    // OpenRouter lists its models for any key, so ask it about the key itself.
    if (key && /^https:\/\/openrouter\.ai\//.test(url) && (await free.keyRefused(url.replace(/\/models$/, ''), key))) return { ok: false, models: [], message: free.KEY_WRONG, refused: true };
    return { ok: true, models, message: models.length ? `${models.length} model${models.length === 1 ? '' : 's'} found.` : p.local ? 'Running, but no models are installed.' : 'It answered, but listed no models. Add model ids by hand.' };
  } catch (e) {
    const err = e as Error & { cause?: { code?: string } };
    const code = err.cause?.code;
    if (err.name === 'TimeoutError' || code === 'ECONNREFUSED') return { ok: false, models: [], message: p.local ? 'Not running. Start it, then check again.' : `No answer from ${hostOf(p)}. Check the address, and that the server is running.` };
    if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return { ok: false, models: [], message: `${hostOf(p)} was not found. Check the address and your internet connection.` };
    return { ok: false, models: [], message: err.message === 'fetch failed' ? `Could not connect to ${hostOf(p)}${code ? ` (${code})` : ''}. Check the address.` : err.message };
  }
}

/**
 * Apply a fresh model list. A local server's menu is exactly what it has
 * installed. A hosted list can run to hundreds: keep the person's picks, and
 * offer the whole list only when it is short and nothing is picked yet.
 */
export function withProbe(p: ProviderConfig, models: string[]): ProviderConfig {
  if (p.local) return { ...p, available: models, models, keyRefused: undefined };
  const picked = p.models ?? [];
  return { ...p, available: models, models: picked.length ? picked : models.length <= 25 ? models : [], keyRefused: undefined };
}

let looking: Promise<boolean> | null = null;
/**
 * On start, and when a model menu or the Models page opens: fill in local models without the person pressing Check.
 * Quiet when nothing is running. True when a list changed. Two looks at once are one.
 */
export function detectLocal(): Promise<boolean> {
  looking ??= Promise.all(
    store
      .providers()
      .filter((p) => p.kind === 'endpoint' && p.local && p.enabled)
      .map(async (p) => {
        const r = await probe(p);
        // Changed or removed meanwhile: the look goes on what is saved now.
        const now = store.provider(p.id);
        if (!r.ok || !now || now.baseUrl !== p.baseUrl || JSON.stringify(now.models ?? []) === JSON.stringify(r.models)) return false;
        store.saveProvider(withProbe(now, r.models));
        return true;
      }),
  )
    .then((l) => l.some(Boolean))
    .finally(() => (looking = null));
  return looking;
}

/** The window a model on this server runs with: what the person set, or less when the server itself said less. 0: not known. */
export function windowOf(p: ProviderConfig, model: string | undefined): number {
  const seen = (model && p.windows?.[model]) || 0;
  const set = p.contextWindow ?? 0;
  return seen && set ? Math.min(seen, set) : seen || set;
}

/** Every model slot Claude Code reads (main, background, subagents, workflows, auto mode's classifier). */
const MODEL_SLOTS = [
  'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_MODEL',
  'ANTHROPIC_DEFAULT_FABLE_MODEL',
  'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_SMALL_FAST_MODEL',
  'CLAUDE_CODE_SUBAGENT_MODEL',
  'CLAUDE_CODE_WORKFLOW_SUBAGENT_MODEL',
  'CLAUDE_CODE_AUTO_MODE_MODEL',
  'CLAUDE_CODE_BG_CLASSIFIER_MODEL',
];
const CLOUD_SWITCHES = [
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
  'CLAUDE_CODE_USE_ANTHROPIC_AWS',
  'CLAUDE_CODE_USE_ANTHROPIC_GOOGLE_CLOUD',
  'CLAUDE_CODE_USE_MANTLE',
  'CLAUDE_CODE_USE_GATEWAY',
];

/**
 * Environment that points Claude Code at an Anthropic-compatible endpoint.
 * The SDK replaces the child's environment with this, so it starts from ours.
 * Every model slot (main, background, subagents) maps to the chosen model, so
 * nothing quietly calls a Claude model the endpoint doesn't have.
 */
export function claudeEnv(p: ProviderConfig, model: string, from: Record<string, string | undefined> = process.env): Record<string, string | undefined> {
  // `from`: the computer's environment, or that with the person's own variables over it (a thread). What is set
  // below for a server the app picked always wins, so a key saved as a variable never goes to another server.
  const env: Record<string, string | undefined> = { ...from, CLAUDE_AGENT_SDK_CLIENT_APP: 'krypt-agent' };
  if (p.kind !== 'endpoint') {
    // An Anthropic key saved in Settings, General: Claude Code bills it, ahead of a plan sign-in. It goes to
    // Claude Code's own process and nowhere else.
    const own = p.id === 'claude' ? keyOf('claude') : undefined;
    if (own) env.ANTHROPIC_API_KEY = own;
    return env;
  }
  // Free models go through the app's own router, which holds the real keys. So does a server that speaks
  // OpenAI chat completions: the router translates, on that server's own key, with no rotation.
  const viaRouter = p.id === 'free';
  const translated = !viaRouter && p.api === 'openai';
  env.ANTHROPIC_BASE_URL = viaRouter ? free.url() : translated ? free.paidUrl(p.id) : rootOf(p);
  // A model on the person's own computer or network can take many minutes to read a first message on a slow machine.
  // Claude Code gives up after five without a byte, and starts it over. What the person set themselves stands.
  // The free router sends nothing while a model thinks or writes a tool call, so another can still take over; it has its own clock.
  if (viaRouter || p.local || nearby(p.baseUrl)) {
    env.API_TIMEOUT_MS ||= '1800000';
    env.CLAUDE_STREAM_IDLE_TIMEOUT_MS ||= '1800000';
    env.API_FORCE_IDLE_TIMEOUT ||= '0';
  }
  env.ANTHROPIC_AUTH_TOKEN = viaRouter ? free.authToken() : translated ? free.paidToken(p.id) : keyOf(p.id) || p.placeholderToken || 'none';
  // Free models have smaller windows than Claude: compact before the smallest one overflows.
  if (viaRouter) env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = String(free.contextWindow(model));
  else if (windowOf(p, model) >= 8000) env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = String(Math.round(windowOf(p, model)));
  // Empty, not unset: otherwise Claude Code may fall back to an Anthropic key or login.
  env.ANTHROPIC_API_KEY = '';
  // A cloud provider picked in the person's own environment would win over the base URL.
  for (const k of CLOUD_SWITCHES) delete env[k];
  for (const k of MODEL_SLOTS) env[k] = model;
  // Other servers don't know Claude Code's attribution header or its nonessential calls.
  env.CLAUDE_CODE_ATTRIBUTION_HEADER = '0';
  env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = '1';
  return env;
}

/** An agent's own variables, none of them secret: its extras, and an added account's folder. */
export const ownEnv = (p: ProviderConfig): Record<string, string> => accounts.pin(p, { ...(p.env ?? {}) });

/** Environment for an ACP agent: ours, its own extras, and its key if one is saved. */
export function acpEnv(p: ProviderConfig): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  // The person's variables for every project, under the agent's own extras and its saved key.
  envvars.over(env);
  Object.assign(env, p.env ?? {});
  const key = keyOf(p.id);
  if (key && p.keyEnv) env[p.keyEnv] = key;
  return accounts.pin(p, env, !!key);
}

// ── ACP agent registry ────────────────────────────────────────────────────
const REGISTRY_URL = 'https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json';

interface RegistryEntry {
  id: string;
  name: string;
  version?: string;
  description?: string;
  website?: string;
  repository?: string;
  distribution?: {
    npx?: { package: string; args?: string[]; env?: Record<string, string> };
    uvx?: { package: string; args?: string[]; env?: Record<string, string> };
    binary?: Record<string, { cmd?: string }>;
  };
}

export async function registry(): Promise<RegistryAgent[]> {
  const res = await fetch(REGISTRY_URL, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`The ACP registry answered HTTP ${res.status}.`);
  const body = (await res.json()) as { agents?: RegistryEntry[] };
  return (body.agents ?? []).map((a) => {
    const d = a.distribution ?? {};
    const base = { id: a.id, name: a.name, description: a.description ?? '', version: a.version ?? '', website: a.website, repository: a.repository };
    if (d.npx) return { ...base, command: 'npx', args: ['-y', d.npx.package, ...(d.npx.args ?? [])], env: d.npx.env ?? {} };
    if (d.uvx) return { ...base, command: 'uvx', args: [d.uvx.package, ...(d.uvx.args ?? [])], env: d.uvx.env ?? {}, install: 'Needs uv (uvx) installed.' };
    const bin = d.binary ? Object.values(d.binary)[0]?.cmd?.replace(/^\.\//, '').replace(/\.exe$/, '') : undefined;
    return { ...base, command: null, args: [], env: {}, install: bin ? `Install it from its website, then add "${bin}" as a custom agent.` : 'Install it from its website, then add it as a custom agent.' };
  });
}
