// The context window a model on this computer really runs with. A model server picks it, not the model's page: Ollama
// gives 4k tokens on a graphics card under 24 GB, 32k up to 48 GB (docs.ollama.com/context-length, read 2026-12-21),
// and asks for at least 64k for coding tools. The agent's own instructions and tools are longer than 4k, so somebody
// who only has Ollama got answers from a model that had lost its instructions, and nothing said why.
//
// This asks the server what it gives, keeps it on the provider (`windows`, `noTools`), and the conversation then
// compacts before that size (providers.windowOf). For Ollama it can also make a copy of a model with a bigger window:
// only from the button in a thread (SmallWindow.tsx), never by itself. A copy shares the model's own files on disk.
//
// Read from each server: Ollama `/api/show` (`parameters`, `capabilities`) and `/api/ps` (`context_length` of a loaded
// model); LM Studio `/api/v0/models` (`loaded_context_length`); llama.cpp `/props` (`n_ctx`). Anything else, or an
// answer that does not say, leaves things as they were: not known is not small.
import type { ProviderConfig } from '../shared/types';
import * as store from './store';
import * as providers from './providers';

type Json = Record<string, unknown>;
const root = (p: ProviderConfig): string => (p.baseUrl ?? '').replace(/\/+$/, '').replace(/\/v1$/, '');
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 256 ? Math.round(v) : undefined);

async function ask(url: string, body?: Json, ms = 4000): Promise<Json | null> {
  try {
    const r = await fetch(url, { method: body ? 'POST' : 'GET', ...(body ? { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(ms) });
    return r.ok ? ((await r.json()) as Json) : null;
  } catch {
    return null;
  }
}

const isOllama = (p: ProviderConfig): boolean => p.modelsFormat === 'ollama';
/** Ollama lists `qwen3` as `qwen3:latest`. */
const same = (a: unknown, b: string): boolean => typeof a === 'string' && a.replace(/:latest$/, '') === b.replace(/:latest$/, '');

interface Seen {
  window?: number;
  tools?: boolean;
}

async function ollama(at: string, model: string, load: boolean): Promise<Seen> {
  const show = await ask(`${at}/api/show`, { model });
  const caps = Array.isArray(show?.capabilities) ? (show.capabilities as unknown[]) : null;
  const tools = caps ? caps.includes('tools') : undefined;
  const loaded = async (): Promise<number | undefined> => {
    const ps = await ask(`${at}/api/ps`);
    const m = (Array.isArray(ps?.models) ? (ps.models as Json[]) : []).find((x) => same(x.model, model) || same(x.name, model));
    return num(m?.context_length);
  };
  // What it runs with now is the truth; a window written into the model comes next; else only starting it tells.
  const now = await loaded();
  if (now) return { window: now, tools };
  const set = /^\s*num_ctx\s+(\d+)/m.exec(typeof show?.parameters === 'string' ? show.parameters : '')?.[1];
  if (set) return { window: num(Number(set)), tools };
  if (!load || !show) return { tools };
  // No prompt: Ollama only loads the model, which the first message would do anyway.
  await ask(`${at}/api/generate`, { model, stream: false }, 120_000);
  return { window: await loaded(), tools };
}

async function read(p: ProviderConfig, model: string, load: boolean): Promise<Seen> {
  const at = root(p);
  if (isOllama(p)) return ollama(at, model, load);
  if (p.id === 'lmstudio') {
    const l = await ask(`${at}/api/v0/models`);
    const m = (Array.isArray(l?.data) ? (l.data as Json[]) : []).find((x) => x.id === model);
    return { window: num(m?.loaded_context_length) };
  }
  if (p.id === 'llamacpp') {
    const j = await ask(`${at}/props`);
    return { window: num((j?.default_generation_settings as Json | undefined)?.n_ctx) ?? num(j?.n_ctx) };
  }
  return {};
}

/** Two looks at one model at once are one look. */
const busy = new Map<string, Promise<boolean>>();

/** Ask the server and keep the answer. True when something changed. */
export function look(pid: string, model: string, load = false): Promise<boolean> {
  const p = store.provider(pid);
  if (!p || p.kind !== 'endpoint' || !p.local || !p.enabled || !model || !p.baseUrl) return Promise.resolve(false);
  const key = `${pid}::${model}`;
  const had = busy.get(key);
  if (had) return had;
  const run = read(p, model, load)
    .then((r) => {
      const now = store.provider(pid);
      if (!now) return false;
      const windows = { ...now.windows };
      const no = new Set(now.noTools ?? []);
      if (r.window) windows[model] = r.window;
      if (r.tools === false) no.add(model);
      else if (r.tools) no.delete(model);
      if (now.windows?.[model] === windows[model] && no.size === (now.noTools?.length ?? 0)) return false;
      store.saveProvider({ ...now, windows, noTools: [...no] });
      return true;
    })
    .finally(() => busy.delete(key));
  busy.set(key, run);
  return run;
}

/**
 * What Ollama says about every model it lists (which can call tools, which have a window written in), starting none:
 * so the model new threads start on is one that can do the work. True when something changed.
 */
export async function learn(): Promise<boolean> {
  let changed = false;
  for (const p of store.providers()) {
    if (p.kind !== 'endpoint' || !p.local || !p.enabled || !isOllama(p)) continue;
    const list = (p.models ?? []).slice(0, 40);
    for (let i = 0; i < list.length; i += 5) if ((await Promise.all(list.slice(i, i + 5).map((m) => look(p.id, m)))).some(Boolean)) changed = true;
  }
  return changed;
}

/** `qwen3:4b` → `qwen3:4b-64k`, `qwen3` → `qwen3:64k`. */
export function copyName(model: string, tokens: number): string {
  const k = `${Math.round(tokens / 1024)}k`;
  const m = model.replace(/:latest$/, '');
  const tagged = m.lastIndexOf(':') > m.lastIndexOf('/');
  return tagged ? `${m.replace(/-\d+k$/, '')}-${k}` : `${m}:${k}`;
}

/** A copy of an Ollama model with a bigger window (`/api/create`), in the model menu. Answers with its name. */
export async function roomier(pid: string, model: string, tokens: number): Promise<string> {
  const p = store.provider(pid);
  if (!p || !isOllama(p) || !p.local) throw new Error('Only Ollama can do this from here.');
  if (![32_768, 65_536, 131_072].includes(tokens)) throw new Error('Pick one of the sizes offered.');
  const name = copyName(model, tokens);
  let r: Response;
  try {
    r = await fetch(`${root(p)}/api/create`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: name, from: model, parameters: { num_ctx: tokens }, stream: false }), signal: AbortSignal.timeout(120_000) });
  } catch (e) {
    throw new Error(`Ollama did not answer: ${(e as Error).message}`);
  }
  const j = (await r.json().catch(() => ({}))) as { error?: string };
  if (!r.ok || j.error) throw new Error(j.error || `Ollama answered ${r.status}.`);
  const list = await providers.probe(p);
  const now = store.provider(pid) ?? p;
  const next = list.ok ? providers.withProbe(now, list.models) : now;
  const listed = (next.models ?? []).find((m) => same(m, name)) ?? name;
  store.saveProvider({ ...next, models: next.models?.includes(listed) ? next.models : [...(next.models ?? []), listed], windows: { ...next.windows, [listed]: tokens } });
  return listed;
}
