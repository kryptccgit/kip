// Streamer mode (settings.screenShare): everything a window of the app draws goes through shared/mask.ts first, so a
// name, a mail address or a key never reaches the screen, the terminal's included. It works on the page itself: every
// text that is put in it is looked at before it is painted (a MutationObserver runs before the next frame), so a new
// panel is covered without knowing about this. What React holds, what is sent and what an agent reads stay as they are.
import { finder, maskParts, type Find } from '@shared/mask';
import type { Sharing } from '@shared/types';

let find: Find | null = null;
let seen: MutationObserver | null = null;
let timer = 0;
const TOLD = ['title', 'placeholder', 'aria-label', 'alt'];
/** Text that belongs together though it is cut into pieces: a terminal, a block of code. */
const BLOCK = '.xterm-rows, pre, code';

function texts(el: Node): Text[] {
  const out: Text[] = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n as Text);
  return out;
}
const skip = (el: Element | null): boolean => !el || !!el.closest('script, style, [contenteditable="true"], textarea');

function hide(block: Element): void {
  if (!find || skip(block)) return;
  const rows = (block.matches('.xterm-rows') ? [...block.children].map(texts) : [texts(block)]).filter((r) => r.length);
  if (!rows.length) return;
  const was = rows.map((r) => r.map((t) => t.data));
  const now = maskParts(was, find);
  if (now !== was) rows.forEach((r, i) => r.forEach((t, k) => t.data !== now[i][k] && (t.data = now[i][k])));
}
function told(el: Element): void {
  for (const a of TOLD) {
    const v = el.getAttribute(a);
    if (!v || !find) continue;
    const [[m]] = maskParts([[v]], find);
    if (m !== v) el.setAttribute(a, m);
  }
}
/** The text in a field can't be changed for the eye only: the whole field is blurred while it names somebody. */
function fields(): void {
  for (const f of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea, [contenteditable="true"]')) {
    if (f.classList.contains('xterm-helper-textarea')) continue;
    const v = f.isContentEditable ? (f.textContent ?? '') : f.value;
    const on = !!find && !!v && f.type !== 'password' && find(v).length > 0;
    if (f.hasAttribute('data-masked') !== on) f.toggleAttribute('data-masked', on);
  }
}
/** An element and all in it. Text is taken by its parent, so what React writes as two pieces is read as one. */
function look(root: Element): void {
  const block = root.closest(BLOCK);
  if (block) hide(block.closest('.xterm-rows') ?? block.closest('pre') ?? block);
  else {
    const over = new Set<Element>();
    for (const t of texts(root)) {
      const p = t.parentElement;
      if (p) over.add(p.closest('.xterm-rows') ?? p.closest('pre') ?? p);
    }
    over.forEach(hide);
  }
  told(root);
  root.querySelectorAll('[title], [placeholder], [aria-label], [alt]').forEach(told);
}

function changed(list: MutationRecord[]): void {
  const todo = new Set<Element>();
  for (const m of list) {
    if (m.type === 'attributes') told(m.target as Element);
    else if (m.type === 'characterData') m.target.parentElement && todo.add(m.target.parentElement);
    else if (m.addedNodes.length) {
      // A terminal draws a row at a time, and a name may run over two.
      if ((m.target as Element).closest?.(BLOCK)) todo.add(m.target as Element);
      else for (const n of m.addedNodes) {
        if (n instanceof Element) todo.add(n);
        else if (n.parentElement) todo.add(n.parentElement);
      }
    }
  }
  const done = new Set<Element>();
  for (const el of todo) {
    if (!el.isConnected) continue;
    const b = el.closest('.xterm-rows') ?? el;
    if (done.has(b)) continue;
    done.add(b);
    look(b);
  }
  fields();
  // Our own changes are not news.
  seen?.takeRecords();
}

/** The words a canvas writes (the Brain's map, the share cards). */
function canvases(): void {
  // Drawn sixty times a second: each text is looked at once.
  const said = new Map<string, string>();
  let by: Find | null = null;
  const word = (s: string): string => {
    if (!find) return s;
    if (by !== find || said.size > 4000) (said.clear(), (by = find));
    let m = said.get(s);
    if (m === undefined) said.set(s, (m = maskParts([[s]], find)[0][0]));
    return m;
  };
  const p = CanvasRenderingContext2D.prototype;
  for (const k of ['fillText', 'strokeText', 'measureText'] as const) {
    const was = p[k] as (...a: unknown[]) => unknown;
    (p as unknown as Record<string, unknown>)[k] = function (this: CanvasRenderingContext2D, s: string, ...rest: unknown[]) {
      return was.call(this, word(String(s)), ...rest);
    };
  }
}
let patched = false;

/** On or off, for this window. On before the page draws; off, the caller draws the page again. */
export function mask(s: Pick<Sharing, 'on' | 'names' | 'own'>): void {
  if (!patched) (canvases(), (patched = true));
  seen?.disconnect();
  seen = null;
  window.clearInterval(timer);
  find = s.on ? finder(s.names, s.own) : null;
  if (!find) return fields();
  look(document.documentElement);
  fields();
  seen = new MutationObserver(changed);
  seen.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: TOLD });
  document.addEventListener('input', fields, true);
  // A field the app fills in by itself tells nobody.
  timer = window.setInterval(fields, 250);
}
