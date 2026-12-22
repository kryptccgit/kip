# Kip Agent: everything it does

The full list, feature by feature. The short version is the [README](../README.md).

A desktop home for coding agents. Open a project folder, start threads, and watch every read, edit and command as it happens. You approve what matters. It works with the agent or model you already use: Claude Code, Codex, Gemini CLI, Copilot, OpenCode and other coding agents, open models on your own machine, and hosted models from any provider.

Free. No telemetry.

## What it does

- **Projects and threads.** Each project is a folder on disk. Each thread is its own session with the agent you picked, and resumes where it left off, even after a restart.
- **Live transcript.** Streaming replies, summarized thinking, and a card for every tool call: commands, file reads, edits as diffs, searches, todo lists, subagents.
- **Start anywhere.** Home picks the folder, the model and how much it may do. An empty thread can be named and moved to another project, a folder of yours, a new folder, or none.
- **Checked work.** Say yes once per project and the app runs its types and tests whenever a turn changes files. What fails goes back to the agent, twice unless you change it, and the turn's line says Checks passed or shows what failed. Nothing runs before you agree to the exact commands.
- **A receipt on every turn.** Its cost, what Auto, cheaper models and Trim saved, whether the checks passed, and the biggest waste (a file read twice, a very long answer). Copy it as text.
- **Your own scoreboard.** Activity, Models: how often each model passed your projects' checks, on the first try and in the end, and what a task cost.
- **Cost before you send.** Once enough tasks like it have run in a project, the message box says what they usually cost.
- **It says what it did.** A line in the thread when Auto moves up a model after a failure, a repeated call is blocked, or the cache length changes.
- **Auto on what you have.** Auto model sorts each message to a quick, everyday or hard model. With nothing set up it does that on Claude, on Codex, Antigravity, Grok Build, OpenCode and any other agent that lists its models (by list price, else by the small models' names, else by thinking level), and on any model server you add (by list price, or by size for models on your computer), and never moves work to another account by itself. Tune Auto runs your own models on six small tasks, with the cost shown first, and gives quick and everyday work to the cheapest that got everything right.
- **Tune my setup.** On Home, in Usage and at the end of setup: your own model does three small tasks on different settings, the app checks the answers, and you get the cheapest settings that passed. The cost is shown before it starts and nothing changes until you press Use it. The result is one big figure with the cost of a task before and after and the checks it passed, and Share makes a wide or tall picture of it to post.
- **See how it works.** Help has short animations of tuning and of free models taking turns.
- **Approvals.** Five modes per thread: Ask first, Edit freely, Auto (a classifier approves safe calls), Plan first, Full access. Pending calls show as a card: Allow (`Y`), Always allow, Deny (`N`).
- **Plan mode.** The agent reads and writes a plan. Approve it and the thread switches to Edit freely and builds it, or send it back with notes.
- **Questions.** When the agent asks a multiple-choice question, you answer it in place.
- **Attachments.** Paste, drop or pick images and files. Images go to the model inline; other files go as paths the agent reads.
- **Commands and mentions.** Type `/` for the agent's slash commands and skills, `@` to mention a file in the project.
- **Rewind.** Every message has a rewind menu: undo the agent's file changes since then, drop the later messages, or both. The message comes back to the composer to edit. Works with every agent; with Codex, Cursor and the like the project has to be a git repository for the files to go back.
- **Start card.** In Advanced, a new thread opens on a short card: usage for that thread, an agent of yours, a plate. Model and access are in the message box. Every row already holds your default, so you can just type. Usage picked there is that thread's own Token use preset, fixed once its first message is sent.
- **Fork.** Branch a thread from any finished turn into a new thread, with any agent.
- **Changes and git.** `Ctrl+D` opens git status and a diff of every changed file, a branch switcher, a commit box that can write its own message, Push, and Pull request (GitHub, GitLab, Bitbucket; the title and description are written for you). Three views: Last turn (only what the newest turn changed, from a snapshot that never touches your index), Uncommitted, and Branch (the whole branch against its base, with its commits).
- **PR Watch.** Once a thread's branch has a pull request on GitHub, or a merge request on GitLab (the GitLab plugin: gitlab.com or your own), turn on Watch in Changes. Every 2 minutes the app checks it, and failed CI, change requests, review comments and merge conflicts go to the agent as a follow-up (comments arrive marked as other people's words, not instructions). A merge settles the thread.
- **Issue threads.** A plugin: press `Ctrl+K`, pick "Thread from an issue" and paste an issue's address from GitHub, GitLab or Linear (or `#12` for the project's own repository). You see what was read, then a thread opens named after it with a first message ready to send; the issue's text goes to the agent with that message, marked as other people's words. A pull request opened from the thread names the issue, and you are asked whether merging it should close the issue (on Auto it does).
- **Ask for a secret.** Off until you turn it on (Settings, Env variables). An agent that needs a key it does not have asks with a card in its thread. You type the value into the card; it is saved encrypted as an env variable and is not put in the chat. The agent picks only the name, and cannot ask for one that changes how the app runs. A thread running without you cannot ask.
- **1Password references.** Off until you turn it on (Settings, Env variables). Save a variable as `NAME=op://vault/item/field` and its value is read with your own `op` program when the app starts; only the reference is kept on disk. Built from 1Password's documentation and a stand-in, not yet tried against a real 1Password.
- **Queue and steer.** Messages sent while the agent works wait in a queue above the composer, one per finished turn; edit one, drop it, or steer with it now. Steer puts a message into the running turn at its next step instead. Settings, General picks which one Enter does; `Alt+Enter` does the other. The queue pauses when a turn fails.
- **Side chats.** `/btw` (or the speech-bubbles button) opens a copy of the thread up to its last finished turn beside it, in Plan mode, to ask about the work without stopping it. Bring back puts its answer in the thread's message box. With any agent; one with no read-only mode of its own is told to only read, and what it asks to write is refused.
- **Settle.** Done with a thread? Settle it: it leaves the list (under Settled in its project), its queue and PR Watch stop, and a clean worktree is removed after a few seconds (Undo in the toast); the branch stays. A new message, or Bring back, restores it and its worktree. Threads nobody touched for 7 days settle by themselves (Settings, General; pinned, working and watched threads never do).
- **krypt.json.** A `krypt.json` (or `.krypt.json`) in the project sets up worktrees: `{"newThreads": "worktree", "worktree": {"copy": [".env"], "setup": "npm install"}, "preview": "http://localhost:{port}"}`. Each worktree thread gets its own port in `$PORT` (4100 and up), for its agent and its terminal. The setup command runs only after you allow that exact command for that project once.
- **Running servers.** Search and actions, Running servers (or the server button in Preview) lists what threads' agents and terminals have listening, by port and thread: preview it, open it, or stop it and what it started. Nothing else on the computer is listed.
- **Worktrees.** Start a thread in its own git worktree on a new `krypt/...` branch, so agents work side by side without touching your checkout. Deleting the thread removes a clean worktree and keeps one with uncommitted work.
- **Voice input.** Press the mic (or `Ctrl+Shift+Space`) and talk. The first time it offers Parakeet: one 672 MB download that turns speech into text on your computer, free, with no key, in 25 European languages. Nothing is fetched until you press Download, and it works by itself after that. An ElevenLabs key can be used instead (Settings, General). Esc while recording throws the clip away.
- **Terminal.** `` Ctrl+` `` opens a real shell in the thread's folder.
- **Open in.** One button opens the folder in VS Code, Cursor, Windsurf, Zed, Sublime Text, IntelliJ IDEA or the file manager.
- **Search and actions.** `Ctrl+K` searches thread titles and message text and runs any action.
- **Pins, context and limits.** Pin threads to the top. The composer shows how full the context window is; the sidebar shows your Claude 5-hour and weekly usage once Claude Code reports it.
- **Notifications.** A desktop notification when a thread finishes, fails or needs you while the window is in the background. Off in Settings.
- **Every model.** One model menu per thread:
  - **Claude**: Opus, Sonnet, Haiku and Fable, current and previous, plus any model id you add. Effort low to max.
  - **On this machine**: Ollama, LM Studio and llama.cpp, found automatically when they run, plus any other local server.
  - **Hosted**: OpenRouter (GPT, Gemini, Llama, Qwen, Grok and hundreds more with one key), DeepSeek, Kimi, Z.ai GLM, MiniMax, or any Anthropic-compatible server.
  - **Agents with their own models**: Codex, Gemini CLI, GitHub Copilot, OpenCode, Qwen Code and Grok Build, anything in the public ACP registry (one click for npm-published agents), or any ACP command.
- **Connectors.** A searchable directory of 77 apps and tools, all MCP servers, each with a few things to ask once it is added, sorted into 10 categories:
  - **One-click sign-in in the browser** (OAuth): Linear, Notion, Jira and Confluence, Sentry, Supabase, Stripe, Cloudflare, ClickUp, Airtable, Zapier, Make and more.
  - **Your own OAuth app**, for services that only let registered apps in: Gmail, Drive, Calendar, Slack, Asana, HubSpot.
  - **A key**: GitHub, Tavily, Brave, Firecrawl, Render and more.
  - **Nothing to set up**: Exa, DeepWiki, Playwright.
  - **App hubs** (Zapier, Composio, Make, n8n, Arcade) put thousands more apps behind one connector.
  - **Any custom server**: a command, or an HTTP or SSE address.

  Claude and model-server threads get every connector plus Claude Code's own MCP servers; ACP agents get the ones they support. The plug button in a thread shows each server's live status.
- **Web search for every model.** Claude threads use Claude's own search. Local and hosted models search through a search connector (Exa, Tavily, Brave, Firecrawl, Perplexity, Parallel, Jina). When one is on, Claude Code's built-in search is turned off for those threads.
- **Automations.** Prompts that run by themselves:
  - **When**: at a time on chosen weekdays, every N minutes or hours, by hand, or when another app POSTs to the automation's local URL (127.0.0.1 only, with a secret key; the request body fills `{{event}}`).
  - **On events**: new pull requests, new issues or failed GitHub Actions runs on a repository (a token, or the GitHub CLI's sign-in), new unresolved Sentry issues, or files changing in a folder of the project. GitHub and Sentry are checked every 2 minutes; the first check only notes what is already there. Event text reaches the agent fenced off as information, never as instructions. Changes made while an agent works in the folder don't count.
  - **Goals**: a run can work toward a goal over several tries. Without a check command the agent says whether it met it; with one (`npm test`), the command decides, and its output goes back to the agent.
  - **Limits**: a run pauses past a time, tool-call count or spend (defaults in Settings, Rules; per automation in its editor) with a "Keep going?" card in the app, the island and on the phone.
  - **Check first**: a command runs in the project folder before each scheduled run (`gh pr list --search review-requested:@me`, a script). If it fails, or prints the same as last time, the run is skipped and costs nothing. Its output goes to the agent fenced off as information, at `{{check}}` or after the prompt. Only you set the command, in the editor: Kip can't. Running by hand always runs.
  - **Quiet runs**: "Skip when nothing happened" starts a scheduled run only if some thread or automation did something since the last one. `{{digest}}` fills in what that was.
  - **How each run works**: it is a normal thread, with its own agent, model and permission mode. It can use a fresh worktree and either a new thread every time or one thread that keeps its history.
  - **Background**: with an automation on, closing the window leaves the app in the tray, and it can start with the computer.
  - **Safety nets**: a daily or "every N hours" run missed while the app was closed runs soon after launch. Stop ends a run under way, also at a wait or a check. Five failures in a row turn an automation off.
  - Run history, cost per run and examples are in the Automations panel (sidebar, or `Ctrl+K`).
- **Your own Chrome.** Load the `extension` folder unpacked (Settings, Connectors, Chrome shows the folder and the steps; works in Chrome, Edge, Brave and Arc) and every thread, and Kip, gets `chrome` tools in your own browser, signed in as you: list and open tabs, read a page (its text and numbered links, buttons and fields), click, type, press keys, scroll, go back, take a screenshot. Looking runs on its own; clicks and typing follow the thread's permission mode. Banking, payment, checkout and sign-in pages ask you in a dialog first whatever the mode, the extension never types into password, card or security-code fields, and page text reaches the model marked as page content, not instructions. Tabs the agent opens go in a purple "Kip Agent" tab group. When a page needs a sign-in, a code or a captcha, the agent hands you the browser (`hand_over`): the tab comes to the front, a card waits in the thread, and its browser steps wait until you hand it back. "Take the wheel" in a thread's header does the same from your side. The extension talks only to the app on 127.0.0.1:47825, and the app accepts only that extension. Adapted from Kippy's extension.
- **Kip, the agent inside.** Kip (the purple robot from Kippy) has a session of his own, with tools over the app: he lists projects, threads and automations, reads what a thread did, starts a thread in a project with the right agent, sends follow-ups, stops or opens threads, and runs, creates, changes or deletes automations. He can't give a thread more freedom than your default permission mode, and he never answers another thread's approvals. Talk to him from the sidebar, the welcome screen or the island. He runs on Claude, a model server, or another agent that takes the app's tools (Codex, Krypt Code, OpenCode and others), and so do his scheduled runs.
- **The island.** Kip's notch at the top of the screen, in its own always-on-top window. Closed it shows Kip's face and a dot per working thread. It opens on hover, on `Ctrl+Alt+K`, and by itself when a thread waits on you or just finished. Open, it shows approvals you can answer right there (Allow, Always, Deny), what each thread is doing now, the next automation, and a box to ask Kip (with the mic, if voice is set up). Its see-through parts let clicks through. With "Hide the island until needed" (on by default) nothing shows until you touch the top center of the screen with the mouse; click the notch to open it. The arrow button minimizes it, even with an approval waiting (it shrinks to a "Needs you" notch). The eye button hides it completely: `Ctrl+Alt+K`, the tray menu or Settings, General brings it back. The top-bar idea comes from Kippy, which credits Coucou (MIT).
- **Free models.** Settings, Models, Free: turn on Kilo Gateway (no key needed), or paste free keys for OpenRouter, Z.ai, Google Gemini, Requesty, NVIDIA NIM, Vercel AI Gateway, AIHubMix, Token Harbor, OrcaRouter, ZenMux or Cheaper Inference. More gateways: add any service that speaks OpenAI chat completions as your own, the app looks through a public price list (models.dev) once a week for services with zero-priced models it does not know yet, and Kip can propose ones he finds. You decide which are added. The app lists each service's free models that can call tools and are big enough for an agent, picks the likely coding ones, and looks again every six hours so a model that stops being free leaves the rotation. Pick "Free models" in a thread's menu. "auto" answers with whichever is up; when a service says its free allowance is spent, the same request goes to the next one, so the turn carries on. The app rotates between services and models, one key each (or none where a service asks for none), never between accounts. Settings says which free tiers train on your prompts. Antigravity with a Google account, OpenCode's own free models and Codex with a free ChatGPT account are agents with a free tier. Freebuff can't be driven by another app, so it opens in the thread's terminal.
- **Community plugins.** Plugins, Search plugins: paste a GitHub link, open a zip or a folder, or search GitHub, and add other people's skills, agents and connectors, those made for Claude Code too. You see every part before it is added and pick the ones you want; commands that run by themselves are left out, and connectors arrive switched off. Share your own the same way: Kip Agent packs them without your keys.
- **Brain.** The brain icon on the bar: notes you and your agents keep, as a vault. Folders for you and each project, `[[links]]` between notes, what links to each, earlier versions, search, and a 3D map with Kip as the planet in the middle: zoom, turn, fill the window, hide names, save a picture for a story. Agents add notes as they work and you take out what you don't want. Kip can fill it from your past sessions with Claude Code, Codex, Cursor, OpenCode, Gemini CLI, Grok Build, Copilot and Qwen Code, and from what Antigravity wrote up. A new thread is told the names of the few that match its first message and looks up what it needs, instead of finding it out again. Plain Markdown files in your Kip Agent folder.
- **It learns.** When you put an agent right, a failed check gets fixed, or a long task works out, your text model writes down how to do that kind of work next time. Every agent and model gets the lesson when a new thread asks for the same thing. Each lesson is tested on your own threads: some do without it, and one that makes no difference stops being sent. See them under **What it learned** in the Brain, undo any of them, or type `/learn` in a thread.
- **Memory.** Tell Kip something lasting ("remember that we deploy through Vercel") and every thread is told it, on every agent. Kip and Claude Code threads propose facts as they learn them; each shows as a card in the thread (Remember, Edit, Don't keep) and is kept only when you say so. Settings, Kip lists, edits and removes the facts, turns the asking off, or keeps them to Kip alone.
- **Auto model.** Pick Auto in any model menu (a thread, the default for new threads, an automation) and each message goes to the cheapest model that can do it: Quick (questions, tiny edits) to a small model, Everyday to a mid one, Hard (design, big changes, tricky bugs, Plan mode) to the biggest, with effort to match. Under each message a line says where it went and why. The cog beside the menu tunes it: the models in each tier and their backups (Claude, model servers, free models), rules or the text model to sort messages, words that always mean Hard or Quick, a box to try a message, keeping a warm conversation's model so the prompt cache isn't thrown away, background work (Kip, teammates, side chats) capped at a tier, and moving work off Claude near your plan's limit (Hard stays on Claude until the limit). Usage shows what it saved against your default model. Settings, General turns it off. It uses only models you turned on, each within its own limits.
- **Backup models.** Settings, General, "When a model runs out": an ordered list of Claude, model-server or free models. A thread that hits a usage limit, runs out of credits or finds its model overloaded moves to the next backup with the same conversation and carries on; a Backup chip in the header says so. Each backup is tried once until a turn ends well. It switches models and services only, never accounts.
- **Teams.** A thread can hand a self-contained task to a teammate: a new thread on any agent you have on, at no more than its own permission mode. The teammate works on its own and its answer comes back to the lead as a message, fenced off as information. The Team strip above the lead's transcript shows each task with Stop, Resume and Reassign (to another agent, with where the first one got to). Teammates can't hand work on.
- **Command line.** `krypt new demo "fix the failing test" --wait`, `krypt status`, `krypt wait`, `krypt read`, `krypt send`, `krypt stop`, `krypt run <automation>`. Exit codes say how it ended (0 done, 1 failed, 2 waiting on you, 3 timed out), so scripts and CI can wait on a thread. Settings, General puts it on your PATH. It talks to the app on 127.0.0.1 with a token only your user can read; it can't answer approvals, and threads it starts get no more than your default mode.
- **Chief of staff.** Kip keeps a task list (Needs you, Being handled, Done) in the island, beside his chat and on the phone. Settings, Kip turns on a weekday morning brief and check-ins every few hours, which are skipped when nothing happened. Both are ordinary automations in Kip's folder.
- **Approval rules.** Settings, Rules: "always ask before `git push`, publishing a package, `rm -rf`" and anything you add (tools, plus words or a regex). Ask rules hold even in Auto and Full access; Never rules refuse the call and tell the agent why. ACP agents follow Never rules on their permission requests. "Try your rules" shows what each rule, on or off, would have caught in the last two weeks of tool calls, and tests a call you type, before you turn anything on.
- **Run guards.** The same call with the same input 3 times in a row is refused with a nudge; 5 times stops the turn. A reply that comes back empty is retried once.
- **Activity and usage.** Every tool call and approval in one searchable log, with who answered (app, island, phone, Telegram, a rule). Usage shows spend and tokens per day, model and project over 7, 30 or 90 days, and exports CSV. "Plan or API" sets this month's Claude work at API prices against your plan's price, with the pace to the end of the month. Counting starts with this version.
- **Preview.** `Ctrl+P` opens the app a thread is building beside the chat: the dev server address the agent mentioned, or a file. It reloads when the agent edits files. The pointer button in its toolbar picks an element on the page: click one, and its selector, text and markup (and the React component, when the page says) land in the message box for you to write the request around.
- **Bring in earlier sessions.** The clock icon beside Projects lists the sessions of every coding agent on this computer (Codex, Cursor, Claude Code, OpenCode, Gemini CLI, Grok Build, Copilot, Qwen Code); one click brings one in as a thread. Carry on with the agent it was with, or any other. Antigravity encrypts its history, so its sessions can't be read.
- **Phone.** Settings, Phone: a page for your phone on your own network (scan the code; the address carries a secret), and/or your own Telegram bot, linked with a 6-digit code. Both show what waits on you with Allow / Deny and Keep going / Stop, and take messages for Kip. Telegram sees what it carries: thread names, commands, Kip's replies.
- **Streamer mode.** Ctrl+Shift+H, or Settings. For streaming and recording: your computer's user name, your name, mail, network addresses, keys and dollar figures show as dots everywhere in Kip, the terminal included. Add words of your own. Your agents still get the real text. Not hidden: a site in the preview, a picture you click open, your system's own windows, other apps.
- **Reading.** Code blocks are syntax highlighted with a Copy button, `$…$` and `$$…$$` render as math, and a `mermaid` block draws its diagram (Source shows the text).
- **Review.** In Changes, click a diff line's gutter to leave a comment; "Send to agent" sends them all as one message. When the branch has a pull request, a Pull request view shows its checks, reviews and comments, with "Ask the agent" on each.
- **Compare.** The columns button beside the model menu sends one prompt to two to four models, each in its own thread (and its own worktree in a git repository), with a strip to jump between the answers. Each is billed on its own.
- **Context meter.** "context N%" in the footer opens what fills the model's window (tools, system prompt, skills, messages) with Compact now. When a long conversation has left the prompt cache, a note above the message box offers to compact before the next message re-sends all of it.
- **Limits and resets.** The sidebar keeps the last plan-limit reading across restarts and lists every service that is out, with when it resets. Each agent and service you have on shows its own numbers there too, and "Show its limits in the sidebar" on its card turns that off: Codex (from the line it writes after each turn), Krypt Code and OpenCode (asked through their own programs), and with your saved key OpenRouter, DeepSeek, Kimi, MiniMax and Z.ai. A ring shows the longest window (the month where there is one, else the week); point at it for the 5-hour and the rest, with when each resets. An AI that publishes no limit shows the tokens that went through Kip in the last 30 days instead. A thread stopped by a usage limit that says when it resets carries on by itself then (a bar shows the wait; Stop waiting calls it off). While a model is out with no backup, automations, Kip and teammates start nothing on it. Threads nobody typed into (Kip's, a teammate's, the CLI's, a PR Watch wake-up) work under the run limits in Settings, Rules. Each is a toggle there.
- **Composer and sidebar.** Up and Down recall earlier messages, `Ctrl+S` stashes a draft, `Ctrl+F` finds in the thread. Threads show unread dots, can be snoozed, and go in folders. Every shortcut can be changed in Settings, Keys.
- **Prices.** Usage shows the cache hit rate and what the cache saved, prices OpenRouter models from its published list, and takes your own per-million prices for other servers.
- **Updates and first run.** An installed copy looks for new versions, downloads them, and tells you when one is ready; it installs when you press Install (on Linux it only tells you, and you download the new AppImage). Settings, General has Check now and the toggle, and Settings in Simple has them too. A short guide on first start finds the AI you already have, sets the main one and Kip's, and the default permissions. Threads without a project keep their files in `Kip Agent` in your home folder (Settings, General changes it); open a project folder whenever you have one.
- **Goals.** `/goal <what done looks like>` (or the palette) keeps a thread taking turns until it is done: until a check command you give exits with 0, or until the agent says so. A bar shows the turn it is on, with Pause, Carry on and Clear. Stop pauses it; 20 turns at most.
- **Board.** `Ctrl+B`, or the board icon on the sidebar's rail: every thread in every project by state (needs you, working, done, failed). Allow or deny from the card, stop a turn, or reply without opening the thread.
- **Review changes.** Review in the Changes panel starts a second agent in Plan mode (it can only read) on the diff you are looking at; what it finds comes back as comments on the lines, for you to prune and send. The cog picks another model as the reviewer and what else to look for. The reviewer can be any model or agent. It only reads and can't hand out work.
- **Sandbox for commands.** Settings, Rules: Claude Code's sandbox for shell commands, for every thread or only for work nobody watches, with the sites commands may reach. Whether it can run is up to Claude Code; on Windows it is often not available yet, and the thread then stops or says it runs without one, whichever you chose.
- **Agents kept open.** Settings, Token use: how long a thread's agent process stays open after its last turn (15 minutes unless you change it) and how many idle ones are kept at once (4). Each holds its own copy of every MCP server in its config, so lower both on a machine short of memory; a closed one resumes at its next message. On Windows and Linux, idle agents also close when the computer has less than 1 GB of memory free (the line is yours to set, or turn off). The same section shows what is open now, the memory each agent and everything it started takes, and a button that closes the idle ones. Each open agent has its own Close button. An agent that still has a background command, subagent or monitor alive is spared by the early closers; when the idle time closes it, the thread says so and that work is stopped with it (on Windows the whole process tree, so nothing is left running unlisted). A switch keeps such agents open instead, four hours at most.
- **Old threads pick up again.** Claude Code clears conversations it has not used for a month. A thread whose conversation is gone starts a new one by itself, says so once, and sends your last message again.
- **Your MCP servers, one by one.** Settings, Token use lists the MCP servers from your own Claude Code config as threads report them. Every one starts once per open thread, so switch a heavy one off and nothing loads it, while the rest still do.
- **Copy and Read aloud on replies.** Point at a reply for its buttons. Read aloud uses a voice installed on your computer: nothing is sent anywhere and nothing is billed. Voice, speed and an off switch are in Settings, General.
- **Edit a plan before approving it.** Edit on a plan card turns the plan into text you can rewrite; approving sends your version, and the agent is told the plan was edited.
- **Connectors per project.** The sliders button on a connector limits it to the projects you pick, so its tools (and their tokens) stay out of the rest, and out of Kip.
- **Spending ceiling.** Settings, Rules: a ceiling on a day's and a month's spend across every project and model. Once it is reached, automations skip, Kip and teammates start no threads, a goal pauses and PR Watch holds what is new, until the day or the month turns. Your own messages always go. The sidebar shows it from half way, and a switch leaves Claude turns out for people on a plan login.
- **Preview tools.** A switch at the top of the Preview panel gives a thread's agent (Claude Code, and other agents from their next session) a hidden preview page of its own: open the dev server, read the page, click, type, take a picture, read the console. Local pages only unless you allow other sites, files only from the thread's own folder, two pages at a time (an idle one makes room and its thread is told). It never types into password, card or code fields, and frames and links that lead off the allowed addresses are blocked and noted in the console.
- **OpenAI-compatible servers.** Settings, Models: OpenAI, Groq and xAI on your own key, or any server that speaks chat completions. Kip Agent translates on this computer; the key goes only to that server.
- **Automation grants and test runs.** An automation can be held to what you granted: it reads freely and changes things only as listed. A grant on a command covers exactly that command (`npm test`), or anything after it when it ends in a star (`npm test *`); each command in a chained line needs one, and anything beyond plain commands (a command inside another, output written to a file) fits only a grant with no words. A grant on Write or Edit names a folder, one on WebFetch a site. Test run reads for real, runs nothing that changes anything, and lists what it wanted, one click from granted (Claude Code runs only). Schedules also take a one-time moment and cron.
- **Allow rules and project rules.** Rules can answer an approval for you (never in Plan mode, and never beats a deny), and a rule can apply to one project only.
- **Threads on the phone.** The phone page opens a thread and shows its last messages with keys hidden; with the setting on it can also message or stop it. A thread in a freer mode than your default takes messages from the computer only (stopping it from the phone always works). Keys and tokens are hidden in everything the page and the Telegram bot are sent.
- **Export and ship.** The palette exports a thread as Markdown or JSON, secrets hidden. "Commit, push, PR" in the Changes panel does all three; a `krypt.json` can add action buttons to the terminal and a teardown command for worktrees, each run only after you allow that exact line.
- **Stop** any turn with `Esc`. Send follow-ups while it works.
- **Discord presence**: "Kip Agent" and whether an agent is working. Never project names or code.
- **Your own agents.** The Agents page (the robot on the rail): a saved role (instructions, model, effort, mode, skills, a starter message) you start a thread from, in the composer or with `Ctrl+K`. Export one as a file or text to share it; an imported one is shown in full before it is added, and can't ask for a freer mode than Plan or Ask.
- **Repings.** The Repings page (the loop on the rail): pick a driver model and one to six worker models, say what the job is and how many rounds it may take. The driver writes a brief for each worker, they do the reading, running and editing, and when they report the driver gets their reports, what changed in the folder and, if you gave one, your check command's result, and decides the next round. The driver has no tools of its own, so the costlier model's tokens go on deciding. Every seat is an ordinary thread you can open, and you can answer the driver or steer it by typing in its thread. It stops at the round limit, at your spending ceiling, when the driver says it is done or asks you something, or when you press Stop or Pause. Tested on mock models only: no saving is claimed.
- **Boilerplate.** The Boilerplate page (the plate on the rail): a plate is what a job starts with. Write an opening message or load it from any text file, mark what changes each time as `{{blanks}}`, and add files for the project folder if you want them. Use one from the page, from `Ctrl+K` or from the message box of a new thread: you fill the blanks, see the message and what each file would do, and the message lands in the box. Nothing is sent until you send it, and a file already in the folder is kept unless you tick it. A plate can name one of your agents, and can be exported and imported as one file, shown in full before it is added.
- **Rule suggestions.** Settings, Rules: when you keep answering the same approval the same way, it is offered as a rule. Nothing becomes a rule until you press Add; risky commands are never offered as "always allow".
- **Hooks.** Settings, Rules: your own command after a tool call (a formatter after each edit) or after each turn (a test run), with its output shown to the agent when you want.
- **Skill files.** Settings, Token use: write, edit, import and remove skills, yours or a project's. Every agent and model gets them, and so do the ones already in another agent's folder (Codex, Gemini CLI, Cursor and the shared one).
- **Two threads side by side.** A thread's menu in the sidebar, or `Ctrl+K`: a second thread next to the one on screen, each with its own message box.
- **Kip on Telegram and Discord.** Your own bot is Kip Warden: message him to start, check, message or stop threads and run automations. Make it Kip gives the bot his name (and his picture on Discord).
- **Discord bot.** Settings, Phone and bots: your own Discord bot, like the Telegram one. Approvals arrive with Allow and Deny, workflow steps with Keep going and Stop here, and what you write goes to Kip. Under the token you name who may use it by Discord username; it answers nobody else, and each name is tied to the account that first uses it. It works in a direct message, and with Answer in servers on it also answers a message that mentions it in a server (`@bot status`). Approvals go to your direct message unless you write `here` in the channel you want them in. It needs no privileged intents.
- **Browser profiles.** Settings, Connectors: named profiles that keep the preview signed in. Pick one per thread in its Preview panel; the agent's own preview copy uses the same sign-ins. Cookies can be imported from a cookies.txt or JSON export, site by site; the app never reads another browser's cookie store, and a copy of a thread never keeps the profile.
- **Use my computer.** Plugins, Desktop control (off by default): an agent works in your open apps in the background while you keep your mouse and keyboard. It reads a window's buttons and fields, fills them in and presses them, even when the window is covered. Press Use my computer on Home or in the floating Kip, or Desktop in a thread's header. Every agent and model that can use tools gets it. It asks before it presses Send, Delete, Pay or the like, never fills in a password box, and can't touch Kip's own window. Stop or `Ctrl+Alt+End` ends it at once. Your real mouse and keyboard are the fallback, for apps that show no buttons. Tried on Windows with Codex and Claude on a test form; not yet on a real Mac or Linux desktop. It runs on [agent-desktop](https://github.com/vercel-labs/agent-desktop) (Apache-2.0).
- **It gets quicker.** When an agent gets something done in your apps, Kip keeps the quickest way that worked and gives it to the next agent, whichever AI that is. If a button has moved or been renamed, the agent finds its way and the new way replaces the old. No AI is called for this, so it costs nothing. Brain, What it learned shows the first time against the quickest, counted and timed on your own computer.
- **Quick commands.** With that on, tell Kip "open calculator", "switch to Discord", "press Save" or "scroll down" and he does it himself, with no model and no tokens.
- **Show Kip how.** Brain, What it learned: press the button, do a task once in your own apps, and Kip writes the steps down for you to correct. Every agent gets them when a task asks for it. He notes which buttons you press and which fields you fill in, never what you type. Recording is on Windows; anywhere else you write the steps yourself.
- **One window, or another computer.** With "Pick a window when handing over" on, the Desktop button lists your open windows and the agent sees and uses only the one you pick. Hand it a remote desktop window (Chrome Remote Desktop, or anything reached over Tailscale) and it works on that computer instead of yours. Not yet tried with a real remote desktop.
- **Screen reading.** Plugins: the words on a screenshot with where each one is, read on your computer (Windows' own OCR; tesseract on Mac and Linux). Models that see no pictures can then use the iPhone, Android and Desktop tools, and it costs far fewer tokens than a picture.
- **Image generation.** Plugins: an agent makes pictures with ComfyUI on your own graphics card and saves them in the thread's folder. No account and no cost per picture. Not yet tried with a real ComfyUI.
- **Share a preview.** Plugins: a Share button in the preview panel makes a temporary public link to your local site through Cloudflare's Quick Tunnels, for a set time and optionally only for named email addresses. Only you can start one. Not yet tried with a real tunnel.
- **Recording.** Plugins: an agent records its preview page (with ffmpeg) or the Android emulator as an .mp4 in the thread's folder. Not yet tried with real ffmpeg or a real device.
- **Docker.** Plugins: an agent lists your containers, reads logs and starts, stops or restarts one, for every container or only the project's own. Not yet tried with a real Docker.
- **Offline dictation.** Plugins: the microphone button transcribes on your computer instead of at ElevenLabs. Parakeet (25 European languages) needs one 672 MB speech model, which the app fetches only when you press Download and checks before keeping; whisper.cpp, which you set up yourself, covers other languages. Parakeet has been run on its own English sample on one Windows computer (3.8 seconds of speech in 0.3 s, about 1.3 GB of memory while in use); whisper.cpp has not been tried with a real program yet.
- **Linked computers.** Plugins: link Kip Agent on your other computers over Tailscale, by address and a six-digit code. No domain, no certificate, no port opened to the internet. Computers, on the left bar, then shows each one: on or off, its graphics card, and what it works on. Start work there, read it, message it and stop it from here, or ask Kip to. When a job you sent ends or waits for you, this computer says so, also when it was off at the time. The thread runs there, in at most that computer's default mode, under its unattended limits and spending ceiling, and an approval is answered at that computer, never from another one. Up to twelve. Run between two separate Windows computers on 2026-12-22 (linking, and Kip starting work); the Computers window with three copies on one computer. Not yet run on a Mac or Linux.
- **Workflows.** Workflows have their own icon on the sidebar's rail, next to Automations, and the page is the builder: it opens on the canvas, with examples to start from. A workflow is drawn on a canvas: drag steps in from the left, wire them by dragging from a dot, and the Start node holds the trigger and the first prompt. Steps: tell the agent the next thing (on its own model and permissions if you like), run a command with a Pass and a Fail path (wire Fail through a fix and back for a loop), ask you yes or no (from the app, your phone, Telegram or Discord), go one way or another on what the agent said or what a step put out, wait some minutes, or end the run. Steps that reach outside without an agent: call a web address (GET, POST and the rest, with headers and a body), message you (a notification here and your linked Telegram or Discord) or a Slack or Discord channel through its webhook, and comment on a GitHub issue or open one. Later steps use earlier outputs as `{{last}}` and `{{out.…}}`; tokens and webhook addresses go in secrets, kept encrypted and never shown to the agent. Parallel runs two to four paths at once, each extra path in a thread of its own, and Join waits for all of them. While a run goes, the step it is on is marked on the canvas. The canvas is React Flow (MIT).
- **More in the connector directory.** Phones and emulators (Android, and the iOS Simulator on a Mac), and Higgsfield for images and video on your own Higgsfield plan.
- **Settings as pages.** Settings opens in the main pane on an Overview: a card per group (Add-ons, Models, Safety, Away, App) showing what is on right now, and a search box that finds any setting by name and takes you to it. Plugins, Agents (your own) and Connectors each have an icon on the rail and open as whole pages. Settings itself is the rest: a list of sections down the left (Models, Agent programs, Auto model, Token use, Rules and limits, Phone and bots, General, Env variables, Appearance, Kip, Keyboard) opens each as a page of its own.
- **Plugins.** A page of its own among them (the cog, then Plugins, or Plugins in the palette), for abilities that need something installed first: a searchable list by section, each plugin with its icon, state and switch, and a click opens it in full. Each card says what the plugin gives an agent, what it needs on Windows, Mac and Linux, the setup steps with commands to copy, and what is still missing on this computer. Kip Agent installs nothing for you.
- **Krypt suggestions.** Kip is made by Krypt, and your AI knows Krypt's other products. When you talk about license keys, payments, selling software, a bio page or picking a coding agent, it may mention Krypt Pay, Krypt Bio or Krypt Code once in that thread, and says they are ours. It works on any AI, sends nothing anywhere, and adds nothing to a message about something else. Off: Settings, General, Krypt suggestions.
- **Krypt Pay.** The first plugin: your shop on krypt.cc. Paste a secret key (it is kept encrypted and never shown to a model) and an agent can read orders, customers, tickets and analytics, make changes, and build Krypt Pay checkout into your own site from the developer guide. A test key is free to work; with a live key every change shows an approval card first, even in a thread on Full access, or you can set it to look only.
- **Krypt Marketo.** The second Krypt plugin: with Krypt Marketo installed, an agent in a thread makes reels and runs your Instagram, X, TikTok and YouTube accounts through Marketo's own tools. Pick how far it may go (look only, ask before every change, or follow the thread's mode); what Marketo reads from pages, comments and messages reaches the agent marked as other people's text. Marketo's own daily limits and approvals stay in force.
- **Trim.** A built-in plugin that shortens long command output before the model reads it: the start, the end and the lines that look like failures stay, and the agent can read the whole of it back or search it. Works on every Claude Code thread, with nothing to install. Off until you turn it on; you set how long is too long and how much stays.
- **More ways to spend less.** Five more built-in plugins beside Trim, each with its own switch: a checks helper (tests, builds and log searches run in a helper on the quick model, and only what failed comes back), batch reads (several reads, searches and listings in one call), a fresh thread offer (a long thread offers a new one with a short note you can change before sending), an instruction check (says once when a project's instruction files are large and lists the heavy parts) and cache fit (threads on Claude itself keep their cache for five minutes or an hour, by how you pause). The presets set four of them. None has been measured on a real model yet; each plugin's card says what was run.
- **Smallest change.** A plugin, off by default and marked Labs, that asks the agent in new threads for the least new code that fully does the job, without cutting validation, error handling, security or accessibility. Its rules are adapted from [Ponytail](https://github.com/DietrichGebert/ponytail) (MIT License). On our 24 tasks, on top of Saver and Auto model, it wrote less code at the same cost.
- **Appearance.** Settings, Appearance: seven accent themes or your own three colours, backdrop tone (true black included), grid and grain, how see-through the glass is, tight or round corners, text size, reading and code fonts, code colours, conversation width and reduced motion. A look can be copied as text and pasted on another computer.
- **Command center.** One shortcut from anywhere on the computer (`Ctrl+Alt+Space` unless you pick another on the Overlays page) puts a box in the middle of your screen: what waits on you, with Allow and Deny, the threads that are doing something, and one line that finds any thread by name or asks Kip. The shortcut again, Esc or a click elsewhere puts it away.
- **Floating Kip.** The Overlays page: Kip's head on your desktop, on top of everything. Click him to text him, talk to him or answer an approval; drag him anywhere; right-click to hide him. A number shows when something waits on you, and his answer shows beside him when the chat is closed. Three sizes. With the island off, `Ctrl+Alt+K` opens his chat.
- **Overlays page.** The layers icon on the rail: the island, floating Kip, the dock and the command center in one place, under a picture of the screen that shows where each sits.
- **Thread dock.** The Overlays page: a slim strip on the right or left edge of the screen with a tile per thread that is working, waiting on you, pinned or just finished. Hover to see what each is doing and answer approvals; click to open the thread. Can hide to a thin line until the mouse touches it.
- **Krypt Editor plugin.** Plugins, Krypt: an agent edits the project open in your Krypt Editor (cuts, captions, reframing, shorts, export) while you watch. Look only, ask before every change, or follow the thread's mode; AI pictures, video and voices, screen recording and sending to Marketo always ask.
- **Databases plugin.** Plugins, Code and data: add Postgres, MySQL or SQLite databases; agents read tables and run SQL without ever seeing the password. Reads run read-only; each database says whether changes are refused, ask you every time, or follow the thread's mode.
- **Codebase search plugin.** Plugins, Code and data: agents search a project by meaning ("where is the session token checked") from a local index built with an embedding model in Ollama or LM Studio. No code leaves the computer; env and key files are never indexed.
- **Local voices plugin.** Plugins, Make: replies read aloud by Piper, a natural-sounding voice that runs on this computer, instead of the system voices. You pick the program and a voice; nothing is sent anywhere.
- **Simple and Advanced.** Simple is the app for people new to coding agents: one box to say what you want done, two choices (Ask me first, Just do it), a short model list, Home, the Brain and Settings in the bar with the rest behind the dots, one guided settings page (Claude, free models or your own key; how careful; spending presets and a daily limit; look), starter tasks, and approval cards that ask in plain words. Advanced shows every control. A new install looks for the AI you already have and shows one button to start with it, or free models when there is none. New installs start in Simple; switch at the top of Settings or from the palette.
- **Android emulator.** With the Android SDK installed (Android Studio is the simplest way), an agent can start an emulator, see its screen, tap, swipe, type, list what is on screen, install an .apk it built, open a web address and read the device log. Works in Claude Code threads and in agents such as Codex and Antigravity. Kip Agent downloads nothing. Off by default (Plugins).
- **iPhone on Windows and Linux.** With [vphone-windows](https://github.com/atomsprout/vphone-windows) running, an agent can see the virtual iPhone's screen, press its buttons, open apps, install an .ipa it built and set a location; taps go through the desktop tools on the phone's window. Works in Claude Code threads and in agents such as Codex and Antigravity. On Linux it talks to vphone-linux; on a Mac the iOS Simulator connector does the job. You install and start the emulator yourself. Off by default (Plugins).
- **Screenshots for every model.** A screenshot a tool takes reaches free models and OpenAI-style servers as a real picture (the latest two unless you change it in Settings, Models), not just the word "[image]".

## How it works

Electron + Vite + React + Tailwind, the Krypt liquid-glass kit from Krypt Marketo.

Threads run on one of two runtimes:

- **Claude Code**, through the [Claude Agent SDK](https://code.claude.com/docs/en/agent-sdk) (`@anthropic-ai/claude-agent-sdk`) in streaming-input mode. Claude threads use your Claude login. Local and hosted model servers use the same harness pointed at another Anthropic-compatible endpoint (`ANTHROPIC_BASE_URL`, with every model slot mapped to the chosen model), so they get the same tools, approvals, plan mode and connectors. One live session per thread, so new messages, mode and model changes, and interrupts reach the running agent at once. Idle sessions close after 15 minutes and resume from their session id. Tool permission prompts go through `canUseTool` to the UI.
- **ACP** ([Agent Client Protocol](https://agentclientprotocol.com), `@agentclientprotocol/sdk`) for other agents. One agent process per open thread, talking newline-delimited JSON-RPC on stdio. The agent reports messages, thoughts, tool calls with diffs, plans, modes and model options; its permission requests and sign-in become cards. Sessions resume with `session/resume` (or `session/load`) when the agent supports it.

A thread can move to any other agent or model at any time. One agent can't read another's session, so the next message carries the conversation as text, once (the latest 40,000 characters, less for a small model).

API keys and connector tokens are encrypted with the OS keychain through Electron `safeStorage` and never go back to the window. On Linux with no keyring they are saved without encryption, and Settings says so.

```
electron/
  main.ts        window, IPC, Discord presence
  runner.ts      picks the runtime per thread; Claude Code sessions: streaming, approvals, plan, questions
  acp.ts         ACP agents: process, session, updates, permissions, sign-in
  providers.ts   model lists, endpoint environment, ACP registry
  connectors.ts  MCP servers for both runtimes; connectors of other AI apps are read by mcpfiles.ts
  oauth.ts       browser sign-in for remote MCP servers (PKCE, dynamic or your own client, refresh)
  automations.ts scheduled, manual, URL and event runs; goals
  triggers.ts    event triggers: GitHub and Sentry polling, file watchers
  guard.ts       approval rules, loop guard, run limits and checkpoints, empty-reply retry
  memory.ts      Kip's facts (told to every thread) and task list
  chief.ts       the digest and prompts for the morning brief and check-ins
  usage.ts       per-turn token and spend rows, reports, CSV
  activity.ts    the activity log
  sessions.ts    sessions of every agent on disk: list, import, search
  agentkit.ts    skills and project instructions for agents that don't read them themselves
  phone.ts       the phone page (LAN) and the Telegram bot; phonePage.ts is the page
  discordbot.ts  the Discord bot (Gateway and REST), same rules as the Telegram one
  profiles.ts    browser profiles for the preview, and cookie import
  desktop.ts     desktop tools: screen pictures, and mouse and keyboard through resources/desktop-helper.ps1
  templates.ts   agent templates; hooks.ts the person's hooks; ruleideas.ts rule suggestions; skillfiles.ts the skills manager
  free.ts        free-model router: Anthropic Messages in, OpenAI chat out, rests a route on 429 and tries the next
  kip.ts         Kip: his prompt and in-process MCP tools over threads and automations
  crew.ts        teams: delegate, message_teammate, remember; answers back to the lead; Stop, Resume, Reassign
  cli.ts         the krypt command's loopback server; installs resources/krypt-cli.mjs and its launcher
  mcphost.ts     per-thread http MCP servers for ACP agents (Chrome, team)
  browser.ts     Chrome: the extension's WebSocket, and the chrome tools (in process for Claude Code, http MCP for ACP agents)
  island.ts      the island window: placement, hover hit-testing, Ctrl+Alt+K
  overview.ts    what each thread is doing, in a line: for the island and Kip
  bus.ts         transcript events shared by both runtimes
  secrets.ts     encrypted keys and tokens
  store.ts       projects, threads, providers, transcripts, settings (JSON in userData)
  git.ts         status, diffs, branches, commit, push, pull request links, worktrees
  attachments.ts pasted and dropped files, served to the window on krypt-att://
  files.ts       project file list for @ mentions
  terminal.ts    shell per folder (node-pty)
  editor.ts      finds installed editors for Open in
  voice.ts       ElevenLabs speech to text for dictation, and the offline engines
  parakeet.ts    offline dictation with Parakeet, in a process of its own
  speechmodel.ts Parakeet's speech model: fetched on a button, checked, kept
  discord.ts     Rich Presence (KRYPT-BRANDING.md, Discord presence)
  preload.ts     window.krypt API

  Running and routing
  route.ts       Auto model: sorts each message to a tier, for Claude Code and ACP agents
  queue.ts       the message queue and steer
  goal.ts        thread goals: a check command and retries until it passes
  breaker.ts     out-of-quota marks per provider or model, until the limit resets
  prices.ts      model prices: Claude Code's figure, the person's own, OpenRouter's list
  freefind.ts    the free-model finder (reads models.dev, adds nothing)
  agentlean.ts   Trim's size passed to ACP agents' own output limits
  trim.ts        Trim: long tool output shortened, the whole of it kept for read-back
  look.ts        batch reads: several reads, searches and listings in one call
  instrfiles.ts  the instruction check: what an agent loads by itself, with rough sizes
  cachefit.ts    cache fit: a thread's cache length from how the person pauses
  smallcode.ts   smallest change: the rules a new conversation's prompt begins with
  wipeguard.ts   refuses a recursive delete widened by an empty variable
  secretguard.ts hides keys in tool output before the model reads it
  promptcheck.ts check before send, and next-message suggestions
  review.ts      review changes: tour, findings, proofs
  compareset.ts  compare results: checks per copy, gather
  prwatch.ts     PR Watch and the pull request view
  forge.ts       what PR Watch asks each host: GitHub, GitLab
  issues.ts      a thread started from an issue: GitHub, GitLab, Linear
  settle.ts      settling threads and their worktrees
  projectfile.ts krypt.json: worktree copy, setup, teardown, actions
  servers.ts     running servers started by threads, and agents' memory
  open.ts        every link the app opens in the browser
  testenv.ts     test hooks, refused in an installed app
  safefile.ts    crash-safe JSON writes with a .bak
  applog.ts      the app's own log, one file a day, redacted
  zip.ts         the zip the log export writes
  updates.ts     update check against the repository's releases and krypt.cc/kip
  exporter.ts    thread export

  Windows and tools
  dock.ts        the thread dock window
  float.ts       floating Kip's window: placement, dragging, hit test
  center.ts      the command center window and its shortcut
  pane.ts        preview tools: hidden pages agents can read and drive
  share.ts       share a preview through cloudflared
  recording.ts   screen recordings for the preview and Android tools
  ocr.ts         words in a screenshot, read on this computer
  piper.ts       local voices for read aloud
  plugins.ts     the Plugins page's checks
  android.ts     Android emulator tools; vphone.ts the virtual iPhone
  docker.ts      Docker tools; databases.ts database tools; codesearch.ts codebase search
  imagegen.ts    image generation through the person's ComfyUI
  link.ts        linked computers over Tailscale
  kryptpay.ts    Krypt Pay tools
  krypthub.ts    Krypt apps with their own MCP server (makeHub); hubs.ts the list, marketo.ts and kryptedit.ts the two apps
extension/      Kip Agent for Chrome (Manifest V3, load unpacked; shipped beside the app)
shared/types.ts, shared/presets.ts (built-in providers and connector catalog)
src/
  App.tsx, components/ (Sidebar, Transcript, Composer, ChangesPanel, PreviewPanel, TerminalPanel, CommandPalette, SettingsModal, AutomationsPage, ActivityModal, ImportModal, settings/, glass/)
  kip/ (Island.tsx, TasksPanel.tsx, Kip.tsx: 3D Kip and his screen face, char3d.ts: Krypt Marketo's character renderer)
  state/store.ts (zustand)
```

## Sign-in

- **Claude**: the way Claude Code does, with your existing Claude Code login or `ANTHROPIC_API_KEY` in the environment. The Claude Code build ships with the SDK. Settings can point it at your own `claude` executable instead. Thread titles, commit messages and pull request text come from the text model in Settings, General: by default Haiku on that login for Claude threads and the thread's own model on a model server, or any model you pick. Turn the titles off there.
- **Local servers**: nothing. Start Ollama (0.14+), LM Studio (0.4.1+) or llama-server and their models show up.
- **Hosted servers**: paste a key in Settings, Models.
- **Connectors**: Sign in opens the browser and comes back to `http://127.0.0.1:47931/callback`. Apps that need your own OAuth app must list that address as a redirect URL. Tokens are encrypted and refreshed before they run out.
- **Voice input**: Parakeet's one-time download, or an ElevenLabs API key in Settings, General (that speech is billed to the ElevenLabs account).
- **Agents**: each signs in its own way. When one asks, a card offers its sign-in methods. Codex and Gemini CLI also take an API key in Settings, Agent programs.

## Run

```bash
npm install
npm run dev        # Vite + Electron with hot reload
npm run start      # build and launch
npm run typecheck
npm run dist       # the installer for the system you are on, in release/
```

## Keys

| Key | Does |
|---|---|
| `Enter` / `Shift+Enter` | Send / new line |
| `Esc` | Stop the running turn |
| `Y` / `N` | Allow / deny the pending approval |
| `Ctrl+N` | New thread in the current project |
| `Ctrl+D` | Toggle Changes |
| `Ctrl+P` | Toggle the preview |
| `` Ctrl+` `` | Toggle the terminal |
| `Ctrl+K` | Search and actions |
| `Ctrl+Tab` | The thread you were on before; hold Ctrl and press Tab again to go further back |
| `Ctrl+F` | Find in the thread |
| `Up` / `Down` | Recall earlier messages |
| `Ctrl+S` | Stash the draft, or bring the newest one back |
| `Ctrl+Shift+Space` | Start / stop dictation |
| `/` / `@` | Commands / file mentions in the composer |
| `Ctrl+,` | Settings |
