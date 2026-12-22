// Kip Brain's notes as text (shared/brain.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filesIn, findNotes, cleanTitle, field, join, linksIn, noteAsk, projectFolder, rank, relink, resolve, resolver, showLinks, split } from '../shared/brain';

test('a title is safe as a file name and inside a link', () => {
  assert.deepEqual(['../../evil', 'a/b: c?', '...', 'CON', 'x'.repeat(200), ' Why [it] #fails. '].map(cleanTitle), ['evil', 'a b c', '', 'CON note', 'x'.repeat(100), 'Why it fails']);
});
test('frontmatter somebody else wrote stays', () => {
  const { head, body } = split('---\r\ntags: [a, b]\r\nby: "Kip"\r\n---\r\n\r\nHello\r\n');
  assert.equal(body, 'Hello\n');
  assert.equal(field(head, 'by'), 'Kip');
  assert.equal(join(head, { by: 'An agent', thread: 'Say "hi": now' }, 'New'), '---\ntags: [a, b]\nby: "An agent"\nthread: "Say \\"hi\\": now"\n---\n\nNew\n');
  assert.equal(field(split(join(head, { thread: 'Say "hi": now' }, 'x')).head, 'thread'), 'Say "hi": now');
  assert.deepEqual(split('no front\n---\nrule'), { head: '', body: 'no front\n---\nrule' });
});
test('links are found, and not inside code', () => {
  assert.deepEqual(linksIn('See [[Deploys]] and [[Deploys|there]], [[A/B#part]] `[[no]]`\n```\n[[never]]\n```'), ['Deploys', 'A/B']);
});
test('a rename moves the links and keeps their label', () => {
  assert.equal(relink('[[Old]] [[Old#x|label]] [[Other]] `[[Old]]`', (t) => t === 'Old', 'New'), '[[New]] [[New#x|label]] [[Other]] `[[Old]]`');
});
test('links show as links, brackets and all', () => {
  assert.equal(showLinks('[[Why (x)|why]]'), '[why](brain:Why%20%28x%29)');
});
const n = (id: string, body = '') => ({ id, title: id.split('/').pop()!, folder: id.split('/').slice(0, -1).join('/'), body });
test('a link means the note in its own folder first', () => {
  const all = [n('A/Setup'), n('B/Setup')];
  assert.equal(resolve('setup', all, 'B')?.id, 'B/Setup');
  assert.equal(resolve('A/Setup', all, 'B')?.id, 'A/Setup');
  assert.equal(resolve('gone', all), undefined);
  assert.equal(resolve('Trap: old Node?', [n('A/Trap old Node')])?.id, 'A/Trap old Node');
});
test('search: the title counts for more, word endings match, common words do not', () => {
  const all = [n('p/How it deploys', 'Push to main, Vercel does it.'), n('p/Tests', 'Run the tests before deploying.'), n('p/Colors', 'Purple.')];
  assert.deepEqual(rank(all, 'fix the deploy please').map((h) => h.note.title), ['How it deploys', 'Tests']);
  assert.deepEqual(rank(all, 'please fix this file'), []);
});

test('files a note names: paths in the project only', () => {
  assert.deepEqual(filesIn('See `src/a.ts:12`, `./src/b.test.ts`, `src\\c.ts`, `../../x/y.ts`, `C:/x/y.ts`, `npm run dev`, `main`, `https://a.b/c.html`, src/no.ts'), ['src/a.ts', 'src/b.test.ts', 'src/c.ts']);
});

test('a note is taken as the AI meant it', () => {
  assert.deepEqual(noteAsk({ title: 'Deploy port' }, 'shop'), { title: 'Deploy port', about: 'project' });
  assert.deepEqual(noteAsk({ title: 'shop/Deploy port', about: 'shop deploy server port' }, 'shop'), { title: 'Deploy port', about: 'project' });
  assert.deepEqual(noteAsk({ about: 'deploy server port' }, 'shop'), { title: 'deploy server port', about: 'project' });
  assert.deepEqual(noteAsk({ title: 'Short answers', about: 'User' }, 'shop'), { title: 'Short answers', about: 'user' });
  assert.deepEqual(noteAsk({ title: 'You/Short answers' }, 'shop'), { title: 'Short answers', about: 'user' });
  assert.equal(noteAsk({ title: 'src/cart notes' }, 'shop').title, 'src/cart notes');
  assert.equal(noteAsk({ about: 'project' }, 'shop').title, '');
});
test('the person\'s search reads the whole note', () => {
  const all = [n('You/Dog', `${'He likes long walks. '.repeat(20)}The vet is called Zanzibar.`), n('You/Cat', 'Sleeps.')];
  assert.deepEqual(findNotes(all, ' zanziBAR '), ['You/Dog']);
  assert.deepEqual(findNotes(all, 'walking'), ['You/Dog'], 'another ending of a word');
  assert.deepEqual(findNotes(all, 'parrot'), []);
  assert.deepEqual(findNotes(all, '  '), []);
});
test('one resolver answers for every link as a single look does', () => {
  const all = [n('A/Setup'), n('B/Setup'), n('B/Trap old Node'), n('C/trap old node')];
  const find = resolver(all);
  assert.equal(find('setup'), all[0]);
  assert.equal(find('setup.md', 'B'), all[1]);
  assert.equal(find('b/setup', 'A'), all[1]);
  assert.equal(find('Trap: old Node?', 'C'), all[3]);
  assert.equal(find('Trap: old Node?'), all[2]);
  assert.equal(find('gone'), undefined);
});
test('a project added again finds its notes', () => {
  const same = (a: string, b: string): boolean => a === b;
  const here = (...ids: string[]) => (id: string): boolean => ids.includes(id);
  const f = { projects: { old: 'MyApp' }, paths: { old: '/w/MyApp' } };
  assert.equal(projectFolder(f, { id: 'old', name: 'Renamed', path: '/w/MyApp' }, here('old'), same), 'MyApp');
  assert.equal(projectFolder(f, { id: 'new', name: 'MyApp', path: '/w/MyApp' }, here('new'), same), 'MyApp');
  assert.equal(projectFolder(f, { id: 'new', name: 'MyApp', path: '/other/MyApp' }, here('new'), same), 'MyApp 2', 'another project of that name');
  const before = { projects: { old: 'MyApp' }, paths: {} };
  assert.equal(projectFolder(before, { id: 'new', name: 'MyApp', path: '/w/MyApp' }, here('new'), same), 'MyApp', 'from before paths were kept');
  assert.equal(projectFolder(before, { id: 'new', name: 'MyApp', path: '/w/MyApp' }, here('new', 'old'), same), 'MyApp 2', 'still in use');
  assert.equal(projectFolder({ projects: {}, paths: {} }, { id: 'x', name: 'You', path: '/w/You' }, here('x'), same), 'You 2');
});
