import { MODELS, claudeLabel as nameOfClaude, type AgentModel, type ProviderView, type ThreadMeta } from '@shared/types';

// The model menu: every enabled provider, grouped. One value carries both the
// provider and the model: "ollama::qwen3-coder", "claude::claude-opus-5-5",
// "codex::" (the agent's own pick), "opencode::opencode/big-pickle" (one of the
// models an agent has listed: it is run by that agent, never called directly).

export interface PickOption {
  value: string;
  label: string;
  disabled?: boolean;
  /** An agent's model that costs nothing (its own name says so, or the public price list does). */
  free?: boolean;
  /** What the closed menu says in place of a long label. */
  short?: string;
}
export interface PickGroup {
  label: string;
  options: PickOption[];
  /** The rest of a long list (Simple): shown when the menu is narrowed to this heading, and found by search. */
  more?: PickOption[];
  /** Agents (ACP), not models the app calls itself. */
  agent?: boolean;
  /** A line under the heading's models, in the model menu. */
  hint?: string;
}

export const pickValue = (pid: string, model: string): string => `${pid}::${model}`;
export function parsePick(v: string): { pid: string; model: string } {
  const i = v.indexOf('::');
  return i < 0 ? { pid: 'claude', model: v } : { pid: v.slice(0, i), model: v.slice(i + 2) };
}

export function claudeLabel(id: string): string {
  return nameOfClaude(id);
}

/** Under an agent that is still in the menu only because the thread is on it. */
export const OFF = 'Turned off in Settings. A thread already on it stays there until you pick another.';

/** The app's own router over free models (electron/free.ts). */
const FREE = 'free';

/** An agent's model as a pick: the model when the agent has listed it, else '' (the agent's own pick). */
export const agentModel = (p: ProviderView | undefined, model: string | undefined): string => (model && p?.agentModels?.some((m) => m.value === model) ? model : '');

/** "OpenCode / Big Pickle" under the OpenCode heading reads "Big Pickle · Free". */
function agentModelLabel(p: ProviderView, m: AgentModel): string {
  const lead = `${p.name} / `.toLowerCase();
  const name = m.name.toLowerCase().startsWith(lead) ? m.name.slice(lead.length) : m.name;
  return m.free && !/\bfree\)?$/i.test(name) ? `${name} · Free` : name;
}

export function modelGroups(providers: ProviderView[], opts: { current?: { pid: string; model: string } } = {}): PickGroup[] {
  const groups: PickGroup[] = [];
  for (const p of providers) {
    if (!p.enabled && p.id !== opts.current?.pid) continue;
    if (p.kind === 'claude') {
      const extra = (p.models ?? []).filter((m) => !MODELS.some((x) => x.id === m));
      groups.push({
        label: 'Claude',
        ...(p.signedOut ? { hint: 'Nobody is signed in to Claude here. Open Settings to sign in.' } : {}),
        options: [...MODELS.map((m) => ({ value: pickValue(p.id, m.id), label: m.label })), ...extra.map((m) => ({ value: pickValue(p.id, m), label: nameOfClaude(m) }))],
      });
    } else if (p.kind === 'endpoint' && p.id !== FREE) {
      const models = p.models ?? [];
      if (!models.length) continue;
      groups.push({ label: p.local ? `${p.name} · this machine` : p.name, options: models.map((m) => ({ value: pickValue(p.id, m), label: m })) });
    }
  }
  const agents = providers.filter((p) => p.kind === 'acp' && (p.enabled || p.id === opts.current?.pid));
  // An agent that has listed its models gets a heading of its own: its own pick first, then the models that cost
  // nothing, then the rest, each part in the agent's own order.
  for (const p of agents.filter((a) => a.agentModels?.length)) {
    const listed = [...p.agentModels!.filter((m) => m.free), ...p.agentModels!.filter((m) => !m.free)];
    groups.push({
      label: p.name,
      agent: true,
      ...(p.enabled ? {} : { hint: OFF }),
      options: [{ value: pickValue(p.id, ''), label: `${p.name} · its own pick` }, ...listed.map((m) => ({ value: pickValue(p.id, m.value), label: agentModelLabel(p, m), ...(m.free ? { free: true } : {}) }))],
    });
  }
  // One that has not: its own pick, under its own heading all the same.
  for (const p of agents.filter((a) => !a.agentModels?.length))
    groups.push({ label: p.name, agent: true, hint: p.enabled ? 'Its models show here once it has started, or after Test in Settings, Agent programs.' : OFF, options: [{ value: pickValue(p.id, ''), label: `${p.name} · its own pick` }] });

  // Last: the free models the app found on the services turned on in Settings, Models ("auto" moves between them).
  const free = providers.find((p) => p.id === FREE && p.kind === 'endpoint' && (p.enabled || p.id === opts.current?.pid));
  if (free?.models?.length) {
    const named = free.models.filter((m) => m !== 'auto');
    groups.push({
      label: free.name,
      hint: named.length ? undefined : 'No free service is on yet. Turn one on in Settings, Models, and its free models are listed here.',
      options: free.models.map((m) => ({ value: pickValue(free.id, m), label: m === 'auto' ? 'auto · moves between the free models below' : m, free: true, ...(m === 'auto' ? { short: named.length ? 'Free models' : 'Free models · not set up' } : {}) })),
    });
  }

  // By name, whoever makes it; the free ones stay last.
  groups.sort((a, b) => Number(a.label === free?.name) - Number(b.label === free?.name) || a.label.localeCompare(b.label));

  // Keep the current choice visible even if its provider was switched off or its model removed.
  const cur = opts.current;
  if (cur) {
    const at = providers.find((p) => p.id === cur.pid);
    const v = pickValue(cur.pid, at?.kind === 'acp' ? agentModel(at, cur.model) : cur.model);
    if (!groups.some((g) => g.options.some((o) => o.value === v))) groups.push({ label: 'Current', options: [{ value: v, label: cur.model || cur.pid }] });
  }
  // Nobody signed in to Claude here: it is still offered, after everything that can answer.
  const cl = groups.findIndex((g) => g.label === 'Claude' && g.hint);
  if (cl >= 0) groups.push(...groups.splice(cl, 1));
  return groups;
}

/** "· Free" is written into a label for the plain menus; in the model menu the pill says it. */
export const plainLabel = (o: PickOption): string => (o.free ? o.label.replace(/ · Free$/, '') : o.label);

/** What the closed menu says: the model, with its agent's name in front when it is an agent's own model. */
export function closedLabel(groups: PickGroup[], value: string): string {
  for (const g of groups) {
    const o = g.options.find((x) => x.value === value);
    if (o) return o.short ?? (g.agent && parsePick(value).model ? `${g.label} / ${plainLabel(o)}` : plainLabel(o));
  }
  const { pid, model } = parsePick(value);
  return model || pid;
}

export function threadPick(meta: Pick<ThreadMeta, 'provider' | 'model'>, providers: ProviderView[]): string {
  const pid = meta.provider ?? 'claude';
  const p = providers.find((x) => x.id === pid);
  return pickValue(pid, p?.kind === 'acp' ? agentModel(p, meta.model) : meta.model);
}
