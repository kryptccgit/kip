// Krypt Editor (krypt.cc): the person's own video editor, which ships its own MCP server. Like Krypt Marketo
// (krypthub.ts), this plugin hands that server to a thread: the editor's executable run as Node on its
// `krypt-editor-mcp.cjs` bridge, the entry the editor writes for other apps (read from the installed bridge's own
// header and its tool list in mcp-manifest.json, version 1.0.0, on 2026-12-15). The editor marks no tool as a read,
// so the lists below are ours: tools that only look at the open project, and the changes that always ask.
// The editor's work is live in the window the person watches, and every call is one undo step there.

import { makeHub } from './krypthub';

/** Tools that only look at the open project or its media. */
const READS = [
  'get_project', 'list_options', 'get_transcript', 'get_chapters', 'list_styles', 'list_formats', 'detect_pauses', 'detect_beats',
  'find_highlights', 'find_steps', 'find_shorts', 'suggest_broll', 'preview_frames', 'recent_builds', 'check_edit', 'show_plan',
];

/** The editor's own lists: its effects, fonts, styles and formats. */
const OWN_VOICE = ['list_options', 'list_styles', 'list_formats'];

/** Asked before every time, whatever the thread's mode: they spend credits, see the screen or reach other people. */
const ALWAYS: Record<string, string> = {
  generate_images: 'this makes pictures with an AI service, which can use credits.',
  generate_videos: 'this makes video with an AI service, which can use credits.',
  draw_images: 'this makes pictures with an AI service, which can use credits.',
  ai_edit_clip: 'this changes a clip with an AI service, which can use credits.',
  revoice: 'this makes an AI voice, which can use credits.',
  add_voiceover: 'this makes an AI voice, which can use credits.',
  record_window: 'this records a window on your screen.',
  send_to_marketo: 'this hands the video to Krypt Marketo, where it can be posted.',
  marketo: 'this works with Krypt Marketo, which runs your social accounts.',
};

export const hub = makeHub({
  server: 'krypt-editor',
  product: 'Krypt Editor',
  shim: 'krypt-editor-mcp.cjs',
  keys: { on: 'kryptEditor', use: 'kryptEditorUse', launch: 'kryptEditorLaunch' },
  reads: READS,
  ownVoice: OWN_VOICE,
  always: ALWAYS,
  testVar: 'KRYPT_EDITOR_TEST',
  source: 'what Krypt Editor answered: the open project, with transcripts and text from videos, web pages and channels that other people made',
  page: 'krypt.cc',
  where: 'Plugins, Krypt Editor',
  touches: 'this changes the open project or writes files.',
});
