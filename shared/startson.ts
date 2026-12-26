import { serviceOf } from './accounts';
import { DEFAULT_CLAUDE, firstModel, type ProviderConfig } from './types';

/** The model a new thread starts with on this one, when nobody picked: '' is an agent's own pick. */
export const startModel = (p: ProviderConfig): string => (p.kind === 'claude' ? DEFAULT_CLAUDE : p.kind === 'acp' ? '' : p.id === 'free' ? 'auto' : firstModel(p));

/**
 * What new threads start on once the AI they started on is turned off: the one used last that is on and can answer,
 * else one on a plan (an agent, or Claude when somebody is signed in) by name, else a model server, else free models.
 * `lately`: the providers of the person's threads, newest first. Null: nothing else can answer. `left`: the services of the
 * AI that was turned off and of an account that was removed. Another account of it is the person's own pick to make.
 */
export function insteadOf(providers: ProviderConfig[], claudeOut: boolean | undefined, lately: string[], left: Array<string | undefined> = []): ProviderConfig | null {
  const on = providers.filter((p) => p.enabled && !p.keyRefused && !left.includes(serviceOf(p)) && (p.kind === 'claude' ? !claudeOut : p.kind === 'acp' || (p.models ?? []).some((m) => m !== 'auto')));
  const used = lately.map((id) => on.find((p) => p.id === id)).find(Boolean);
  if (used) return used;
  // Claude's sign-in not read yet: behind what is known to be there.
  const rank = (p: ProviderConfig): number => (p.kind === 'claude' ? (claudeOut === false ? 0 : 3) : p.kind === 'acp' ? 0 : p.id === 'free' ? 2 : 1);
  return [...on].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))[0] ?? null;
}
