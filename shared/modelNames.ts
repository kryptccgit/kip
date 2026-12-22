// Reading a model's name the way agents write it, to sort their models for Auto (agentTiers.ts, electron/prices.ts).
// Only for sorting: what a thread cost is never worked out from a name read this loosely.

/** Lower case, no maker in front, no window tag, date or variant behind, and a version written 5-5 read as 5.5. */
export const bare = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/\[[^\]]*\]$/, '')
    .replace(/:[\w.-]+$/, '')
    .replace(/^.*\//, '')
    .replace(/\s+/g, '-')
    .replace(/-(?:20\d{6}|latest)$/, '')
    .replace(/(\d)-(?=\d)/g, '$1.');

const LEVEL = /-(none|minimal|low|medium|high|xhigh|extra-high|extra|max|thinking)$/;
/** A name without the thinking level or note behind it: "Gemini Neon (Medium)", "gpt-6-sol-high". */
export function plain(name: string): string {
  let k = bare(name.replace(/\s*\([^)]*\)\s*$/, ''));
  while (LEVEL.test(k)) k = k.replace(LEVEL, '');
  return k;
}
/** The thinking level written into a model's own name, when there is one. */
export const levelIn = (name: string): string => LEVEL.exec(bare(name.replace(/\s*\(([^)]*)\)\s*$/, '-$1')))?.[1] ?? '';

/** An agent and which of its models, as the agent names it: "Codex GPT-6.2 Sol". The agent alone when it picks for itself. */
export function agentLabel(agent: string, model: string | undefined, listed?: Array<{ value: string; name: string }>): string {
  if (!model) return agent;
  const name = listed?.find((m) => m.value === model)?.name || model;
  // OpenCode writes itself in front of its own: "OpenCode / Big Pickle".
  const lead = `${agent} / `;
  return `${agent} ${name.toLowerCase().startsWith(lead.toLowerCase()) ? name.slice(lead.length) : name}`;
}

/** The family without its version ("gemini-4-neon" is gemini-neon). Null when what is left is not two words. */
export function familyOf(key: string): string | null {
  const parts = key.replace(/-preview$/, '').split('-').filter((x) => !/^v?\d+(\.\d+)*$/.test(x));
  return parts.length >= 2 ? parts.join('-') : null;
}

/**
 * The entry of a price list that an agent's name for a model means: the name as it is, without its level, as a
 * preview, and, only for a name with no version in it, the newest version of that family.
 */
export function match<T extends { created?: number }>(name: string, list: Map<string, T>): T | null {
  const p = plain(name);
  for (const k of [bare(name), p, `${p}-preview`]) if (k && list.has(k)) return list.get(k)!;
  if (/\d/.test(p)) return null;
  const f = familyOf(p);
  let best: T | null = null;
  if (f) for (const [k, v] of list) if (familyOf(k) === f && (!best || (v.created ?? 0) > (best.created ?? 0))) best = v;
  return best;
}
