/** Splits a command line the way a POSIX shell does. Null when a quote is left open. */
export function words(line: string): string[] | null {
  const out: string[] = [];
  let cur = '';
  let open = false;
  let quote = '';
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote === "'") {
      if (c === "'") quote = '';
      else cur += c;
    } else if (c === '\\' && (!quote || /["\\$`]/.test(line[i + 1] ?? ''))) {
      cur += line[++i] ?? '';
      open = true;
    } else if (quote) {
      if (c === quote) quote = '';
      else cur += c;
    } else if (c === "'" || c === '"') {
      quote = c;
      open = true;
    } else if (/\s/.test(c)) {
      if (open) out.push(cur);
      cur = '';
      open = false;
    } else {
      cur += c;
      open = true;
    }
  }
  if (quote) return null;
  if (open) out.push(cur);
  return out;
}

const same = (a: string, b: string): boolean => {
  const n = (s: string): string => s.replace(/^\/([a-z])\//i, '$1:/').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  return n(a) === n(b);
};

/**
 * What a command does, for a person to read. Codex hands over the whole call of its shell, quoted
 * (`"C:\\Windows\\…\\powershell.exe" -Command 'npm test'`): only what that shell is told to run is shown. So is a step
 * into the folder the thread is in anyway. Anything not understood to the last word stays as it came: this is what the
 * person says yes to. Never what a rule is held against.
 */
export function readable(command: unknown, cwd?: string): string {
  let argv = Array.isArray(command) ? command.filter((x): x is string => typeof x === 'string') : null;
  let said = argv ? argv.join(' ') : typeof command === 'string' ? command.trim() : '';
  argv ??= /^\S*(sh|powershell)(\.exe)?["']?\s+-/i.test(said) ? words(said) : null;
  if (argv && argv.length > 2 && /(^|[\\/])((ba|z|da|k|fi)?sh|powershell|pwsh)(\.exe)?$/i.test(argv[0])) {
    const flags = argv.slice(1, -1);
    if (/^-(c|lc|command)$/i.test(flags[flags.length - 1]) && flags.slice(0, -1).every((f) => /^-(l|nologo|noprofile|noninteractive)$/i.test(f))) said = argv[argv.length - 1].trim();
  }
  const cd = /^cd (?:"([^"$`]+)"|'([^']+)'|([^\s"'$`;&|]+)) && (?=\S)/.exec(said);
  if (cd && cwd && same(cd[1] ?? cd[2] ?? cd[3], cwd)) said = said.slice(cd[0].length);
  return said;
}
