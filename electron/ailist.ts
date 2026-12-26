import { othersOf } from '../shared/accounts';
import { headLine } from '../shared/headroom';
import type { Mark } from '../shared/out';
import { whenAt } from '../shared/turnend';
import { MODELS, type LimitInfo, type ProviderConfig } from '../shared/types';
import * as agentmodels from './agentmodels';
import * as breaker from './breaker';
import * as store from './store';

/** A free service is on: with none, the row holds only "auto", which has nothing to rotate between. */
export const freeOn = (p: { models?: string[] }): boolean => (p.models ?? []).some((m) => m !== 'auto');

const modelsOf = (p: ProviderConfig): string[] => (p.kind === 'acp' ? agentmodels.known(p.id).map((m) => m.value) : p.kind === 'claude' ? [...new Set([...MODELS.slice(0, 4).map((m) => m.id), ...(p.models ?? [])])] : (p.models ?? []));
const kindOf = (p: ProviderConfig): string => (p.kind === 'claude' ? 'built-in engine' : p.kind === 'acp' ? 'agent program' : p.id === 'free' ? 'free models' : p.local ? 'model server on this computer' : 'model server');
const until = (m: Mark): string => `OUT until ${m.guess ? 'about ' : ''}${whenAt(m.until)}`;

/**
 * The AIs that are on, one line each, for Kip's list_agents and a team's `team`: by name, free ones last. It goes only
 * into a tool's answer: in a description it would change the prompt, and lose its cache, each time a figure moves.
 */
export function aiLines(rows: LimitInfo[], now: number): string[] {
  const s = store.settings();
  return store
    .providers()
    // A model server with no model listed can't answer anything yet (not running, no key): left out.
    .filter((p) => (p.kind === 'claude' ? !s.claudeOut : p.enabled && (p.kind === 'acp' || (p.id === 'free' ? freeOn(p) : (p.models ?? []).length > 0))))
    .sort((a, b) => Number(a.id === 'free') - Number(b.id === 'free') || a.name.localeCompare(b.name))
    .map((p) => {
      const models = modelsOf(p);
      const all = breaker.outOf(p.id, '');
      const some = all ? [] : models.flatMap((m) => { const o = breaker.outOf(p.id, m); return o ? [`${m} ${until(o)}`] : []; });
      const head = headLine(p.id, rows, now);
      return [
        `- ${p.name} (${kindOf(p)})${p.id === s.defaultProvider ? ", the user's default" : ''}${models.length ? `: ${models.slice(0, 6).join(', ')}${models.length > 6 ? ', …' : ''}` : ''}`,
        ...(p.accountOf ? [`the user's other account of ${store.provider(p.accountOf)?.name ?? p.accountOf}: use it only when they name it, never because another account is out`] : []),
        ...(all ? [until(all)] : some.slice(0, 3)),
        ...(head ? [head] : []),
      ].join(' · ');
    });
}
