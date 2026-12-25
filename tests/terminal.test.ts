import test from 'node:test';
import assert from 'node:assert/strict';
import { answered } from '../electron/terminal';

test('a terminal shown again is not asked again what it is', () => {
  assert.equal(answered('\x1b[1t\x1b[c\x1b[?1004hPS> \x1b[6n\x1b[5n\x1b]11;?\x07\x1b[>0q\x1b[?2026$pok'), '\x1b[1t\x1b[?1004hPS> ok');
  const kept = '\x1b[31mred\x1b[0m \x1b[2J\x1b[10;5H\x1b[K\x1b]0;title\x07[c] 6n';
  assert.equal(answered(kept), kept);
});
