import path from 'node:path';

// What the krypt command's launchers say (electron/cli.ts writes them into `dir`, next to krypt.mjs). `exe` is this
// app's own program, used when node is not installed.

export function windowsLauncher(dir: string, exe: string): string {
  // cmd reads a batch file in the console's own code page, so an accent in the user's name would break a full path. The
  // path from the script's folder has no user name in it (it is still a full path when the app is on another drive).
  const rel = path.win32.relative(dir, exe);
  const ref = `${path.win32.isAbsolute(rel) ? '' : '%~dp0'}${rel.replace(/%/g, '%%')}`;
  return [
    '@echo off',
    // Keeps ELECTRON_RUN_AS_NODE (below) out of the console that ran krypt.
    'setlocal',
    'where node >nul 2>nul',
    'if %errorlevel%==0 (',
    '  node "%~dp0krypt.mjs" %*',
    ') else (',
    '  set ELECTRON_RUN_AS_NODE=1',
    `  "${ref}" "%~dp0krypt.mjs" %*`,
    ')',
    'exit /b %errorlevel%',
    '',
  ].join('\r\n');
}

const q = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`;

export function shLauncher(dir: string, exe: string): string {
  const script = q(`${dir}/krypt.mjs`);
  const bin = q(exe);
  return [
    '#!/bin/sh',
    // The full path, not $0's folder: the command is usually run through a link in /usr/local/bin.
    `if command -v node >/dev/null 2>&1; then exec node ${script} "$@"; fi`,
    // An AppImage runs from a mount that is gone once the app quits: then say so with the app-not-running code, not the shell's 127.
    `if [ ! -x ${bin} ]; then echo "Kip Agent isn't running." >&2; exit 5; fi`,
    `ELECTRON_RUN_AS_NODE=1 exec ${bin} ${script} "$@"`,
    '',
  ].join('\n');
}
