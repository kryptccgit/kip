// Linking GitHub (electron/githubacct.ts, src/components/GitHubCard.tsx).

/**
 * The app's own OAuth app on GitHub, for "Sign in with GitHub" (the device flow: a code typed on github.com, no secret
 * in the app). A client id is public. Empty: the button is not shown. Set it only to the one the owner registered.
 */
export const GITHUB_CLIENT_ID = '';

/** Where a sign-in comes from. `token`: kept by this app (signed in here, or pasted). The others are read when needed and never copied. */
export type GitHubVia = 'desktop' | 'git' | 'cli' | 'token';
export const VIA_NAME: Record<GitHubVia, string> = { desktop: 'GitHub Desktop', git: "git's own sign-in", cli: 'the GitHub CLI', token: 'a sign-in kept here' };

export interface GitHubView {
  /** Who is linked, when somebody is. */
  login?: string;
  via?: GitHubVia;
  /** Accounts GitHub Desktop is signed in to on this computer. Names only. */
  desktop: string[];
  /** This build can open GitHub's own sign-in page. */
  canSignIn: boolean;
  /** Agents have the GitHub connector. */
  agents: boolean;
}
export interface GitHubRepo {
  name: string;
  about: string;
  private: boolean;
  pushed: string;
}
export interface GitHubCode {
  code: string;
  url: string;
}

const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?:_[A-Za-z0-9]+)?$/;
export const loginOk = (s: unknown): s is string => typeof s === 'string' && LOGIN.test(s);
export const repoName = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,48}\/[A-Za-z0-9._-]{1,100}$/.test(s) && !/\/\.{1,2}$/.test(s);

/** The accounts in what `cmdkey /list` prints: GitHub Desktop keeps one entry for each, named after the account. */
export function desktopAccounts(list: string): string[] {
  const out = [...list.matchAll(/GitHub - https:\/\/api\.github\.com\/(\S+)/g)].map((m) => m[1]).filter(loginOk);
  return [...new Set(out)];
}
/** The password line of what `git credential fill` prints. */
export const filled = (out: string): string | null => /^password=(.+)$/m.exec(out.replace(/\r/g, ''))?.[1] ?? null;
