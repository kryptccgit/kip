// Tokens saved, counted and not converted from dollars: tokens that were not paid for at the full price. Each token of
// a turn is counted once: read from the prompt cache, or else run on a free, local or cheaper model, or else sent to a
// smaller model by Auto. So no turn saves more than it used. What Trim kept out was never sent and is added apart.
// A cache read needs no price to count, so this works for an agent whose prices nobody knows.

export interface TokenSplit {
  cache: number;
  routing: number;
  models: number;
}

/** `routing` and `models` are that turn's dollar savings: only whether there was one matters here. */
export function savedTokens(r: { input: number; output: number; cacheRead: number; cacheWrite: number }, by: { routing: number; models: number }): TokenSplit {
  const rest = r.input + r.output + r.cacheWrite;
  return { cache: r.cacheRead, models: by.models > 0 ? rest : 0, routing: by.models <= 0 && by.routing > 0 ? rest : 0 };
}
