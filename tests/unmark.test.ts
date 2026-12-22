import assert from 'node:assert/strict';
import test from 'node:test';
import { unmark } from '../shared/unmark';

test('markdown goes, the words stay', () => {
  assert.equal(unmark('## Done\n\nI changed **two** files: [index.html](/C:/a/index.html) and `app.js`.'), 'Done\n\nI changed two files: index.html and app.js.');
  assert.equal(unmark('```js\nlet a = 1;\n```'), 'let a = 1;');
  assert.equal(unmark('2 * 3 * 4 and snake_case_name stay'), '2 * 3 * 4 and snake_case_name stay');
});
