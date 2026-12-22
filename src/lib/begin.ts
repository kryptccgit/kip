import type { ProviderView } from '../../shared/types';

// Is there an AI on this computer to answer the first message? Pure, so it can be tested.

/**
 * Can this one answer a message now? An agent that is on, Claude unless nobody is signed in here, a server or the free
 * models once they have a model ("auto" only moves between the others). All but the agents run in the built-in engine.
 */
export const canAnswer = (p: ProviderView, engine = true): boolean =>
  p.kind === 'acp' ? p.enabled : engine && (p.kind === 'claude' ? p.enabled !== false && !p.signedOut : p.enabled && !(p.needsKey && !p.hasKey) && (p.models ?? []).some((m) => m !== 'auto'));

/** Is any AI set up on this computer? Until Claude's sign-in has been read it counts as one. */
export const anyAi = (providers: ProviderView[], engine = true): boolean => providers.some((p) => canAnswer(p, engine));
