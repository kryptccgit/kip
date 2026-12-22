// Linked computers: what a look at another computer turns into for the person (shared/linked.ts).
import assert from 'node:assert/strict';
import test from 'node:test';
import { cardName, farNews, farSay, farThreads, marksOf, named, sameComputer, type FarThread } from '../shared/linked';

const t = (status: string, more: Partial<FarThread> = {}): FarThread => farThreads([{ id: 'abcdef12', title: 'Fix it', status, line: 'x', yours: true, ...more }])[0];

test('the first look at a computer is not news', () => assert.deepEqual(farNews(undefined, [t('done')]), []));
test('a job that started and ended between two looks is told', () => assert.equal(farNews({}, [t('done')])[0].what, 'done'));
test('each change is told once', () => {
  const steps = ['working', 'needs', 'needs', 'working', 'done', 'done', 'working', 'failed'];
  let marks = {};
  const out = steps.map((s) => {
    const now = [t(s)];
    const n = farNews(marks, now).map((x) => x.what).join();
    marks = marksOf(now);
    return n;
  });
  assert.deepEqual(out, ['', 'needs', '', '', 'done', '', '', 'failed']);
});
test('a second turn that ended between looks is told by its count', () => {
  assert.equal(farNews({ abcdef12: { s: 'done', n: 1 } }, [t('done', { ends: 2 })]).length, 1);
  assert.equal(farNews({ abcdef12: { s: 'done', n: 2 } }, [t('done', { ends: 2 })]).length, 0);
});
test('stopped there, and threads that are not from here', () => {
  assert.equal(farNews({ abcdef12: { s: 'working' } }, [t('idle')])[0].what, 'stopped');
  assert.deepEqual(farNews({}, [t('done', { yours: false })]), []);
});
test('what another computer sends is checked', () => {
  assert.deepEqual(farThreads('no'), []);
  assert.deepEqual(farThreads([{ id: '../x' }, null, 4]), []);
  const x = farThreads([{ id: 'abcdef12', title: 'a\nb\x07', status: 'rm', line: 'y'.repeat(999) }])[0];
  assert.deepEqual([x.title, x.status, x.line.length, x.yours], ['a b', 'idle', 300, false]);
});
test('words for people', () => {
  assert.deepEqual(farSay('Big desktop', { id: 'a', title: 'Fix it', what: 'needs', line: 'Run: npm test' }), { title: 'Big desktop needs you', body: 'Fix it: Run: npm test' });
  assert.equal(cardName('ANGLE (NVIDIA, NVIDIA GeForce RTX 3080 (0x00002206) Direct3D11 vs_5_0 ps_5_0, D3D11)'), 'NVIDIA GeForce RTX 3080');
  assert.equal(cardName('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'), 'Apple M2');
  assert.equal(cardName('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)'), '');
});
test('a computer is known by its host, also after its port changed', () => {
  const list = [{ id: 'a', address: '100.70.0.1:47951' }, { id: 'b', address: '100.70.0.12:47951' }, { id: 'c', address: '' }];
  assert.deepEqual(sameComputer(list, '100.70.0.1:50000').map((p) => p.id), ['a']);
  assert.deepEqual(sameComputer(list, '100.70.0.1:50000', true), []);
  assert.deepEqual(sameComputer(list, ''), []);
});
test('two computers of one name are not guessed between', () => {
  const p = (id: string, name: string, address: string) => ({ id, name, address });
  const list = [p('a', 'Laptop', '100.70.0.1:47951'), p('b', 'laptop', '100.70.0.2:47951'), p('c', 'Laptop big', '100.70.0.3:47951')];
  const said = named(list, 'laptop');
  assert.ok(typeof said === 'string' && said.startsWith('More than one') && said.includes('100.70.0.2:47951'));
  assert.equal(named(list, '100.70.0.2:47951'), list[1]);
  assert.equal(named(list, 'big'), list[2]);
  assert.match(String(named(list, 'phone')), /^No linked/);
});
