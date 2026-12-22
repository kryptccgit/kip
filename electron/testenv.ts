// Test hooks (KRYPT_*_URL, KRYPT_*_API, KRYPT_*_TEST) point the app at mock
// servers. They work only in a dev run: an installed app never sends keys to
// an address it read from the environment.
import { app } from 'electron';

export function testEnv(name: string): string | undefined {
  if (app.isPackaged) return undefined;
  return process.env[name] || undefined;
}
