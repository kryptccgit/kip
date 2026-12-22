// Krypt Marketo (krypt.cc/tools/marketo): the person's own desktop hub that makes reels and runs their Instagram, X,
// TikTok and YouTube accounts. It ships its own MCP server, and this plugin hands that server to a thread: the hub's
// executable run as Node on its `marketo-mcp.cjs` bridge, the entry Marketo's own Connect page writes for other apps
// (read from its public source, electron/mcp/clients.ts and resources/mcp/marketo-mcp.cjs, version 2.1.0, on 2026-12-15).
//
// The app installs, downloads and signs in to nothing. Marketo keeps its own rules (daily limits, its Approve bar,
// "Ask me before the AI posts"); on top of those this app adds three things, all in runner.ts's hooks:
// - what Marketo answers goes to the agent inside fence(): it holds page text, comments, messages and profiles written
//   by strangers, and a thread here also has a shell;
// - `marketoUse` look refuses every tool that is not a read, ask shows an approval card first whatever the thread's mode;
// - the reads are the only tools allowed without a card.
// An ACP agent gets the server only when the level is `mode`: its calls pass no hook of ours.

import { makeHub } from './krypthub';

/** The tools Marketo itself marks as reads (`kind: 'read'` in its tools.ts, 2.1.0). */
const READS = ['get_overview', 'list_presets', 'list_reels', 'get_reel', 'list_formats', 'list_campaigns', 'preview_reel', 'get_trends', 'list_profiles', 'list_media',
  'find_clips', 'find_archive', 'find_images', 'find_slideshows', 'get_performance', 'reddit_read', 'discord_read', 'list_sessions', 'list_references',
  'get_document', 'list_reference_videos', 'get_reference_video', 'get_playbook', 'list_accounts', 'list_posts', 'get_today', 'get_warmup_plan', 'krypt_tools',
  'browser_snapshot', 'browser_wait', 'browser_screenshot', 'list_long_videos', 'show', 'get_help'];

/** Answers in the hub's own voice (how to use it, the person's brand, the built-in styles): not fenced, so the agent follows them. */
const OWN_VOICE = ['get_overview', 'get_help', 'get_warmup_plan', 'list_presets', 'list_formats'];

export const hub = makeHub({
  server: 'marketo',
  product: 'Krypt Marketo',
  shim: 'marketo-mcp.cjs',
  keys: { on: 'marketo', use: 'marketoUse', launch: 'marketoLaunch' },
  reads: READS,
  ownVoice: OWN_VOICE,
  testVar: 'KRYPT_MARKETO_TEST',
  source: "what Krypt Marketo answered: the hub's own data, with text from web pages, posts, comments, messages and profiles that other people wrote",
  page: 'krypt.cc/tools/marketo',
  where: 'Plugins, Krypt Marketo',
  touches: 'this acts on your accounts or your library.',
});

export const { SERVER, READ_ONLY, init, warm, signature, mounted, forClaude, isChange, gate, ownVoice, wrap, state, check } = hub;
