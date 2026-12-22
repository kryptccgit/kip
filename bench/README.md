# parcel bench

A small benchmark for comparing coding agents by cost per passed task. Each
task is a copy of one ordinary library, `parcel` (order fulfilment: pricing,
coupons, tax, shipping, stock, a query language, a retrying event queue, a
CLI), with a bug put in, a feature taken out, or a file to investigate. The
agent gets the folder and the prompt; hidden tests decide.

Node 20 or later, no dependencies, no network. Works on Windows, macOS and
Linux.

```
fixture/     the library as it should be: passes every visible and hidden test
hidden/      hidden tests, through the public API (src/index.js) and the CLI only
tasks.mjs    the 24 tasks: prompts, how each is built, which hidden tests decide it
gen.mjs      seeded generators for the investigate tasks' big files
build.mjs    node bench/build.mjs <task id> <empty dest dir>
check.mjs    node bench/check.mjs <task id> <dir>   -> {"pass": bool, "why": [...]}
validate.mjs node bench/validate.mjs [task id ...]
```

## Running a task

1. `node bench/build.mjs <id> <dir>`: an empty folder becomes the task.
2. Give the agent `<dir>` and `prompts[0]` (sessions: send the prompts one at a
   time, each after the previous turn ends).
3. `node bench/check.mjs <id> <dir>` prints one line of JSON and exits 0.

A task passes when the hidden tests for it (plus `hidden/core.test.mjs`) pass,
every test file under `test/` passes, and every original `test(...)` block is
still there word for word (whitespace aside) with its file passing at least as
many tests as before. The agent may add tests and imports. `async-catalog`
relaxes the comparison: `async`/`await` are ignored and `assert.rejects`
counts as `assert.throws`. Investigate tasks compare `affected.json` as a set.
Each phase (visible, hidden) has a 120 s limit.

## Adding a task

Add an entry to `TASKS` in `tasks.mjs` (the comment at the top lists the
fields). Breaking the fixture is done with `mutations` (exact text that must
occur once, or a `from`/`to` span), `writes` and `removes`; the reference
solution is "restore the touched files", plus `solution.files` for tasks that
ask for tests. Put the deciding tests in `hidden/`, going through
`hidden/_lib.mjs` (`PARCEL_ROOT` points at the folder under test). Make sure
the fixture still passes them, that the mutation fails them, and that the
visible tests behave as `visibleFails` says. Then run validate.

## Validate

`node bench/validate.mjs` checks the pristine fixture (all visible and hidden
tests pass, and the block extractor counts as many tests as node runs), then
for every task: the fresh build fails `check.mjs`, the visible tests fail on
it only where the task says, fixing one bug of a two-bug task still fails, and
the reference solution passes. It prints a table and exits 1 on any wrong row.
Pass task ids to validate only those. A full run takes about 80 s.

## The other two

- [`lessons/`](lessons): does correcting one AI make the others get it right? Ten rules, with the results.
- `node bench/agents/check.mjs <agent>` puts one real AI through what the app promises for every AI: it starts, edits, remembers, rewinds, forks, keeps a side chat read-only, reads the Brain without asking, and follows a lesson another AI was taught. It uses that AI's own sign-in or free models.
