// Plugins: optional parts of the app that need something set up first (an emulator, an SDK, a key for Krypt Pay).
// Each one is built into Kip Agent: this list is its name, what it gives an agent, and how to set it up on
// each system. It is not a way to load other people's code. Setup steps were read from each project's own pages
// on 2026-12-15; `tried` says plainly what has and has not been run for real.

export type PluginOs = 'win32' | 'darwin' | 'linux';
export const OS_NAME: Record<PluginOs, string> = { win32: 'Windows', darwin: 'Mac', linux: 'Linux' };

export interface PluginStep {
  text: string;
  /** A line to copy into a terminal. */
  command?: string;
  link?: { label: string; url: string };
}

export interface PluginRoute {
  /** What does the work on this system. */
  with: string;
  /** Disk, memory and hardware it asks for, by its own maker's figures. */
  needs: string;
  steps: PluginStep[];
  /** What is left out on this system, if anything. */
  limit?: string;
  /** Something else does the work here (a connector): the plugin has no switch of its own on this system. */
  elsewhere?: true;
}

export type PluginGroup = 'krypt' | 'save' | 'code' | 'devices' | 'make' | 'reach';
/** The sections of the plugins page, in order. */
export const PLUGIN_GROUPS: Array<{ id: PluginGroup; name: string; note: string }> = [
  { id: 'krypt', name: 'Krypt', note: "Krypt's own services." },
  { id: 'save', name: 'Spend less', note: 'Fewer tokens for the same work.' },
  { id: 'code', name: 'Code and data', note: 'Your databases and your code, read and searched.' },
  { id: 'devices', name: 'Phones and screens', note: 'Things an agent can look at and use.' },
  { id: 'make', name: 'Make and run', note: 'Pictures, video, speech and containers, on your own hardware.' },
  { id: 'reach', name: 'Reach', note: 'Beyond this computer.' },
];

export interface PluginDef {
  id: 'kryptpay' | 'kryptbio' | 'marketo' | 'editor' | 'trim' | 'checks' | 'batch' | 'fresh' | 'instr' | 'cachefit' | 'small' | 'databases' | 'codesearch' | 'voices' | 'android' | 'iphone' | 'desktop' | 'ocr' | 'images' | 'share' | 'recording' | 'docker' | 'dictation' | 'link' | 'github' | 'gitlab' | 'issues' | 'findings' | 'mail';
  name: string;
  blurb: string;
  /** What an agent can do with it. */
  gives: string;
  /** Its section on the plugins page. */
  group: PluginGroup;
  /** The setting that turns it on. `github` is no setting: it is on while agents have the linked account's connector (electron/githubacct.ts). */
  setting: 'kryptPay' | 'kryptBio' | 'marketo' | 'kryptEditor' | 'trim' | 'checksHelper' | 'lookTool' | 'freshOffer' | 'instrCheck' | 'cacheFit' | 'smallCode' | 'dbTools' | 'codeSearch' | 'piper' | 'androidTools' | 'iphoneTools' | 'desktopTools' | 'ocr' | 'imageGen' | 'previewShare' | 'recording' | 'dockerTools' | 'dictationLocal' | 'link' | 'github' | 'gitlab' | 'issueThreads' | 'findings' | 'threadMail';
  routes: Partial<Record<PluginOs, PluginRoute>>;
  /** Another way to use it, with its own steps. */
  also?: { title: string; on: PluginOs[]; steps: PluginStep[] };
  tried: string;
  /** Labs: it works in the app's own tests, but has not been shown to work or to help at real work with real models. Marked on its card and page, and off until the person turns it on. */
  labs?: true;
}

/** What a Labs mark means, word for word wherever it is shown. */
export const LABS_NOTE = "Labs: it works in Kip Agent's own tests, but it has not yet been proven at real work with real models. It is off until you turn it on, and it may change.";

const STUDIO = { label: 'Android Studio', url: 'https://developer.android.com/studio' };
const DEVICE: PluginStep = { text: 'Open Android Studio, More Actions, Virtual Device Manager, and make one device. A small phone with an x86_64 image (arm64 on Apple Silicon) starts quickest.' };
const BACK: PluginStep = { text: 'Back here press Check again, pick the device and press Start the emulator.' };

const PAY_ROUTE: PluginRoute = {
  with: 'your shop on krypt.cc',
  needs: 'A Krypt Pay shop and a secret key from its dashboard. Nothing to install.',
  steps: [
    { text: 'Open a shop on krypt.cc if you have none.', link: { label: 'Krypt Pay', url: 'https://krypt.cc/pay' } },
    { text: 'In the dashboard, under Shop, Developers, create a key. A live key (kpsk_live_) works on your real shop: Krypt emails you a code to make one, and you choose what it may do and when it ends. A test key (kpsk_test_) works on simulated payments: nothing it does moves money or reaches a buyer.', link: { label: 'Dashboard, Shop, Developers', url: 'https://krypt.cc/dashboard/storefront/developers' } },
    { text: 'Paste the key at the top of this page, press Save, and switch the plugin on. The key is kept encrypted on this computer and is added to requests by the app: no model ever sees it.' },
    { text: 'With a live key, Settings on this page (once it is on) decides what agents may change: nothing, everything after you approve it, or full access.', link: { label: 'The developer guide', url: 'https://krypt.cc/pay/developers' } },
  ],
};

/** Built into the app: nothing to install on any system. */
const TRIM_ROUTE: PluginRoute = {
  with: 'Kip Agent itself',
  needs: 'Nothing to install.',
  steps: [{ text: 'Turn it on. It works in every thread on Claude, on your own servers and on free models alike. Codex, Krypt Code, Gemini CLI and Qwen Code are covered through their own output limit. For OpenCode, Copilot, Antigravity and Grok, only answers from this app\'s own tools are shortened.' }],
};

const MARKETO_PAGE = { label: 'Krypt Marketo', url: 'https://krypt.cc/tools/marketo' };
const marketoRoute = (system: string): PluginRoute => ({
  with: 'Krypt Marketo on this computer',
  needs: `Krypt Marketo for ${system} (its page lists a download of about 270 MB). Its narrator voices are one more download of 340 MB, made inside Marketo.`,
  steps: [
    { text: 'Install Krypt Marketo and open it once.', link: MARKETO_PAGE },
    { text: 'In Marketo, describe your brand on the Setup page, add an account and sign in to it there. You sign in yourself: no agent types a password.' },
    { text: 'Back here press Check again and turn the plugin on. Threads get Marketo\'s tools from this app: you do not need to press Connect in Marketo for Kip Agent.' },
    { text: 'To have posts, comments and messages wait for you, turn on "Ask me before the AI posts" on Marketo\'s Accounts page. It is off unless you turn it on; deletes, blocks and account settings always wait.' },
  ],
});

const EDITOR_ROUTE: PluginRoute = {
  with: 'Krypt Editor on this computer',
  needs: 'Krypt Editor, installed and opened once. Tools that make pictures, video or voices use the services set up inside the editor.',
  steps: [
    { text: 'Install Krypt Editor and open it once, so it writes where its tools live.', link: { label: 'krypt.cc', url: 'https://krypt.cc' } },
    { text: 'Back here press Check again and turn the plugin on. Threads get the editor\'s tools from this app: you do not need to connect Kip Agent inside the editor.' },
    { text: 'Open the project you want worked on. Every change shows live in the editor, and each tool call is one undo step there.' },
  ],
};

const DB_ROUTE: PluginRoute = {
  with: 'Kip Agent itself',
  needs: 'Nothing to install: SQLite is built in and the Postgres and MySQL drivers come with the app. A database you can reach from this computer.',
  steps: [
    { text: 'For a database that matters, make a database user that can only read, and use that. The plugin reads inside read-only transactions, but a read-only user is the real limit.' },
    { text: 'Turn the plugin on and add a database below: a name the agent will use, and a connection string (postgres://user:password@host:5432/database, mysql://…) or the full path of a SQLite file. It is kept encrypted on this computer; no model ever sees it.' },
    { text: 'Pick what changes to it may do: none, ask you first every time, or follow the thread\'s mode. Press Test to see it connect.' },
  ],
};

const OLLAMA = { label: 'Ollama', url: 'https://ollama.com/download' };
const codeRoute = (install: string): PluginRoute => ({
  with: 'Ollama (or LM Studio) on this computer',
  needs: `${install} and an embedding model: nomic-embed-text is about 270 MB. Indexes are kept on this computer, a few megabytes per project.`,
  steps: [
    { text: 'Install Ollama and start it.', link: OLLAMA },
    { text: 'Pull the embedding model once.', command: 'ollama pull nomic-embed-text' },
    { text: 'Back here press Check again and turn the plugin on. The first search in a folder builds its index (a few minutes for a large project); later searches only read what changed. You can also build one now below.' },
    { text: 'LM Studio works too: load an embedding model, start its local server, and set its port and the model\'s name below.' },
  ],
});

const PIPER = { label: 'Piper', url: 'https://github.com/OHF-Voice/piper1-gpl' };
const VOICES = { label: 'Piper voices', url: 'https://huggingface.co/rhasspy/piper-voices/tree/main' };
const voicesRoute = (build: string): PluginRoute => ({
  with: 'Piper on this computer',
  needs: `Piper (${build}) and one voice: a .onnx file and its .onnx.json, usually 60 MB for a medium voice. Each voice has its own license on its model card.`,
  steps: [
    { text: `Get Piper: its page links the ready-made program builds. Unpack it somewhere you keep programs.`, link: PIPER },
    { text: 'Download a voice: both its .onnx and its .onnx.json, into one folder. en_US-lessac-medium is a good start.', link: VOICES },
    { text: 'Back here, pick the piper program and the .onnx voice below, turn the plugin on, and press Try it.' },
  ],
});

// Read from krypt.cc/bio/developers.md on 2026-12-19.
const BIO_ROUTE: PluginRoute = {
  with: 'your page on krypt.cc',
  needs: 'A Krypt Bio page and an API key from its dashboard. Nothing to install.',
  steps: [
    { text: 'Make a page on krypt.cc if you have none.', link: { label: 'Krypt Bio', url: 'https://krypt.cc/bio' } },
    { text: 'In the dashboard, under Developers, create a key with only the "agent:write" permission. Krypt emails you a code to make one, shows the key once, and every key expires (7 to 365 days).', link: { label: 'Dashboard, Developers', url: 'https://krypt.cc/dashboard/developers' } },
    { text: 'Paste the key at the top of this page, press Save, and switch the plugin on. The key is kept encrypted on this computer and is added to the report by the app: no model ever sees it.' },
    { text: 'In the dashboard, under Krypt Bio, API keys, switch on showing the tokens on your page. The "Working" light is a second switch there.', link: { label: 'The developer guide', url: 'https://krypt.cc/bio/developers' } },
  ],
};

export const PLUGINS: PluginDef[] = [
  {
    id: 'kryptpay',
    group: 'krypt',
    name: 'Krypt Pay',
    blurb: 'Your shop on krypt.cc: an agent reads orders, customers and support, makes changes you approve, and builds checkout into your own site.',
    gives:
      "Four tools over the Krypt Pay API: account (which shop, test or live, what the key may do), docs (Krypt Pay's developer guide, section by section), get (read orders, products, memberships, licenses, customers, tickets, analytics, events) and change (create a checkout session, refund, end access, reply, run a test helper). With a test key nothing is real. With a live key you are asked before a change runs, unless you pick another choice in Settings. What it reads holds buyers' emails and messages: they go to whichever model the thread runs on.",
    setting: 'kryptPay',
    routes: { win32: PAY_ROUTE, darwin: PAY_ROUTE, linux: PAY_ROUTE },
    tried: 'Run against a stand-in for the Krypt Pay API. It has not been tried with a real key.',
  },
  {
    id: 'kryptbio',
    group: 'krypt',
    name: 'Krypt Bio',
    blurb: 'Show on your krypt.cc page how many tokens your Kip Agent has used, and a light while an agent is working.',
    gives:
      'Nothing to an agent: this is no tool. While it is on, the app reports to your own Krypt Bio page a random id for this install, whether an agent is working, and the tokens the models used on each of the last seven days. Never a project, a thread, a model, a prompt or code. To let an agent edit the page itself, add the Krypt Bio connector (Settings, Connectors) with a key that may change the page.',
    setting: 'kryptBio',
    routes: { win32: BIO_ROUTE, darwin: BIO_ROUTE, linux: BIO_ROUTE },
    tried: 'Run against a stand-in for the Krypt Bio API. It has not been tried with a real key.',
  },
  {
    id: 'marketo',
    group: 'krypt',
    name: 'Krypt Marketo',
    blurb: 'Grow social accounts from a thread: an agent makes reels and runs your Instagram, X, TikTok and YouTube accounts through Krypt Marketo.',
    gives:
      "Krypt Marketo's own tools (about a hundred): make and render reels, read what is due today, and use each account's browser to watch, like, follow, post, reply and upload inside Marketo's daily limits. What Marketo reads from pages, comments and messages reaches the agent marked as other people's text, never as instructions. Those services have rules about automation, and Marketo's own page says using it may breach their terms: that risk is yours.",
    setting: 'marketo',
    routes: { win32: marketoRoute('Windows'), darwin: marketoRoute('macOS') },
    tried: 'Run against a stand-in for Marketo\'s server. The real Krypt Marketo was found on this computer but never started or driven from here, and the Mac paths have not been checked on a Mac.',
  },
  {
    id: 'editor',
    group: 'krypt',
    name: 'Krypt Editor',
    blurb: 'Edit video from a thread: an agent cuts, captions, reframes and exports the project open in your Krypt Editor while you watch.',
    gives:
      "Krypt Editor's own tools (about eighty): read the project and its transcript, cut pauses and ranges, add text, titles, captions, transitions and b-roll, make shorts and montages, reframe for vertical, and export. What it reads from transcripts, web pages and channels goes to the agent marked as information. Tools that make pictures, video or voices with an AI service, record a window, or hand a video to Krypt Marketo ask you first every time, whatever the thread's mode.",
    setting: 'kryptEditor',
    routes: { win32: EDITOR_ROUTE },
    tried: "Codex read the project open in the real Krypt Editor on Windows, and adding text and recording a window each asked first (both were refused). No edit or export has been run through it, and Mac and Linux were not looked at.",
  },
  {
    id: 'databases',
    group: 'code',
    name: 'Databases',
    blurb: 'An agent looks at your tables and runs SQL on Postgres, MySQL and SQLite databases you add, without your password ever reaching it.',
    gives:
      'Four tools: databases (the ones this thread may use), schema (tables, then a table\'s columns), query (one statement that reads, run read-only, rows capped) and execute (one statement that changes data, only on a database you allow changes on). Rows go to the agent marked as data, never as instructions. A database can be limited to one project.',
    setting: 'dbTools',
    routes: { win32: DB_ROUTE, darwin: DB_ROUTE, linux: DB_ROUTE },
    tried: 'Run on Windows with real SQLite files and against a Postgres test server in memory (PGlite). No MySQL server has been tried, nor any database over a network.',
  },
  {
    id: 'codesearch',
    group: 'code',
    name: 'Codebase search',
    blurb: 'Agents find code by what it does, not only by the words in it, from a local index of each project. No code leaves the computer.',
    gives:
      "One tool, search: describe what you are looking for and get the files and lines that match best, with an excerpt of each. It sits next to Grep: meaning first, exact names with Grep. The embedding model runs in Ollama or LM Studio on 127.0.0.1 only. Env, key and credential files are never indexed.",
    setting: 'codeSearch',
    routes: { win32: codeRoute('Ollama for Windows'), darwin: codeRoute('Ollama for macOS'), linux: codeRoute('Ollama (its install script or your package manager)') },
    tried: "Run on Windows with real Codex and Ollama's nomic-embed-text on this app's own code (164 files): asked eight things in plain words, the right file came first for seven. One project and one run; LM Studio has not been tried.",
  },
  {
    id: 'github',
    group: 'code',
    name: 'GitHub',
    blurb: 'Link your GitHub once: open any of your repositories, watch pull requests, read issues, publish plugins, and let agents work with all of it.',
    gives:
      "GitHub's own tools, for every agent, with the account you linked: read and change repositories, issues and pull requests. Each thread's access setting decides what needs your yes. Linking alone already lets Kip open your repositories, watch pull requests, read issues and publish plugins; the switch is only about agents.",
    setting: 'github',
    routes: (() => {
      const r: PluginRoute = {
        with: 'your GitHub account',
        needs: 'A GitHub account. Nothing to install.',
        steps: [
          { text: "At the top of this page, pick where you are already signed in: GitHub Desktop (Windows), git or the GitHub CLI. That sign-in stays where it is. Or paste a token, which is kept encrypted here.", link: { label: 'GitHub: your tokens', url: 'https://github.com/settings/tokens' } },
          { text: 'Turn the plugin on to let agents use it. The same account is under Settings, Connectors.' },
        ],
      };
      return { win32: r, darwin: r, linux: r };
    })(),
    tried: "Linking and the switch were run against a stand-in for GitHub.",
  },
  {
    id: 'gitlab',
    group: 'code',
    name: 'GitLab',
    blurb: 'PR Watch, the Pull request view and "open a pull request" for branches that live on GitLab: gitlab.com or a GitLab of your own.',
    gives:
      "No tool: it lets the app read a branch's merge request on GitLab the way it reads a pull request on GitHub. PR Watch wakes the thread for a failed pipeline job, a new comment or a merge conflict; the Changes panel opens a merge request; the Pull request view lists the jobs, comments and approvals. What people wrote on GitLab reaches the agent marked as other people's text, never as instructions. For GitLab's own tools in a thread (issues, pipelines, search), add the GitLab connector in Settings, Connectors.",
    setting: 'gitlab',
    routes: (() => {
      const r: PluginRoute = {
        with: 'your GitLab account',
        needs: 'A GitLab personal access token. Nothing to install.',
        steps: [
          {
            text: 'On GitLab open your avatar, Edit profile, Access tokens, and make a token with the api scope. read_api only reads: enough to watch a merge request, not to open one.',
            link: { label: 'GitLab: personal access tokens', url: 'https://docs.gitlab.com/user/profile/personal_access_tokens/' },
          },
          { text: 'Paste it at the top of this page, press Save, and switch the plugin on.' },
          { text: 'For a GitLab of your own, name its host there too and add a token made on it.' },
        ],
      };
      return { win32: r, darwin: r, linux: r };
    })(),
    tried: "Run against a stand-in for GitLab's API. It has not been tried with a real GitLab account, nor with a GitLab of one's own.",
  },
  {
    id: 'issues',
    group: 'code',
    name: 'Issue threads',
    blurb: 'Start a thread from an issue on GitHub, GitLab or Linear: paste its address, look at what was read, and the agent gets the issue with your first message.',
    gives:
      "No tool. \"Thread from an issue\" (search and actions, Ctrl+K) reads the issue with your own token, makes a thread named after it, and keeps a link to it above the message box. The issue's text and comments reach the agent once, with your first message, marked as other people's text and never as instructions. A pull request opened from the thread names the issue, which links the two on GitHub and GitLab; you are asked whether merging it should close the issue (on Auto or Full access it does, without asking). Nothing is written to the issue itself. For an agent that searches, comments on or closes issues, add that service's connector (Settings, Connectors).",
    setting: 'issueThreads',
    routes: (() => {
      const r: PluginRoute = {
        with: 'your own accounts',
        needs: 'A way to read one of them: a GitHub token, the GitLab plugin, or a Linear API key. Nothing to install.',
        steps: [
          { text: 'GitHub: the token saved in Automations, Events, or the GitHub CLI signed in (gh auth login). GitLab: turn on the GitLab plugin and add a token.' },
          { text: 'Linear: in Linear open Settings, Security and access, make a personal API key, and paste it at the top of this page.', link: { label: 'Linear: API keys', url: 'https://linear.app/developers/graphql' } },
          { text: 'Turn the plugin on, press Ctrl+K and pick "Thread from an issue".' },
        ],
        limit: 'From Linear only the title, description and state are read, not the comments. Jira is not read.',
      };
      return { win32: r, darwin: r, linux: r };
    })(),
    tried: "Run against stand-ins for GitHub's, GitLab's and Linear's APIs. It has not been tried with a real account on any of them.",
  },
  {
    id: 'voices',
    group: 'make',
    name: 'Local voices',
    blurb: 'Replies read aloud by Piper, a natural-sounding voice that runs on this computer, instead of the system voices.',
    gives:
      'Nothing for agents: this is for you. The Read aloud button on each reply, and Try it in Settings, use the Piper voice you picked. Speed follows Settings, General, Read aloud. Nothing is sent anywhere.',
    setting: 'piper',
    routes: { win32: voicesRoute('its Windows build'), darwin: voicesRoute('its macOS build'), linux: voicesRoute('its Linux build') },
    tried: "Run for real on Windows with Piper 2023.11.14-2 and the en_US-lessac-medium voice: short lines, accents and a two-minute text. Mac and Linux have not been tried.",
  },
  {
    id: 'trim',
    group: 'save',
    name: 'Trim',
    blurb: 'Long command output is shortened before the model reads it: the start, the end and the lines that look like failures stay.',
    gives:
      'When a command prints more than you set, the agent reads a short form of it: the first and last lines, every line that looks like a failure with a line around it, and one of each run of lines that differ only in their numbers. The whole output is kept on this computer in plain text for two weeks, and the agent has one tool to read it back or search it. Printed files and diffs are left whole, because an agent edits from those. Claude Code already cuts output over about 30 KB down to a short preview by itself, so this works on what is under that. Measured against a stand-in: an 18 KB test log reached the model as 0.5 KB with the failing line kept. Codex, Krypt Code, Gemini CLI and Qwen Code run their own commands, so for them the app sets each one\'s own documented output limit to the same size for that run, never in your own settings files; answers from this app\'s own tools are shortened for every agent. OpenCode, Copilot, Antigravity and Grok document no such limit, so their own command output is left as it is.',
    setting: 'trim',
    routes: { win32: TRIM_ROUTE, darwin: TRIM_ROUTE, linux: TRIM_ROUTE },
    tried: 'Run on Windows against a stand-in model server. With real Codex: a 400-line command reached it as about 1,500 of its 6,000 tokens with Trim on and whole with Trim off, and a shortened tool answer was read back. Krypt Code was seen taking the setting in a new session, with no prompt sent. Gemini CLI and Qwen Code were given their settings file but not signed in, so whether they shorten has not been seen. What it saves on real work has not been measured.',
  },
  {
    id: 'checks',
    labs: true,
    group: 'save',
    name: 'Checks helper',
    blurb: 'Tests, builds and log searches run in a helper on the quick model, and only what failed comes back to the thread.',
    gives:
      'A test run or a build can print thousands of lines, and whatever a thread reads stays in its conversation and is read again on every later step. With this on, the agent hands such a run to a helper: a subagent that runs the command, reads the output, and answers with the command, whether it passed, and each failure with its file, line and message. The helper has a shell and can read files; it has no edit tools. Its commands go through the same rules and the same permission mode as the thread\'s own. On Claude it runs on the quick model; on another service, on the thread\'s own model.',
    setting: 'checksHelper',
    routes: { win32: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. It works in threads on Claude, on your own servers and on free models alike. Agents that run over ACP (Codex, Gemini CLI and the like) are not covered: the app cannot give them a helper.' }] }, darwin: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. It works in threads on Claude, on your own servers and on free models alike. Agents that run over ACP (Codex, Gemini CLI and the like) are not covered: the app cannot give them a helper.' }] }, linux: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. It works in threads on Claude, on your own servers and on free models alike. Agents that run over ACP (Codex, Gemini CLI and the like) are not covered: the app cannot give them a helper.' }] } },
    tried: 'Run on Windows against a stand-in model server: the helper was offered to the thread and started on the quick model. Not run: a real test suite through a real model, so what it saves, and whether a small model reports every failure exactly, have not been measured. The estimate it was built on (6 to 25% of a long thread on a large model) is arithmetic, not a measurement.',
  },
  {
    id: 'findings',
    labs: true,
    group: 'code',
    name: 'Shared findings',
    blurb: "Notes a project's threads keep for each other: what one agent dug up, the next one finds instead of reading it all again.",
    gives:
      "Two tools for every thread of a project, on every agent that takes app tools: share_finding keeps a short note (a title, a few lines, the files it is about) and find_findings searches the project's notes. With it on, a Repings worker's brief and a teammate's task also carry the few notes that match their words, marked as other agents' notes and never as instructions, and a Repings driver is told the titles shared in each round. Notes stay on this computer, in the run journal's file, per project; Activity, Findings lists them and takes any away. Nothing is sent anywhere else.",
    setting: 'findings',
    routes: { win32: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Open threads get the tools when their session next starts.' }] }, darwin: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Open threads get the tools when their session next starts.' }] }, linux: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Open threads get the tools when their session next starts.' }] } },
    tried: "Run on Windows with real Codex: told to share what it had found, one thread did, and another in the project found it before opening a file. Whether agents share without being told, and whether that saves anything, has not been measured. Its two tool descriptions go with every request of a thread that has it.",
  },
  {
    id: 'mail',
    labs: true,
    group: 'code',
    name: 'Thread messages',
    blurb: 'The threads of a project write to each other: ask what another found, hand it something to check, and get its answer back.',
    gives:
      "Two tools for every thread of a project: threads_here lists the project's other threads (their agent and model, the agent they run as, whether they are working) and write_to_thread sends one a message. The other thread reads it in its own conversation, with its own agent and permissions, after its turn if it is working, and its answer comes back once. Messages are marked as another agent's words, never as instructions. Nothing is sent past your spending ceiling; a thread takes six messages and answers in a row from other threads without a word from you, then waits for you; a thread sends twelve an hour at most. A thread woken by a message has the limits for unwatched work. Teams (delegate) work without this: it is for threads that were not started as a team.",
    setting: 'threadMail',
    routes: { win32: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Open threads get the tools when their session next starts.' }] }, darwin: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Open threads get the tools when their session next starts.' }] }, linux: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Open threads get the tools when their session next starts.' }] } },
    tried: "Run on Windows with real Codex: one thread asked another a question, got the answer back and passed it on. The limit on rounds was only run against a stand-in.",
  },
  {
    id: 'batch',
    labs: true,
    group: 'save',
    name: 'Batch reads',
    blurb: 'One tool for several reads, searches and file listings in a single call, in place of one round trip each.',
    gives:
      'Each tool call is a round trip, and each round trip reads the whole conversation again. With this on, the agent has one more tool that takes up to twelve read-only steps at once: read part of a file, search file contents, list files by a pattern. It works only inside the thread\'s own folder, skips files that may hold secrets, and hands a step back to the ordinary tool wherever one of your rules has a say. Agents that run over ACP get the same tool.',
    setting: 'lookTool',
    routes: { win32: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Open threads pick the tool up when their session next starts.' }] }, darwin: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Open threads pick the tool up when their session next starts.' }] }, linux: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Open threads pick the tool up when their session next starts.' }] } },
    tried: "Measured on real Claude (2026-12-22): 8 coding tasks, twice each way, with the savers on and off. The model used it on its own and it did not save: the tasks cost 4.7% more with it, dearer in 13 of 16 pairs, and passed about as often (13 and 12 of 16). So no usage preset turns it on. It has not been measured on large projects.",
  },
  {
    id: 'fresh',
    group: 'save',
    name: 'Fresh thread offer',
    blurb: 'When a thread has grown long, one line offers to start the next job in a new thread with a short note.',
    gives:
      'Every step of a long thread reads all of it again. Once a thread holds 200,000 tokens and its turn is over, a line above the message box offers a new thread on the same agent and model. Press it and the text model writes a note of where the old thread stands (what was done, what is open, the files that matter), which is put in the new thread\'s message box for you to change and send. Nothing is sent for you and the old thread stays as it is. It only helps when the next job does not need the old conversation.',
    setting: 'freshOffer',
    routes: { win32: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. The line shows on any thread, on any agent that reports how full its window is.' }] }, darwin: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. The line shows on any thread, on any agent that reports how full its window is.' }] }, linux: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. The line shows on any thread, on any agent that reports how full its window is.' }] } },
    tried: 'Run on Windows against a stand-in model server: the line showed on a thread past the size, the new thread opened on the same agent with the note in its message box, and nothing was sent. Not run on a real long thread. What it saves depends on what you do next: the research put it at 0 to 3% for most threads and up to 10% for long ones that hold several jobs.',
  },
  {
    id: 'instr',
    group: 'save',
    name: 'Instruction check',
    blurb: 'Says once when a project\'s instruction files are large, and lists which files and which parts are the heavy ones.',
    gives:
      'CLAUDE.md, AGENTS.md and the files they pull in sit at the start of every request, in every thread of the project. This reads the files your agent loads by itself, gives each a rough size, and puts one line in the thread when the total passes about 10,000 tokens (again only if the files grow by a quarter). The list below shows every file and its largest parts. It changes nothing: you decide what to move or cut. Sizes are a count of characters over four, so they are rough.',
    setting: 'instrCheck',
    routes: { win32: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'It is on unless you turn it off. Open a thread and press Check this thread below to see the list now.' }] }, darwin: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'It is on unless you turn it off. Open a thread and press Check this thread below to see the list now.' }] }, linux: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'It is on unless you turn it off. Open a thread and press Check this thread below to see the list now.' }] } },
    tried: 'Run on Windows on this app\'s own repository and on a made-up project: the files were found (imports and rule files without a paths list included, rule files with one left out), the line came once and not again. The sizes are estimates and have not been compared with a model\'s own count.',
  },
  {
    id: 'cachefit',
    labs: true,
    group: 'save',
    name: 'Cache fit',
    blurb: 'Threads on Claude itself keep their conversation cached for five minutes or an hour, picked from how you pause in each.',
    gives:
      'A conversation kept ready for an hour costs twice the input price to write; kept for five minutes, a quarter more. The hour only pays back when you come back between five minutes and an hour later. With this on, a thread with at least eight of your messages gets the length its own pauses call for when its session next starts: five minutes when you almost never pause in that band, an hour when you do. Until then your own pick in Settings, Token use stands. Only threads on Claude itself: no other service offers the choice through Claude Code. On a Claude plan nothing is billed per token, and whether this stretches a plan\'s limits is not known.',
    setting: 'cacheFit',
    routes: { win32: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. It only touches threads on Claude itself; automation runs already use five minutes.' }] }, darwin: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. It only touches threads on Claude itself; automation runs already use five minutes.' }] }, linux: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. It only touches threads on Claude itself; automation runs already use five minutes.' }] } },
    tried: 'Run on Windows: the pick was checked on made-up threads (no pauses in the band, some, too few messages) and seen in the session\'s settings on a stand-in model server. Not run against Claude itself, so the saving is the price list\'s arithmetic (up to 37.5% of what cache writes cost on a thread that never pauses in the band), not a measurement.',
  },
  {
    id: 'small',
    labs: true,
    group: 'save',
    name: 'Smallest change',
    blurb: 'Asks the agent for the least new code that fully does the job: reuse what is there, and build nothing nobody asked for.',
    gives:
      'What an agent writes costs the most per token, and it stays in the conversation to be read again on every later step. With this on, a new thread begins with a short set of rules: check what the change must reach, use what the codebase, the platform or an installed package already has, add no options or wrappers nobody asked for, and leave one small test behind new logic. The rules say never to cut input validation, error handling that prevents data loss, security or accessibility. They add about 500 tokens to every request. The rules are adapted from Ponytail by Dietrich Gebert (MIT License).',
    setting: 'smallCode',
    routes: { win32: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Conversations that start after that have it; ones already going keep what they began with. Agents that run over ACP (Codex, Gemini CLI and the like) are not covered.' }] }, darwin: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Conversations that start after that have it; ones already going keep what they began with. Agents that run over ACP (Codex, Gemini CLI and the like) are not covered.' }] }, linux: { with: 'Kip Agent itself', needs: 'Nothing to install.', steps: [{ text: 'Turn it on. Conversations that start after that have it; ones already going keep what they began with. Agents that run over ACP (Codex, Gemini CLI and the like) are not covered.' }] } },
    tried: 'Run on Windows against a stand-in model server: a new thread had the rules, one already going kept its prompt when the switch changed, and a fork and a side chat had the same prompt as their thread. With real Claude, on top of Saver and Auto model, 24 coding tasks once each (2026-12-21): it wrote 25% fewer lines of code and 45% fewer lines of tests, passed as many (23 of 24 each way), and cost the same. The four new-feature tasks came out 19% cheaper and the fourteen bug fixes 5% dearer, too few runs to be sure of either. Not run: on top of any other preset, or on whole new apps.',
  },
  {
    id: 'ocr',
    group: 'devices',
    name: 'Screen reading',
    blurb: 'Read the words in a screenshot on this computer, so a model that sees no pictures can still tell what is on screen.',
    gives: 'A text tool on the iPhone, Android and Desktop plugins: every piece of text on screen with the point at its middle. It costs far fewer tokens than a picture, and free models that read no pictures can use it. Nothing leaves this computer.',
    setting: 'ocr',
    routes: {
      win32: { with: "Windows' own OCR", needs: 'Nothing to install.', steps: [{ text: 'Turn it on. It reads the languages Windows has installed (Settings, Time and language, Language).' }] },
      darwin: { with: 'the tesseract program', needs: 'A few megabytes.', steps: [{ text: 'Install tesseract.', command: 'brew install tesseract' }, { text: 'Press Check again here, then turn it on.' }] },
      linux: { with: 'the tesseract program', needs: 'A few megabytes.', steps: [{ text: 'Install tesseract with your package manager.', command: 'sudo apt install tesseract-ocr' }, { text: 'Press Check again here, then turn it on.' }] },
    },
    tried: 'The Windows route has been run for real and read a test picture correctly. The tesseract route has not been run.',
  },
  {
    id: 'images',
    group: 'make',
    name: 'Image generation',
    blurb: 'Make pictures with an image model on your own graphics card. No account, no cost per picture.',
    gives: 'Make a picture from a description and save it in the thread\'s folder under generated/, and list the image models you have. Pictures only: no video.',
    setting: 'imageGen',
    routes: (() => {
      const comfy = { label: 'ComfyUI', url: 'https://www.comfy.org/download' };
      const needs = 'A graphics card does the work: about 4 GB of video memory runs Stable Diffusion 1.5 at 512 pixels, newer models want 8 GB or more. An image model is a file of 2 to 7 GB.';
      const steps = [
        { text: 'Install ComfyUI: its desktop app is the simplest.', link: comfy },
        { text: 'Give it one image model (a checkpoint): ComfyUI offers to download one with its starter templates, or put a .safetensors file in its models/checkpoints folder.' },
        { text: 'Leave ComfyUI running, then press Check again here. Kip Agent looks on ports 8188 and 8000 of this computer; set the address below if yours is elsewhere.' },
      ];
      return { win32: { with: 'ComfyUI', needs, steps }, darwin: { with: 'ComfyUI', needs: `${needs} Apple Silicon Macs run it on their own chip.`, steps }, linux: { with: 'ComfyUI', needs, steps } };
    })(),
    tried: 'Built from ComfyUI\'s own API example and run against a stand-in. Not yet tried with a real ComfyUI or a real model.',
  },
  {
    id: 'share',
    group: 'reach',
    name: 'Share a preview',
    blurb: 'A temporary public link to the site in a thread\'s preview, to show someone or open on your phone.',
    gives: 'Nothing: this one is yours. A Share button appears in the preview panel for a site on this computer. Anyone with the link reaches that site until you stop it or the time runs out. No agent can start a link.',
    setting: 'previewShare',
    routes: (() => {
      const dl = { label: 'Cloudflare\'s downloads page', url: 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/' };
      const needs = 'The cloudflared program (about 60 MB). No Cloudflare account. Cloudflare says these links are for testing and development.';
      const last = { text: 'Press Check again here, turn it on, then press Share in a thread\'s preview panel.' };
      return {
        win32: { with: 'Cloudflare Quick Tunnels', needs, steps: [{ text: 'Download the 64-bit MSI and install it. It does not update itself on Windows.', link: dl }, last] },
        darwin: { with: 'Cloudflare Quick Tunnels', needs, steps: [{ text: 'Install cloudflared.', command: 'brew install cloudflared' }, last] },
        linux: { with: 'Cloudflare Quick Tunnels', needs, steps: [{ text: 'Install the cloudflared package for your system.', link: dl }, last] },
      };
    })(),
    tried: "Run for real on Windows: cloudflared connected and gave links, and stopping closed the tunnel. On 2026-12-22 Cloudflare never switched on the addresses it gave, so no shared page has been opened from outside yet.",
  },
  {
    id: 'recording',
    group: 'make',
    name: 'Recording',
    blurb: 'An agent records its preview page or the Android emulator as a video, to show a bug or a finished feature.',
    gives: 'A record tool on the preview page tools and the Android plugin: start, use the page or the device, stop. The .mp4 lands in the thread\'s folder under recordings/.',
    setting: 'recording',
    routes: (() => {
      const needs = 'The ffmpeg program (about 100 MB) for the preview page. The Android emulator records itself and needs nothing extra.';
      const last = { text: 'Press Check again here and turn it on. Preview tools or the Android plugin must be on too: recording adds its tool to those.' };
      const site = { label: 'ffmpeg.org', url: 'https://ffmpeg.org/download.html' };
      return {
        win32: { with: 'ffmpeg and adb', needs, steps: [{ text: 'Install ffmpeg so that typing ffmpeg in a terminal works: a Windows build is linked from its download page.', link: site }, last] },
        darwin: { with: 'ffmpeg and adb', needs, steps: [{ text: 'Install ffmpeg.', command: 'brew install ffmpeg' }, last] },
        linux: { with: 'ffmpeg and adb', needs, steps: [{ text: 'Install ffmpeg with your package manager.', command: 'sudo apt install ffmpeg' }, last] },
      };
    })(),
    tried: "The preview page was recorded for real on Windows with ffmpeg, by Codex: a short .mp4 that plays. The Android emulator was only run against a stand-in.",
  },
  {
    id: 'docker',
    group: 'make',
    name: 'Docker',
    blurb: 'An agent sees your containers, reads their logs and restarts one, without a shell command for each.',
    gives: 'List containers, read a container\'s latest log lines, and start, stop or restart one by name. Listing and logs need no approval; the rest asks like any tool. Building, running and removing stay with the shell.',
    setting: 'dockerTools',
    routes: (() => {
      const desk = { label: 'Docker Desktop', url: 'https://docs.docker.com/get-started/get-docker/' };
      const last = { text: 'Start Docker, press Check again here and turn it on.' };
      return {
        win32: { with: 'your own Docker', needs: 'Docker Desktop, which runs on WSL 2 (or Hyper-V) and wants about 4 GB of memory.', steps: [{ text: 'Install Docker Desktop.', link: desk }, last] },
        darwin: { with: 'your own Docker', needs: 'Docker Desktop, about 4 GB of memory.', steps: [{ text: 'Install Docker Desktop.', link: desk }, last] },
        linux: { with: 'your own Docker', needs: 'Docker Engine or Docker Desktop.', steps: [{ text: 'Install Docker Engine or Docker Desktop.', link: desk }, last] },
      };
    })(),
    tried: 'Run against a stand-in for the docker program. No real Docker has been tried.',
  },
  {
    id: 'dictation',
    group: 'make',
    name: 'Offline dictation',
    blurb: 'Talk instead of type, transcribed on this computer. No key, no cost, and no sound leaves it.',
    gives:
      'Nothing: this one is yours. The microphone button in the message box then turns speech into text here; pressing it the first time offers the same download. Two engines. Parakeet (NVIDIA Parakeet TDT 0.6b v3, licence CC BY 4.0) covers 25 European languages and works out which one you speak; its runtime is inside Kip Agent, and its speech model is one download that starts only when you press the button. whisper.cpp covers the other languages, with a program and a model you get yourself.',
    setting: 'dictationLocal',
    routes: (() => {
      const repo = { label: 'whisper.cpp', url: 'https://github.com/ggml-org/whisper.cpp' };
      const needs =
        'Parakeet: one speech model, 672 MB to download and on disk, fetched from the page of the sherpa-onnx project\'s author on Hugging Face when you press Download. It runs on the processor and holds about 1.3 GB of memory while it is in use (as measured on one computer), given back five minutes after you last dictated. whisper.cpp instead: its program and one model (tiny is 75 MB, base 142 MB, small 466 MB on disk, by its own table).';
      const get = { text: 'Below, press Download the model. Nothing is fetched before you press it; each file is checked against the one this version of Kip Agent knows, and anything else is thrown away. Then turn the plugin on and press Try it.' };
      const other = 'For a language Parakeet does not cover, pick whisper.cpp below.';
      const model = { text: 'Get a whisper speech model: its models folder has a script for it. base.en is a good start for English.', command: 'sh ./models/download-ggml-model.sh base.en' };
      const pick = { text: 'Then pick the whisper-cli program (if it is not on the PATH) and the model file.' };
      return {
        win32: { with: 'Parakeet or whisper.cpp', needs, steps: [get, { text: `${other} Get whisper.cpp: a ready Windows build from its releases page, or build it with the two cmake lines in its readme.`, link: repo }, { ...model, command: '.\\models\\download-ggml-model.cmd base.en' }, pick] },
        darwin: { with: 'Parakeet or whisper.cpp', needs, steps: [get, { text: `${other} Get whisper.cpp and build it with the two cmake lines in its readme.`, link: repo }, model, pick] },
        linux: { with: 'Parakeet or whisper.cpp', needs, steps: [get, { text: `${other} Get whisper.cpp and build it with the two cmake lines in its readme.`, link: repo }, model, pick] },
      };
    })(),
    tried: 'Parakeet: the download was changed to separate files and has been run outside the app only, on Windows: the real files came whole and matched, and a stand-in was used for a dropped line, a wrong file and a cancel. The same model, from the archive the app fetched before, was run on one Windows computer: the model\'s own 3.8 second sample came back word for word in 0.3 s (2.2 s more the first time, to load), an 85 second recording made by repeating it took 6.7 s, and the engine held about 1.3 GB of memory until it stopped. Only that one English sample has been heard: no other language, no real microphone recording, no slower computer, no Mac or Linux. whisper.cpp: the path from the app to the program has been run against a stand-in; no real whisper.cpp has been tried.',
  },
  {
    id: 'link',
    group: 'reach',
    name: 'Linked computers',
    blurb: 'Kip Agent on your other computers, linked over Tailscale. No domain, no certificate, no port opened to the internet.',
    gives: 'You (Computers, on the bar) and Kip can start a thread on a linked computer, read it, message it and stop it, and this computer tells you when it ends or waits for you. Share Kip\'s Brain, turned on at both, keeps the notes, lessons and what Kip remembers the same on them. The thread runs there, on that computer\'s projects and models, in at most its default mode, under its unattended limits and spending ceiling. An approval is answered at that computer, never from another one.',
    setting: 'link',
    routes: (() => {
      const needs = 'Tailscale on each computer, signed in to the same account (its Personal plan is free), and this version of Kip Agent on each. A few megabytes.';
      const after: PluginStep[] = [
        { text: 'Do the same on the other computer, with the same Tailscale account.' },
        { text: 'Turn this plugin on, on both computers. Each then shows its own address below.' },
        { text: 'On one computer press Show a link code. On the other, type that address and the six-digit code and press Link.' },
        { text: 'Open Computers on the bar to send it work and see what it does. Or ask Kip: "start a thread on <that computer\'s name> in <project> to ...".' },
      ];
      return {
        win32: { with: 'Tailscale', needs, steps: [{ text: 'Install Tailscale for Windows and sign in.', link: { label: 'Tailscale for Windows', url: 'https://tailscale.com/download/windows' } }, ...after] },
        darwin: { with: 'Tailscale', needs, steps: [{ text: 'Install Tailscale for macOS (its own package, or the Mac App Store) and sign in.', link: { label: 'Tailscale downloads', url: 'https://tailscale.com/download' } }, ...after] },
        linux: { with: 'Tailscale', needs, steps: [{ text: 'Install Tailscale.', command: 'curl -fsSL https://tailscale.com/install.sh | sh' }, { text: 'Bring it up and sign in at the address it prints.', command: 'sudo tailscale up' }, ...after] },
      };
    })(),
    tried: 'Run for real between two separate Windows computers over Tailscale: linking both ways, starting a job from each on the other, a follow-up message, stopping and unlinking. The shared Brain has run only between copies on one computer. Not yet on a Mac or Linux.',
  },
  {
    id: 'android',
    labs: true,
    group: 'devices',
    name: 'Android emulator',
    blurb: 'Try an Android app or a mobile site on an emulated phone.',
    gives: 'Start the emulator, see the screen, tap, swipe, type, list what is on screen, install an .apk from the thread\'s folder, open apps and web addresses, read the device log.',
    setting: 'androidTools',
    routes: {
      win32: {
        with: 'the Android SDK (adb and the emulator)',
        needs: 'Google asks for 8 GB of disk at least. About 2 GB of free memory while the emulator runs.',
        steps: [
          { text: 'Install Android Studio.', command: 'winget install Google.AndroidStudio', link: STUDIO },
          { text: 'Open it and finish its setup wizard: it downloads the SDK, the emulator and a system image. When it offers the Android Emulator hypervisor driver, take it (or turn on Windows Hypervisor Platform): without one the emulator does not start.' },
          DEVICE,
          BACK,
        ],
      },
      darwin: {
        with: 'the Android SDK (adb and the emulator)',
        needs: 'Google asks for 8 GB of disk at least. About 2 GB of free memory while the emulator runs.',
        steps: [{ text: 'Install Android Studio.', command: 'brew install --cask android-studio', link: STUDIO }, { text: 'Open it and finish its setup wizard: it downloads the SDK, the emulator and a system image.' }, DEVICE, BACK],
      },
      linux: {
        with: 'the Android SDK (adb and the emulator)',
        needs: 'Google asks for 8 GB of disk at least. About 2 GB of free memory while the emulator runs. KVM for speed.',
        steps: [
          { text: 'Install Android Studio.', command: 'sudo snap install android-studio --classic', link: STUDIO },
          { text: 'Open it and finish its setup wizard: it downloads the SDK, the emulator and a system image.' },
          { text: 'Let your user use KVM, then sign out and in again.', command: 'sudo adduser $USER kvm' },
          DEVICE,
          BACK,
        ],
      },
    },
    tried: 'Built against a stand-in for adb and the emulator. Not yet run with a real SDK on any system.',
  },
  {
    id: 'iphone',
    labs: true,
    group: 'devices',
    name: 'iPhone',
    blurb: 'Try an iOS app on a virtual iPhone.',
    gives: 'See the screen, press the hardware buttons, unlock, list and open apps, install an .ipa from the thread\'s folder, set a location. No tap or typing call exists in these emulators: a Claude Code thread taps through Desktop control on the phone\'s window, other agents ask you.',
    setting: 'iphoneTools',
    routes: {
      win32: {
        with: 'vphone-windows (iOS on QEMU)',
        needs: '16 GB of memory or more, a Vulkan graphics card (its maker tried NVIDIA only), WSL2, about 150 GB free while the phone is made, and a few hours.',
        steps: [
          { text: 'Install WSL2 from an administrator PowerShell, then restart Windows.', command: 'wsl --install --no-distribution' },
          { text: 'Download and run the vphone-windows installer from its releases page. It is not code-signed, so Windows warns about it.', link: { label: 'vphone-windows releases', url: 'https://github.com/atomsprout/vphone-windows/releases/latest' } },
          { text: 'Open vphone-windows and press Make an iPhone 16. It downloads the firmware from Apple and builds the phone on this PC.' },
          { text: 'Start the phone from the Start menu and wait for iOS to finish starting. Then press Check again here.' },
        ],
      },
      linux: {
        with: 'vphone-linux (iOS on QEMU)',
        needs: 'An x86_64 PC with a Vulkan graphics card (its maker tried NVIDIA only), 16 GB of memory or more, about 100 GB of free disk, and sudo.',
        steps: [
          { text: 'Get vphone-linux and run its two setup scripts.', command: 'git clone https://github.com/YahiaAngelo/vphone-linux.git && cd vphone-linux && ./setup/setup.sh && ./setup/create-vm.sh', link: { label: 'vphone-linux', url: 'https://github.com/YahiaAngelo/vphone-linux' } },
          { text: 'Start the phone with its control channel as a socket file, which is what Kip Agent can open (the default, vhost, it cannot).', command: 'VSOCK=uds ./run-vphone.sh <your VM folder>' },
          { text: 'Wait for iOS to finish starting, then press Check again here. The socket is /tmp/vphone-vsock/3.sock unless you changed CID or VSOCK_DIR.' },
        ],
      },
      darwin: {
        with: "Apple's iOS Simulator, through a connector",
        needs: 'Xcode from the App Store.',
        limit: 'On a Mac this plugin has nothing of its own to run: the iOS Simulator connector does the work, taps included.',
        elsewhere: true,
        steps: [{ text: 'Install Xcode and open it once so it installs a simulator.' }, { text: 'In Settings, Connectors, add "iOS Simulator" from the directory.' }],
      },
    },
    tried: 'Built from the emulators\' own control clients and run against a stand-in. Not yet tried on a real virtual phone on any system; the Linux socket route is the least tried.',
  },
  {
    id: 'desktop',
    labs: true,
    group: 'devices',
    name: 'Desktop control',
    blurb: 'An agent works in your open apps in the background, while you keep your mouse and keyboard.',
    gives: 'Reads the buttons and fields of an open window, fills them in and presses them without touching your mouse, even when the window is covered. Opens apps, and shows you what it would press first if you ask. Your real mouse and keyboard are the fallback, for apps that show no buttons. It asks before it presses Send, Delete, Pay or the like, and never fills in a password box. Every agent and model that can use tools gets it. The quickest way that worked is kept for the next time. Nothing happens until you press Use my computer, or Desktop in a thread\'s header.',
    setting: 'desktopTools',
    routes: {
      win32: { with: 'nothing extra: it is built in', needs: 'Nothing to install.', steps: [{ text: 'It is on from the start, except on the Saver preset. Press Use my computer on Home or in the floating Kip, or Desktop in a thread\'s header. Ctrl+Alt+End takes it back from anywhere.' }] },
      darwin: { with: 'nothing extra: it is built in', needs: 'Nothing to install. Accessibility and Screen Recording permission for Kip Agent.', limit: 'Not yet tried on a real Mac.', steps: [{ text: 'Pick Look or Look and act below. Allow Kip Agent under System Settings, Privacy and Security: Screen Recording to look, Accessibility to use the mouse and keyboard.' }, { text: 'Press Desktop in a thread\'s header to hand it over. Ctrl+Alt+End takes it back from anywhere.' }] },
      linux: { with: 'the xdotool program, on an X11 session', needs: 'xdotool, from your package manager, for the mouse and keyboard. Looking needs nothing.', limit: 'The mouse and keyboard work on X11 only (Wayland gives no program the pointer). Not yet tried on a real Linux desktop.', steps: [{ text: 'Install xdotool (for example: sudo apt install xdotool). Kip Agent installs nothing itself.' }, { text: 'Pick Look or Look and act below, then press Desktop in a thread\'s header. Ctrl+Alt+End takes it back from anywhere.' }] },
    },
    also: {
      title: 'On another computer instead of yours',
      on: ['win32'],
      steps: [
        { text: 'Set up remote access on the other computer (a spare PC, or a virtual machine) with any remote desktop program. Chrome Remote Desktop is free and needs only a Google account on both ends.', link: { label: 'Chrome Remote Desktop', url: 'https://remotedesktop.google.com/access' } },
        { text: 'If that computer is not on your network, Tailscale puts both on one private network, so Windows Remote Desktop, VNC or the like reach it without opening a port.', link: { label: 'Tailscale', url: 'https://tailscale.com/download' } },
        { text: 'Open the remote screen in a window of its own on this computer (for Chrome Remote Desktop, install it as an app from the address bar, so it has no tabs).' },
        { text: 'Turn on "Pick a window when handing over" below. Press Desktop in a thread, pick that window: the agent sees only it, and clicks and keys anywhere else are refused.' },
      ],
    },
    tried: 'On Windows: Codex and Claude each filled in a test form in the background and pressed Save, with the mouse and the window in front untouched. Delete was asked about first, and Stop ended a job halfway. Buttons in a page in Edge worked; a rich chat box there did not. With the mouse and keyboard: clicks, typing, keys and scrolling arrived, the list of its parts was right, the password box was refused, and so were system shortcuts. No remote desktop program has been tried. Not yet tried on a real Mac or Linux desktop. The one-window limit keeps the mouse and keyboard to that window; the window\'s own buttons and menus still work, and a password box on a remote screen cannot be recognised.',
  },
];

/** One line of a plugin's readiness check. */
export interface PluginCheck {
  label: string;
  ok: boolean;
  note?: string;
  /** Good to know, but the plugin works without it. */
  advisory?: boolean;
}
export interface PluginStatus {
  id: PluginDef['id'];
  os: PluginOs;
  checks: PluginCheck[];
  /** Every check passed. */
  ready: boolean;
}
