import { add } from '../cliseat';
import * as mind from './mind';
import * as see from './see';
import * as work from './work';

// Verbs of the terminal chat beyond the thread itself, a file for each part. Their side in the terminal: resources/kip-x-*.mjs.
export function load(): void {
  for (const m of [mind, work, see]) add(m.verbs);
}
