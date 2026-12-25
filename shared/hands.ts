// Working in a window without the mouse or keyboard (electron/hands.ts): what a window's parts look like to an agent,
// what may be done with one, which names ask the person first, and the quick commands that need no AI. No I/O here.

/** One part of a window as agent-desktop reads it from the system's accessibility tree. */
export interface RawNode {
  role: string;
  name?: string | null;
  value?: unknown;
  ref_id?: string;
  states?: string[];
  available_actions?: string[];
  bounds?: { x: number; y: number; width: number; height: number };
  children?: RawNode[];
}
export interface Part {
  /** What the agent calls it: a letter for the window and a number ("b12"). */
  id: string;
  /** What agent-desktop calls it. */
  ref: string;
  role: string;
  name: string;
  value: string;
  states: string[];
  actions: string[];
  /** A password box: only the person fills it in. */
  secure: boolean;
  /** Where it is on the screen, when it can be seen. */
  at?: { x: number; y: number; width: number; height: number };
}

export const DO = ['click', 'type', 'set', 'clear', 'check', 'uncheck', 'select', 'expand', 'collapse', 'scroll'] as const;
export interface Step {
  do: (typeof DO)[number];
  /** Left out: the one part of the window with that name. */
  part?: string;
  name: string;
  text?: string;
}

const clean = (s: unknown, max: number): string => {
  const t = typeof s === 'string' || typeof s === 'number' ? String(s).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]+/g, ' ').replace(/\s+/g, ' ').trim() : '';
  return t.length > max ? `${t.slice(0, max)}…` : t;
};
const NAME = 120;
/** Things that can be done with a part, besides giving it the keyboard or scrolling it into view. */
const USES = new Set(['Click', 'Toggle', 'SetValue', 'TypeText', 'Expand', 'Collapse', 'Select', 'Scroll']);
const BOX = new Set(['window', 'group', 'pane', 'toolbar', 'tablist']);
const ROW = new Set(['option', 'listitem', 'treeitem', 'row', 'cell']);
const seen = (n: RawNode): boolean => !!n.bounds && n.bounds.width > 1 && n.bounds.height > 1;
/** Of a long list, this many rows are written out. The rest are reached by name with `select`. */
const ROWS = 12;

export interface Reading {
  parts: Part[];
  /** The lines the agent reads, in the window's own order. */
  lines: string[];
  /** Parts left out because there were too many. */
  more: number;
}

function say(p: Part): string {
  const s = p.states;
  const notes = [
    s.includes('disabled') && 'disabled',
    s.includes('checked') && 'ticked',
    s.includes('selected') && 'selected',
    s.includes('expanded') && 'open',
    s.includes('collapsed') && 'closed',
    s.includes('readonly') && p.role !== 'document' && 'read only',
    s.includes('focused') && 'has the keyboard',
    s.includes('offscreen') && 'scrolled out of sight',
    p.secure && 'password box: only the person fills it in',
  ].filter(Boolean);
  return `${p.id} ${p.role}${p.name ? ` "${p.name}"` : ''}${p.value && !p.secure ? ` = "${p.value}"` : ''}${notes.length ? ` (${notes.join(', ')})` : ''}`;
}

/** The parts of a window worth naming. `words`: also the text between them, so a page can be read without a picture. */
export function read(tree: RawNode, letter: string, o: { words?: boolean; max?: number } = {}): Reading {
  const parts: Part[] = [];
  const lines: string[] = [];
  const max = o.max ?? 250;
  let more = 0;
  let n = 0;
  const walk = (x: RawNode, depth: number, above: string): void => {
    if (x.role === 'scrollbar') return;
    const name = clean(x.name, NAME);
    const actions = x.available_actions ?? [];
    const states = x.states ?? [];
    const row = ROW.has(x.role);
    const uses = actions.filter((a) => USES.has(a));
    // The frame's own menu and the frame itself, which some toolkits give a text of their own.
    const frame = depth === 0 || (depth === 1 && x.role === 'group' && clean(x.value, NAME) === clean(tree.name, NAME));
    const here = seen(x) || (row && states.includes('offscreen'));
    const useful = !!x.ref_id && here && !frame && (states.includes('secure') || uses.some((a) => !BOX.has(x.role) || (a !== 'Select' && a !== 'Scroll')));
    if (useful) {
      const secure = states.includes('secure');
      const p: Part = { id: `${letter}${++n}`, ref: x.ref_id!, role: x.role, name, value: secure || x.role === 'document' ? '' : clean(x.value, 80), states, actions, secure, ...(seen(x) ? { at: x.bounds } : {}) };
      parts.push(p);
      if (lines.length < max) lines.push(say(p));
      else more++;
    } else if (o.words && name && name !== above && seen(x) && (x.role === 'statictext' || x.role === 'heading')) {
      if (lines.length < max) lines.push(`  ${name}`);
      else more++;
    }
    let rows = 0;
    let left = 0;
    for (const c of x.children ?? []) {
      if (ROW.has(c.role) && c.role !== 'cell' && ++rows > ROWS) {
        left++;
        continue;
      }
      walk(c, depth + 1, name || above);
    }
    if (left) lines.push(`  and ${left} more rows${useful && actions.includes('Select') ? `: select on ${letter}${parts.findIndex((p) => p.ref === x.ref_id) + 1} with the row's name reaches any of them` : ''}`);
  };
  walk(tree, 0, '');
  return { parts, lines, more };
}

const same = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();

const NEEDS: Partial<Record<Step['do'], string[]>> = { click: ['Click', 'Toggle', 'Select'], set: ['SetValue'], type: ['TypeText', 'SetValue'], select: ['Select', 'Expand'], expand: ['Expand'], collapse: ['Collapse'] };
/** The one part a step means by name alone. A label often shares its field's name: the one it can be done with counts. */
export function byName(parts: Part[], s: Step): Part | 'none' | 'many' {
  const all = s.name.trim() ? parts.filter((p) => same(p.name, s.name)) : [];
  const can = all.filter((p) => p.secure || (NEEDS[s.do] ?? []).some((a) => p.actions.includes(a)));
  const list = can.length ? can : all;
  return list.length === 1 ? list[0] : list.length ? 'many' : 'none';
}
/** What to call a window's program: the end of its title, where most say it. The rest is often a file's or a person's name. */
export const appOf = (title: string): string => clean(title.split(/\s[-–—|]\s/).pop() ?? '', 60);

/** Why a step can't be done, before anything is touched. The name must be the part's own: an id alone could be a stale or made-up one. */
export function refuse(s: Step, p: Part | undefined): string | null {
  if (!p) return s.part ? `There is no part ${s.part}. Read the window again with parts.` : `There is no "${clean(s.name, 60)}" in this window now.`;
  if (!same(s.name, p.name) && !same(s.name, p.name.replace(/…$/, ''))) return p.name ? `${p.id} is "${p.name}", not "${s.name}".` : `${p.id} has no name: give an empty name for it.`;
  if (p.secure) return 'That is a password box. The person types passwords, card numbers and codes themselves: ask them to, then carry on.';
  if (p.states.includes('disabled')) return `"${p.name || p.id}" is disabled right now.`;
  if ((s.do === 'type' || s.do === 'set' || s.do === 'select') && !s.text) return `${s.do} needs text.`;
  return null;
}

// Names of buttons that send, publish, delete, pay, agree or install. In the languages most of the app's users have; a
// name in another one is not caught, and neither is an icon without a name: the permission mode still applies to those.
const HARD = [
  'send', 'post', 'publish', 'tweet', 'submit', 'share', 'delete', 'delete all', 'remove', 'erase', 'discard', 'wipe', 'empty', 'reset', 'uninstall', 'install', 'pay', 'buy', 'purchase', 'order', 'checkout', 'check out', 'subscribe', 'unsubscribe', 'transfer', 'donate', 'withdraw', 'confirm', 'accept', 'agree', 'allow', 'authorize', 'authorise', 'approve', 'sign out', 'log out', 'shut down', 'restart',
  'enviar', 'eliminar', 'borrar', 'pagar', 'comprar', 'publicar', 'aceptar', 'confirmar', 'excluir', 'apagar',
  'envoyer', 'supprimer', 'payer', 'acheter', 'publier', 'accepter', 'confirmer',
  'senden', 'löschen', 'bezahlen', 'kaufen', 'veröffentlichen', 'bestätigen', 'akzeptieren',
  'invia', 'elimina', 'paga', 'acquista', 'pubblica', 'verzenden', 'verwijderen', 'betalen', 'kopen',
  '发送', '删除', '支付', '付款', '购买', '发布', '送信', '削除', '購入', '支払', '보내기', '삭제', '결제', '구매', 'отправить', 'удалить', 'оплатить', 'купить',
];
const HARD_RE = new RegExp(`(?<![\\p{L}\\p{N}])(?:${HARD.filter((w) => !/[\u3000-\u9fff\uac00-\ud7af]/.test(w)).join('|')})(?![\\p{L}\\p{N}])|${HARD.filter((w) => /[\u3000-\u9fff\uac00-\ud7af]/.test(w)).join('|')}`, 'iu');
/** A press that can't be taken back, or that others see: the person is asked first. */
export const hard = (name: string): boolean => HARD_RE.test(name);
// Not ticking a box: "Send me news" sends nothing until something is pressed.
const PRESSES = new Set<string>(['click', 'select', 'expand']);
/** Of a list of steps, the names that ask the person first. */
export const hardIn = (steps: unknown): string[] =>
  Array.isArray(steps) ? steps.flatMap((s: Partial<Step> | null) => (s && PRESSES.has(String(s.do)) && [s.name, s.do === 'select' ? s.text : ''].some((x) => typeof x === 'string' && hard(x)) ? [clean(s.name, NAME) || 'a button'] : [])) : [];

/** A step in words, for the transcript, the card and what the Brain learns from: never what was typed. */
export function tell(s: Partial<Step>): string {
  const name = clean(s.name, 60) || 'a part with no name';
  const q = `"${name}"`;
  switch (s.do) {
    case 'click': return `press ${q}`;
    case 'type': return `type into ${q}`;
    case 'set': return `fill in ${q}`;
    case 'clear': return `empty ${q}`;
    case 'check': return `tick ${q}`;
    case 'uncheck': return `untick ${q}`;
    case 'select': return `pick "${clean(s.text, 60)}" in ${q}`;
    case 'expand': return `open ${q}`;
    case 'collapse': return `close ${q}`;
    case 'scroll': return `scroll ${q}`;
    default: return q;
  }
}

/** The steps in a call of `do`, wherever the agent puts what it calls a tool with, or null. */
export function stepsIn(input: Record<string, unknown> | undefined): Array<Partial<Step>> | null {
  const at = [input?.steps, (input?.arguments as { steps?: unknown } | undefined)?.steps].find(Array.isArray) as Array<Partial<Step> | null> | undefined;
  return at?.length && at.every((s) => typeof s?.do === 'string' && (DO as readonly string[]).includes(s.do) && typeof s.name === 'string') ? (at as Array<Partial<Step>>) : null;
}

/** Programs that run what is typed into them: an agent has its own command tool, which the person's rules cover. */
export const terminal = (app: string): boolean => /^(windowsterminal|cmd|powershell|pwsh|conhost|openconsole|terminal|iterm2?|gnome-terminal(-server)?|konsole|xterm|alacritty|kitty|wezterm(-gui)?|warp|ghostty|tilix|ptyxis|kgx)(\.exe)?$/i.test(app.trim());

// ── Quick commands: said or typed to Kip, done at once with no AI ──
export type Quick = { do: 'open'; app: string } | { do: 'show'; window: string } | { do: 'scroll'; way: 'up' | 'down'; amount: number } | { do: 'press'; name: string };
export function quick(said: string): Quick | null {
  const s = said
    .trim()
    .replace(/[.!?]+$/, '')
    .replace(/^(?:(?:hey|ok|okay)\s+)?kip[,:]?\s+/i, '')
    .replace(/^(?:please|can you|could you)\s+/i, '')
    .replace(/\s+(?:please|for me)$/i, '')
    .trim();
  if (!s || s.length > 80 || /\n/.test(s)) return null;
  let m = /^(?:open|launch)\s+(?:up\s+)?(.{2,40})$/i.exec(s);
  if (m) return { do: 'open', app: m[1].trim() };
  m = /^(?:switch to|bring up|show me)\s+(.{2,60})$/i.exec(s);
  if (m) return { do: 'show', window: m[1].trim() };
  m = /^scroll\s+(up|down)(?:\s+(a bit|a little|a lot|more))?$/i.exec(s);
  if (m) return { do: 'scroll', way: m[1].toLowerCase() as 'up' | 'down', amount: /lot/i.test(m[2] ?? '') ? 12 : /bit|little/i.test(m[2] ?? '') ? 2 : 5 };
  m = /^(?:click|press)\s+(?:on\s+)?(?:the\s+)?["“]?(.{1,50}?)["”]?(?:\s+button)?$/i.exec(s);
  if (m) return { do: 'press', name: m[1].trim() };
  return null;
}
/**
 * The person asks for something only Desktop control does: `app` is a name that still has to be an app they have (a coding
 * request opens files and pull requests too), true is certain. Null for anything else.
 */
export function wantsComputer(said: string): { app: string } | true | null {
  const s = said.trim();
  if (/\b(computer[- ]use|desktop control|use my (computer|desktop|pc|mac|mouse))\b/i.test(s) && s.length < 400) return true;
  const m = /^(?:(?:hey|ok|okay)\s+)?(?:kip[,:]?\s+)?(?:please\s+)?(?:can you\s+|could you\s+)?(?:please\s+)?(?:open|launch)\s+(?:up\s+)?(?:my\s+)?([^\n,.!?]{2,60})/i.exec(s);
  if (!m) return null;
  const first = m[1].split(/\s+(?:and|then|to|on|in|with|for|please|app)(?=\s|$)/i)[0].trim();
  return first.length > 1 ? { app: first } : null;
}
/** The one entry a name means: the same name, or the only one that starts with it. Nothing when it could be two. */
export function only<T>(list: T[], name: (x: T) => string, want: string): T | null {
  const w = want.trim().toLowerCase().replace(/^the\s+/, '');
  const exact = list.filter((x) => name(x).trim().toLowerCase() === w);
  if (exact.length) return exact.length === 1 ? exact[0] : null;
  const starts = w.length > 2 ? list.filter((x) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'iu').test(name(x))) : [];
  return starts.length === 1 ? starts[0] : null;
}

// ── Showing it once: what the person pressed, as steps anyone can follow ──
export interface Shown {
  app: string;
  role: string;
  name: string;
  /** The field's text changed after it was pressed. What was typed is never kept. */
  typed?: boolean;
  secure?: boolean;
}
const KIND: Record<string, string> = { Button: 'press', Hyperlink: 'press the link', MenuItem: 'open the menu entry', TabItem: 'go to the tab', ListItem: 'pick', TreeItem: 'pick', DataItem: 'pick', CheckBox: 'tick or untick', RadioButton: 'choose', ComboBox: 'open the list', SplitButton: 'press' };
export function steps(shown: Shown[]): string {
  const out: string[] = [];
  let app = '';
  for (const s of shown) {
    const name = clean(s.name, 80);
    if (!name && !s.typed) continue;
    const where = s.app && s.app !== app ? `In ${clean(s.app, 60)}: ` : '';
    app = s.app || app;
    const q = name ? `"${name}"` : 'the text field';
    const line = s.secure ? `ask the person to fill in ${q} (a password box)` : s.typed ? `fill in ${q}` : s.role === 'Edit' || s.role === 'Document' ? `go to ${q}` : `${KIND[s.role] ?? 'press'} ${q}`;
    const said = where + line;
    if (out[out.length - 1] !== said) out.push(said);
  }
  return out.map((l, i) => `${i + 1}. ${l[0].toUpperCase()}${l.slice(1)}`).join('\n');
}
