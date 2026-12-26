// A frozen app says so in its log, from a thread of its own (electron/watchdog.ts).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import * as watchdog from '../electron/watchdog';

test('a freeze is written while it lasts, and its end too', async () => {
  const dir = fs.mkdtempSync(path.join(process.env.KRYPT_TEST_TMP!, 'dog-'));
  const text = (): string => fs.readdirSync(dir).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('');
  watchdog.start(dir, () => undefined, 40);
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(text(), '', 'nothing while it answers');
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1200);
  assert.match(text(), /ERROR \[freeze\] The app has not answered for \d+ s\. It uses \d+ MB, \d+ MB free/);
  await new Promise((r) => setTimeout(r, 400));
  watchdog.stop();
  assert.match(text(), /answers again/);
});
