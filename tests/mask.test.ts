import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dots, finder, listed, maskParts, namesOf } from '../shared/mask';

const find = finder(namesOf(['jdoe', 'JDOE-PC', 'Jane Doe']), listed('Acme, Oak Street'));
const hide = (s: string): string => dots(s, find(s));

test('a prompt, a path and a name are hidden, and the length stays', () => {
  assert.equal(hide('PS C:\\Users\\jdoe\\work>'), 'PS C:\\Users\\••••\\work>');
  assert.equal(hide('/home/someone/x'), '/home/•••••••/x');
  assert.equal(hide('C--Users-jdoe-Desktop'), 'C--Users-••••-Desktop');
  assert.equal(hide('jdoe-pc\\jdoe'), '•••••••\\••••');
  assert.equal(hide('by jane doe at Acme, Oak Street'), 'by •••• ••• at ••••, ••• ••••••');
  assert.equal(hide('jdoes are not jdoe2'), 'jdoes are not jdoe2');
});
test('mail, addresses on the network, numbers and keys are hidden', () => {
  for (const s of ['a.b+c@mail.co.uk', '192.168.1.20', '100.101.1.2', 'aa:bb:cc:dd:ee:ff', 'fe80::1c2b:9aff', '+1 555 010 2030', 'ghp_abcdefghijklmnop1234', `sk-ant-${'x'.repeat(20)}`, `AIza${'b'.repeat(30)}`]) assert.match(hide(`x ${s} y`), /^x [•\s]+ y$/, s);
});
test('what says nothing about anybody stays', () => {
  for (const s of ['http://127.0.0.1:5173', 'C:\\Users\\Public\\x', 'D:\\data\\home\\Scratch', 'src/home/index.ts', 'git@github.com', 'version 1.2.3', '12:30:45', 'Kip Agent', '10% of 200k, 1,234 tokens', 'task-list_of-things', '+12 -3']) assert.equal(hide(s), s, s);
  assert.deepEqual(namesOf(['admin', 'Krypt', 'ab', '', null]), []);
});
test('a name cut up by colours or by the end of a row is still found', () => {
  assert.deepEqual(maskParts([['C:\\Users\\jd', 'oe', '>']], find), [['C:\\Users\\••', '••', '>']]);
  assert.deepEqual(maskParts([['see jd'], ['oe now']], find), [['see ••'], ['•• now']]);
  // Joined, the row before would hide where the name starts.
  assert.deepEqual(maskParts([['abc'], ['jdoe>']], find), [['abc'], ['••••>']]);
  assert.deepEqual(maskParts([['ok', 'jdoe']], find), [['ok', '••••']]);
});
