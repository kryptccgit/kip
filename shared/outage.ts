// Why a model did not answer, read from the error its service sent.

/** Out of quota, rate limited, out of credit, or overloaded. */
export const QUOTA_RE = /usage limit|rate.?limit|quota|credit balance|out of credits|insufficient (credits|balance|funds)|billing|overloaded|too many requests|resource.?exhausted|exceeded your (?:\w+ ){0,3}(?:limit|quota|allowance|requests)|\b(429|529)\b/i;
/** An allowance that is used up, not a service that is busy for a moment. Claude Code's plan-limit line included. */
const USED_UP = /usage limit|quota|resource.?exhausted|exceeded your|hit your (?:\w+ ){0,3}limit|limit is used up/i;
/**
 * What ran out, in the runner's words for it (out.ts whyOf reads them). Null: the refusal was about something else.
 * `kind`: what the service itself called it, when it did. A plan's limit can come as a plain "rate limit" whose text says more.
 */
export function ranOut(error: string, kind?: string | null): string | null {
  if (kind && !/^rate/.test(kind)) return kind;
  if (!kind && !QUOTA_RE.test(error)) return null;
  if (USED_UP.test(error)) return 'usage limit';
  return kind ?? (/credit|billing|balance|funds/i.test(error) ? 'out of credits' : /overloaded|\b529\b/i.test(error) ? 'overloaded' : 'rate limited');
}
/** Not signed in, a refused key, or a service that cannot be reached. */
const REACH_RE = /not logged in|\/login\b|sign in|unauthori[sz]ed|authentication|(?:invalid|incorrect) (?:x-)?api.?key|\b(?:401|403|500|502|503|504)\b|econnrefused|econnreset|enotfound|etimedout|fetch failed|could not reach|unable to connect|connection (?:error|refused|reset|closed)|socket hang up|service unavailable|so this wasn't sent/i;
/** The same two in Claude Code's plan-limit line and in the app's own words for a service's error (`apiError` in runnerlogic.ts), which name no code. */
const SAID_LIMIT = /hit your (?:\w+ ){0,3}limit|limit is used up|out of credit\b|is having trouble/i;
const SAID_REACH = /key was refused|no free model could answer|is slow to answer|does not have this model|on hold|wants this account verified|does not allow it here/i;

/** The failure was the service's, not the model getting a task wrong. Null: it was something else. */
export const outage = (error: string): 'limit' | 'reach' | null => (QUOTA_RE.test(error) || SAID_LIMIT.test(error) ? 'limit' : REACH_RE.test(error) || SAID_REACH.test(error) ? 'reach' : null);
