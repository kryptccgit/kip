// Streamer mode: the names a window hides while the person shows their screen (src/lib/mask.ts does the hiding).
// They are read from this computer only when the mode is on, and go to the app's own windows and nowhere else.
import { execFileSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { listed, namesOf } from '../shared/mask';
import type { Sharing } from '../shared/types';
import * as githubacct from './githubacct';
import * as link from './link';
import * as store from './store';

let git: string[] | null = null;
/** Who commits are by. Waited for: a window must not draw before the names are known. */
function gitNames(): string[] {
  if (git) return git;
  git = ['user.name', 'user.email'].map((k) => {
    try {
      return execFileSync('git', ['config', '--global', k], { windowsHide: true, timeout: 3000, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch {
      return '';
    }
  });
  return git;
}
export function now(): Sharing {
  const s = store.settings();
  if (!s.screenShare) return { on: false, money: false, names: [], own: [] };
  let user = '';
  try {
    user = os.userInfo().username;
  } catch {
    /* no such account name on this system */
  }
  const names = namesOf([user, path.basename(os.homedir()), os.hostname(), s.linkName, ...gitNames(), ...githubacct.logins(), ...link.names(), ...(s.discordNames ?? [])]);
  return { on: true, money: s.shareMoney !== true, names, own: listed(s.shareWords) };
}
