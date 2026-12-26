import type { Connector, ProviderConfig } from './types';

// Built-in providers. Settings keeps the user's copy of each (enabled, models,
// base URL); the fields marked "preset" below are refreshed from here on load.

export const CLAUDE_PROVIDER: ProviderConfig = {
  id: 'claude',
  kind: 'claude',
  name: 'Claude',
  enabled: true,
  preset: true,
  blurb: 'Anthropic\'s models, on your Claude login or API key.',
  setup: 'Signs in the same way Claude Code does: your Claude Code login, or ANTHROPIC_API_KEY in your environment.',
  models: [],
};

export const PROVIDER_PRESETS: ProviderConfig[] = [
  CLAUDE_PROVIDER,

  // ── Free: the app's own router over free models on the person's keys (electron/free.ts) ──
  {
    id: 'free',
    kind: 'endpoint',
    name: 'Free models',
    enabled: true,
    preset: true,
    blurb: 'Free models on your own free keys, rotating when one runs out.',
    setup: 'Turn on a service below: one needs no key, the others take a free key each. "auto" uses whichever free model is up and moves on when one hits its limit.',
    models: [],
  },

  // ── Local: Claude Code against a model server on this machine ──
  {
    id: 'ollama',
    kind: 'endpoint',
    name: 'Ollama',
    local: true,
    enabled: true,
    preset: true,
    blurb: 'Open models on your own machine.',
    setup: 'Install Ollama 0.14 or newer, pull a coding model (ollama pull <model>) and leave Ollama running. Pick a model with tool calling. Ollama gives a model a short window on most graphics cards (4k tokens under 24 GB); a thread says so and offers a copy with room to work.',
    docs: 'https://docs.ollama.com/api/anthropic-compatibility',
    baseUrl: 'http://localhost:11434',
    modelsUrl: '/api/tags',
    modelsFormat: 'ollama',
    placeholderToken: 'ollama',
    models: [],
  },
  {
    id: 'lmstudio',
    kind: 'endpoint',
    name: 'LM Studio',
    local: true,
    enabled: true,
    preset: true,
    blurb: 'Open models on your own machine, with a model browser.',
    setup: 'Install LM Studio 0.4.1 or newer, download a model, then start the server in the Developer tab (port 1234).',
    docs: 'https://lmstudio.ai/docs/integrations/claude-code',
    baseUrl: 'http://localhost:1234',
    modelsUrl: '/v1/models',
    modelsFormat: 'openai',
    placeholderToken: 'lmstudio',
    models: [],
  },
  {
    id: 'llamacpp',
    kind: 'endpoint',
    name: 'llama.cpp',
    local: true,
    enabled: true,
    preset: true,
    blurb: 'llama-server on your own machine.',
    setup: 'Run a recent llama-server with a GGUF model and --jinja (port 8080).',
    docs: 'https://huggingface.co/blog/ggml-org/anthropic-messages-api-in-llamacpp',
    baseUrl: 'http://localhost:8080',
    modelsUrl: '/v1/models',
    modelsFormat: 'openai',
    placeholderToken: 'llamacpp',
    models: [],
  },

  // ── Hosted: Claude Code against another Anthropic-compatible API ──
  {
    id: 'openrouter',
    kind: 'endpoint',
    name: 'OpenRouter',
    enabled: true,
    preset: true,
    needsKey: true,
    blurb: 'One key for GPT, Gemini, Llama, Qwen, DeepSeek, Grok and hundreds more.',
    setup: 'Make a key at openrouter.ai/keys and paste it here. Pick models that support tool calling.',
    docs: 'https://openrouter.ai/docs/guides/coding-agents/claude-code-integration',
    baseUrl: 'https://openrouter.ai/api',
    modelsUrl: 'https://openrouter.ai/api/v1/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'openai',
    kind: 'endpoint',
    name: 'OpenAI',
    enabled: true,
    preset: true,
    needsKey: true,
    api: 'openai',
    blurb: 'GPT models on your own OpenAI API key. Kip Agent translates on this computer.',
    setup: 'Make a key on platform.openai.com, paste it here, press Check and pick the models you want. Billed by OpenAI at its API prices.',
    docs: 'https://platform.openai.com/docs/api-reference/chat',
    baseUrl: 'https://api.openai.com/v1',
    modelsUrl: '/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'groq',
    kind: 'endpoint',
    name: 'Groq',
    enabled: true,
    preset: true,
    needsKey: true,
    api: 'openai',
    blurb: 'Open models served fast, on your own Groq key, through its OpenAI-compatible API.',
    setup: 'Make a key on console.groq.com, paste it here, press Check and pick models that support tool calling.',
    docs: 'https://console.groq.com/docs/openai',
    baseUrl: 'https://api.groq.com/openai/v1',
    // Most of its models take about 131k tokens: compact before that, not at Claude Code's own 200k.
    contextWindow: 128_000,
    modelsUrl: '/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'xai',
    kind: 'endpoint',
    name: 'xAI (Grok)',
    enabled: true,
    preset: true,
    needsKey: true,
    api: 'openai',
    blurb: 'Grok models on your own xAI key, through its OpenAI-compatible API.',
    setup: 'Make a key on console.x.ai, paste it here, press Check and pick the models you want.',
    docs: 'https://docs.x.ai/docs/api-reference',
    baseUrl: 'https://api.x.ai/v1',
    modelsUrl: '/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'deepseek',
    kind: 'endpoint',
    name: 'DeepSeek',
    enabled: true,
    preset: true,
    needsKey: true,
    blurb: 'DeepSeek models through their Anthropic-compatible API.',
    setup: 'Make a key on the DeepSeek Platform and paste it here.',
    docs: 'https://api-docs.deepseek.com/guides/anthropic_api',
    baseUrl: 'https://api.deepseek.com/anthropic',
    modelsUrl: 'https://api.deepseek.com/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'moonshot',
    kind: 'endpoint',
    name: 'Kimi (Moonshot)',
    enabled: true,
    preset: true,
    needsKey: true,
    blurb: 'Kimi models through Moonshot’s Anthropic-compatible API.',
    setup: 'Make a key on platform.moonshot.ai and paste it here.',
    docs: 'https://platform.kimi.com/docs/guide/claude-code-kimi',
    baseUrl: 'https://api.moonshot.ai/anthropic',
    modelsUrl: 'https://api.moonshot.ai/v1/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'zai',
    kind: 'endpoint',
    name: 'Z.ai (GLM)',
    enabled: true,
    preset: true,
    needsKey: true,
    blurb: 'GLM models through Z.ai’s Anthropic-compatible API.',
    setup: 'Make a key on z.ai, paste it here, press Check and pick the GLM models you want. A Coding Plan key works too. If the list stays empty, add the model ids by hand.',
    docs: 'https://docs.z.ai/devpack/tool/claude',
    baseUrl: 'https://api.z.ai/api/anthropic',
    modelsUrl: '/v1/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'minimax',
    kind: 'endpoint',
    name: 'MiniMax',
    enabled: true,
    preset: true,
    needsKey: true,
    blurb: 'MiniMax models through their Anthropic-compatible API.',
    setup: 'Make a key on platform.minimax.io, paste it here, press Check and pick the models you want. If the list stays empty, add the model ids by hand.',
    docs: 'https://platform.minimax.io/docs/token-plan/claude-code',
    baseUrl: 'https://api.minimax.io/anthropic',
    modelsUrl: '/v1/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'google',
    kind: 'endpoint',
    name: 'Google (Gemini)',
    enabled: true,
    preset: true,
    needsKey: true,
    api: 'openai',
    blurb: 'Gemini models on your own Google API key. Kip Agent translates on this computer.',
    setup: 'Make a key on aistudio.google.com, paste it here, press Check and pick the models you want. Billed by Google when billing is on for the key.',
    docs: 'https://ai.google.dev/gemini-api/docs/openai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    modelsUrl: '/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'mistral',
    kind: 'endpoint',
    name: 'Mistral',
    enabled: true,
    preset: true,
    needsKey: true,
    api: 'openai',
    blurb: 'Mistral and Devstral models on your own Mistral key. Kip Agent translates on this computer.',
    setup: 'Make a key on console.mistral.ai, paste it here, press Check and pick models that support tool calling.',
    docs: 'https://docs.mistral.ai/api',
    baseUrl: 'https://api.mistral.ai/v1',
    // Some of its models take about 131k tokens: compact before that, not at Claude Code's own 200k.
    contextWindow: 128_000,
    modelsUrl: '/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'alibaba',
    kind: 'endpoint',
    name: 'Qwen (Alibaba)',
    enabled: true,
    preset: true,
    needsKey: true,
    blurb: 'Qwen models through Alibaba Cloud Model Studio’s Anthropic-compatible API.',
    setup: 'Make a key in Model Studio, Singapore region, paste it here, press Check and pick the models you want. For another region or a Coding Plan key, add your own server below with the address Alibaba gives you.',
    docs: 'https://www.alibabacloud.com/help/en/model-studio/claude-code',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/apps/anthropic',
    modelsUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'cerebras',
    kind: 'endpoint',
    name: 'Cerebras',
    enabled: true,
    preset: true,
    needsKey: true,
    api: 'openai',
    blurb: 'Open models served fast, on your own Cerebras key, through its OpenAI-compatible API.',
    setup: 'Make a key on cloud.cerebras.ai, paste it here, press Check and pick models that support tool calling.',
    docs: 'https://inference-docs.cerebras.ai/resources/openai',
    baseUrl: 'https://api.cerebras.ai/v1',
    // Some of its models take about 131k tokens: compact before that, not at Claude Code's own 200k.
    contextWindow: 128_000,
    modelsUrl: '/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'together',
    kind: 'endpoint',
    name: 'Together AI',
    enabled: true,
    preset: true,
    needsKey: true,
    api: 'openai',
    blurb: 'Open models on your own Together key, through its OpenAI-compatible API.',
    setup: 'Make a key on api.together.ai, paste it here, press Check and pick models that support tool calling.',
    docs: 'https://docs.together.ai/docs/openai-api-compatibility',
    baseUrl: 'https://api.together.ai/v1',
    // Some of its models take about 131k tokens: compact before that, not at Claude Code's own 200k.
    contextWindow: 128_000,
    modelsUrl: '/models',
    modelsFormat: 'openai',
    models: [],
  },
  {
    id: 'fireworks',
    kind: 'endpoint',
    name: 'Fireworks AI',
    enabled: true,
    preset: true,
    needsKey: true,
    blurb: 'Open models on your own Fireworks key, through its Anthropic-compatible API.',
    setup: 'Make a key on app.fireworks.ai, paste it here, press Check and pick models that support tool calling.',
    docs: 'https://docs.fireworks.ai/tools-sdks/anthropic-compatibility',
    baseUrl: 'https://api.fireworks.ai/inference',
    modelsUrl: '/v1/models',
    modelsFormat: 'openai',
    models: [],
  },

  // ── Other coding agents over ACP. Off until you turn them on. ──
  {
    id: 'codex',
    kind: 'acp',
    name: 'Codex',
    enabled: false,
    preset: true,
    blurb: 'OpenAI’s coding agent. GPT models.',
    setup: 'Sign in with ChatGPT when Codex asks (a free ChatGPT account works, within its Codex limits), or paste an OpenAI API key. First start downloads the adapter with npx.',
    docs: 'https://github.com/agentclientprotocol/codex-acp',
    command: 'npx',
    args: ['-y', '@agentclientprotocol/codex-acp'],
    keyEnv: 'OPENAI_API_KEY',
  },
  {
    id: 'kryptcode',
    kind: 'acp',
    name: 'Krypt Code',
    enabled: false,
    preset: true,
    blurb: 'Krypt’s own coding agent. Every model you set up in it.',
    setup: 'Install Krypt Code from krypt.cc and sign in or set up a model in it first. The app runs the command line program that comes with it (krypt-cli in its install folder, or krypt on your PATH).',
    docs: 'https://krypt.cc',
    command: 'krypt',
    args: ['acp'],
  },
  {
    id: 'antigravity',
    kind: 'acp',
    name: 'Antigravity',
    enabled: false,
    preset: true,
    blurb: 'Google’s coding agent. Gemini models, free with a Google account.',
    setup: 'Install the Antigravity CLI, 1.5.0 or newer (antigravity.google/docs/install), then start a thread: it asks you to sign in with Google. Or run "agy login" once in a terminal. The free plan has a weekly allowance that Google does not publish.',
    docs: 'https://antigravity.google/docs/ide/extensions/acp/',
    command: 'agy',
    args: ['acp'],
  },
  {
    id: 'gemini',
    kind: 'acp',
    name: 'Gemini CLI',
    enabled: false,
    preset: true,
    blurb: 'Google’s coding agent. Gemini models.',
    setup: 'Paste a Gemini API key, or sign in with a paid Google plan. The free Google sign-in ended in June 2026: Antigravity is Google’s free agent now. First start downloads it with npx.',
    docs: 'https://github.com/google-gemini/gemini-cli',
    command: 'npx',
    args: ['-y', '@google/gemini-cli', '--acp'],
    keyEnv: 'GEMINI_API_KEY',
  },
  {
    id: 'copilot',
    kind: 'acp',
    name: 'GitHub Copilot',
    enabled: false,
    preset: true,
    blurb: 'GitHub Copilot CLI. Uses your Copilot plan.',
    setup: 'Press Sign in in a terminal below, once, to sign in with GitHub (or set GH_TOKEN under Settings, Env variables, to a token with Copilot Requests; a token there wins over a saved sign-in). Every Copilot plan includes the CLI, Copilot Free with a small monthly allowance. On Windows it needs PowerShell 7. First start downloads it with npx.',
    docs: 'https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server',
    command: 'npx',
    args: ['-y', '@github/copilot', '--acp'],
  },
  {
    id: 'opencode',
    kind: 'acp',
    name: 'OpenCode',
    enabled: false,
    preset: true,
    blurb: 'Open-source agent that runs on almost any model provider.',
    setup: 'Press Get OpenCode below (or use a copy you installed yourself) and turn it on: its models then show in the model menu, the free ones marked Free. They cost nothing and are free only inside OpenCode, so they run through OpenCode; a free model may keep what you send it. Sign in to other providers from OpenCode itself, then press Test to list their models.',
    docs: 'https://opencode.ai/docs/acp/',
    command: 'opencode',
    args: ['acp'],
  },
  {
    id: 'kilo',
    kind: 'acp',
    name: 'Kilo',
    enabled: false,
    preset: true,
    blurb: 'Open-source agent with free models that need no account.',
    setup: 'Press Get Kilo below (or use a copy you installed yourself) and turn it on: its models then show in the model menu, the free ones marked Free. A new thread starts on a free one. The free ones share an hourly limit with Kilo Gateway in Settings, Models, and may keep what you send them. For its paid models, sign in from Kilo itself, then press Test.',
    docs: 'https://kilo.ai/docs/code-with-ai/platforms/cli',
    command: 'kilo',
    args: ['acp'],
  },
  {
    id: 'qwen',
    kind: 'acp',
    name: 'Qwen Code',
    enabled: false,
    preset: true,
    blurb: 'Alibaba’s coding agent. Qwen models.',
    setup: 'Paste a key for any service that speaks the OpenAI format. For one that is not OpenAI (Alibaba Cloud Model Studio, OpenRouter…) also set OPENAI_BASE_URL and OPENAI_MODEL under Settings, Env variables. The free Qwen sign-in ended in April 2026. First start downloads it with npx.',
    docs: 'https://github.com/QwenLM/qwen-code',
    command: 'npx',
    args: ['-y', '@qwen-code/qwen-code', '--acp'],
    keyEnv: 'OPENAI_API_KEY',
  },
  {
    id: 'grok',
    kind: 'acp',
    name: 'Grok Build (was Cursor)',
    enabled: false,
    preset: true,
    blurb: 'xAI’s coding agent, which Cursor’s agent became. Grok models and others.',
    setup: 'Install it from docs.grok.com (Windows PowerShell: irm https://x.ai/cli/unified/install.ps1 | iex), then run "grok" once in a terminal to sign in in your browser, or paste an xAI API key. Without that install it runs through npx, which needs Node 20 or later and downloads it on the first start.',
    docs: 'https://docs.grok.com/build/cli/headless-scripting',
    command: 'npx',
    args: ['-y', '@xai-official/grok', 'agent', 'stdio'],
    keyEnv: 'XAI_API_KEY',
  },
];

/** Fields a preset owns: refreshed from the code on every load. The user owns enabled, models, baseUrl. */
export const PRESET_OWNED: Array<keyof ProviderConfig> = ['kind', 'name', 'local', 'blurb', 'setup', 'docs', 'modelsUrl', 'modelsFormat', 'placeholderToken', 'needsKey', 'keyEnv', 'api'];

export const CONNECTOR_CATEGORIES = ['Search and web', 'Code and dev', 'Work and docs', 'Google', 'Data', 'Cloud and deploy', 'Business', 'Design and sites', 'App hubs', 'On this computer'] as const;
export type ConnectorCategory = (typeof CONNECTOR_CATEGORIES)[number];

/** Where the browser comes back after a sign-in. Apps that need their own OAuth client must list it. */
export const OAUTH_REDIRECT = 'http://127.0.0.1:47931/callback';

export interface ConnectorField {
  key: string;
  label: string;
  /** env and header write a variable or header; url replaces the address; arg is the command's last argument; clientId and clientSecret are your own OAuth app. */
  where: 'env' | 'header' | 'url' | 'arg' | 'clientId' | 'clientSecret';
  prefix?: string;
  secret?: boolean;
  optional?: boolean;
  placeholder?: string;
}

export interface ConnectorPreset {
  id: string;
  name: string;
  blurb: string;
  category: ConnectorCategory;
  docs?: string;
  /** Signs in through the browser. */
  auth?: 'oauth';
  /** A web search tool: local models use it in place of Claude's own search. */
  search?: boolean;
  /** Shown above the fields: what to set up first. */
  setup?: string;
  fields?: ConnectorField[];
  make(): Omit<Connector, 'id' | 'enabled' | 'name' | 'preset'>;
}

const remote = (url: string) => () => ({ type: 'http' as const, url, headers: {} });
const cmd = (command: string, ...args: string[]) => () => ({ type: 'stdio' as const, command, args });
const bearer = (label: string, optional = false): ConnectorField => ({ key: 'Authorization', label, where: 'header', prefix: 'Bearer ', secret: true, optional });
const ownClient = (app: string): ConnectorField[] => [
  { key: 'clientId', label: `${app} OAuth client ID`, where: 'clientId' },
  { key: 'clientSecret', label: 'Client secret', where: 'clientSecret', secret: true, optional: true },
];

export const CONNECTOR_PRESETS: ConnectorPreset[] = [
  // ── Search and web ──
  { id: 'exa', name: 'Exa', category: 'Search and web', search: true, blurb: 'Web search built for agents: pages, code, papers. Works without a key.', docs: 'https://docs.exa.ai/reference/exa-mcp', fields: [{ key: 'x-api-key', label: 'API key (optional, for higher limits)', where: 'header', secret: true, optional: true }], make: remote('https://mcp.exa.ai/mcp') },
  { id: 'tavily', name: 'Tavily', category: 'Search and web', search: true, blurb: 'Search, extract and crawl the web. Free tier.', docs: 'https://docs.tavily.com/documentation/mcp', fields: [bearer('API key')], make: remote('https://mcp.tavily.com/mcp/') },
  { id: 'brave-search', name: 'Brave Search', category: 'Search and web', search: true, blurb: 'Web, news and image search from Brave’s own index.', docs: 'https://github.com/brave/brave-search-mcp-server', fields: [{ key: 'BRAVE_API_KEY', label: 'API key', where: 'env', secret: true }], make: cmd('npx', '-y', '@brave/brave-search-mcp-server') },
  { id: 'firecrawl', name: 'Firecrawl', category: 'Search and web', search: true, blurb: 'Search, then scrape whole pages and sites into clean text.', docs: 'https://docs.firecrawl.dev/mcp-server', fields: [bearer('API key')], make: remote('https://mcp.firecrawl.dev/v2/mcp') },
  { id: 'perplexity', name: 'Perplexity', category: 'Search and web', search: true, blurb: 'Answers from the live web, with sources.', docs: 'https://docs.perplexity.ai/guides/mcp-server', fields: [bearer('API key')], make: remote('https://api.perplexity.ai/mcp') },
  { id: 'parallel', name: 'Parallel', category: 'Search and web', search: true, blurb: 'Deep web search and page extraction. Works without a key.', docs: 'https://docs.parallel.ai/integrations/mcp/search-mcp', fields: [bearer('API key (optional, for higher limits)', true)], make: remote('https://search.parallel.ai/mcp') },
  { id: 'jina', name: 'Jina', category: 'Search and web', search: true, blurb: 'Read any URL as text, search the web, rerank results.', docs: 'https://github.com/jina-ai/MCP', fields: [bearer('API key')], make: remote('https://mcp.jina.ai/v1') },
  { id: 'apify', name: 'Apify', category: 'Search and web', blurb: 'Run ready-made scrapers and crawlers (Actors) and read their results.', docs: 'https://docs.apify.com/platform/integrations/mcp', fields: [bearer('API token')], make: remote('https://mcp.apify.com') },
  { id: 'context7', name: 'Context7', category: 'Search and web', blurb: 'Current docs for libraries and frameworks, pulled in on demand.', docs: 'https://context7.com/docs/resources/all-clients', fields: [bearer('API key (optional)', true)], make: remote('https://mcp.context7.com/mcp') },
  { id: 'deepwiki', name: 'DeepWiki', category: 'Search and web', blurb: 'Ask questions about any public GitHub repository.', docs: 'https://docs.devin.ai/work-with-devin/deepwiki-mcp', make: remote('https://mcp.deepwiki.com/mcp') },

  // ── Code and dev ──
  { id: 'github', name: 'GitHub', category: 'Code and dev', blurb: 'Issues, pull requests, code search and Actions on github.com.', docs: 'https://github.com/github/github-mcp-server', setup: 'Make a fine-grained personal access token at github.com/settings/tokens.', fields: [bearer('Personal access token')], make: remote('https://api.githubcopilot.com/mcp/') },
  // Checked 2026-12-19 against each vendor's own page (the docs link on the entry). None was tried with a real account.
  { id: 'gitlab', name: 'GitLab', category: 'Code and dev', auth: 'oauth', blurb: 'Merge requests, issues, pipelines and code, on gitlab.com or your own GitLab.', docs: 'https://docs.gitlab.com/user/gitlab_duo/model_context_protocol/mcp_server/', setup: 'An owner turns on MCP access first: for the top-level group on gitlab.com, for the instance on your own GitLab. For your own GitLab, put its address in place of gitlab.com.', fields: [{ key: 'url', label: 'Server address', where: 'url', placeholder: 'https://gitlab.example.com/api/v4/mcp' }], make: remote('https://gitlab.com/api/v4/mcp') },
  { id: 'linear', name: 'Linear', category: 'Code and dev', auth: 'oauth', blurb: 'Issues, projects and cycles: read, create and update.', docs: 'https://linear.app/docs/mcp', make: remote('https://mcp.linear.app/mcp') },
  { id: 'sentry', name: 'Sentry', category: 'Code and dev', auth: 'oauth', blurb: 'Errors, stack traces and releases, to find and fix bugs.', docs: 'https://mcp.sentry.dev', make: remote('https://mcp.sentry.dev/mcp') },
  { id: 'posthog', name: 'PostHog', category: 'Code and dev', auth: 'oauth', blurb: 'Product analytics, feature flags, experiments and errors.', docs: 'https://posthog.com/docs/model-context-protocol', make: remote('https://mcp.posthog.com/mcp') },
  { id: 'datadog', name: 'Datadog', category: 'Code and dev', auth: 'oauth', blurb: 'Logs, metrics, traces and monitors. US1 site.', docs: 'https://docs.datadoghq.com/mcp_server/setup', make: remote('https://mcp.datadoghq.com/v1/mcp') },
  { id: 'jam', name: 'Jam', category: 'Code and dev', auth: 'oauth', blurb: 'Bug reports with console logs, network requests and replays.', docs: 'https://jam.dev/docs', make: remote('https://mcp.jam.dev/mcp') },
  { id: 'huggingface', name: 'Hugging Face', category: 'Code and dev', blurb: 'Search models, datasets, papers and Spaces.', docs: 'https://huggingface.co/settings/mcp', fields: [bearer('Access token (optional)', true)], make: remote('https://huggingface.co/mcp') },
  { id: 'postman', name: 'Postman', category: 'Code and dev', blurb: 'Your collections, workspaces and API specs. The short tool list; change the address to /mcp for all of them.', docs: 'https://learning.postman.com/docs/reference/postman-api/postman-mcp-server/postman-mcp-remote-server', setup: 'Make an API key in Postman under Settings, API keys. Accounts in the EU region use https://mcp.eu.postman.com/minimal.', fields: [bearer('API key'), { key: 'url', label: 'Server address', where: 'url', placeholder: 'https://mcp.postman.com/minimal' }], make: remote('https://mcp.postman.com/minimal') },
  { id: 'grafana', name: 'Grafana', category: 'Code and dev', blurb: 'Dashboards, data sources, alerts and incidents in your Grafana. Needs uv.', docs: 'https://github.com/grafana/mcp-grafana', setup: 'Needs Grafana 9 or newer and a service account token with the permissions the tools you use need.', fields: [{ key: 'GRAFANA_URL', label: 'Grafana address', where: 'env', placeholder: 'http://localhost:3000' }, { key: 'GRAFANA_SERVICE_ACCOUNT_TOKEN', label: 'Service account token', where: 'env', secret: true }], make: cmd('uvx', 'mcp-grafana') },
  { id: 'buildkite', name: 'Buildkite', category: 'Code and dev', blurb: 'Pipelines, builds, jobs and their logs.', docs: 'https://buildkite.com/docs/apis/mcp-server', setup: 'Make an API access token with at least read_builds, read_pipelines and read_user.', fields: [bearer('API access token')], make: remote('https://mcp.buildkite.com/direct') },
  { id: 'shopify-dev', name: 'Shopify Dev', category: 'Code and dev', blurb: 'Shopify API docs and schemas, for building apps and themes.', docs: 'https://shopify.dev/docs/apps/build/devmcp', make: cmd('npx', '-y', '@shopify/dev-mcp@latest') },

  // ── Work and docs ──
  { id: 'notion', name: 'Notion', category: 'Work and docs', auth: 'oauth', blurb: 'Search, read and write pages and databases.', docs: 'https://developers.notion.com/guides/mcp/get-started-with-mcp', make: remote('https://mcp.notion.com/mcp') },
  { id: 'atlassian', name: 'Jira and Confluence', category: 'Work and docs', auth: 'oauth', blurb: 'Atlassian: Jira issues and Confluence pages.', docs: 'https://support.atlassian.com/atlassian-rovo-mcp-server', make: remote('https://mcp.atlassian.com/v2/mcp') },
  { id: 'clickup', name: 'ClickUp', category: 'Work and docs', auth: 'oauth', blurb: 'Tasks, docs, comments and time tracking.', docs: 'https://developer.clickup.com', make: remote('https://mcp.clickup.com/mcp') },
  { id: 'monday', name: 'monday.com', category: 'Work and docs', auth: 'oauth', blurb: 'Boards, items and updates.', docs: 'https://developer.monday.com/api-reference/docs/integrate-with-monday-mcp', make: remote('https://mcp.monday.com/mcp') },
  { id: 'airtable', name: 'Airtable', category: 'Work and docs', auth: 'oauth', blurb: 'Bases, tables and records.', docs: 'https://support.airtable.com/docs/using-the-airtable-mcp-server', make: remote('https://mcp.airtable.com/mcp') },
  { id: 'todoist', name: 'Todoist', category: 'Work and docs', auth: 'oauth', blurb: 'Tasks and projects: add, finish, reschedule.', docs: 'https://github.com/Doist/todoist-ai', make: remote('https://ai.todoist.net/mcp') },
  { id: 'intercom', name: 'Intercom', category: 'Work and docs', auth: 'oauth', blurb: 'Customer conversations and contacts. US workspaces.', docs: 'https://developers.intercom.com/docs/guides/mcp', make: remote('https://mcp.intercom.com/mcp') },
  { id: 'slack', name: 'Slack', category: 'Work and docs', auth: 'oauth', blurb: 'Search and send messages. Needs your own Slack app.', docs: 'https://docs.slack.dev/ai/mcp-server', setup: `Slack only lets registered apps in. Create a Slack app, add ${OAUTH_REDIRECT} as a redirect URL, and paste its client ID and secret. Or use Zapier or Composio under App hubs.`, fields: ownClient('Slack'), make: remote('https://mcp.slack.com/mcp') },
  { id: 'asana', name: 'Asana', category: 'Work and docs', auth: 'oauth', blurb: 'Tasks, projects and goals. Needs your own Asana app.', docs: 'https://developers.asana.com/docs/using-asanas-mcp-server', setup: `Asana only lets registered apps in. Create an app in the Asana developer console with ${OAUTH_REDIRECT} as its redirect URL, and paste its client ID and secret.`, fields: ownClient('Asana'), make: remote('https://mcp.asana.com/v2/mcp') },
  { id: 'hubspot', name: 'HubSpot', category: 'Work and docs', auth: 'oauth', blurb: 'CRM contacts, companies and deals. Needs your own HubSpot app.', docs: 'https://developers.hubspot.com/mcp', setup: `Create an MCP connector app in HubSpot with ${OAUTH_REDIRECT} as its redirect URL, and paste its client ID and secret.`, fields: ownClient('HubSpot'), make: remote('https://mcp.hubspot.com') },
  { id: 'box', name: 'Box', category: 'Work and docs', auth: 'oauth', blurb: 'Search, read and ask about files in Box. An admin sets it up first.', docs: 'https://developer.box.com/guides/box-mcp/remote/', setup: `A Box admin turns on the Box MCP server in the Admin Console (Integrations), adds integration credentials with ${OAUTH_REDIRECT} as the redirect URI, and gives you the client ID and secret.`, fields: ownClient('Box'), make: remote('https://mcp.box.com') },

  // ── Google ──
  { id: 'gmail', name: 'Gmail', category: 'Google', auth: 'oauth', blurb: 'Search, read and draft email. Needs your own Google OAuth client.', docs: 'https://developers.google.com/workspace/guides/configure-mcp-servers', setup: `In Google Cloud, turn on the Gmail API, create an OAuth client (Desktop or Web) with ${OAUTH_REDIRECT} as a redirect URI, and paste its ID and secret. Or use Zapier or Composio under App hubs.`, fields: ownClient('Google'), make: remote('https://gmailmcp.googleapis.com/mcp/v1') },
  { id: 'google-drive', name: 'Google Drive', category: 'Google', auth: 'oauth', blurb: 'Find and read Drive files. Needs your own Google OAuth client.', docs: 'https://developers.google.com/workspace/guides/configure-mcp-servers', setup: `In Google Cloud, turn on the Drive API, create an OAuth client with ${OAUTH_REDIRECT} as a redirect URI, and paste its ID and secret.`, fields: ownClient('Google'), make: remote('https://drivemcp.googleapis.com/mcp/v1') },
  { id: 'google-docs', name: 'Google Docs', category: 'Google', auth: 'oauth', blurb: 'Read and write Google Docs. Needs your own Google OAuth client.', docs: 'https://developers.google.com/workspace/guides/configure-mcp-servers', setup: `In Google Cloud, turn on this product's MCP service, create an OAuth client with ${OAUTH_REDIRECT} as a redirect URI and "Use this client for an AI-powered agent" ticked, and paste its ID and secret.`, fields: ownClient('Google'), make: remote('https://docsmcp.googleapis.com/mcp/v1') },
  { id: 'google-sheets', name: 'Google Sheets', category: 'Google', auth: 'oauth', blurb: 'Read and change spreadsheets. Needs your own Google OAuth client.', docs: 'https://developers.google.com/workspace/guides/configure-mcp-servers', setup: `In Google Cloud, turn on this product's MCP service, create an OAuth client with ${OAUTH_REDIRECT} as a redirect URI and "Use this client for an AI-powered agent" ticked, and paste its ID and secret.`, fields: ownClient('Google'), make: remote('https://sheetsmcp.googleapis.com/mcp/v1') },
  { id: 'google-slides', name: 'Google Slides', category: 'Google', auth: 'oauth', blurb: 'Read and build slide decks. Needs your own Google OAuth client.', docs: 'https://developers.google.com/workspace/guides/configure-mcp-servers', setup: `In Google Cloud, turn on this product's MCP service, create an OAuth client with ${OAUTH_REDIRECT} as a redirect URI and "Use this client for an AI-powered agent" ticked, and paste its ID and secret.`, fields: ownClient('Google'), make: remote('https://slidesmcp.googleapis.com/mcp/v1') },
  { id: 'google-calendar', name: 'Google Calendar', category: 'Google', auth: 'oauth', blurb: 'Events and availability. Needs your own Google OAuth client.', docs: 'https://developers.google.com/workspace/guides/configure-mcp-servers', setup: `In Google Cloud, turn on the Calendar API, create an OAuth client with ${OAUTH_REDIRECT} as a redirect URI, and paste its ID and secret.`, fields: ownClient('Google'), make: remote('https://calendarmcp.googleapis.com/mcp/v1') },
  { id: 'google-maps', name: 'Google Maps', category: 'Google', blurb: 'Places, routes and local search.', docs: 'https://developers.google.com/maps/ai/grounding-lite', fields: [{ key: 'X-Goog-Api-Key', label: 'Maps API key', where: 'header', secret: true }], make: remote('https://mapstools.googleapis.com/mcp') },

  // ── Data ──
  { id: 'supabase', name: 'Supabase', category: 'Data', auth: 'oauth', blurb: 'Tables, SQL, migrations, edge functions and logs.', docs: 'https://supabase.com/docs/guides/getting-started/mcp', make: remote('https://mcp.supabase.com/mcp') },
  { id: 'neon', name: 'Neon', category: 'Data', auth: 'oauth', blurb: 'Serverless Postgres: branches, SQL and migrations.', docs: 'https://neon.com/docs/ai/neon-mcp-server', make: remote('https://mcp.neon.tech/mcp') },
  { id: 'prisma', name: 'Prisma Postgres', category: 'Data', auth: 'oauth', blurb: 'Create and manage Prisma Postgres databases.', docs: 'https://www.prisma.io/docs/postgres/integrations/mcp-server', make: remote('https://mcp.prisma.io/mcp') },
  { id: 'postgres', name: 'Postgres', category: 'Data', blurb: 'Any Postgres database, read only. Needs uv installed.', docs: 'https://github.com/crystaldba/postgres-mcp', fields: [{ key: 'DATABASE_URI', label: 'Connection string', where: 'env', secret: true, placeholder: 'postgresql://user:pass@localhost:5432/db' }], make: cmd('uvx', 'postgres-mcp', '--access-mode=restricted') },
  { id: 'mongodb', name: 'MongoDB', category: 'Data', blurb: 'Query collections and manage Atlas.', docs: 'https://github.com/mongodb-js/mongodb-mcp-server', fields: [{ key: 'MDB_MCP_CONNECTION_STRING', label: 'Connection string', where: 'env', secret: true, placeholder: 'mongodb://localhost:27017' }], make: cmd('npx', '-y', 'mongodb-mcp-server@latest') },

  // ── Cloud and deploy ──
  { id: 'cloudflare', name: 'Cloudflare', category: 'Cloud and deploy', auth: 'oauth', blurb: 'Workers, KV, R2, D1 and DNS on your account.', docs: 'https://developers.cloudflare.com/agents/model-context-protocol/mcp-servers-for-cloudflare', make: remote('https://mcp.cloudflare.com/mcp') },
  { id: 'cloudflare-docs', name: 'Cloudflare Docs', category: 'Cloud and deploy', blurb: 'Search Cloudflare’s documentation. No sign-in.', docs: 'https://github.com/cloudflare/mcp-server-cloudflare', make: remote('https://docs.mcp.cloudflare.com/mcp') },
  { id: 'netlify', name: 'Netlify', category: 'Cloud and deploy', auth: 'oauth', blurb: 'Create, deploy and manage sites.', docs: 'https://docs.netlify.com/welcome/build-with-ai/netlify-mcp-server', make: remote('https://mcp.netlify.com/mcp') },
  { id: 'railway', name: 'Railway', category: 'Cloud and deploy', auth: 'oauth', blurb: 'Projects, services, deploys and logs.', docs: 'https://docs.railway.com/reference/mcp-server', make: remote('https://mcp.railway.com') },
  { id: 'render', name: 'Render', category: 'Cloud and deploy', blurb: 'Services, deploys, logs and metrics.', docs: 'https://render.com/docs/mcp-server', fields: [bearer('API key')], make: remote('https://mcp.render.com/mcp') },
  { id: 'aws-knowledge', name: 'AWS Knowledge', category: 'Cloud and deploy', blurb: 'AWS docs, API references and best practice. No sign-in.', docs: 'https://github.com/awslabs/mcp', make: remote('https://knowledge-mcp.global.api.aws') },
  { id: 'azure', name: 'Azure', category: 'Cloud and deploy', blurb: 'Azure resources through your az login.', docs: 'https://github.com/microsoft/mcp', make: cmd('npx', '-y', '@azure/mcp@latest', 'server', 'start') },
  { id: 'kubernetes', name: 'Kubernetes', category: 'Cloud and deploy', blurb: 'Pods, deployments and logs through your kubeconfig.', docs: 'https://github.com/Flux159/mcp-server-kubernetes', make: cmd('npx', '-y', 'mcp-server-kubernetes') },

  // ── Business ──
  { id: 'stripe', name: 'Stripe', category: 'Business', auth: 'oauth', blurb: 'Customers, payments, subscriptions and docs.', docs: 'https://docs.stripe.com/mcp', make: remote('https://mcp.stripe.com') },
  { id: 'paypal', name: 'PayPal', category: 'Business', auth: 'oauth', blurb: 'Invoices, orders, payments and disputes.', docs: 'https://developer.paypal.com/tools/mcp-server', make: remote('https://mcp.paypal.com/http') },
  { id: 'resend', name: 'Resend', category: 'Business', auth: 'oauth', blurb: 'Send email and manage domains and audiences.', docs: 'https://resend.com/docs/knowledge-base/mcp-server', make: remote('https://mcp.resend.com/mcp') },

  // ── Design and sites ──
  { id: 'miro', name: 'Miro', category: 'Design and sites', auth: 'oauth', blurb: 'Read and build boards: diagrams, notes, frames.', docs: 'https://developers.miro.com/docs/miro-mcp', make: remote('https://mcp.miro.com/') },
  { id: 'figma-desktop', name: 'Figma (desktop app)', category: 'Design and sites', blurb: 'Reads the design you have open in the Figma desktop app: layout, styles, components. It cannot write to the canvas.', docs: 'https://developers.figma.com/docs/figma-mcp-server/local-server-installation', setup: 'In the Figma desktop app, open Dev Mode (Shift+D) and press "Enable desktop MCP server" in the right sidebar. Needs a Dev or Full seat on a paid plan, and Figma running. Figma\'s hosted server takes only the apps in its own catalog, so it is not listed here.', make: remote('http://127.0.0.1:3845/mcp') },
  { id: 'canva', name: 'Canva', category: 'Design and sites', auth: 'oauth', blurb: 'Find, make and export Canva designs. Needs your own app in Canva\'s Developer Portal.', docs: 'https://www.canva.dev/docs/apps/mcp/access/', setup: `Create an app at canva.com/developers/apps, turn on Canva MCP for it, add ${OAUTH_REDIRECT} as a redirect URL, and paste its client ID and secret.`, fields: ownClient('Canva'), make: remote('https://api.canva.com/connect/v1/mcp') },
  { id: 'webflow', name: 'Webflow', category: 'Design and sites', auth: 'oauth', blurb: 'Sites, pages and CMS collections.', docs: 'https://developers.webflow.com/mcp/reference/getting-started', make: remote('https://mcp.webflow.com/mcp') },
  { id: 'wix', name: 'Wix', category: 'Design and sites', auth: 'oauth', blurb: 'Sites, stores, bookings and the Wix APIs.', docs: 'https://dev.wix.com/docs/sdk/articles/use-the-wix-mcp/about-the-wix-mcp', make: remote('https://mcp.wix.com/mcp') },
  // Krypt's own page editor. Read from krypt.cc/bio/developers.md on 2026-12-19: Streamable HTTP, a Bearer key, and only the tools the key's permissions allow. Not tried with a real key.
  { id: 'krypt-bio', name: 'Krypt Bio', category: 'Design and sites', blurb: 'Edit your own krypt.cc page: bio, layout, colours, links, socials and pictures. A change is public the moment it is made.', docs: 'https://krypt.cc/bio/developers', setup: 'Create a key in your Krypt dashboard, under Developers, with the profile, links and media permissions you want an agent to have. It is a different key from the one the Krypt Bio plugin reports with (that one needs only agent:write).', fields: [bearer('API key (kbsk_…)')], make: remote('https://krypt.cc/api/bio/v1/mcp') },
  // Images and video. Checked 2026-12-15: the server publishes OAuth metadata with open registration and PKCE, and its terms name third-party MCP clients. Sign-in from this app is not tried yet.
  { id: 'higgsfield', name: 'Higgsfield', category: 'Design and sites', auth: 'oauth', blurb: 'Generate images and video from a thread. Each one spends the credits of your own Higgsfield plan.', docs: 'https://higgsfield.ai/mcp', make: remote('https://mcp.higgsfield.ai/mcp') },

  // ── App hubs: thousands of apps behind one connector ──
  { id: 'zapier', name: 'Zapier', category: 'App hubs', auth: 'oauth', blurb: '8,000+ apps: Gmail, Slack, Sheets, Calendar, CRMs. Pick the actions in Zapier.', docs: 'https://docs.zapier.com/mcp/overview/how-connections-work', make: remote('https://mcp.zapier.com/api/v1/connect') },
  { id: 'composio', name: 'Composio', category: 'App hubs', blurb: 'Hundreds of apps with sign-ins handled by Composio.', docs: 'https://docs.composio.dev/docs/mcp-quickstart', setup: 'Make an MCP server in your Composio dashboard and paste its URL and your API key.', fields: [{ key: 'url', label: 'MCP server URL', where: 'url', placeholder: 'https://…composio.dev/…' }, { key: 'x-api-key', label: 'API key', where: 'header', secret: true }], make: () => ({ type: 'http', url: '', headers: {} }) },
  { id: 'make', name: 'Make', category: 'App hubs', auth: 'oauth', blurb: 'Run your Make scenarios as tools: 2,000+ apps.', docs: 'https://developers.make.com/mcp-server', make: remote('https://mcp.make.com/v2') },
  { id: 'n8n', name: 'n8n', category: 'App hubs', blurb: 'Your n8n workflows as tools. An admin turns on MCP first.', docs: 'https://docs.n8n.io/advanced-ai/accessing-n8n-mcp-server', fields: [{ key: 'url', label: 'Instance MCP URL', where: 'url', placeholder: 'https://your-n8n.example.com/mcp-server/http' }, bearer('Instance token')], make: () => ({ type: 'http', url: '', headers: {} }) },
  { id: 'arcade', name: 'Arcade', category: 'App hubs', blurb: 'An Arcade gateway: Google, Slack, GitHub and more, with sign-ins handled by Arcade.', docs: 'https://docs.arcade.dev/en/guides/create-tools/mcp-gateways', fields: [{ key: 'url', label: 'Gateway URL', where: 'url', placeholder: 'https://api.arcade.dev/mcp/your-gateway' }, bearer('API key'), { key: 'Arcade-User-ID', label: 'User ID (your email in Arcade)', where: 'header' }], make: () => ({ type: 'http', url: '', headers: {} }) },

  // ── On this computer ──
  // Checked 2026-12-15 against the packages' own readmes on npm (versions 1.0.22 and 2.2.1). mobile-mcp reports anonymous usage unless told not to: it is told not to here.
  {
    id: 'mobile',
    name: 'Phones and emulators',
    category: 'On this computer',
    blurb: 'Tap, type, swipe and screenshot an Android emulator or phone, or an iOS Simulator on a Mac, to test a mobile app.',
    docs: 'https://github.com/mobile-next/mobile-mcp',
    setup: 'Needs Node 20 or newer. Android: platform-tools with adb on your PATH, and an emulator running or a phone plugged in with USB debugging on. iOS: a Mac with Xcode (on Windows, see iPhone on Windows above for a virtual iPhone). Its anonymous usage reporting is switched off here.',
    make: () => ({ type: 'stdio' as const, command: 'npx', args: ['-y', '@mobilenext/mobile-mcp@latest'], env: { MOBILEMCP_DISABLE_TELEMETRY: '1' } }),
  },
  { id: 'ios-simulator', name: 'iOS Simulator', category: 'On this computer', blurb: 'Drive the iOS Simulator: tap, type, screenshot and read the screen. Mac only.', docs: 'https://github.com/joshuayoes/ios-simulator-mcp', setup: 'Needs a Mac with Xcode and idb (the iOS Development Bridge) installed. It does not run on Windows or Linux.', make: cmd('npx', '-y', 'ios-simulator-mcp') },
  { id: 'playwright', name: 'Playwright', category: 'On this computer', blurb: 'A real browser the agent can open, click through and screenshot.', docs: 'https://github.com/microsoft/playwright-mcp', make: cmd('npx', '-y', '@playwright/mcp@latest') },
  { id: 'chrome-devtools', name: 'Chrome DevTools', category: 'On this computer', blurb: 'Drives Chrome with DevTools: console, network, performance traces.', docs: 'https://github.com/ChromeDevTools/chrome-devtools-mcp', make: cmd('npx', '-y', 'chrome-devtools-mcp@latest') },
  { id: 'filesystem', name: 'Folder access', category: 'On this computer', blurb: 'Lets the agent read and write one more folder outside the project.', docs: 'https://github.com/modelcontextprotocol/servers/tree/main/src/filesystem', fields: [{ key: 'dir', label: 'Folder', where: 'arg', placeholder: 'C:\\Users\\you\\Documents\\notes' }], make: cmd('npx', '-y', '@modelcontextprotocol/server-filesystem') },
  { id: 'obsidian', name: 'Obsidian', category: 'On this computer', blurb: 'Your vault, through the Local REST API plugin. Needs uv.', docs: 'https://github.com/MarkusPfundstein/mcp-obsidian', fields: [{ key: 'OBSIDIAN_API_KEY', label: 'Local REST API key', where: 'env', secret: true }], make: cmd('uvx', 'mcp-obsidian') },
  { id: 'docker', name: 'Docker', category: 'On this computer', blurb: 'Docker’s MCP Toolkit gateway: the servers you turned on in Docker Desktop.', docs: 'https://docs.docker.com/ai/mcp-catalog-and-toolkit/', make: cmd('docker', 'mcp', 'gateway', 'run') },
  { id: 'memory', name: 'Memory', category: 'On this computer', blurb: 'A small knowledge graph the agent keeps between sessions.', docs: 'https://github.com/modelcontextprotocol/servers/tree/main/src/memory', make: cmd('npx', '-y', '@modelcontextprotocol/server-memory') },
  { id: 'sequential-thinking', name: 'Sequential Thinking', category: 'On this computer', blurb: 'Step-by-step scratchpad for long problems. Useful with smaller local models.', docs: 'https://github.com/modelcontextprotocol/servers/tree/main/src/sequentialthinking', make: cmd('npx', '-y', '@modelcontextprotocol/server-sequential-thinking') },
];
