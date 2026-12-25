// What was said in a coding agent's own history file, one line or message at a time. Every agent writes its own shape;
// this knows the ones read from a real install or from that agent's sources (see .claude/rules/brain.md), and answers
// null for anything it does not know rather than guess.

export interface Said {
  role: 'user' | 'assistant';
  text: string;
  at?: string;
  /** A chunk of a longer message, to be joined to the one before. */
  part?: boolean;
}
type Any = Record<string, unknown>;
const obj = (v: unknown): Any | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Any) : null);

/** Text blocks of a message's content, in any of the usual shapes. Thinking, tools and pictures are not text. */
export function words(v: unknown): string {
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : words(x))).filter(Boolean).join('\n');
  const o = obj(v);
  if (!o || o.thought === true) return '';
  if (typeof o.type === 'string' && !/^(?:text|input_text|output_text)$/.test(o.type)) return '';
  return typeof o.text === 'string' ? o.text : '';
}
const roleOf = (v: unknown): Said['role'] | null => (v === 'user' || v === 'human' ? 'user' : v === 'assistant' || v === 'gemini' || v === 'model' || v === 'agent' ? 'assistant' : null);

export function said(raw: unknown): Said | null {
  const j = obj(raw);
  if (!j) return null;
  const at = typeof j.timestamp === 'string' ? j.timestamp : typeof j.timestamp === 'number' ? new Date(j.timestamp < 1e12 ? j.timestamp * 1000 : j.timestamp).toISOString() : undefined;
  const out = (role: Said['role'] | null, text: string, part?: boolean): Said | null => {
    // Cursor puts the person's words in a tag of its own, after what it added.
    const t = role === 'user' ? (/<user_query>\s*([\s\S]*?)\s*<\/user_query>/.exec(text)?.[1] ?? text) : text;
    return role && t.trim() ? { role, text: part ? t : t.trim(), at, ...(part ? { part } : {}) } : null;
  };
  // Codex: {type: response_item, payload: {type: message, role, content}}
  if (j.type === 'response_item') {
    const p = obj(j.payload);
    return p?.type === 'message' ? out(roleOf(p.role), words(p.content)) : null;
  }
  // Copilot CLI: {type: "user.message", data: {content}}
  const ev = typeof j.type === 'string' ? /^(user|assistant)\.message$/.exec(j.type) : null;
  if (ev) return out(ev[1] as Said['role'], words(obj(j.data)?.content));
  // Grok Build keeps the protocol's own updates: chunks of what was said.
  const up = obj(obj(j.params)?.update) ?? obj(j.update);
  if (up) return up.sessionUpdate === 'user_message_chunk' ? out('user', words(up.content), true) : up.sessionUpdate === 'agent_message_chunk' ? out('assistant', words(up.content), true) : null;
  // Claude Code and Cursor: {role or type, message: {content}}. Qwen Code: {type, message: {role, parts}}.
  const m = obj(j.message);
  if (m) return out(roleOf(j.role ?? j.type ?? m.role), words(m.content ?? m.parts));
  // Gemini CLI: {type: user | gemini, content}.
  return out(roleOf(j.role ?? j.type), words(j.content ?? j.parts ?? j.text));
}

/**
 * A first message that begins with this app's own note, or with what it puts ahead of a session's first message
 * (preambleOf in acp.ts): a session it started for a thread, a side chat or a teammate.
 */
export const startedHere = (first: string): boolean =>
  /^\s*(?:\[Note from (?:Kip|Krypt) Agent\b|What the user has asked (?:Kip|Krypt) Agent to remember\b|# This thread's role: .*\nThe person started this thread from|# Skills\nThe user's skills, each a file of instructions|# Project instructions, from \S+)/.test(first);

/** What a tool wrote in the person's name: instructions, environment, command output. Not something they said. */
export const isBookkeeping = (t: string): boolean =>
  /^\s*<(?:command-name|command-message|local-command-stdout|local-command-stderr|system-reminder|bash-input|bash-stdout|environment_context|user_instructions|permissions|turn_aborted|session_context|INSTRUCTIONS|recommended_plugins|skill)/.test(t) || /^(?:Caveat: The messages below were generated|# AGENTS\.md instructions|This is the Gemini CLI)/.test(t);

/**
 * The gist of a conversation, to carry into another: how it began, what the person asked after that, and how it ended.
 * Cut out of what was said, not written by a model.
 */
export function gistOf(said: Said[], max = 9000): string {
  const cut = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
  const one = (t: string, n: number): string => cut(t.replace(/\s+/g, ' ').trim(), n);
  const first = said.findIndex((s) => s.role === 'user');
  const end = said.slice(Math.max(first + 1, said.length - 4));
  const between = said.slice(first + 1, said.length - end.length).filter((s) => s.role === 'user');
  const head = first < 0 ? '' : `It began with:\n${cut(said[first].text.trim(), Math.floor(max / 5))}`;
  const room = Math.floor((max * 3) / 5 / Math.max(1, end.length));
  const tail = end.length ? `How it ended:\n${end.map((s) => `${s.role === 'user' ? 'Person' : 'Agent'}: ${cut(s.text.trim(), room)}`).join('\n\n')}` : '';
  // The later asks fill what is left, newest kept.
  let left = max - head.length - tail.length - 60;
  const asks: string[] = [];
  for (const s of [...between].reverse()) {
    const l = `- ${one(s.text, 240)}`;
    if (l.length + 1 > left) break;
    left -= l.length + 1;
    asks.unshift(l);
  }
  return [head, asks.length ? `Then the person asked:\n${asks.join('\n')}` : '', tail].filter(Boolean).join('\n\n');
}
