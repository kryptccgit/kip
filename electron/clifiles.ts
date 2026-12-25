import path from 'node:path';

// What the kip command's launchers say (electron/cli.ts writes them into `dir`, next to kip.mjs). `exe` is this
// app's own program, used when node is not installed.

export function windowsLauncher(dir: string, exe: string): string {
  // cmd reads a batch file in the console's own code page, so an accent in the user's name would break a full path. The
  // path from the script's folder has no user name in it (it is still a full path when the app is on another drive).
  const rel = path.win32.relative(dir, exe);
  const ref = `${path.win32.isAbsolute(rel) ? '' : '%~dp0'}${rel.replace(/%/g, '%%')}`;
  return [
    '@echo off',
    // Looked up by cmd itself first: starting where.exe for it takes longer than the rest of this file.
    'for %%i in (node.exe) do if not "%%~$PATH:i"=="" goto node',
    'where node >nul 2>nul',
    'if errorlevel 1 goto app',
    ':node',
    // As npm's own launchers do: a goto to nowhere ends the batch file before node starts, so Ctrl+C reaches kip alone
    // and cmd does not ask "Terminate batch job (Y/N)?". The rest of the line still runs, and its exit code is kip's.
    'goto #_undefined_# 2>nul || title %COMSPEC% & node "%~dp0kip.mjs" %*',
    ':app',
    // Keeps ELECTRON_RUN_AS_NODE out of the console that ran kip.
    'setlocal',
    'set ELECTRON_RUN_AS_NODE=1',
    `"${ref}" "%~dp0kip.mjs" %*`,
    'exit /b %errorlevel%',
    '',
  ].join('\r\n');
}

const q = (s: string): string => `'${s.replace(/'/g, "'\\''")}'`;

export function shLauncher(dir: string, exe: string): string {
  const script = q(`${dir}/kip.mjs`);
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

/** Windows, for Git Bash and its kind. WSL sees the same folder on its PATH, and its programs can't run this one: said, not failed oddly. */
export function bashLauncher(dir: string, exe: string): string {
  const script = q(`${dir}\\kip.mjs`);
  return [
    '#!/bin/sh',
    'case "$OSTYPE" in msys*|cygwin*) ;; *) echo "This kip is for Windows. From here: cmd.exe /c kip" >&2; exit 5;; esac',
    `if command -v node >/dev/null 2>&1; then exec node ${script} "$@"; fi`,
    `ELECTRON_RUN_AS_NODE=1 exec ${q(exe)} ${script} "$@"`,
    '',
  ].join('\n');
}

/** The project a folder is in: the deepest one whose folder is it or holds it. Windows and macOS do not tell case apart. */
export function projectAt<T extends { path: string }>(projects: T[], dir: string, plat: NodeJS.Platform = process.platform): T | undefined {
  const lib = plat === 'win32' ? path.win32 : path.posix;
  const flat = (s: string): string => (plat === 'linux' ? lib.resolve(s) : lib.resolve(s).toLowerCase());
  const at = flat(dir);
  let best: T | undefined;
  for (const p of projects) {
    if (!p.path) continue;
    const rel = lib.relative(flat(p.path), at);
    if (rel === '..' || rel.startsWith(`..${lib.sep}`) || lib.isAbsolute(rel)) continue;
    if (!best || lib.resolve(p.path).length > lib.resolve(best.path).length) best = p;
  }
  return best;
}

/**
 * Windows: put `dir` on the person's own PATH, or take it off. Read and written as it is stored: .NET's own call hands
 * back %USERPROFILE%\\bin filled in, and saving that would fix every such entry to today's value.
 */
export function pathScript(dir: string, on: boolean, key = 'Environment'): string {
  const d = dir.replace(/'/g, "''");
  return [
    "$ErrorActionPreference='Stop'",
    `$k=[Microsoft.Win32.Registry]::CurrentUser.CreateSubKey('${key}')`,
    "$p=[string]$k.GetValue('Path','','DoNotExpandEnvironmentNames')",
    "$kind=if ($k.GetValueNames() -contains 'Path') { $k.GetValueKind('Path') } else { [Microsoft.Win32.RegistryValueKind]::ExpandString }",
    `$d='${d}'`,
    "$had=@($p -split ';' | Where-Object { $_.TrimEnd('\\') -eq $d }).Count -gt 0",
    on
      ? "if (-not $had) { $k.SetValue('Path', $(if ($p) { $p.TrimEnd(';') + ';' + $d } else { $d }), $kind) }"
      : "if ($had) { $k.SetValue('Path', (@($p -split ';' | Where-Object { $_.TrimEnd('\\') -ne $d }) -join ';'), $kind) }",
    // Setting any variable through .NET tells Windows to hand new terminals the new PATH.
    `if ($had -ne $${on}) { [Environment]::SetEnvironmentVariable('KIP_PATH_CHANGED','1','User'); [Environment]::SetEnvironmentVariable('KIP_PATH_CHANGED',$null,'User') }`,
  ].join('; ');
}
