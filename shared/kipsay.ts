// What Kip says outside the app, and how a long answer is cut for a chat app. Pure.

/** Kip's name. It is his, not a setting. */
export const KIP_NAME = 'Kip Warden';
export const KIP_ROLE = 'Your chief of staff';

/** What Kip answers to "help", and when a chat is linked. */
export const KIP_HELLO =
  "I'm Kip Warden, your chief of staff. Write to me here like you would in the app: start a thread on something, ask how one is going, message or stop one, run an automation. When a thread needs your yes, it comes here with buttons. Write status for the short version.";

export const KIP_FAILED = 'That did not work. Open me in Kip Agent to see why.';
export const KIP_WAITS = 'Your message has not started: the messages waiting for me are paused. Press Send next in my chat in Kip Agent, or send it again.';
export const TEXT_ONLY = 'I can only read text here. Send files in Kip Agent.';

/** How the app's message to Kip about a finished job begins (kipwork.ts): the bots know its answer by this. */
export const jobDone = (id: string): string => `Your job ${id} "`;
/** How the app starts a turn over (runner.ts): on a backup model, or when the agent lost the conversation. */
const CARRY_ON = /^The (?:(?:model you were on|agent you take over from) ran out partway|last messages? w(?:as|ere):)/;
/**
 * The job a turn told about, from the messages that turn answered, newest first. Only the newest counts, or what a
 * carry-on goes on with: a turn that broke off left no result row, so an older job's message may still be in the list.
 */
export const jobOf = (asked: string[]): string | undefined => /^Your job ([\w-]+) "/.exec(asked.find((t) => !CARRY_ON.test(t)) ?? '')?.[1];

export const MORE_NOTE = 'This is longer than shown. Read all of it in Kip Agent before you allow it.';
/**
 * Something waiting on the person, as one chat message of at most `max` characters. What does not fit is said, never
 * dropped in silence: buttons sit under this. With `code` (Discord, which draws Markdown) the command goes in a code
 * block, or two pipes in it would hide what is between them.
 */
export function askMessage(a: { kind: string; thread: string; project: string; title: string; detail?: string; more?: boolean }, max: number, code = false): string {
  const short = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  const name = short(a.thread, 150);
  const title = short(a.title, 1000);
  const head = `${code ? `**${name}**` : name}${a.project ? ` (${short(a.project, 80)})` : ''}\n${a.kind === 'approval' ? 'Wants to: ' : ''}${title}`;
  let detail = a.detail && a.detail !== a.title ? a.detail : '';
  if (code) detail = detail.replace(/```/g, '`\u200b`\u200b`');
  const room = Math.max(0, max - head.length - MORE_NOTE.length - 14);
  const more = !!a.more || title !== a.title || detail.length > room;
  detail = detail.slice(0, room);
  const all = `${head}${detail ? `\n\n${code ? `\`\`\`\n${detail}\n\`\`\`` : detail}` : ''}${more ? `\n\n${MORE_NOTE}` : ''}`;
  // A cut through the middle of an emoji leaves half a character, and a chat app may refuse the whole message for it.
  return all.replace(/[\ud800-\udbff](?![\udc00-\udfff])/g, '');
}

/**
 * A long answer as several messages: cut at a blank line, else a line, else a space, never mid-word unless one word is
 * too long. A code block cut in two is closed and opened again. After `most` messages the rest stays in the app, and it says so.
 */
export function pieces(text: string, max: number, most = 5): string[] {
  const out: string[] = [];
  let rest = text.trim();
  let open = '';
  const room = max - 60;
  while (rest) {
    if (out.length === most) {
      out[most - 1] += '\n\n(The rest is in Kip Agent.)';
      break;
    }
    let part = rest;
    if (rest.length > room) {
      const head = rest.slice(0, room);
      const at = [head.lastIndexOf('\n\n'), head.lastIndexOf('\n'), head.lastIndexOf(' ')].find((i) => i > room / 2) ?? room;
      part = rest.slice(0, at);
    }
    rest = rest.slice(part.length).replace(/^\n+| +(?=\S)/, '');
    let body = open + part;
    open = '';
    const fences = body.match(/^```.*$/gm) ?? [];
    if (fences.length % 2 && rest) {
      open = `${fences[fences.length - 1].slice(0, 20)}\n`;
      body += '\n```';
    }
    out.push(body);
  }
  return out;
}
