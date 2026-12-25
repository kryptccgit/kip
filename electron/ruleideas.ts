// Rule ideas: rules the person might want, read from their own answers to approval cards.
//
// Nothing here writes a rule. The window shows an idea, and only the person's click adds it (rules are saved
// only from the window). An idea comes from the activity log: what they allowed again and again and never
// refused becomes an allow idea, what they refused more than once and never allowed becomes a never idea.
// An allow idea is kept narrow on purpose: one plain command (no chaining, no substitution, no redirect), and
// never a command that deletes, downloads, runs other code or leaves the machine.
import type { ActivityEntry, ApprovalRule, RuleIdea } from '../shared/types';
import * as activity from './activity';
import * as guard from './guard';
import * as store from './store';

const DAYS = 30;
const ALLOW_AT = 3;
const DENY_AT = 2;
/** Answers a person gave (not a rule, not a Stop that closed the card). */
const PERSON = new Set(['app', 'island', 'float', 'dock', 'center', 'phone', 'telegram', 'discord', 'terminal']);
const SHELLS = new Set(['Bash', 'PowerShell']);
/** Commands whose second word says what they do. */
const TWO = /^(git|npm|pnpm|yarn|bun|cargo|go|make|dotnet|pip|pip3|uv|gradle|gradlew|mvn|pytest|tsc|jest|vitest)$/;
/** Never offered as an allow rule, however often it was allowed: it deletes, fetches, runs other code, or reaches out. */
const NEVER =
  /^(rm|rmdir|del|erase|rd|sudo|su|doas|curl|wget|ssh|scp|sftp|nc|ncat|telnet|ftp|bash|sh|zsh|fish|cmd|powershell|pwsh|python|python3|py|node|deno|ruby|perl|php|eval|exec|source|chmod|chown|icacls|takeown|dd|mkfs|format|diskpart|shutdown|reboot|reg|regedit|sc|net|netsh|schtasks|taskkill|kill|pkill|mv|move|cp|copy|xcopy|robocopy|npx|bunx|pnpx|uvx|pipx|iex|iwr|irm|start|env|xargs|find|docker|podman|kubectl|helm|terraform|aws|gcloud|az|gh|tee|ln|mklink|tar|unzip|7z|open|explorer|timeout|nice|nohup|setsid|stdbuf|ionice|time|watch|chroot|runas|script|at|batch|crontab|busybox|strace|ltrace|parallel|command|builtin|\.|wsl|fd|fdfind|sed|awk|gawk|java|lua|osascript|rscript|code|msiexec|rundll32|regsvr32|cscript|wscript|mshta|certutil|bitsadmin|wmic|forfiles|winget|choco|scoop|brew|apt|apt-get|dnf|yum|pacman|snap|rsync|ri|rni|ren|ii|icm|ni|ac|clc|spps|saps|sajb|ipmo|cpi|mi|cpp|sp|rp|nsn|etsn|test-connection|test-netconnection|resolve-dnsname|pkexec|flock|unbuffer|systemd-run|nsenter|unshare|firejail|tmux|screen|cross-env|dotenv|tsx|ts-node|zx|concurrently|rimraf|shx|vim|vi|nvim|emacs|r|fc|trap|poetry|pipenv|conda|mamba|pdm|hatch|gem|bundle|composer|rustup|corepack|zip|truncate|shred|unlink|patch|chgrp|attrib|cipher|fsutil|bcdedit|vssadmin|wevtutil|sdelete|systemctl|service|launchctl|killall|halt|poweroff|socat|nmap|ping|nslookup|dig|tracert|traceroute|rclone|iwmi|swmi|rwmi|si|ihy|spsv|sasv|epcsv|epal|mp|cli|clp|ndr|test-wsman|test-computersecurechannel)$/i;
const NEVER_SUB: Record<string, RegExp> = {
  git: /^(push|reset|clean|checkout|restore|rebase|config|remote(-.*)?|filter-branch|filter-repo|rm|mv|update-ref|update-index|read-tree|checkout-index|sparse-checkout|worktree|submodule|clone|pull|fetch|fetch-pack|send-pack|upload-pack|receive-pack|ls-remote|request-pull|http-.*|archive|bundle|format-patch|send-email|imap-send|daemon|instaweb|web--browse|shell|difftool|mergetool|bisect|notes|replace|maintenance|hook|reflog|symbolic-ref|repack|pack-refs|prune-packed|fast-import|rerere|gui|citool|cvsimport|cvsserver|credential(-.*)?|lfs|svn|p4|merge|cherry-pick|revert|am|apply|gc|prune|tag|branch|switch|stash|commit|add|stage|init)$/,
  npm: /^(publish|install|i|in|ins|inst|insta|instal|isnt|isnta|isntal|isntall|it|cit|ic|install-test|install-ci-test|clean-install|add|exec|x|explore|rebuild|prune|dedupe|create|init|innit|config|login|logout|uninstall|un|unlink|r|remove|rm|link|ci|update|up|upgrade|udpate|token|owner|access|adduser|unpublish|deprecate|pkg|set|audit|pack|version|cache|dist-tag|team|org|hook|profile|star|unstar|edit|bugs|docs|home|repo|shrinkwrap)$/,
  pnpm: /^(publish|install|i|add|exec|dlx|create|init|config|login|logout|remove|rm|un|uninstall|link|ln|unlink|update|up|rebuild|rb|prune|import|patch|patch-commit|deploy|env|setup|self-update|store|fetch|audit|it|install-test|ci|pack|version|cache|node|tsx|ts-node|zx|rimraf|shx|cross-env|concurrently)$/,
  yarn: /^(publish|install|add|exec|dlx|create|init|config|login|logout|remove|link|unlink|up|upgrade|upgrade-interactive|npm|node|global|workspace|workspaces|plugin|set|rebuild|patch|patch-commit|pack|version|cache|import|dedupe|audit|tsx|ts-node|zx|rimraf|shx|cross-env|concurrently)$/,
  bun: /^(publish|install|i|add|x|create|init|remove|rm|link|unlink|update|upgrade|pm|patch|patch-commit|repl|node|tsx|ts-node|zx|rimraf|shx|cross-env|concurrently)$/,
  pip: /./,
  pip3: /./,
  uv: /^(pip|add|remove|sync|run|tool|publish|init|venv|python|lock|self|cache|build|export)$/,
  cargo: /^(install|publish|login|logout|add|remove|run|yank|owner|uninstall|fix|update|fetch|clean|vendor|package|new|init|generate-lockfile|search|info)$/,
  go: /^(install|get|run|generate|mod|clean|fix|work|tool|env|telemetry)$/,
  dotnet: /^(run|publish|add|remove|nuget|tool|new|exec|fsi|restore|clean|workload|dev-certs|user-secrets|pack|msbuild|sln|reference|package)$/,
};
/** PowerShell cmdlets: only ones that look. */
const PS_LOOKS = /^(Get|Test|Select|Measure|Resolve|Format|Sort|Where|Compare|Group)-[A-Za-z]+$/;
/** Options that run another program, load a config that can, or write a file. An allow idea's rule never covers a line with one: the card asks. */
const BAD_OPT = `\\s--?(?:exec|toolexec|vettool|pre|config|output|upload-pack|receive-pack)(?:[=\\s'"]|$)`;
/** git takes any unique start of a long option, and -O<program> runs one and -o<dir> writes: refuse those starts and any short cluster with an o. */
const GIT_OPT = '\\s(?:-[^-\\s]*o|--(?:ou|op|ext|textc|exec|upload|receive|conf))';
/** An option spelled with quotes in it ('--out'put, "-O"vim) would slip past the two above: refuse a quote before the dash or in the name. */
const QUOTED_OPT = `\\s['"]+-|\\s-[^\\s='"]*['"]`;
const WORD = /^[A-Za-z0-9_./:@=+-]+$/;
const rx = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** The short name of a plain shell command ("git status", "npm run test"), or '' when it is not one to make a rule from. */
export function head(tool: string, command: string): string {
  if (!command || command.includes('[hidden]') || command.endsWith('…')) return '';
  const parts = guard.shellParts(command, tool);
  if (!parts || parts.length !== 1) return '';
  const words = parts[0].split(/\s+/).filter(Boolean);
  const first = words[0] ?? '';
  if (!WORD.test(first) || first.includes('=') || /[\\/]/.test(first)) return '';
  if (first.includes('-') && tool === 'PowerShell' && !PS_LOOKS.test(first)) return '';
  const low = first.toLowerCase();
  if (!TWO.test(low)) return first;
  const second = words[1] ?? '';
  if (!/^[a-z][\w:-]*$/i.test(second)) return '';
  // npm run <script>: the script is what was allowed, not every script.
  if (/^(npm|pnpm|yarn|bun)$/.test(low) && second === 'run') return /^[\w:.-]+$/.test(words[2] ?? '') ? `${first} run ${words[2]}` : '';
  return `${first} ${second}`;
}

/** The match an allow idea's rule gets today, for a shell command's head. */
const allowMatch = (h: string): string => `/^${rx(h)}(?!.*(?:${QUOTED_OPT}|${BAD_OPT}${/^git /i.test(h) ? `|${GIT_OPT}` : ''}))( [^;&|<>\`$(){}\\n\\r\\\\]*)?( 2>&1)?$/`;

/**
 * The match a never idea's rule gets: the command where a command starts (also by its path, after sudo and the like, or
 * handed to a shell: bash -c "rm x"), so "rm" is not "npm run format". `":"` is an ACP call known only by its title.
 */
const neverMatch = (h: string): string => `/(?:^|[;&|({\`\\n]|":"|\\b(?:sudo|xargs|env|nohup|time|exec|then|do|else)\\s|\\b(?:(?:ba|z|da)?sh|pwsh|powershell|cmd)(?:\\.exe)?["']?\\s+(?:(?:-\\S+|\\/c)\\s+)+["']?)\\s*(?:-\\S+\\s+|\\w+=\\S*\\s+)*(?:[^\\s;&|"'=]*[\\/\\\\])?${rx(h).replace(/ /g, '\\s+')}(?=[\\s;&|)}"'\`]|$)/`;

/**
 * Allow rules an earlier version of rule ideas made ("Allow <command>" on Bash or PowerShell, with a match that starts
 * /^<command>(?!): today's checks are stricter. A command now on the never list is turned off and its name says why;
 * any other gets today's match, which refuses lines with options that run a program or write a file. Rules the
 * person wrote by hand do not have that shape and are left alone. Returns the rules and what changed.
 */
export function upgrade(rules: ApprovalRule[]): { rules: ApprovalRule[]; changed: string[] } {
  const changed: string[] = [];
  const out = rules.map((r) => {
    if (r.action !== 'allow' || !SHELLS.has(r.tools.trim()) || !r.name.startsWith('Allow ')) return r;
    const m = /^\/\^(.+?)\(\?!/.exec(r.match);
    if (!m) return r;
    const h = m[1].replace(/\\(.)/g, '$1');
    if (r.name !== `Allow ${h}`) return r;
    if (risky(h)) {
      if (!r.enabled) return r;
      changed.push(`${r.name}: turned off`);
      return { ...r, enabled: false, name: `${r.name} (turned off by an update: this command can delete, fetch or run other code)` };
    }
    const now = allowMatch(h);
    if (r.match === now) return r;
    changed.push(`${r.name}: tightened`);
    return { ...r, match: now };
  });
  return { rules: out, changed };
}

function risky(h: string): boolean {
  const [a, b] = h.toLowerCase().split(' ');
  if (NEVER.test(a)) return true;
  return !!b && !!NEVER_SUB[a]?.test(b);
}

interface Tally {
  tool: string;
  head: string;
  allowed: number;
  denied: number;
  tids: Set<string>;
  last: number;
  examples: string[];
}

/** The ideas in a log, given the rules there already are. `ownServers`: the app's own tool servers, never made into a blanket rule. */
export function ideasFrom(entries: ActivityEntry[], rules: ApprovalRule[], off: string[], ownServers: string[]): RuleIdea[] {
  const by = new Map<string, Tally>();
  const add = (key: string, e: ActivityEntry, h: string, example: string): void => {
    const t = by.get(key) ?? { tool: e.tool, head: h, allowed: 0, denied: 0, tids: new Set<string>(), last: 0, examples: [] };
    if (e.status === 'allowed') t.allowed++;
    else t.denied++;
    t.tids.add(e.tid);
    t.last = Math.max(t.last, e.at);
    if (t.examples.length < 3 && !t.examples.includes(example)) t.examples.push(example);
    by.set(key, t);
  };
  for (const e of entries) {
    if ((e.status !== 'allowed' && e.status !== 'denied') || !e.by || !PERSON.has(e.by)) continue;
    if (SHELLS.has(e.tool)) {
      if (!e.line.startsWith('$ ')) continue;
      const cmd = e.line.slice(2);
      const h = head(e.tool, cmd);
      if (h) add(`${e.tool}|${h.toLowerCase()}`, e, h, cmd.slice(0, 120));
    } else if (/^mcp__[\w-]+__[\w-]+$/.test(e.tool) && !ownServers.some((s) => e.tool.startsWith(`mcp__${s}__`))) add(`tool|${e.tool}`, e, '', e.line.slice(0, 120));
  }
  const out: RuleIdea[] = [];
  const dismissed = new Set(off);
  for (const t of by.values()) {
    const shell = SHELLS.has(t.tool);
    let idea: RuleIdea | null = null;
    if (t.allowed >= ALLOW_AT && t.denied === 0) {
      if (shell && risky(t.head)) continue;
      idea = shell
        ? {
            key: `allow|${t.tool}|${t.head.toLowerCase()}`,
            // The whole line must be this one command: nothing chained on, substituted in or redirected, and no option that runs or writes.
            rule: { name: `Allow ${t.head}`, tools: t.tool, match: allowMatch(t.head), action: 'allow' },
            times: t.allowed,
            threads: t.tids.size,
            last: t.last,
            examples: t.examples,
          }
        : { key: `allow|${t.tool}`, rule: { name: `Allow ${t.tool.replace(/^mcp__/, '').replace(/__/g, ': ')}`, tools: t.tool, match: '', action: 'allow' }, times: t.allowed, threads: t.tids.size, last: t.last, examples: t.examples };
    } else if (t.denied >= DENY_AT && t.allowed === 0) {
      idea = shell
        ? { key: `deny|shell|${t.head.toLowerCase()}`, rule: { name: `Never ${t.head}`, tools: 'Bash, PowerShell', match: neverMatch(t.head), action: 'deny' }, times: t.denied, threads: t.tids.size, last: t.last, examples: t.examples }
        : { key: `deny|${t.tool}`, rule: { name: `Never ${t.tool.replace(/^mcp__/, '').replace(/__/g, ': ')}`, tools: t.tool, match: '', action: 'deny' }, times: t.denied, threads: t.tids.size, last: t.last, examples: t.examples };
    }
    if (!idea || dismissed.has(idea.key) || out.some((o) => o.key === idea!.key)) continue;
    // A rule that already catches it: an allow idea under an ask or never rule would do nothing, and a never idea would say nothing new.
    const sample = shell ? t.examples[0] ?? t.head : '';
    const hit = guard.testCall(rules.filter((r) => r.enabled), idea.rule.tools.split(',')[0].trim(), sample);
    if (hit) continue;
    out.push(idea);
  }
  return out.sort((a, b) => b.times - a.times || b.last - a.last).slice(0, 12);
}

export function list(ownServers: string[]): RuleIdea[] {
  const s = store.settings();
  if (s.ruleIdeas === false) return [];
  return ideasFrom(activity.since(Date.now() - DAYS * 86_400_000), s.rules, s.ruleIdeasOff ?? [], ownServers);
}
