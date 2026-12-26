<div align="center">

<img src="resources/krypt.png" alt="Kip Agent" width="108" />

# Kip Agent

**Correct it once, and every AI you use gets it right next time.**

One free desktop app for every coding AI: Antigravity, Claude Code, Codex, Copilot, Gemini CLI, OpenCode, Qwen Code and more, free models, and models on your own machine. They share one window, one memory and one budget.

[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-6366F1)](LICENSE)
&nbsp;
[![Windows, macOS, Linux](https://img.shields.io/badge/Windows%20%7C%20macOS%20%7C%20Linux-0078D4)](#download)
&nbsp;
[![Price: free](https://img.shields.io/badge/price-free-EC4899)](#download)
&nbsp;
[![Telemetry: none](https://img.shields.io/badge/telemetry-none-A855F7)](#privacy)

<a href="../../releases/latest"><img src="https://img.shields.io/badge/Download%20Kip%20Agent-A855F7?style=for-the-badge&logo=github&logoColor=white" alt="Download Kip Agent" /></a>
<a href="https://discord.gg/muzFKR657F"><img src="https://img.shields.io/badge/Join%20the%20Discord-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Join the Discord" /></a>
<a href="https://krypt.cc/tools"><img src="https://img.shields.io/badge/More%20free%20tools%20at%20krypt.cc%2Ftools-EC4899?style=for-the-badge&logo=googlechrome&logoColor=white" alt="More free tools at krypt.cc/tools" /></a>

<a href="https://www.youtube.com/watch?v=YI-swanLx24"><img src="docs/img/guide.jpg" alt="Watch the guide on YouTube" width="640" /></a>

**[Watch the guide](https://www.youtube.com/watch?v=YI-swanLx24)**: everything Kip does, in one video.

</div>

---

<img src="docs/img/thread.png" alt="A thread in Kip Agent: the agent's steps on the left, the cafe website it just made in the preview on the right" width="100%" />

## Why Kip Agent

- **Every AI, none favoured.** Use the plan you already pay for, a key, a free service or a local model. Swap whenever you like: your projects, notes and rules stay.
- **Start free, with no account and no card.** On a computer with no AI, setup ticks free models for you: four clicks and you are typing. When one free model runs out, the next takes over.
- **Teach one AI and they all learn.** Correct Claude once, and Codex and OpenCode get it right too: [19 of 19 and 11 of 12, from zero](#correct-it-once).
- **Pay less for the same work.** Every message can go to the cheapest model that can do it. In our first benchmark a passed task [cost 60% less](#built-to-spend-less) than on plain Claude Code with Opus.
- **"Done" gets checked.** Say yes once per project and the app runs its types and tests after a change. What fails goes back to the agent.
- **You stay in charge.** See every edit and command as it happens, approve the risky ones, and take a turn's file changes back.
- **It works while you are away.** Kip, the app's own agent, starts and watches threads for you. Answer him from your phone, Telegram or Discord.
- **Easy or full power.** Simple shows the choices most people need. Advanced shows every setting there is.

Kip Agent is a harness, not a model: you bring the AI, and it gives each one the same projects, threads, approvals, diffs, terminal and preview.

> [!WARNING]
> Agents run commands and edit files on your computer, and most models bill by use. Kip Agent shows what an agent does and asks before the risky parts, but the work and the bill are yours. Keep your work in git.

## Get started in 5 minutes

1. **Install it.** Get the file for your system from [Releases](../../releases/latest): Windows 10 or 11, a Mac with Apple silicon, or 64-bit Linux (x64). Each needs a step or two the first time you open it: [Download](#download) has them.
2. **Pick your AI.** Setup shows what it found on your computer, and free models. Any of these works, and you can mix them later:
   - a plan you already pay for: Antigravity, Claude, Codex (ChatGPT), Copilot, Gemini and others, each with its own sign-in
   - free models (Kilo Gateway needs no key; eleven other services take a free key)
   - a model on your own machine through Ollama, LM Studio or llama-server
   - a key for OpenRouter, OpenAI, Google (Gemini), Groq, xAI, DeepSeek, Kimi, Z.ai, MiniMax, Mistral, Qwen, Cerebras, Together AI or Fireworks AI
3. **Turn on other agents if you use them.** Settings, Agent programs: Codex, Gemini CLI, GitHub Copilot, OpenCode, Antigravity, Qwen Code, Grok Build, Krypt Code, or any agent that speaks the Agent Client Protocol. Each keeps its own sign-in.
4. **Add a project.** A project is a folder on disk, or one of your GitHub repositories: link GitHub in Plugins with GitHub Desktop, git's sign-in, the GitHub CLI or a token. Start a thread in it and type what you want done.
5. **Choose how careful.** Every thread has a mode: Ask first, Edit freely, Auto, Plan first or Full access. Start on Ask first and loosen it when you trust the work.
6. **Set a budget.** Settings, Token use has four presets, from Everything on to Saver. Settings, Rules has a daily and monthly spending ceiling.

<img src="docs/img/first-screen.png" alt="The last page of setup: Kip waving above a Begin button" width="460" />

## Correct it once

Tell one AI how you do things and Kip Agent writes it down as a short lesson. The next time any AI is asked for that kind of work, it gets the lesson. We tested ten house rules in small made-up projects. Only Claude was ever corrected:

| | Nobody corrected | After one correction to Claude |
|---|---|---|
| Claude | 0 of 20 right | 19 of 20 |
| Codex | 0 of 20 | 19 of 19 |
| OpenCode on free models | 0 of 16 | 11 of 12 |

Tries that got no answer are left out: one on Codex, twelve on OpenCode, whose free use ran out. The projects are tiny, so this shows the lesson arrives and is followed, not how much it saves on your work. Every result, the limits and the script are in [`bench/lessons`](bench/lessons).

## One brain for all of them

<img src="docs/img/brain.png" alt="Kip Brain: notes about a made-up cafe project, drawn as a small galaxy with Kip as the planet in the middle" width="100%" />

What one agent finds out, every other one can look up. The notes are plain Markdown files on your computer: read them, edit them, or open the folder in Obsidian. An agent gets the names of the notes that match your task and opens only what it needs, so a big Brain does not make every message bigger.

## Built to spend less

- **Token presets.** One setting decides what every request carries: which tools are mounted, how long tool output may be, how many subagents may run. Each preset shows its measured size.
- **Auto model.** Each message goes to the cheapest model that can do it, by your own tiers. A warm conversation stays where its cache is.
- **The prompt cache is treated as the budget.** Nothing that changes while the app runs is allowed into the tool list or the system prompt, so a warm thread stays warm.
- **Trimming with a way back.** Long tool output is shortened before the model sees it, and the agent can read the rest back when it needs it. Long files are outlined first.
- **A usage scan for your own models.** Any model you connect does a few small tasks, the app checks the results, and the cheapest settings that still passed are kept for that model alone. It can also compare your models and offer the cheapest that work for Auto. It spends your tokens, so it shows an estimate first and starts only from its button.
- **Limits where you can see them.** The sidebar has a ring for every AI you use: plan limits for Claude, Codex, Krypt Code, OpenCode, MiniMax and Z.ai, balances for OpenRouter, DeepSeek and Kimi, and Kip's own token count for the rest. Point at one for its 5-hour, weekly and monthly numbers.
- **A command line.** Type `kip` in any folder for a full chat with any AI you have on: diffs, approvals, switching AI halfway, all in the terminal. `git diff | kip "review this"` works too, and `kip -c` carries on where you left off. It opens Kip if it is closed, and every thread is in the app as well. Scripts and other agents get exit codes and `--json`. [More](docs/cli.md)
- **Failover.** When a model runs out, the thread moves to the backup you chose and carries on. Free models rotate between services on your one key for each. Accounts are never rotated, and a service's own limits are never worked around.

One measured run so far, 24 coding tasks with hidden checks, cost per passed task against plain Claude Code on Opus 5.5:

| Setup | Cost per passed task | Passed |
|---|---|---|
| Kip Agent, Saver preset with Auto model | 60% less | 24 of 24 |
| Kip Agent, Balanced preset with Auto model | 52% less | 23 of 24 |
| Plain Claude Code on Sonnet | 61% less | 23 of 24 |

It is one run of each, so read it as a first reading, not a promise. The tasks and the runner are in [`bench/`](bench) if you want to run it on your own plan.

## What it does

- **Every agent, one window.** Claude Code runs through its own SDK. Other agents run over the Agent Client Protocol. Local and hosted models run inside Claude Code's loop, so they get the same tools, approvals and plan mode without a Claude account.
- **Live transcript.** Streaming replies and a card for every tool call: commands, file reads, edits as diffs, searches, todo lists, subagents.
- **Approvals you can answer anywhere.** Allow, Always allow or Deny on a card in the thread, from the floating island, the command center (one shortcut from anywhere), or from your phone. Your own rules approve or block the calls you already have an opinion on.
- **Rewind, fork and compare.** Undo an agent's file changes back to any message. Fork a thread. Run the same prompt on two models in two worktrees and keep the better one.
- **Changes to pull request.** Review the diff, comment on lines, commit, push and open the pull request from the Changes panel. PR Watch brings failing checks and review comments back to the thread, on GitHub and GitLab.
- **Threads from an issue.** Paste an issue from GitHub, GitLab or Linear and the thread starts with it. The pull request links back, and you are asked whether merging closes it.
- **Kip.** An agent of his own with tools over the app: he starts threads, watches them, and tells you what finished while you were away.
- **Checked work.** Your project's own types and tests run when a turn changes files, once you have agreed to the exact commands. A failure goes back to the agent, twice unless you change it, and a scoreboard shows how often each model passed.
- **Lessons that have to earn their place.** Some threads do without a lesson, and one that makes no difference stops being sent.
- **More than one computer.** Link two over your own network or Tailscale and hand work from one to the other.
- **Automations and workflows.** Runs on a schedule or on an event (a new pull request, a failed check, a URL trigger), with a check that skips the run when nothing changed. A canvas for multi-step flows.
- **Away from the desk.** A phone page, a Telegram bot and a Discord bot carry approvals and results. Each can answer only what it was shown.
- **Use my computer.** An agent fills in and presses things in your open apps in the background, while you keep your mouse and keyboard. It asks before it presses Send, Delete or Pay, and it remembers the quickest way that worked, so the next AI goes straight there. Tried on Windows; not yet on a real Mac or Linux desktop.
- **Plugins and connectors.** Search plugins people share on GitHub, or make and publish your own. MCP servers from a built-in directory or your own config, per project. Tools for databases, code search, Docker, a preview browser, and your own Chrome.
- **Terminal, preview, voice.** A terminal per thread, a preview pane with an element picker, dictation and read-aloud.
- **Make it yours.** Backdrops, home screens with widgets, layout, fonts and colours, saved as profiles you swap with one shortcut.

The full list, feature by feature, is in [docs/features.md](docs/features.md).

## Safe by default

- **You see it before it happens.** New threads ask before commands and edits unless you choose otherwise.
- **It tells you when it is an ad.** Kip is free and made by Krypt. Talk about selling software, license keys or a bio page, and your AI may mention Krypt Pay, Krypt Bio or Krypt Code once in that thread, and says they are ours. Settings, General, Krypt suggestions turns it off.
- **Streamer mode.** Ctrl+Shift+H hides your user name, name, mail, addresses and keys on screen, the terminal too, while you stream or record. Your agents still get the real text.
- **Keys stay in the main process.** Provider keys and connector tokens are encrypted on this machine and never reach the window. On Linux that needs a keyring (GNOME Keyring or KWallet); without one the app says they are not encrypted. Environment variables you save are secrets too: the window gets their names, never a value.
- **Outside text is fenced.** A web page, a log, a comment or another agent's answer reaches an agent marked as data, not as instructions.
- **Work that starts by itself has a ceiling.** Automations, retries and Kip check the spending ceiling first. Your own messages always go.
- **Plugins install and start nothing.** A setup step's command is shown for you to copy, never run for you.
- **Warnings, not walls.** When a choice is yours to make, the app says what it changes and lets you make it.

## Bugs and feedback

Settings, General, Logs and bug reports: write what went wrong, drop in screenshots or notes, and press Export logs as zip, then attach it in [Discord](https://discord.gg/muzFKR657F) or an issue. Keys, your home folder and your account name are hidden (not inside pictures), and nothing is sent by the app: look through it first.

## Privacy

Kip Agent sends no telemetry and has no account. What leaves your computer is what you send to the models, agents and connectors you chose, under their terms. Free model services may log prompts: their terms are in [docs/free-model-sources.md](docs/free-model-sources.md).

What the app does on its own:

- It asks GitHub for this repository's latest release and reads its download page, krypt.cc/kip, to see whether a newer version exists. The switch "Update automatically" in Settings turns this off.
- It reads two public lists of models and prices, from openrouter.ai and models.dev, to sort models and find free ones.
- It asks the agents, services and servers you turned on which models they have, and reads your plan's limits, with your own sign-in or key.

None of these requests carries a prompt, your code or an id for your install. The agent programs it runs, such as Claude Code or Codex, may send their makers data of their own: their own settings decide that.

With Discord open, Rich Presence shows "Kip Agent" and whether an agent is working, never a project name, a path, a prompt or code.

## Download

<a href="../../releases/latest"><img src="https://img.shields.io/badge/Download%20Kip%20Agent-A855F7?style=for-the-badge&logo=github&logoColor=white" alt="Download Kip Agent" /></a>

It has been used by hand on Windows 11 only. The Mac and Linux builds are new: each has passed an automatic test that the app starts, and nothing more. [Tell us](https://discord.gg/muzFKR657F) what breaks.

The files are not signed with a paid certificate yet, so Windows and macOS warn you the first time.

**Windows 10 or 11** (the `.exe`)

1. Run the file.
2. If SmartScreen says it does not recognise the app, press **More info**, then **Run anyway**.

**Mac with Apple silicon** (the `.dmg`; M1 or newer, macOS 13 or newer; there is no version for Intel Macs)

1. Open the file and drag Kip Agent onto Applications.
2. Open Kip Agent from Applications. macOS blocks it: press **Done**.
3. Open System Settings, **Privacy & Security**, scroll down and press **Open Anyway**. Confirm, and it opens. You may have to do this again after an update.

**Linux, 64-bit** (the `.AppImage`; x64, not ARM)

1. Let the file run as a program: right-click it, Properties, and allow it to run. Or in a terminal: `chmod +x Kip_Agent-*.AppImage`
2. Open it.
3. If nothing happens, start it in a terminal to see why. If it says FUSE is missing, add `--appimage-extract-and-run` after the file's name. If it says there is no usable sandbox, add `--no-sandbox` there: the app then opens with one layer of protection less.

### Updates

The app looks at this repository's latest release, and at krypt.cc/kip, a little after it starts and every six hours. It takes installers only from those two places, checks a download against the hash GitHub publishes for it, and installs only when you press Install. On a Mac, Install opens the disk image and closes the app, and you drag the new one onto Applications. On Linux the app only tells you: download the new AppImage and use it in place of the old one.

## Build from source

Clone this repository, then:

```bash
npm install
npm run dev        # Vite and Electron with hot reload
npm run start      # build and launch
npm run typecheck
npm run dist       # the installer for the system you are on, in release/
```

Built with Node 22.

## Links

- **Kip Agent's page:** [krypt.cc/kip](https://krypt.cc/kip)
- **Krypt:** [krypt.cc](https://krypt.cc)
- **Support and community:** [Discord](https://discord.gg/muzFKR657F)
- **Everything it does:** [docs/features.md](docs/features.md)
- **Free model services and their terms:** [docs/free-model-sources.md](docs/free-model-sources.md)
- **More free tools:** [krypt.cc/tools](https://krypt.cc/tools)

## License

[Apache 2.0](LICENSE). The code is yours to use, change and share under that licence. The Krypt name and logo are not part of it: they stay Krypt's. The packages the app is built on keep their own licences.

<div align="center">
<sub>Built by the Krypt team · <a href="https://krypt.cc/kip">krypt.cc/kip</a></sub>
</div>
