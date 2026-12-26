// More than one account of one service (today: ChatGPT accounts for Codex). Each account is a provider of its own.
// Work moves between them by itself only when the person turned that on (settings.accountSwitch, off by default: a
// service's terms may not allow it). Everything that moves or starts work by itself asks breaker.ts, which knows the switch.
import { isCodex, type AgentLike } from './agentTiers';
import type { ProviderConfig } from './types';

export interface AccountLike extends AgentLike {
  accountOf?: string;
}

/** Whose limits a provider draws on: the service it is an account of, else itself. The same program added by hand counts as an account too. */
export const serviceOf = (p: AccountLike): string => p.accountOf ?? (isCodex(p) ? 'codex' : p.id);

/** Two different accounts of one service, by provider id. */
export function otherAccount(list: readonly AccountLike[], a: string, b: string): boolean {
  if (a === b) return false;
  const [x, y] = [a, b].map((id) => list.find((p) => p.id === id));
  return !!x && !!y && serviceOf(x) === serviceOf(y);
}

/** The other accounts of this one's service. */
export function othersOf<T extends AccountLike>(list: readonly T[], pid: string): T[] {
  return list.filter((p) => otherAccount(list, pid, p.id));
}

/** Another account of this one's service is out. While it is, nothing moves here by itself and this one is not offered. */
export const otherOut = <T extends AccountLike>(list: readonly T[], pid: string, out: (pid: string) => boolean): T | undefined => othersOf(list, pid).find((p) => out(p.id));

/** One account per service: `first` where it is in the list, else the first of them. */
export function onePerService<T extends { id: string }>(list: T[], providers: readonly AccountLike[], first?: string): T[] {
  const mine = first && list.find((x) => x.id === first);
  const order = mine ? [mine, ...list.filter((x) => x !== mine)] : list;
  return list.filter((x) => order.find((y) => y.id === x.id || otherAccount(providers, x.id, y.id)) === x);
}

/** An account runs what its service runs now, so a change to the preset reaches it too. */
export function follow(p: ProviderConfig, list: ProviderConfig[]): ProviderConfig {
  const s = p.accountOf ? list.find((x) => x.id === p.accountOf) : undefined;
  return s ? { ...p, kind: 'acp', command: s.command, args: s.args, keyEnv: s.keyEnv, docs: s.docs } : p;
}

/** "Codex (Work)" as the person typed it: "Work". */
export const accountLabel = (name: string): string => /\(([^()]+)\)$/.exec(name)?.[1] ?? name;

/**
 * The AI a person or an agent means by a name, among those that are on: its id or full name, an account's own label, else
 * a part of a name. A part never finds an added account, nor another account of one that is off: "codex" is not "Codex (Work)".
 */
export function byAgentName<T extends AccountLike & { name: string; enabled: boolean }>(all: readonly T[], name: string): T | undefined {
  const a = name.trim().toLowerCase();
  if (!a) return undefined;
  const on = all.filter((p) => p.enabled);
  const exact = (p: T): boolean => p.id.toLowerCase() === a || p.name.toLowerCase() === a;
  const found = on.find(exact);
  if (found) return found;
  const off = all.find(exact);
  return (off ? undefined : on.find((p) => p.accountOf && accountLabel(p.name).toLowerCase() === a)) ?? on.find((p) => !p.accountOf && !(off && serviceOf(p) === serviceOf(off)) && p.name.toLowerCase().includes(a));
}

/** The name a person typed for an account, tidied. Empty: nothing usable. Its brackets are the app's own. */
export const tidyLabel = (raw: unknown): string =>
  String(raw ?? '')
    .replace(/[\x00-\x1f\x7f()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40)
    .trim();
