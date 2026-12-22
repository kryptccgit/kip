// What the tested modules read from electron: a data folder of the test's own, and an app that is not installed.
import os from 'node:os';
import path from 'node:path';

const data = process.env.KRYPT_TEST_DATA || path.join(os.tmpdir(), 'krypt-test-data');

export const app = {
  isPackaged: false,
  getPath: (_name: string): string => data,
  getVersion: (): string => '0.0.0-test',
};
/** No keychain in a test: nothing is saved and nothing is read. */
export const safeStorage = { isEncryptionAvailable: (): boolean => false };

export const net = {};
