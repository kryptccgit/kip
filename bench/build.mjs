// node bench/build.mjs <task id> <dest dir>
// Copies the fixture into an empty folder and applies the task. Nothing about
// the task itself (prompt, answer, hidden tests) goes into the folder.
import { findTask, materialize, resolve } from './lib.mjs';

const [id, dest] = process.argv.slice(2);
if (!id || !dest) {
  console.error('usage: node bench/build.mjs <task id> <dest dir>');
  process.exit(2);
}
try {
  materialize(findTask(id), resolve(dest));
} catch (error) {
  console.error(`build failed: ${error.message}`);
  process.exit(1);
}
