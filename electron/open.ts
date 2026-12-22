// One door for every link the app opens in the person's browser.
import { shell } from 'electron';
import { testEnv } from './testenv';

/** Opens an address in the real browser. KRYPT_NO_OPEN (development builds) only logs it, so a test never opens a window. */
export function openExternal(url: string): Promise<void> {
  // A browser page and nothing else: never a file, or another program's own link type.
  if (!/^https?:\/\//i.test(url)) return Promise.reject(new Error('Not a web address.'));
  if (testEnv('KRYPT_NO_OPEN')) {
    console.log(`[open] ${url}`);
    return Promise.resolve();
  }
  return shell.openExternal(url);
}

/** Opens a page on this computer the way a double click does. False: nothing opened it. A web page file and nothing else, or it could run a program. */
export async function openPage(file: string): Promise<boolean> {
  if (!/\.html?$/i.test(file)) return false;
  if (testEnv('KRYPT_NO_OPEN')) {
    console.log(`[open] ${file}`);
    return true;
  }
  return !(await shell.openPath(file));
}
