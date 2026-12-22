// Where the app keeps its data. It was called Krypt Agent until 2026-12-22 (and Krypt Kip for that afternoon), and
// Electron names the data folder after the app: renamed, an install would open empty, with its threads, keys and linked
// computers left in the old folder. So an install that has an old folder keeps it, and a new one gets the new name. A folder given on the command line
// (--user-data-dir, every test copy) is left alone.
// Imported first in main.ts: the single-instance lock and every path in the app come from this folder.
import fs from 'node:fs';
import path from 'node:path';
import { app } from 'electron';
import { testEnv } from './testenv';

// Windows looks for a program by its bare name in the working folder before the PATH, so a project with a git.exe or
// npx.cmd in it would have that run. Set here because everything the app starts comes after this file. The commands a
// person wrote themselves run without it (envvars.ownCommand): "gradlew build" works in a shell.
if (process.platform === 'win32') process.env.NoDefaultCurrentDirectoryInExePath ??= 'kip';

export const APP = 'Kip Agent';
export const OLD_APPS = ['Krypt Agent', 'Krypt Kip'];

/** `root/Krypt Agent` (or another earlier name) when it is there already, else `root/Kip Agent`. */
export const appFolder = (root: string): string => [...OLD_APPS, APP].map((n) => path.join(root, n)).find((d) => fs.existsSync(d)) ?? path.join(root, APP);

const fake = testEnv('KRYPT_APPDATA_TEST');
if (fake) app.setPath('appData', fake);
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const dir = appFolder(app.getPath('appData'));
  fs.mkdirSync(dir, { recursive: true });
  app.setPath('userData', dir);
  app.setPath('sessionData', dir);
}
