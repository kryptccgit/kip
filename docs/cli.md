# The kip command

Any AI you have on in Kip Agent, from your terminal. An installed copy sets it up by itself: open a new terminal and type `kip`. If your system does not find it, Settings, General has the one step left.

## For you

```
kip                                 chat in this folder, any folder
kip "fix the failing test"          the same, with your first message
kip -c                              carry on this folder's last thread
kip -r                              pick a thread to carry on
kip --agent codex "same, on Codex"  pick the AI
kip -p "what does this do"          print the answer and end
git diff | kip "review this"        what you pipe in goes along with it
```

The folder does not have to be a project, and using Kip in it does not make it one. `/project` does, if you want it in the list. Kip Agent starts by itself when it is closed, and every thread is in the app too: `/open` shows it.

You see replies as they are written, edits as a diff, and approve or refuse right there. Leave whenever you like: what is running keeps running.

| Key | Does |
|---|---|
| Enter | send. While it works: goes in with this turn or after it |
| Ctrl+J, or `\` then Enter | a new line |
| Esc | stop it. Twice on an empty box: go back to an earlier message, with or without the files |
| Shift+Tab | the next mode. Full access is picked by name: `/mode full` |
| `/` | commands, and the AI's own commands and skills |
| `@` | name a file |
| `!` | run a shell command yourself. The AI sees what it printed |
| Up, Ctrl+R | earlier messages, search them |
| Ctrl+O | whole outputs and thinking, on and off |
| Alt+V | send the picture on your clipboard |
| Ctrl+C twice | leave |
| Ctrl+G | write the message in your own editor (`VISUAL` or `EDITOR`) |
| Ctrl+T | the AI's plan above the box, on and off |
| Ctrl+Z (Ctrl+_ on Mac and Linux) | undo in the box |
| Tab | what can follow a command, or a path after `!`. On an empty box: carry on this folder's last thread |
| `#` | remember something about you, for every AI |

`/model` changes the AI or the model, also halfway through a conversation. `/help` lists everything. If Kip Agent closes, the chat waits and carries on when it is back, and what you had typed is kept. `kip --plain`, or `KIP_PLAIN=1`, is the chat line by line for screen readers; approvals are answered in the app there.

### Memory

| Command | Does |
|---|---|
| `/memory` | search, change or forget what is remembered. What agents want remembered waits there for your yes |
| `/brain` | search and read your notes. `/brain new` opens your editor, `/brain save` keeps the last reply |
| `/lessons` | what Kip learned from earlier work and whether it helped. Set one to always or off |
| `/past` | old conversations with the coding agents on this computer. Send the gist of one along, or carry it on |
| `/findings` | what this project's threads found out for each other |

What is switched off in Kip Agent stays off here.

### Bigger jobs

| Command | Does |
|---|---|
| `/goal <what done looks like>` | keep going until it is true. `check: npm test` lets a command decide, `tries: 8` sets how many turns |
| `/review` | a second reader lists what it finds with file and line. Tick what goes back to the thread |
| `/checks` | run the project's own checks now |
| `/compare <task>` | the same task to two to four AIs, side by side. Keep one. Each is billed on its own |
| `/btw <question>` | ask on the side without stopping the thread |
| `/tasks` | what the AI left running, and stop it |
| `/auto` | your automations: run, turn on or off. With a sentence, Kip makes one |
| `/agents` | start a thread as one of your saved agents |

### Seeing everything

| Command | Does |
|---|---|
| `/board` | every thread that needs you or is working, in all folders. Answer, message or stop it from there |
| `/diff` | what changed, by file. Say something about a line, or put a file back |
| `/find <words>` | search every thread |
| `/last` | what the last turn and the thread used. What was not counted is said to be unknown |
| `/export` | the thread as Markdown, into the folder |
| `/ship` | commit, push, open a pull request. Asks before each |

## Kip, memory and the app

```
kip kip "what is waiting on me"     ask Kip himself, print the answer
kip remember "we deploy on Fridays" save something for every thread to know
kip memory deploy                   what is remembered about it
kip usage --days 7                  tokens and cost, by AI
kip status                          what works, what waits, what runs next
kip watch                           follow the thread that is working
kip up                              start Kip Agent in the background
kip down                            quit it. Says what still works, and asks
kip logs --problems                 the app's warnings and errors
kip doctor                          the command, the app and your AIs, checked
```

`kip help` is short. `kip help send` is about one command, `kip help options` lists every option. A mistyped command is told what you probably meant.

### Tab completion

Commands, options, AIs, models, projects and threads.

| Shell | Do this once |
|---|---|
| bash, Git Bash | `echo 'eval "$(kip completion bash)"' >> ~/.bashrc` |
| zsh | `echo 'eval "$(kip completion zsh)"' >> ~/.zshrc` |
| fish | `kip completion fish > ~/.config/fish/completions/kip.fish` |
| PowerShell | add `kip completion powershell \| Out-String \| Invoke-Expression` to the file `$PROFILE` names |

## For scripts and other agents

```
kip -p "is the changelog up to date"
kip -p -f task.md --file error.png --worktree --timeout 900
kip -p -r 1a2b3c4d "now the tests"

id=$(kip new my-project "fix the failing test")
kip wait $id --timeout 900 && kip read $id
```

`kip -p` prints the final reply on stdout and nothing else there. Progress goes to stderr.

| Option | Does |
|---|---|
| `-f`, `--prompt-file` | read the message from a file. `-` is what is piped in |
| `--file` | send a file or picture along. As often as you like |
| `-c`, `-r <thread>` | carry on this folder's last thread, or that one |
| `--agent`, `--model`, `--mode` | which AI, and how free it is |
| `--worktree` | work in its own copy of the repository |
| `--append` | standing instructions for a new thread. Any AI gets them |
| `--timeout` | stop waiting after this many seconds. The thread carries on |
| `--max-cost` | stop the run at this many dollars, counted at API prices. Claude only: no other AI can be stopped at an amount, so for those it is refused. Your own limit for unwatched runs still holds |
| `--no-stdin` | do not look for piped text. Saves up to 3 seconds where a pipe is left open |
| `-o`, `--output` | `text`, `json` or `stream-json` |

### Output for programs

`--output json` (or `--json`) prints one object at the end: `id`, `title`, `project`, `agent`, `status`, `reply`, `pending`, `costUsd`, `mode`, `folder`, and `branch` in a worktree.

`--output stream-json` prints one object per line as it happens, with `kip -p`, `kip kip` and `kip watch`:

| `type` | Holds |
|---|---|
| `start` | `thread`, `project`, `agent`, `mode`, `folder`. Always first |
| `text` | `text`, a part of a reply. With `more: true` it goes on from the part before |
| `tool` | `text`, what it does |
| `user`, `note`, `error` | `text` |
| `waiting` | `pending`, what it waits on you for |
| `end` | `thread`, `status`, `reply`, `pending`, `costUsd`, `seconds`, `exit`, and `timedOut` or `stopped` when it was. Always last |

`status` is `done`, `failed`, `needs`, `working` or `idle`. New fields may be added, so ignore what you do not know. When the job could not start there is no line at all: the reason is on stderr.

| Exit code | Means |
|---|---|
| 0 | done |
| 1 | failed, or it hit a limit and waits for the reset |
| 2 | waiting on you: an approval or a question |
| 3 | timed out |
| 4 | wrong command |
| 5 | Kip Agent is not running |

`kip status`, `read`, `wait`, `threads` and the others that only look never start the app. `kip logs` works without it.

## What a script may not do

A script cannot answer approvals: they wait for you in the app, the island and on your phone. Otherwise an agent with a terminal could approve itself. Threads it starts get no more freedom than your default mode, Full access included.

The chat can, because Kip Agent checks who is asking: it looks up which program connected and what started it. A terminal that an agent of Kip's opened gets no approvals. It cannot recognise a program that cut itself loose from the agent that started it.

Three more things are yours alone, for the same reason: `kip kip`, `kip down`, and `kip remember` as a fact at once. What an agent asks to be remembered waits for your yes.
