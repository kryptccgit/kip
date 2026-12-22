# Does a correction to one AI reach the others?

Kip Agent's claim is: correct it once, and every AI you use gets it right next time. This is the test of it.

Ten house rules nobody could read off the project ("every new command also gets a number in `registry/ORDER.md` and a voice file"). For each rule, in a small made-up project:

1. Every AI does two tasks of that kind with nobody corrected.
2. Claude is asked for something similar, gets it wrong or half done, and is corrected in one message. The app writes its own lesson from that. Nobody edits it.
3. Every AI does the same two tasks again, each in a new thread, in the project as it was at the start.

A try passes only when every part of the rule is there. A script looks at the files; no AI judges.

## Results

| AI | Nobody corrected | After one correction to Claude | No answer |
|---|---|---|---|
| Claude (Sonnet 5.6) | 0 of 20 | 19 of 20 | 0 |
| Codex (gpt-6.3-astra) | 0 of 20 | 19 of 19 | 1 |
| OpenCode, on its free models | 0 of 16 | 11 of 12 | 12 |
| Kip Agent's own free models | 0 of 7 | not measured | 4 |

A try with no answer counts for neither side. Codex and Claude each stopped once to ask what a new setting was for, as the lesson told them to when a name is unclear: Claude's ended there and counts as a miss, Codex waited for a reply that never came. The free services ran out of free use part way: OpenCode did eight rules without the lesson, and six with it.

Raw data, lessons included: [results/](results).

## What this does not show

- The projects are tiny and the rules are made up. Real work is messier, and nobody has measured that yet.
- The lesson was set to "Always use it". Normally a new lesson is held back from one thread in three, to find out whether it helps.
- "With the lesson" is everything the app does after a correction. Claude often also writes a note of its own in the Brain, and other AIs read that too.
- One run per task. The tasks come right after the correction, not weeks later.
- A first OpenCode run of four rules is not counted: the app's loop guard was stopping it by mistake (4 of 7 with the lesson, 0 of 7 without). It was fixed and the run repeated. After these runs the matching of lessons to messages was widened because of OpenCode's one miss, and has not been measured again.
- An earlier trial of two rules is not counted. It showed that lessons were not being handed over (fixed before these runs) and that its "without" half could read the agent's own note.

## Run it yourself

It drives a hidden copy of the app on an empty data folder, with the sign-ins on your computer, and spends your plans.

```
npm install
npm run build
node bench/lessons/validate.mjs                                  the graders themselves
node bench/lessons/run.mjs mine.json --ai=claude,codex           both, all ten rules
node bench/lessons/run.mjs mine.json --rules=command --ai=codex --teach=codex
```
