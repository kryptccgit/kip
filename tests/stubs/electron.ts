// What the tested modules read from electron: a data folder of the test's own, and an app that is not installed.
import os from 'node:os';
import path from 'node:path';

const data = process.env.KRYPT_TEST_DATA || path.join(os.tmpdir(), 'krypt-test-data');

export const app = {
  isPackaged: false,
  getPath: (_name: string): string => data,
  // As with --user-data-dir: datadir.ts leaves the folder alone.
  commandLine: { hasSwitch: (_name: string): boolean => true },
  getVersion: (): string => '0.0.0-test',
};
/** No keychain in a test: nothing is saved and nothing is read. */
export const safeStorage = { isEncryptionAvailable: (): boolean => false };

export const net = {};
// Named by modules a test bundles without using what they show or capture.
export const BrowserWindow = {};
export const protocol = {};
export const session = {};
export const screen = {};
export const nativeImage = {};
export const desktopCapturer = {};
export const globalShortcut = {};
export const shell = {};
