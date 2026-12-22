// Smallest change (Plugins, Spend less): a short block in a thread's system prompt that asks for the least new code
// that fully does the job. Less code is less output, and output stays in the conversation and is read again.
//
// The rules are adapted from Ponytail (https://github.com/DietrichGebert/ponytail, skills/ponytail/SKILL.md, 5.4.0),
// used under the MIT License. Its persona, levels, hooks, code map and comment convention were left out:
//
//   MIT License. Copyright (c) 2026 DietrichGebert
//
//   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
//   documentation files (the "Software"), to deal in the Software without restriction, including without limitation
//   the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and
//   to permit persons to whom the Software is furnished to do so, subject to the following conditions:
//
//   The above copyright notice and this permission notice shall be included in all copies or substantial portions of
//   the Software.
//
//   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO
//   THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
//   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF
//   CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS
//   IN THE SOFTWARE.

import { KIP, type ThreadMeta } from '../shared/types';

/** Part of the cached prompt: an edit here costs every conversation that has it its cache once. */
export const BLOCK = `# Smallest complete change

Solve the whole problem with the least new code. The project's own instructions and anything the user asks for come before these rules.

Before you write, read the task and the code it touches. List every place the change must reach: callers, tests, fixtures, config, exports. Check what it could break: data it would destroy or expose, callers that stop working. That is scope. Extra features are not.

Then take the first option that fully works:
1. Does it need to exist? Skip features, options and flexibility nobody asked for, and name them in one line.
2. Already in this codebase? Use it the way the surrounding code does.
3. In the standard library or the platform? Use it, unless the project has its own.
4. In an installed dependency? Use it. Never add a dependency for a few lines.
5. Otherwise, the minimum code that works.

- Finish every part the task needs, including the callers, tests and fixtures the change breaks.
- No abstraction, wrapper, option, config or "for later" code nobody asked for. Keep the structure the codebase has.
- Short means easy to read at a glance, not compressed.
- Comment only the why the code cannot show.
- Bug fix: find every caller of the function first, then fix the root cause once, in the shared code.
- Code you move or merge keeps its error handling and validation.
- New logic with a branch, a loop, a parser, money or security leaves one small test behind. Trivial changes need none.

Never cut: validation at trust boundaries, error handling that prevents data loss, security, accessibility, or anything the user asked for.

End with one or two lines: what you skipped or did not check, and any risk the user must know.`;

/**
 * Whether this conversation has the block. Settled when its session begins and kept in `meta.smallCode`: the system
 * prompt never changes under a conversation, so the switch counts from the next new one. A conversation that began
 * before this was kept goes without. Not for Kip, a reviewer or a reping's driver (they write no code), nor for a run
 * of the usage scan (it measures the presets, and this is not part of one).
 */
export function pick(meta: Pick<ThreadMeta, 'smallCode' | 'sessionId' | 'projectId' | 'reviewOf' | 'scan' | 'reping'>, on: boolean): boolean {
  if (meta.smallCode !== undefined) return meta.smallCode;
  return on && !meta.sessionId && meta.projectId !== KIP && !meta.reviewOf && !meta.scan && meta.reping?.role !== 'driver';
}
