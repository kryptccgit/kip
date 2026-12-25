// How each plugin is set up, in small steps shown together on one card: a title, one sentence, one thing to press. The page
// (src/components/PluginSetup.tsx) shows the step that is next, ticks off what is already there, and draws a short
// animation beside it. The long version (every detail, every system) stays in shared/plugins.ts, under Details.
import type { PluginDef, PluginOs } from './plugins';

export type PackId = 'ollama' | 'ffmpeg' | 'cloudflared' | 'docker' | 'tailscale' | 'android' | 'comfyui' | 'tesseract' | 'piper' | 'searchmodel';
export interface Pack {
  name: string;
  /** Said under the button before the press: what comes, from whom. */
  note: string;
  page: string;
  winget?: string;
  brew?: string;
  cask?: true;
  /** Its command, looked for on PATH. */
  exe?: string;
  /** Its Start menu shortcut, or its app on a Mac: it has to run, so it is opened after installing. */
  app?: string;
}
/** The only things a press can install. */
export const PACKS: Record<PackId, Pack> = {
  ollama: { name: 'Ollama', note: 'Free, runs AI models on this computer.', page: 'https://ollama.com/download', winget: 'Ollama.Ollama', brew: 'ollama-app', cask: true, exe: 'ollama', app: 'Ollama' },
  ffmpeg: { name: 'ffmpeg', note: 'Free, the usual tool for making video files.', page: 'https://ffmpeg.org/download.html', winget: 'Gyan.FFmpeg', brew: 'ffmpeg', exe: 'ffmpeg' },
  cloudflared: { name: 'cloudflared', note: "Free, Cloudflare's own link maker. No account.", page: 'https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/downloads/', winget: 'Cloudflare.cloudflared', brew: 'cloudflared', exe: 'cloudflared' },
  docker: { name: 'Docker Desktop', note: 'Free for personal use; larger companies need a paid plan. It may ask you to restart.', page: 'https://docs.docker.com/get-started/get-docker/', winget: 'Docker.DockerDesktop', brew: 'docker-desktop', cask: true, exe: 'docker', app: 'Docker Desktop' },
  tailscale: { name: 'Tailscale', note: 'Its Personal plan is free.', page: 'https://tailscale.com/download', winget: 'Tailscale.Tailscale', brew: 'tailscale-app', cask: true, exe: 'tailscale', app: 'Tailscale' },
  android: { name: 'Android Studio', note: "Free, from Google. Needs 8 GB of disk or more once it's set up.", page: 'https://developer.android.com/studio', winget: 'Google.AndroidStudio', brew: 'android-studio', cask: true, app: 'Android Studio' },
  comfyui: { name: 'ComfyUI', note: 'Free. Your graphics card does the work.', page: 'https://www.comfy.org/download', winget: 'Comfy.ComfyUI-Desktop', app: 'ComfyUI' },
  tesseract: { name: 'tesseract', note: 'Free, reads words in pictures.', page: 'https://tesseract-ocr.github.io/tessdoc/Installation.html', brew: 'tesseract', exe: 'tesseract' },
  piper: { name: 'Piper and a voice', note: 'Free, 86 MB: Piper from its GitHub page, the voice (US English) from Hugging Face. The voice has its own license.', page: 'https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/lessac/medium/MODEL_CARD' },
  searchmodel: { name: 'the search model', note: 'Free, about 270 MB, fetched by Ollama.', page: 'https://ollama.com/library/nomic-embed-text' },
};
export interface PackState {
  id: PackId;
  have: boolean;
  /** A press can install it here. */
  can: boolean;
  /** It is there and a press can open it. */
  opens: boolean;
  status: 'idle' | 'working' | 'error';
  percent?: number;
  error?: string;
}

export type KeyFor = 'kryptpay' | 'kryptbio' | 'gitlab' | 'linear';
/** The drawing beside a step. */
export type StepArt =
  /** Where to click on a site, in order; the last one gives the key when `key`. */
  | { kind: 'path'; at: string; clicks: string[]; key?: boolean }
  | { kind: 'install'; name: string }
  | { kind: 'open'; name: string; clicks: string[] }
  | { kind: 'form'; rows: string[]; press: string }
  | { kind: 'pair' }
  | { kind: 'switch' };

export type StepDo =
  /** Install it, or open it when it is there. */
  | { kind: 'pack'; pack: PackId }
  | { kind: 'link'; label: string; url: string }
  | { kind: 'key'; for: KeyFor; url: string; holder: string }
  /** The plugin's own form. */
  | { kind: 'form' }
  /** Offline dictation's speech model. */
  | { kind: 'speech' }
  | { kind: 'setting'; label: string; patch: { previewTools: 'local' } }
  | { kind: 'command'; command: string; url?: string; label?: string }
  /** Something only the person can do, somewhere else. */
  | { kind: 'manual' }
  | { kind: 'switch' };

export interface SetupStep {
  title: string;
  say: string;
  do: StepDo;
  art: StepArt;
  /** Labels of the page's own checks: with all of them fine, the step ticks itself off. */
  done?: RegExp;
}

const ON: SetupStep = { title: 'Turn it on', say: 'Then it is ready.', do: { kind: 'switch' }, art: { kind: 'switch' } };
const get = (pack: PackId, done: RegExp | undefined, say: string, os: PluginOs, linux?: string): SetupStep => ({
  title: `Get ${PACKS[pack].name}`,
  say,
  do: os === 'linux' && linux ? { kind: 'command', command: linux, url: PACKS[pack].page, label: `${PACKS[pack].name}'s page` } : { kind: 'pack', pack },
  art: { kind: 'install', name: PACKS[pack].name },
  done,
});

/** The steps for one plugin on one system. Empty: there is nothing to do but the switch. */
export function guideFor(id: PluginDef['id'], os: PluginOs): SetupStep[] {
  switch (id) {
    case 'kryptpay':
      return [
        {
          title: 'Connect your shop',
          say: 'Paste a Krypt Pay key. Live is your real shop, test is practice.',
          do: { kind: 'key', for: 'kryptpay', url: 'https://krypt.cc/dashboard/storefront/developers', holder: 'kpsk_live_… or kpsk_test_…' },
          art: { kind: 'path', at: 'krypt.cc/dashboard', clicks: ['Shop', 'Developers', 'Create a key'], key: true },
          done: /^The key works$/,
        },
        ON,
      ];
    case 'kryptbio':
      return [
        {
          title: 'Connect your page',
          say: 'Paste a krypt.cc key with only "agent:write" ticked.',
          do: { kind: 'key', for: 'kryptbio', url: 'https://krypt.cc/dashboard/developers', holder: 'kbsk_…' },
          art: { kind: 'path', at: 'krypt.cc/dashboard', clicks: ['Developers', 'Create a key', 'agent:write'], key: true },
          done: /^(A key|The last report)$/,
        },
        { ...ON, say: 'Kip sends your token count to your page from now on.' },
        {
          title: 'Show it on your page',
          say: 'On krypt.cc, switch on showing your tokens. Until then only you see them.',
          do: { kind: 'link', label: 'Open krypt.cc', url: 'https://krypt.cc/dashboard/developers' },
          art: { kind: 'path', at: 'krypt.cc/dashboard', clicks: ['Krypt Bio', 'API keys', 'Show tokens'] },
        },
      ];
    case 'marketo':
      return [
        { title: 'Get Krypt Marketo', say: 'Install it, then come back here. Kip spots it by itself.', do: { kind: 'link', label: 'Get Krypt Marketo', url: 'https://krypt.cc/tools/marketo' }, art: { kind: 'install', name: 'Krypt Marketo' }, done: /^Krypt Marketo$/ },
        { title: 'Add your account', say: 'In Marketo, describe your brand and sign in to your social account. You sign in yourself, never an agent.', do: { kind: 'manual' }, art: { kind: 'open', name: 'Krypt Marketo', clicks: ['Setup', 'Add an account', 'Sign in'] } },
        ON,
      ];
    case 'editor':
      return [
        { title: 'Get Krypt Editor', say: 'Install it and open it once. Kip spots it by itself.', do: { kind: 'link', label: 'Get Krypt Editor', url: 'https://krypt.cc' }, art: { kind: 'install', name: 'Krypt Editor' }, done: /^Krypt Editor$/ },
        ON,
      ];
    case 'databases':
      return [
        { title: 'Add your database', say: 'Give it a name and paste its address. Agents never see the password.', do: { kind: 'form' }, art: { kind: 'form', rows: ['shop', 'postgres://…'], press: 'Save' }, done: /^Databases added$/ },
        ON,
      ];
    case 'codesearch':
      return [
        get('ollama', /^(Ollama|Embedding server)$/, 'It runs the small search model on this computer, so no code leaves it.', os, 'curl -fsSL https://ollama.com/install.sh | sh'),
        { title: 'Get the search model', say: 'One download. Ollama keeps it.', do: { kind: 'pack', pack: 'searchmodel' }, art: { kind: 'install', name: 'Search model' }, done: /^Model / },
        ON,
      ];
    case 'github':
      return [
        { title: 'Link your GitHub', say: 'Use a sign-in this computer has, or paste a token.', do: { kind: 'form' }, art: { kind: 'form', rows: ['Your GitHub account', 'Signed in on this computer'], press: 'Use it' }, done: /^GitHub linked$/ },
        { ...ON, say: 'Every agent can then read and change your repositories, issues and pull requests.' },
      ];
    case 'gitlab':
      return [
        {
          title: 'Connect GitLab',
          say: 'Paste a token. Its page opens filled in: press Generate token.',
          do: { kind: 'key', for: 'gitlab', url: 'https://gitlab.com/-/user_settings/personal_access_tokens?name=Kip&scopes=api', holder: 'glpat-…' },
          art: { kind: 'path', at: 'gitlab.com', clicks: ['Name: Kip', 'Scope: api', 'Generate token'], key: true },
          done: /./,
        },
        ON,
      ];
    case 'issues':
      return [
        {
          title: 'Connect Linear',
          say: 'Paste a Linear key. Linked GitHub or GitLab already? Then you are done here.',
          do: { kind: 'key', for: 'linear', url: 'https://linear.app/settings/account/security', holder: 'lin_api_…' },
          art: { kind: 'path', at: 'linear.app', clicks: ['Settings', 'Security & access', 'New API key'], key: true },
          done: /^A host to read from$/,
        },
        ON,
      ];
    case 'voices':
      return os === 'win32'
        ? [{ title: 'Get the voice', say: 'One press gets the program and a voice.', do: { kind: 'pack', pack: 'piper' }, art: { kind: 'install', name: 'Voice' }, done: /^(Piper|Voice)$/ }, ON]
        : [
            { title: 'Get Piper', say: 'Download the build for your system and unpack it.', do: { kind: 'link', label: "Open Piper's page", url: 'https://github.com/OHF-Voice/piper1-gpl' }, art: { kind: 'install', name: 'Piper' }, done: /^Piper$/ },
            { title: 'Get a voice', say: 'Download its .onnx and its .onnx.json into one folder.', do: { kind: 'link', label: 'Open the voices', url: 'https://huggingface.co/rhasspy/piper-voices/tree/main' }, art: { kind: 'install', name: 'Voice' }, done: /^Voice$/ },
            { title: 'Pick them', say: 'Show Kip where the two are.', do: { kind: 'form' }, art: { kind: 'form', rows: ['piper', 'voice.onnx'], press: 'Pick' }, done: /^(Piper|Voice)$/ },
            ON,
          ];
    case 'ocr':
      return os === 'win32' ? [] : [get('tesseract', /^Can read here$/, 'It reads the words on screen, on this computer.', os, 'sudo apt install tesseract-ocr'), ON];
    case 'images':
      return [
        { ...get('comfyui', /^ComfyUI running$/, 'It makes the pictures. Leave it open while you use it.', os), ...(os === 'win32' ? {} : { do: { kind: 'link', label: 'Get ComfyUI', url: PACKS.comfyui.page } as StepDo }) },
        { title: 'Get an image model', say: 'In ComfyUI, open a starter template and take the download it offers. It is 2 to 7 GB.', do: { kind: 'manual' }, art: { kind: 'open', name: 'ComfyUI', clicks: ['Templates', 'Image generation', 'Download'] }, done: /^An image model$/ },
        ON,
      ];
    case 'share':
      return [get('cloudflared', /^cloudflared installed$/, 'It makes the link. No account needed.', os), ON];
    case 'recording':
      return [
        get('ffmpeg', /^ffmpeg, for the preview page$/, 'It writes the video file.', os, 'sudo apt install ffmpeg'),
        { title: 'Let agents use the preview', say: 'That is the page they record. Sites on this computer only.', do: { kind: 'setting', label: 'Allow it', patch: { previewTools: 'local' } }, art: { kind: 'switch' }, done: /^Something to record$/ },
        ON,
      ];
    case 'docker':
      return [get('docker', /^Docker running$/, 'Install it and leave it open.', os), ON];
    case 'dictation':
      return [{ title: 'Get the speech model', say: 'One download of 672 MB. After that nothing you say leaves this computer.', do: { kind: 'speech' }, art: { kind: 'install', name: 'Speech model' }, done: /^Parakeet speech model$|^whisper-cli$/ }, ON];
    case 'link':
      return [
        get('tailscale', /^Tailscale connected$/, 'Sign in with the same account on both computers.', os, 'curl -fsSL https://tailscale.com/install.sh | sh && sudo tailscale up'),
        { ...ON, say: 'Do it on both computers.' },
        { title: 'Link the two', say: 'Press "Show a link code" on one. Type its address and code on the other.', do: { kind: 'form' }, art: { kind: 'pair' }, done: /^A linked computer$/ },
      ];
    case 'android':
      return [
        { ...get('android', /^Android SDK$/, 'Open it and press Next until it finishes. That gets the phone software.', os, 'sudo snap install android-studio --classic') },
        { title: 'Make a phone', say: 'In Android Studio, press More Actions, Virtual Device Manager, and add any small phone.', do: { kind: 'pack', pack: 'android' }, art: { kind: 'open', name: 'Android Studio', clicks: ['More Actions', 'Virtual Device Manager', 'Add a phone'] }, done: /^A device to start$/ },
        ON,
      ];
    case 'iphone':
      return os === 'win32'
        ? [
            { title: 'Turn on WSL', say: 'Paste this in PowerShell opened as administrator, then restart the computer.', do: { kind: 'command', command: 'wsl --install --no-distribution' }, art: { kind: 'form', rows: ['wsl --install'], press: 'Enter' } },
            { title: 'Get vphone', say: 'Download and run its installer. It is not signed, so Windows warns about it.', do: { kind: 'link', label: 'Open its downloads', url: 'https://github.com/atomsprout/vphone-windows/releases/latest' }, art: { kind: 'install', name: 'vphone' }, done: /^vphone-windows$/ },
            { title: 'Make the iPhone', say: 'Press Make an iPhone 16. It takes a few hours and about 150 GB. Then start it.', do: { kind: 'manual' }, art: { kind: 'open', name: 'vphone', clicks: ['Make an iPhone 16', 'Wait', 'Start'] }, done: /^A phone answering$/ },
            ON,
          ]
        : os === 'linux'
          ? [
              { title: 'Get vphone', say: 'This gets it and makes the phone. It takes a while and about 100 GB.', do: { kind: 'command', command: 'git clone https://github.com/YahiaAngelo/vphone-linux.git && cd vphone-linux && ./setup/setup.sh && ./setup/create-vm.sh', url: 'https://github.com/YahiaAngelo/vphone-linux', label: 'Its page' }, art: { kind: 'install', name: 'vphone' } },
              { title: 'Start the phone', say: 'Run this, with the folder of your phone at the end.', do: { kind: 'command', command: 'VSOCK=uds ./run-vphone.sh <your VM folder>' }, art: { kind: 'form', rows: ['./run-vphone.sh'], press: 'Enter' }, done: /^A phone answering$/ },
              ON,
            ]
          : [];
    case 'desktop':
      return os === 'linux'
        ? [{ title: 'Get xdotool', say: 'It lets an agent use the mouse and keyboard.', do: { kind: 'command', command: 'sudo apt install xdotool' }, art: { kind: 'install', name: 'xdotool' }, done: /^Mouse and keyboard$/ }, ON]
        : os === 'darwin'
          ? [ON, { title: 'Allow it on your Mac', say: 'In System Settings, Privacy & Security, switch Kip on under Screen Recording and Accessibility.', do: { kind: 'manual' }, art: { kind: 'open', name: 'System Settings', clicks: ['Privacy & Security', 'Screen Recording', 'Accessibility'] }, done: /^(Screenshots|Mouse and keyboard)$/ }]
          : [];
    default:
      return [];
  }
}

/** Something to ask in a thread once it is on; null when it is not for agents. */
export const TRY: Partial<Record<PluginDef['id'], string>> = {
  kryptpay: 'Show me the latest orders in my shop.',
  marketo: 'What is due on my social accounts today?',
  editor: 'Look at the project open in Krypt Editor and tell me what you would cut.',
  databases: 'Which tables are in my database, and what is in each?',
  codesearch: 'Find where this project handles signing in.',
  github: 'List my open pull requests and what each one is waiting on.',
  images: 'Make a picture of a red fox in the snow.',
  recording: 'Open the preview and record a short video of the page working.',
  docker: 'Which containers are running, and do any look broken?',
  android: 'Start the Android phone and open my site on it.',
  iphone: 'Show me what is on the iPhone screen.',
};

/** How to use it once it is on, in one line, for the ones a prompt does not show. */
export const USE: Partial<Record<PluginDef['id'], string>> = {
  kryptbio: 'Runs by itself. Your page updates while agents work.',
  gitlab: 'Works by itself on projects that live on GitLab: open the Changes panel as usual.',
  issues: 'Press Ctrl+K and pick "Thread from an issue".',
  voices: 'Press Read aloud on any reply.',
  trim: 'Works by itself in every thread.',
  checks: 'Works by itself when an agent runs tests or a build.',
  findings: 'Works by itself. Read the notes in Activity, Findings.',
  mail: 'Tell a thread to ask another one, by its name.',
  batch: 'Works by itself in new threads.',
  fresh: 'Works by itself. The offer shows up when a thread gets long.',
  instr: 'Works by itself. It speaks up when a file is too heavy.',
  cachefit: 'Works by itself on Claude threads.',
  small: 'Works by itself in new threads.',
  ocr: 'Works by itself when an agent looks at a screen.',
  share: "Press Share in a thread's preview panel.",
  dictation: 'Press the microphone in the message box and talk.',
  link: 'Open Computers on the bar.',
  desktop: 'Press Use my computer on Home and say what to do. Nothing touches your apps before that.',
};

/** One short line for the list and the top of the page. The long one stays under Details. */
export const SHORT: Record<PluginDef['id'], string> = {
  kryptpay: 'Agents run your krypt.cc shop.',
  kryptbio: 'Show off your tokens on your krypt.cc page.',
  marketo: 'Agents make reels and run your social accounts.',
  editor: 'Agents edit the video open in Krypt Editor.',
  databases: 'Ask your database questions in plain words.',
  codesearch: 'Find code by what it does, not what it is called.',
  github: 'Your repositories, issues and pull requests.',
  gitlab: 'Pull requests and checks for projects on GitLab.',
  issues: 'Paste a bug report, get a thread working on it.',
  voices: 'Replies read out loud in a natural voice.',
  trim: 'Cuts long command output so you spend fewer tokens.',
  checks: 'A helper reads test output. Only failures come back.',
  findings: 'Threads leave each other notes.',
  mail: 'Threads ask each other questions.',
  batch: 'Reads several files in one go.',
  fresh: 'Offers a fresh start when a thread gets too long.',
  instr: 'Tells you when your instruction files are too heavy.',
  cachefit: 'Keeps Claude chats ready for as long as you need.',
  small: 'Agents write only the code the job needs.',
  ocr: 'Models that see no pictures can read the screen.',
  images: 'Make pictures on your own graphics card.',
  share: 'A link to show someone your site.',
  recording: 'Agents record a video of what they built.',
  docker: 'Agents check on your containers and restart them.',
  dictation: 'Talk instead of type. Nothing leaves this computer.',
  link: 'Send work to your other computer.',
  android: 'Agents try your app on an Android phone.',
  iphone: 'Agents try your app on an iPhone.',
  desktop: 'Agents use your apps while you keep your mouse.',
};
