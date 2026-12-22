// Empty-variable guard: a recursive delete whose path is built from a variable becomes a delete of
// the root, the home folder or everything here when that variable is empty or unset
// (rm -rf "$DIR"/* is rm -rf /* with DIR empty). Such a call is refused before it runs, with the
// way to write it so an empty value fails instead. The agent rewrites it and carries on.
//
// This reads the command line only: it can't know what a variable holds. It is for the plain cases
// (a variable at the start of a path, or right after the root or home), and it lets through any
// variable written so that empty fails (${X:?}), given a default, set to a plain value in the same
// line, or tested first.

/** Variables that are always set in the shell an agent runs, so never empty in a path. */
const SET = new Set(['HOME', 'PWD', 'USER', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'TEMP', 'TMP', 'SYSTEMROOT', 'WINDIR', 'PROGRAMDATA', 'PROGRAMFILES', 'PSSCRIPTROOT', 'PSHOME']);

/** A word of the line, with what it reads as when every maybe-empty variable is empty, and the variables that made the difference. */
interface Word {
  raw: string;
  empty: string;
  full: string;
  vars: string[];
}

/**
 * Commands of a line: split at ; & | and new lines outside quotes (bash: at a subshell's ( and ) too). Quotes and bash
 * `…` are kept in the words. `scope` names the subshell a command runs in ("" outside any, "1.3" in the third inside the
 * first), so a cd inside ( … ) is not taken to move what runs after it.
 */
function commands(line: string, ps: boolean): { words: string[]; scope: string }[] {
  const out: { words: string[]; scope: string }[] = [];
  const scope: number[] = [];
  let opened = 0;
  let cmd: string[] = [];
  let word = '';
  let q: string | null = null;
  let depth = 0;
  const endWord = (): void => {
    if (word) cmd.push(word);
    word = '';
  };
  const endCmd = (): void => {
    endWord();
    if (cmd.length) out.push({ words: cmd, scope: scope.join('.') });
    cmd = [];
  };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      word += c;
      if (c === q && !(q === '"' && line[i - 1] === (ps ? '`' : '\\'))) q = null;
      continue;
    }
    // Bash `…` (command output) stays one word, like a quote, when it is closed.
    if (c === '"' || c === "'" || (c === '`' && !ps && line[i - 1] !== '\\' && line.indexOf('`', i + 1) > i)) {
      q = c;
      word += c;
      continue;
    }
    // $( ... ) and ${ ... } stay one word.
    if (c === '$' && (line[i + 1] === '(' || line[i + 1] === '{')) {
      depth++;
      word += c + line[++i];
      continue;
    }
    // A ( inside them nests ($((i+1)), $(f (x))), so its ) neither closes them nor splits the line.
    if (depth && c === '(') {
      depth++;
      word += c;
      continue;
    }
    if (depth && (c === ')' || c === '}')) {
      depth--;
      word += c;
      continue;
    }
    if (depth) {
      word += c;
      continue;
    }
    if (c === ';' || c === '|' || c === '&' || c === '\n' || c === '\r' || (ps && (c === '{' || c === '}')) || (!ps && (c === '(' || c === ')') && line[i - 1] !== '\\')) {
      endCmd();
      // A case pattern's lone ) closes nothing: pop() on an empty stack does nothing.
      if (!ps && c === '(' && line[i - 1] !== '\\') scope.push(++opened);
      else if (!ps && c === ')' && line[i - 1] !== '\\') scope.pop();
      continue;
    }
    if (c === ' ' || c === '\t') {
      endWord();
      continue;
    }
    word += c;
  }
  endCmd();
  return out;
}

/** What a word reads as: every maybe-empty variable as empty (`empty`) and as a stand-in name (`full`). */
function expand(raw: string, ps: boolean, known: Map<string, string>, safe: Set<string>): Word {
  let empty = '';
  let full = '';
  const vars: string[] = [];
  let q: string | null = null;
  const put = (e: string, f: string): void => {
    empty += e;
    full += f;
  };
  const variable = (name: string, how: string): void => {
    const key = name.toUpperCase();
    const val = known.get(key);
    const bare = key.replace(/^ENV:/, '');
    if (SET.has(bare)) {
      // Never empty: home is home, the working folder is here, the rest are folders of the person's own.
      const v = bare === 'HOME' || bare === 'USERPROFILE' ? '~' : bare === 'PWD' ? '.' : bare === 'USER' ? 'user' : `~/${name}`;
      return put(v, v);
    }
    // ${X:?} and ${X?} fail when empty; a default fills it; a variable tested first or set to a plain value in this line is known.
    if (/^:?\?/.test(how)) return put(`<${name}>`, `<${name}>`);
    const dflt = /^:?[-=](.*)$/s.exec(how);
    if (dflt && dflt[1].trim()) return put(dflt[1], dflt[1]);
    if (val) return put(val, val);
    if (safe.has(key)) return put(`<${name}>`, `<${name}>`);
    vars.push(name);
    put('', `<${name}>`);
  };
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (q === "'") {
      if (c === "'") q = null;
      else put(c, c);
      continue;
    }
    if (!q && (c === '"' || c === "'")) {
      q = c;
      continue;
    }
    if (q === '"' && c === '"') {
      q = null;
      continue;
    }
    if (c === '$') {
      const rest = raw.slice(i + 1);
      let m: RegExpExecArray | null;
      if ((m = /^\{([A-Za-z_][\w]*|env:[\w]+)([^}]*)\}/i.exec(rest))) {
        variable(m[1], m[2]);
        i += m[0].length;
        continue;
      }
      if (rest.startsWith('(')) {
        // A command's output can be empty (a failed git rev-parse, a find that matched nothing).
        let d = 0;
        let j = 0;
        for (; j < rest.length; j++) {
          if (rest[j] === '(') d++;
          else if (rest[j] === ')' && --d === 0) break;
        }
        vars.push(`$${rest.slice(0, Math.min(j + 1, 60))}`);
        put('', '<output>');
        i += j + 1;
        continue;
      }
      if ((m = (ps ? /^(env:[A-Za-z_]\w*|[A-Za-z_]\w*)/i : /^([A-Za-z_]\w*|[0-9@*])/).exec(rest))) {
        variable(m[1], '');
        i += m[0].length;
        continue;
      }
    }
    if (c === '`' && !ps) {
      const j = raw.indexOf('`', i + 1);
      if (j > i) {
        vars.push(raw.slice(i, Math.min(j + 1, i + 40)));
        put('', '<output>');
        i = j;
        continue;
      }
    }
    put(c, c);
  }
  return { raw, empty, full, vars };
}

/** What a path takes in: everything at the root, in the home folder, here, or a top-level folder. Null when it is narrower. */
function wide(p: string): string | null {
  const s = p.replace(/\\/g, '/').trim();
  if (!s) return null;
  const parts = s.split('/').filter((x) => x && x !== '.');
  // Globs at the end mean "what is inside".
  while (parts.length && /^[*?]+$|^\.\*$/.test(parts[parts.length - 1])) parts.pop();
  if (s.startsWith('~')) {
    const rest = parts.slice(1);
    return rest.length === 0 ? 'your home folder' : rest.length === 1 ? `${rest[0]} in your home folder` : null;
  }
  const drive = /^[A-Za-z]:/.test(s);
  if (s.startsWith('/') || drive) {
    const rest = drive ? parts.slice(1) : parts;
    if (rest.length === 0) return drive ? `the whole ${s.slice(0, 2)} drive` : 'the root of the drive';
    if (rest.length === 1) return `the top-level folder ${drive ? s.slice(0, 2) : ''}/${rest[0]}`;
    return null;
  }
  // Relative: only a bare glob ("*", "./*") takes in everything here; an empty word deletes nothing.
  return /^(\.\/)*[*?]+$/.test(s) || s === '.' || s === './' ? 'everything in the working folder' : null;
}

/** Names this line checks before it deletes: [ -n "$X" ], test -z $X, if ($X), IsNullOrEmpty($X), : "${X:?}". */
function tested(line: string): Set<string> {
  const out = new Set<string>();
  const add = (re: RegExp): void => {
    for (const m of line.matchAll(re)) out.add(m[1].toUpperCase());
  };
  add(/(?:\[\[?|\btest)\s+-[nz]\s+"?\$\{?([A-Za-z_]\w*)/g);
  add(/\$\{([A-Za-z_]\w*):?\?/g);
  add(/\bif\s*\(\s*-not\s+\$((?:env:)?[A-Za-z_]\w*)\s*\)/gi);
  add(/\bif\s*\(\s*!?\s*\$((?:env:)?[A-Za-z_]\w*)\s*\)/gi);
  add(/IsNullOr(?:Empty|WhiteSpace)\(\s*\$((?:env:)?[A-Za-z_]\w*)\s*\)/gi);
  add(/\$((?:env:)?[A-Za-z_]\w*)\s+-(?:eq|ne)\s+(?:\$null|''|"")/gi);
  return out;
}

/** Plain values set in this line: X=build (bash), $x = 'build' (PowerShell). */
function assigned(line: string, ps: boolean): Map<string, string> {
  const out = new Map<string, string>();
  const re = ps ? /\$((?:env:)?[A-Za-z_]\w*)\s*=\s*(?:'([^'$]+)'|"([^"$`]+)"|([\w.\/\\:-]+))/gi : /(?:^|[\s;&|(])(?:export\s+|local\s+)?([A-Za-z_]\w*)=(?:'([^']+)'|"([^"$`]+)"|([\w.\/~:-]+))/g;
  for (const m of line.matchAll(re)) {
    const v = m[2] ?? m[3] ?? m[4] ?? '';
    if (v.trim()) out.set(m[1].toUpperCase(), v);
  }
  return out;
}

const PS_REMOVE = /^(remove-item|rm|del|erase|rd|rmdir|ri)$/i;

/** The reason to refuse this shell call, or null. tool: Bash or PowerShell. */
export function check(tool: string, command: string): string | null {
  if (!command || command.length > 20_000 || !/[$`]/.test(command)) return null;
  const ps = tool === 'PowerShell';
  const safe = tested(command);
  const known = assigned(command, ps);
  // cd $X with X empty goes home in bash, and a relative delete after it then runs there.
  let cdTo: string | null = null;
  let cdScope = '';
  for (const c of commands(command, ps)) {
    let words = c.words;
    // A cd made inside a subshell ended with it.
    if (cdTo && cdScope && c.scope !== cdScope && !c.scope.startsWith(`${cdScope}.`)) cdTo = null;
    // Bash: then rm, do rm, ! rm, { rm, sudo rm, X=1 rm, in any mix, all run rm.
    while (words.length && !ps && (/^(then|do|else|elif|if|while|until|!|\{|sudo|command|builtin|exec|nohup|time|env)$/.test(words[0]) || /^[A-Za-z_]\w*=/.test(words[0]))) words = words.slice(1);
    if (!words.length) continue;
    const verb = words[0].replace(/^['"]|['"]$/g, '');
    if (!ps && verb === 'cd') {
      // cd with an empty word goes home (unquoted) or stays put (quoted): either way not where the delete meant to run.
      const w = words.length === 2 ? expand(words[1], ps, known, safe) : null;
      cdTo = w && w.vars.length && !w.empty.trim() ? w.vars[0] : null;
      cdScope = c.scope;
      continue;
    }
    let recursive = false;
    const paths: string[] = [];
    if (!ps && /^(rm|\/bin\/rm|\/usr\/bin\/rm)$/.test(verb)) {
      let opts = true;
      for (const w of words.slice(1)) {
        if (opts && w === '--') {
          opts = false;
          continue;
        }
        if (opts && /^--recursive$/.test(w)) recursive = true;
        else if (opts && /^-[A-Za-z]+$/.test(w)) recursive ||= /[rR]/.test(w);
        else if (!(opts && w.startsWith('--'))) paths.push(w);
      }
    } else if (ps && PS_REMOVE.test(verb)) {
      const args = words.slice(1);
      for (let i = 0; i < args.length; i++) {
        const w = args[i];
        if (/^-r(e(c(u(r(s(e)?)?)?)?)?)?$/i.test(w) || /^\/s$/i.test(w)) recursive = true;
        else if (/^-(path|literalpath|lp)$/i.test(w)) {
          if (args[i + 1]) paths.push(args[++i]);
        } else if (/^-(force|confirm(:\$\w+)?|whatif|q|s|erroraction|ea)$/i.test(w) || /^\/q$/i.test(w)) {
          if (/^-(erroraction|ea)$/i.test(w)) i++;
        } else if (!w.startsWith('-')) paths.push(...w.split(','));
      }
    } else continue;
    if (!recursive) continue;
    for (const p of paths) {
      const w = expand(p, ps, known, safe);
      if (w.vars.length) {
        const what = wide(w.empty);
        // Only when the empty variable is what widens it: a literal wide path is not this guard's business.
        if (what && what !== wide(w.full)) return refuse(tool, w, what);
      }
      if (cdTo && wide(w.empty) === 'everything in the working folder') {
        return `Refused by the app's empty-variable guard: if ${cdTo} is empty or unset, cd does not go where you meant (bash goes to your home folder, or stays here when the word is quoted), and ${verb} ${p} then deletes everything there. Write cd "\${${cdTo}:?}" so an empty value stops the command, or delete by full path.`;
      }
    }
  }
  return null;
}

function refuse(tool: string, w: Word, what: string): string {
  const first = w.vars[0];
  // A command's output can't take ${…:?}: it goes into a variable that is checked.
  if (first.startsWith('$(') || first.startsWith('`')) {
    return `Refused by the app's empty-variable guard: if ${first} prints nothing, ${w.raw} becomes ${w.empty || '(nothing)'}, which deletes ${what}. Put the output in a variable and stop when it is empty (d=${first}; [ -n "$d" ] || exit 1), then delete "\${d:?}/…". Or use the literal path.`;
  }
  const name = first.replace(/^env:/i, '');
  const how =
    tool === 'PowerShell'
      ? `Check it first, in the same command: if (-not $${first}) { throw '${name} is empty' }`
      : `Write it so an empty value stops the command: "\${${name}:?}" instead of "$${name}" (for example rm -rf "\${${name}:?}/"*), or check it first: [ -n "$${name}" ] || exit 1`;
  const named = w.vars.map((v) => `$${v}`);
  return `Refused by the app's empty-variable guard: if ${named.length > 1 ? `${named.slice(0, 3).join(', ')} are` : `${named[0]} is`} empty or unset, ${w.raw} becomes ${w.empty || '(nothing)'}, which deletes ${what}. ${how}. Or use the literal path.`;
}
