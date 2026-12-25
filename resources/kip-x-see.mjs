// The terminal chat: every thread at once (/board), what changed (/diff), search (/find), receipts (/last), a thread as a
// file (/export), and commit, push and pull request with a question before each (/ship). App side: electron/cliextra/see.ts.

import fs from 'node:fs';
import path from 'node:path';
import { Box, clean, cut, graphemes, width } from './kip-tui.mjs';

// ── Without a terminal ────────────────────────────────────────────────────

/** Spans cut to `w`. */
export function fit(spans, w) {
  const out = [];
  let left = w;
  for (const [t, s] of spans) {
    if (left <= 0) break;
    const n = width(t);
    out.push([n > left ? cut(t, left) : t, s]);
    left -= n;
  }
  return out;
}
/** Spans broken every `w`, wherever that falls: code keeps its spaces. */
export function fold(spans, w) {
  const out = [[]];
  let left = w;
  for (const [t, s] of spans) {
    if (width(t) <= left) {
      out.at(-1).push([t, s]);
      left -= width(t);
      continue;
    }
    let run = '';
    for (const g of graphemes(t)) {
      const n = width(g);
      if (n > left) {
        out.at(-1).push([run, s]);
        run = '';
        out.push([]);
        left = w;
      }
      run += g;
      left -= n;
    }
    out.at(-1).push([run, s]);
  }
  return out;
}

const LINE_MAX = 2000;
/** git's diff of one file as rows: { k: '@' | ' ' | '+' | '-' | '!', o, n, t, hunk }. '!' is a word from git, not a line of the file. */
export function parseDiff(text) {
  const rows = [];
  let o = 0;
  let n = 0;
  let a = 0; // lines of each side this hunk still has: "--- x" inside it is a line of the file
  let b = 0;
  let hunk = -1;
  for (const raw of String(text ?? '').split('\n')) {
    const l0 = clean(raw.replace(/\r$/, '')).replace(/\n/g, ' ');
    const l = l0.length > LINE_MAX ? `${l0.slice(0, LINE_MAX)} … ${l0.length - LINE_MAX} more characters` : l0;
    if (a <= 0 && b <= 0) {
      const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/.exec(l);
      if (m) {
        [o, n, a, b] = [Number(m[1]), Number(m[3]), Number(m[2] ?? 1), Number(m[4] ?? 1)];
        rows.push({ k: '@', o, n, t: m[5], hunk: ++hunk });
      } else if (/^(Binary files|GIT binary|\\ |old mode|new mode|rename |similarity|… diff cut off|fatal:|error:)/.test(l)) rows.push({ k: '!', t: l.replace(/^\\ /, ''), hunk: Math.max(0, hunk) });
      continue;
    }
    const k = l[0] ?? ' ';
    if (k === '\\') rows.push({ k: '!', t: l.slice(2), hunk });
    else if (k === '+') rows.push({ k, n: n++, t: l.slice(1), hunk }), b--;
    else if (k === '-') rows.push({ k, o: o++, t: l.slice(1), hunk }), a--;
    else if (k === ' ') rows.push({ k, o: o++, n: n++, t: l.slice(1), hunk }), a--, b--;
    else {
      rows.push({ k: '!', t: l, hunk });
      a = b = 0;
    }
  }
  return pair(rows);
}

/** Which words of two lines differ, as [[text, changed]] for each. Null: too different for that to help. */
export function words(x, y) {
  const cutUp = (s) => s.match(/[\p{L}\p{N}_]+|\s+|[^\p{L}\p{N}_\s]/gu) ?? [];
  const A = cutUp(x);
  const B = cutUp(y);
  let head = 0;
  while (head < A.length && head < B.length && A[head] === B[head]) head++;
  let tail = 0;
  while (tail < A.length - head && tail < B.length - head && A[A.length - 1 - tail] === B[B.length - 1 - tail]) tail++;
  const p = A.slice(head, A.length - tail);
  const q = B.slice(head, B.length - tail);
  const onA = p.map(() => true);
  const onB = q.map(() => true);
  if (p.length * q.length <= 40_000) {
    const w = q.length + 1;
    const t = new Uint16Array((p.length + 1) * w);
    for (let i = p.length - 1; i >= 0; i--) for (let j = q.length - 1; j >= 0; j--) t[i * w + j] = p[i] === q[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    for (let i = 0, j = 0; i < p.length && j < q.length; ) {
      if (p[i] === q[j]) (onA[i++] = false), (onB[j++] = false);
      else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) i++;
      else j++;
    }
  }
  const mark = (all, on) => {
    const out = [];
    all.forEach((s, i) => {
      const c = i >= head && i < all.length - tail && on[i - head];
      if (out.length && out.at(-1)[1] === c) out.at(-1)[0] += s;
      else out.push([s, c]);
    });
    return out;
  };
  const [ma, mb] = [mark(A, onA), mark(B, onB)];
  const same = ma.reduce((n, [s, c]) => n + (c ? 0 : s.replace(/\s/g, '').length), 0);
  return same < Math.max(x.replace(/\s/g, '').length, y.replace(/\s/g, '').length) * 0.4 ? null : [ma, mb];
}
/** Removed lines followed by added ones are the same lines changed: each gets its changed words. */
function pair(rows) {
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].k !== '-') continue;
    let j = i;
    while (rows[j]?.k === '-') j++;
    let e = j;
    while (rows[e]?.k === '+') e++;
    for (let d = 0; d < Math.min(j - i, e - j); d++) {
      const m = words(rows[i + d].t, rows[j + d].t);
      if (m) [rows[i + d].w, rows[j + d].w] = m;
    }
    i = e - 1;
  }
  return rows;
}

/** What is said about lines of a diff, as it goes into the box. It starts with a word: a first "/" or "!" means something there. */
export function quote(file, rows, said) {
  const real = rows.filter((r) => r.k !== '@' && r.k !== '!');
  const at = real.map((r) => r.n ?? r.o);
  const gone = real.length > 0 && real.every((r) => r.k === '-');
  const lines = !at.length ? '' : at.length === 1 ? ` line ${at[0]}` : ` lines ${Math.min(...at)} to ${Math.max(...at)}`;
  const show = real.slice(0, 40).map((r) => `> ${r.k}${r.t}`);
  if (real.length > 40) show.push(`> (${real.length - 40} more lines)`);
  return `In ${file}${lines}${gone ? ' (removed)' : ''}:\n${show.join('\n')}${show.length ? '\n' : ''}\n${said}`;
}

/** A thread's title as a file name. */
export function fileName(title) {
  const s = String(title).normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '').toLowerCase();
  return !s || /^(con|prn|aux|nul|com\d|lpt\d)$/.test(s) ? `thread${s ? `-${s}` : ''}` : s;
}
/** Write a new file: a taken name gets a number, or is refused when the person gave it. Never over a file or through a link. */
export function writeNew(file, text, exact) {
  const { dir, name, ext } = path.parse(file);
  for (let i = 1; i < 1000; i++) {
    const f = i === 1 ? file : path.join(dir, `${name}-${i}${ext}`);
    try {
      fs.writeFileSync(f, text, { flag: 'wx' });
      return f;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (exact) throw new Error(`${f} is there already. Give another name.`);
    }
  }
  throw new Error('No free name for the file.');
}

const usd = (v) => (v === 0 ? '$0' : Math.abs(v) >= 1 ? `$${v.toFixed(2)}` : Math.abs(v) >= 0.0001 ? `$${v.toFixed(4)}` : 'less than $0.0001');
const num = (n) => Math.round(n).toLocaleString('en-US');
/** A receipt as [label, value] lines. Only what was counted; what is not known is said to be. */
export function receiptLines(r, plan) {
  const out = [];
  const all = plan && r.providers.every((p) => p === 'claude');
  out.push([all ? 'At API prices' : 'Cost', r.cost === null ? 'no price is known for this' : `${usd(r.cost)}${r.noPrice ? ', and some of the work has no known price' : ''}${all ? '. Your Claude plan covers it' : plan && r.onClaude > 0 ? `. ${usd(r.onClaude)} of it is covered by your Claude plan` : ''}`]);
  out.push(['Sent fresh', `${num(r.input)} tokens`]);
  if (r.cacheRead || r.cacheWrite) out.push(['From the cache', `${num(r.cacheRead)} tokens${r.cacheShare !== null ? `, ${Math.round(r.cacheShare * 100)}% of what was sent` : ''}`], ['Into the cache', `${num(r.cacheWrite)} tokens`]);
  out.push(['Written', `${num(r.output)} tokens`]);
  for (const m of r.models.length > 1 ? r.models : []) out.push([`  ${m.model}`, `${num(m.input + m.output + m.cacheRead + m.cacheWrite)} tokens${m.cost === null ? '' : `, ${usd(m.cost)}`}`]);
  if (r.saved.total > 0 && r.without !== null) out.push(['Saved', `about ${usd(r.saved.total)} (an estimate, at the prices the app knows)`]);
  if (r.breaks.count) out.push(['Cache lost', `${r.breaks.count} time${r.breaks.count === 1 ? '' : 's'}${r.breaks.lost > 0 ? `, about ${usd(r.breaks.lost)}` : ''}`]);
  for (const w of r.waste ?? []) out.push([w.kind === 'again' ? `Read ${w.n} times` : 'Long answer', `${w.what}, about ${num(w.tokens)} tokens`]);
  return out;
}

const SECRETS = /(^|\/)(\.env(\.(?!example|sample|template)[^/]*)?|id_(rsa|ed25519|ecdsa)|credentials(\.json)?|[^/]*\.(pem|pfx|p12|key))$/i;
const KIND = { '??': 'new', A: 'new', M: 'changed', D: 'gone', R: 'moved', U: 'conflict', UU: 'conflict' };
const kindOf = (s) => KIND[s] ?? KIND[s?.[0]] ?? s ?? '';

// ── In the chat ───────────────────────────────────────────────────────────

export default function see(ui) {
  const { C, paint, ago } = ui;
  const spot = () => (ui.tid ? { thread: ui.tid } : { cwd: ui.cwd });
  const line = (spans, w) => paint(fit(spans, w));
  const head = (left, right, w) => {
    const r = width(right);
    const l = fit(left, Math.max(8, w - r - 2));
    return paint([...l, [' '.repeat(Math.max(1, w - r - l.reduce((n, [t]) => n + width(t), 0))), ''], ...(r < w - 10 ? [[right, C.dim]] : [])]);
  };

  // What every page here has under it: a question (only its own keys answer), a line to type in, a word, or its keys.
  const ASK_MS = 350;
  const foot = () => ({
    q: null, box: null, msg: '', at: 0,
    /** keys: { y: [label, fn], … }. A question is new for a moment: keys on their way before it was read answer nothing. */
    ask(text, keys) {
      this.q = { text, keys, at: Date.now() };
    },
    type(label, done, text = '') {
      this.box = Object.assign(new Box(text), { label, done });
    },
    tell(t) {
      this.msg = clean(t);
      this.at = Date.now();
      ui.draw();
    },
    /** What the person asked for: said when it fails, never thrown into the page. */
    run(p) {
      void Promise.resolve(p).catch((e) => this.tell(e.message));
    },
    draw(w, hints) {
      const rule = paint([['─'.repeat(w), this.q || this.box ? C.accent : C.dim]]);
      if (this.q) return [rule, ...ui.lines([[clean(this.q.text), C.bold]], w, [['  ', '']]), line([['  ', ''], ...Object.entries(this.q.keys).flatMap(([k, [l]]) => [[k, C.accent2], [` ${l}   `, '']]), ['esc', C.accent2], [' no', '']], w)];
      if (this.box) {
        const b = this.box.draw(w - 6);
        const ls = [...b.lines];
        // The page hides the terminal's cursor, so the caret is drawn.
        const l = ls[b.row];
        const g = graphemes(l);
        let i = 0;
        for (let n = 0; i < g.length && n < b.col; i++) n += width(g[i]);
        const from = Math.max(0, b.row - 5);
        return [rule, line([[`  ${this.box.label}`, C.bold]], w), ...ls.slice(from, from + 6).map((x, j) => paint([[j ? '    ' : '  ❯ ', C.accent], ...(j + from === b.row ? [[g.slice(0, i).join(''), ''], [g[i] ?? ' ', '7'], [g.slice(i + 1).join(''), '']] : [[x, '']])]))];
      }
      if (this.msg && Date.now() - this.at < 6000) return [rule, ...ui.lines([[this.msg, C.yellow]], w, [['  ', '']]).slice(0, 4)];
      // Two rows when one is too narrow: how to get out is always among them.
      const ls = [[['  ', '']]];
      for (const [k, t] of hints) {
        if (ls.at(-1).reduce((n, [x]) => n + width(x), 0) + width(`${k} ${t}`) > w && ls.at(-1).length > 1) ls.push([['  ', '']]);
        ls.at(-1).push([k, C.accent2], [` ${t}   `, C.dim]);
      }
      return [rule, ...ls.map((l) => line(l, w))];
    },
    /** True when a question or the line took the key. */
    key(k) {
      if (this.q) {
        const q = this.q;
        if (k.name === 'escape' || k.text === 'n' || (k.ctrl && k.name === 'c')) this.q = null;
        else if (Date.now() - q.at < ASK_MS) q.at = Date.now(); // a key held down from the question before never gets through
        else if (k.text && Object.hasOwn(q.keys, k.text)) {
          this.q = null;
          this.run(q.keys[k.text][1]());
        }
        return true;
      }
      if (this.box) {
        const b = this.box;
        if (k.name === 'escape' || (k.ctrl && k.name === 'c')) this.box = null;
        else if (k.name === 'enter' && !k.ctrl && !k.alt && !k.shift) {
          this.box = null;
          this.run(b.done(b.text.trim()));
        } else if (k.name === 'enter') b.put('\n');
        else if (k.paste !== undefined) b.put(clean(k.paste));
        else b.key(k) || (k.name === 'up' ? b.vertical(-1) : k.name === 'down' && b.vertical(1));
        return true;
      }
      return false;
    },
  });
  /** One line of a diff as spans: numbers, the mark, the words that changed in reverse. */
  const diffRow = (r, nw) => {
    const s = r.k === '+' ? C.green : r.k === '-' ? C.red : '';
    return [[`${String(r.n ?? r.o ?? '').padStart(nw)} `, C.dim], [`${r.k} `, s], ...(r.w ? r.w.map(([t, c]) => [t, c ? `${s};7` : s]) : [[r.t, s]])];
  };
  /** Edits of an approval in full, broken at the edge and not cut. */
  const editRows = (edits, w) =>
    edits.flatMap((e) => [
      paint(fit([[clean(e.path), C.bold], [`  +${e.add}`, C.green], [` -${e.del}`, C.red]], w)),
      ...e.rows.flatMap(([k, l]) => fold([[`${k === '…' ? '⋯' : k} ${clean(l)}`, k === '+' ? C.green : k === '-' ? C.red : C.dim]], w - 2).map((x) => paint([['  ', ''], ...x]))),
    ]);
  const windowOf = (n, at, max) => Math.max(0, Math.min(at - Math.floor(max / 2), n - max));

  // ── /board ──

  /** An item as the lines a glance needs. */
  function glance(it, w) {
    const t = (s, n) => {
      const l = clean(s).trim().split('\n').filter((x) => x.trim());
      return l.length > n ? [...l.slice(0, n), `… ${l.length - n} more lines`] : l;
    };
    if (it.kind === 'user') return t(it.text, 3).map((l, i) => line([[i ? '  ' : '❯ ', C.accent], [l, C.bold]], w));
    if (it.kind === 'text') return it.text.trim() && !it.sub ? ui.markdown(clean(it.text), w - 2).map((l, i) => (i ? '  ' : paint([['● ', C.accent]])) + l) : [];
    if (it.kind === 'tool') return [line([[it.sub ? '  ● ' : '● ', it.status === 'error' ? C.red : it.status === 'done' ? C.green : C.accent], [it.cmd ? `$ ${clean(it.cmd).replace(/\n/g, ' ⏎ ')}` : clean(it.line), '']], w), ...(it.status !== 'running' && it.cmd ? t(it.result, 3).map((l) => line([['    ', ''], [l, C.dim]], w)) : [])];
    if (it.kind === 'notice') return t(it.text, 2).map((l) => line([[`  ${l}`, C.dim]], w));
    if (it.kind === 'result' && !it.ok) return t(it.error || 'It stopped with an error.', 3).map((l) => line([['✗ ', C.red], [l, C.red]], w));
    return [];
  }

  function board() {
    const f = foot();
    let list = null;
    let sel = '';
    let look = null; // the end of the thread picked
    let card = null; // an approval being answered: { ask, at, top, opened }
    let dead = false;
    let down = '';
    const at = () => Math.max(0, list?.findIndex((x) => x.id === sel) ?? 0);
    const cur = () => list?.[at()];
    let busy = false;
    let again = false;
    async function load() {
      if (busy) return void (again = true);
      busy = true;
      try {
        const was = list?.find((x) => x.id === sel);
        list = (await ui.call('board')).threads;
        // Stopped halfway it is on no list any more. It stays while it is picked, or enter would open its neighbour.
        if (was && !list.some((x) => x.id === sel)) list.push({ ...was, state: 'stopped', line: 'Stopped' });
        if (!list.some((x) => x.id === sel)) sel = list[0]?.id ?? '';
        const id = sel;
        const p = id ? await ui.call('peek', { thread: id }) : null;
        if (id === sel) look = p;
        if (card && !(look?.id === card.tid && look.asks.some((x) => x.id === card.ask.id))) {
          // Moved on or answered in the window: nothing here answers the next one by accident.
          card = null;
          if (!f.msg || Date.now() - f.at > 2000) f.tell('That question is gone: it was answered somewhere else, or it stopped.');
          f.q = f.box = null;
        }
        down = '';
      } catch (e) {
        down = clean(e.message);
      }
      busy = false;
      if (!dead) ui.draw();
      if (again && !dead) {
        again = false;
        void load();
      }
    }
    const timer = setInterval(() => void load(), 1200);
    const move = (d) => {
      if (!list?.length) return;
      sel = list[Math.max(0, Math.min(list.length - 1, at() + d))].id;
      if (look?.id !== sel) look = null;
      void load();
    };
    const optionsOf = (a) => {
      if (a.kind === 'plan') return [{ label: 'Yes, go ahead', d: { kind: 'plan', approve: true } }, { label: 'No, keep planning', no: (t) => ({ kind: 'plan', approve: false, feedback: t || undefined }) }];
      if (a.kind === 'checkpoint') return [{ label: 'Keep going', d: { kind: 'checkpoint', go: true } }, { label: 'Stop here', d: { kind: 'checkpoint', go: false } }];
      if (a.kind !== 'approval') return [];
      const no = (id) => (t) => ({ kind: 'approval', allow: false, message: t || undefined, ...(id ? { optionId: id } : {}) });
      if (a.options) return [...a.options.map((x) => ({ label: clean(x.name), d: { kind: 'approval', allow: /^allow/.test(x.kind), optionId: x.id } })), { label: 'No, and say what to do instead', no: no(a.options.find((x) => /^reject/.test(x.kind))?.id) }];
      return [{ label: 'Yes', d: { kind: 'approval', allow: true } }, ...(a.canAlways ? [{ label: "Yes, and don't ask again", note: clean(a.always?.note ?? ''), d: { kind: 'approval', allow: true, always: true } }] : []), { label: 'No', no: no() }];
    };
    const bodyOf = (a, w) => {
      if (a.kind === 'plan') return ui.markdown(clean(a.plan), w);
      if (a.kind !== 'approval') return [];
      const cmd = a.cmd ? clean(a.cmd).split('\n').flatMap((l, i) => fold([[i ? '  ' : '$ ', C.dim], [l, C.bold]], w)).map(paint) : [];
      const edits = editRows(a.edits ?? [], w);
      return [...cmd, ...edits, ...(!cmd.length && !edits.length && a.detail ? ui.lines([[clean(a.detail), '']], w) : []), ...(a.reason ? ['', ...ui.lines([[clean(a.reason), C.dim]], w)] : [])];
    };
    const askTitle = (a) => clean(a.kind === 'approval' ? a.title : a.kind === 'plan' ? 'Go ahead with this plan?' : a.kind === 'question' ? a.questions?.[0]?.question ?? 'It has a question' : a.kind === 'signin' ? `${a.agent} needs you to sign in` : a.kind === 'secret' ? `It asks for a secret (${a.name}): that is typed in Kip Agent` : a.kind === 'handover' ? `It needs you in Chrome: ${a.reason ?? ''}` : a.text ?? '');
    function openCard() {
      if (look?.id !== sel) return;
      const a = look.asks[0];
      if (!a) return f.tell('This thread waits for nothing.');
      if (!optionsOf(a).length) return f.tell('This one is answered in the chat: enter opens it.');
      card = { tid: sel, ask: a, at: -1, top: 0, opened: Date.now() };
    }
    async function answer(d) {
      const c = card;
      card = null;
      await ui.call('answer', { thread: c.tid, item: c.ask.id, d });
      f.tell(d.allow ?? d.approve ?? d.go ? 'You said yes.' : 'You said no.');
      await load();
    }
    const goto = (id) => {
      ui.closePage();
      if (id !== ui.tid) void ui.show(id, true);
    };
    function drawCard(w, h) {
      const o = optionsOf(card.ask);
      const x = cur();
      const top = [head([[' Answer ', C.bold], [clean(x?.title ?? ''), '']], clean(x?.folder ?? ''), w), '', ...ui.lines([[askTitle(card.ask), C.bold]], w, [['  ', '']]), ''];
      const low = [
        // The one picked says all of what it allows.
        ...o.flatMap((p, i) => (i === card.at && p.note ? ui.lines([[p.label, `${C.bold};${C.accent}`], [`  ${p.note}`, C.dim]], w, [['  ❯ ', C.accent]]) : [line([[i === card.at ? '  ❯ ' : '    ', C.accent], [p.label, i === card.at ? `${C.bold};${C.accent}` : ''], [p.note ? `  ${p.note}` : '', C.dim]], w)])),
        ...f.draw(w, card.at < 0 ? [['up, down', 'pick an answer, nothing is picked yet'], ['esc', 'back, unanswered']] : [['enter', 'sends the answer picked'], ['esc', 'back, unanswered']]),
      ];
      const room = Math.max(2, h - top.length - low.length - 1);
      const all = bodyOf(card.ask, w - 4);
      card.max = Math.max(0, all.length - room);
      card.page = room - 1;
      card.top = Math.min(card.top, card.max);
      const more = all.length - room - card.top;
      const mid = all.slice(card.top, card.top + room).map((l) => `  ${l}`);
      while (mid.length < room) mid.push('');
      return [...top, ...mid, more > 0 ? line([[`  … ${more} more line${more === 1 ? '' : 's'}: page down`, C.yellow]], w) : '', ...low];
    }
    ui.page({
      every: 1000,
      closed() {
        dead = true;
        clearInterval(timer);
      },
      draw(w, h) {
        if (card) return drawCard(w, h);
        const n = (s) => list?.filter((x) => x.state === s).length ?? 0;
        const top = [head([[' Threads', C.bold], [list ? `  ${n('needs')} need${n('needs') === 1 ? 's' : ''} you, ${n('working')} working` : '', n('needs') ? C.yellow : C.dim]], 'live', w), ''];
        const low = f.draw(w, [['enter', 'opens it'], ...(look?.asks.length ? [['a', 'answers it']] : []), ['m', 'message'], ...(cur()?.state === 'working' || cur()?.state === 'needs' ? [['x', 'stops it']] : []), ['esc', 'back']]);
        if (down) return [...top, ...ui.lines([[down, C.red]], w, [['  ', '']])];
        if (!list) return [...top, line([['  Looking.', C.dim]], w)];
        if (!list.length) return [...top, line([['  Nothing works or needs you, and nothing ended in the last day.', C.dim]], w), '', ...low];
        const names = { needs: 'Needs you', working: 'Working' };
        const ls = [];
        let g = '';
        let mine = 0;
        for (const x of list) {
          const group = names[x.state] ?? 'Ended in the last day';
          if (group !== g) ls.push(line([[`  ${(g = group)}`, x.state === 'needs' ? C.yellow : C.dim]], w));
          const on = x.id === sel;
          if (on) mine = ls.length;
          const dot = x.state === 'needs' ? C.yellow : x.state === 'working' ? C.accent : x.state === 'failed' ? C.red : C.green;
          const tw = Math.max(16, Math.floor(w * 0.34));
          const title = cut(clean(x.title), tw);
          ls.push(line([[on ? '❯ ' : '  ', C.accent], [x.state === 'failed' ? '✗ ' : '● ', dot], [title + ' '.repeat(Math.max(0, tw - width(title))), on ? C.bold : ''], [`  ${ago(x.at).padStart(3)}  `, C.dim], [clean([x.folder, x.goal ? `goal ${x.goal}` : ''].filter(Boolean).join(' · ')), C.dim], [`  ${clean(x.line)}`, '']], w));
        }
        const free = h - top.length - low.length;
        const max = Math.max(3, Math.min(ls.length, Math.floor(free * 0.45)));
        const from = windowOf(ls.length, mine, max);
        const x = cur();
        const room = free - max - 2;
        const peek = [];
        if (look?.id === sel) {
          const ask = look.asks[0];
          const lead = ask ? [line([['  Waits for you: ', C.yellow], [askTitle(ask), C.bold]], w), ...bodyOf(ask, w - 6).slice(0, Math.max(1, Math.floor(room / 2) - 1)).map((l) => `    ${l}`)] : [];
          const said = look.items.flatMap((it) => glance(it, w - 4)).map((l) => `  ${l}`);
          const keep = Math.max(0, room - lead.length - (lead.length ? 1 : 0));
          peek.push(...(keep ? said.slice(-keep) : []), ...(lead.length ? ['', ...lead] : []));
        }
        const body = [...ls.slice(from, from + max), '', head([[`── ${clean(x.title)} `, C.dim]], clean(x.ai), w), ...peek.slice(0, room)];
        while (body.length < free) body.push('');
        return [...top, ...body.slice(0, free), ...low];
      },
      key(k) {
        if (f.key(k)) return true;
        if (card) {
          const o = optionsOf(card.ask);
          if (k.name === 'escape' || (k.ctrl && k.name === 'c')) card = null;
          else if (k.name === 'up') card.at = card.at < 0 ? o.length - 1 : Math.max(0, card.at - 1);
          else if (k.name === 'down') card.at = Math.min(o.length - 1, card.at + 1);
          else if (k.name === 'pagedown' || k.text === ' ') card.top = Math.min(card.max ?? 0, card.top + card.page);
          else if (k.name === 'pageup') card.top = Math.max(0, card.top - card.page);
          else if (k.name === 'home') card.top = 0;
          else if (k.name === 'end') card.top = card.max ?? 0;
          else if (k.name === 'enter' && card.at >= 0 && Date.now() - card.opened > ASK_MS) {
            const p = o[card.at];
            if (p.d) f.run(answer(p.d));
            else f.type('What should it do instead? Enter alone just says no.', (t) => answer(p.no(t)));
          }
          return true;
        }
        const t = k.text;
        if (k.name === 'up' || t === 'k') move(-1);
        else if (k.name === 'down' || t === 'j') move(1);
        else if (k.name === 'pageup') move(-10);
        else if (k.name === 'pagedown') move(10);
        else if (k.name === 'home') move(-1000);
        else if (k.name === 'end') move(1000);
        else if (k.name === 'enter') sel && goto(sel);
        else if (t === 'a') openCard();
        else if (t === 'm' && sel) {
          const id = sel;
          f.type(`To ${cut(clean(cur().title), 50)}`, async (text) => {
            if (!text) return;
            await ui.call('say', { thread: id, text });
            f.tell('Sent.');
            await load();
          });
        } else if (t === 'x' && sel && ['working', 'needs'].includes(cur().state)) {
          const id = sel;
          f.ask(`Stop ${cut(clean(cur().title), 50)}?`, { y: ['stop it', async () => (await ui.call('halt', { thread: id }), f.tell('Stopped.'), load())] });
        } else return false;
        return true;
      },
    });
    void load();
  }

  // ── /diff ──

  const SCOPES = [['uncommitted', 'Uncommitted'], ['turn', 'Last turn'], ['branch', 'Branch']];
  async function diff(arg) {
    const want = { turn: 'turn', last: 'turn', branch: 'branch', uncommitted: 'uncommitted' }[arg.toLowerCase()];
    const f = foot();
    let which = want ?? 'uncommitted';
    let st = await ui.call('scope', { ...spot(), which });
    // Nothing uncommitted: what the last turn did is likelier what they came for.
    if (!want && !st.files.length) {
      for (const w of ['turn', 'branch']) {
        const s = await ui.call('scope', { ...spot(), which: w });
        if (!s.files.length) continue;
        which = w;
        st = s;
        break;
      }
    }
    let file = 0;
    let cache = new Map(); // path → { rows, at, top } once read
    let find = null; // choosing a file by name
    let said = 0;
    let bodyH = 10;
    let gen = 0;
    const cur = () => st.files[file];
    const view = () => cache.get(cur()?.path);
    function open(i) {
      file = Math.max(0, Math.min(st.files.length - 1, i));
      const x = cur();
      if (!x || cache.has(x.path)) return;
      const g = gen;
      const v = { rows: null, at: 0, top: 0 };
      cache.set(x.path, v);
      ui.call('scopediff', { ...spot(), which, file: x.path, status: x.status }).then(
        (r) => {
          v.rows = parseDiff(r.text);
          v.nw = Math.max(3, String(v.rows.reduce((n, y) => Math.max(n, y.n ?? 0, y.o ?? 0), 0)).length);
          v.add = v.rows.filter((y) => y.k === '+').length;
          v.del = v.rows.filter((y) => y.k === '-').length;
          v.at = Math.max(0, v.rows.findIndex((y) => y.k === '+' || y.k === '-'));
          ui.draw();
        },
        (e) => {
          if (g !== gen) return;
          v.rows = [{ k: '!', t: clean(e.message), hunk: 0 }];
          ui.draw();
        },
      );
    }
    async function load(w, keep) {
      const s = await ui.call('scope', { ...spot(), which: w });
      const was = keep && cur()?.path;
      which = w;
      st = s;
      cache = new Map();
      gen++;
      open(Math.max(0, st.files.findIndex((x) => x.path === was)));
      ui.draw();
    }
    const comment = (rows) => {
      const x = cur();
      if (!rows.some((r) => r.k !== '@' && r.k !== '!')) return f.tell('There is no line of the file here.');
      const one = rows.length === 1 ? rows[0] : null;
      f.type(`About ${cut(x.path, 60)}${one ? `:${one.n ?? one.o}` : ', this part'}`, (t) => {
        if (!t) return;
        const b = ui.box;
        b.set(`${b.text.trim() ? `${b.text.trimEnd()}\n\n` : ''}${quote(clean(x.path), rows, t)}`);
        said++;
        f.tell('It is in the box. Say more here, or esc goes back to send it.');
      });
    };
    open(0);
    ui.page({
      closed() {
        gen++;
        if (said) ui.tell('What you said is in the box. Enter sends it.', 5000);
      },
      draw(w, h) {
        const tabs = SCOPES.flatMap(([id, n], i) => [[`${i + 1} `, C.dim], [n, id === which ? `${C.bold};${C.accent}` : C.dim], ['   ', '']]);
        const top = [head([[' ', ''], ...tabs], st.files.length ? `${st.files.length} file${st.files.length === 1 ? '' : 's'}${st.against ? `, against ${clean(st.against)}` : ''}` : '', w)];
        const low = f.draw(w, [['up down', 'line'], ['n p', 'next, last part'], ['left right', 'file'], ['f', 'find'], ['c', 'say something'], ['h', 'about the part'], ...(which === 'branch' ? [] : [['d', 'put back']]), ['r', 'again'], ['esc', 'back']]);
        const free = h - top.length - low.length;
        if (find) {
          const list = ui.matches(st.files, find.text, (x) => x.path);
          find.at = Math.max(0, Math.min(find.at, list.length - 1));
          const max = free - 3;
          const from = windowOf(list.length, find.at, max);
          const ls = ['', line([['  > ', C.accent], [find.text, ''], [' ', '7'], [find.text ? '' : ' part of a file name', C.dim]], w), ...list.slice(from, from + max).map((x, i) => line([[from + i === find.at ? '  ❯ ' : '    ', C.accent], [clean(x.path), from + i === find.at ? C.bold : ''], [`  ${kindOf(x.status)}`, C.dim]], w))];
          while (ls.length < free) ls.push('');
          return [...top, ...ls, ...low];
        }
        if (!st.files.length) {
          const ls = ['', ...ui.lines([[clean(st.note || 'No files changed.'), C.dim]], w, [['  ', '']])];
          while (ls.length < free) ls.push('');
          return [...top, ...ls, ...low];
        }
        const v = view();
        const x = cur();
        const side = w >= 100 ? Math.min(40, Math.floor(w * 0.3)) : 0;
        const dw = side ? w - side - 1 : w;
        const right = [head([[` ${clean(x.path)}`, C.bold], [`  ${kindOf(x.status)}`, C.dim], ...(v?.rows ? [[`  +${v.add ?? 0}`, C.green], [` -${v.del ?? 0}`, C.red]] : [])], side ? '' : `${file + 1} of ${st.files.length}`, dw)];
        bodyH = free - 1;
        if (!v?.rows) right.push(line([[' Reading it.', C.dim]], dw));
        else if (!v.rows.length) right.push(line([[' Nothing to show: an empty file, or only its rights changed.', C.dim]], dw));
        else {
          const draw1 = (r, on) => {
            if (r.k === '@') return [line([[on ? '❯' : ' ', C.accent], [`${'·'.repeat(3)} line ${r.n || r.o}${r.t ? `  ${r.t}` : ''}`, C.cyan]], dw)];
            if (r.k === '!') return ui.lines([[r.t, C.dim]], dw, [[on ? '❯' : ' ', C.accent], ['  ', '']]);
            return fold(diffRow(r, v.nw), dw - 1).map((l, i) => paint([[on && !i ? '❯' : ' ', C.accent], ...l]));
          };
          // A long line takes several rows, so what fits is found by drawing: up to the cursor first, then down.
          if (v.at < v.top) v.top = v.at;
          let sum = 0;
          for (let i = v.at; i >= v.top; i--) {
            sum += draw1(v.rows[i], false).length;
            if (sum > bodyH) {
              v.top = Math.min(v.at, i + 1);
              break;
            }
          }
          for (let i = v.top; i < v.rows.length && right.length <= bodyH; i++) right.push(...draw1(v.rows[i], i === v.at));
        }
        right.length = Math.min(right.length, free);
        while (right.length < free) right.push('');
        if (!side) return [...top, ...right, ...low];
        const from = windowOf(st.files.length, file, free);
        const left = Array.from({ length: free }, (_, i) => {
          const y = st.files[from + i];
          if (!y) return ' '.repeat(side);
          const on = from + i === file;
          const c = cache.get(y.path);
          const tail = c?.rows ? ` +${c.add ?? 0} -${c.del ?? 0}` : ` ${kindOf(y.status)}`;
          const room = Math.max(6, side - 3 - width(tail));
          let p = clean(y.path);
          if (width(p) > room) {
            const g = graphemes(p);
            while (g.length && width(g.join('')) > room - 1) g.shift();
            p = `…${g.join('')}`;
          }
          return paint([[on ? '❯ ' : '  ', C.accent], [p + ' '.repeat(Math.max(0, room - width(p))), on ? C.bold : y.status === 'D' ? C.red : ''], [tail, C.dim], [' ', '']]);
        });
        return [...top, ...left.map((l, i) => `${l}${paint([['│', C.dim]])}${right[i]}`), ...low];
      },
      key(k) {
        if (f.key(k)) return true;
        if (find) {
          const list = ui.matches(st.files, find.text, (x) => x.path);
          if (k.name === 'escape' || (k.ctrl && k.name === 'c')) find = null;
          else if (k.name === 'enter') {
            const x = list[find.at];
            find = null;
            if (x) open(st.files.indexOf(x));
          } else if (k.name === 'up') find.at--;
          else if (k.name === 'down') find.at++;
          else if (k.name === 'pageup') find.at -= 10;
          else if (k.name === 'pagedown') find.at += 10;
          else if (k.paste !== undefined) find.put(clean(k.paste).replace(/\n/g, ''));
          else if (find.key(k)) find.at = 0;
          return true;
        }
        const v = view();
        const rows = v?.rows ?? [];
        const to = (i) => v && (v.at = Math.max(0, Math.min(rows.length - 1, i)));
        const t = k.text;
        if (k.name === 'up' || t === 'k') to(v?.at - 1);
        else if (k.name === 'down' || t === 'j') to(v?.at + 1);
        else if (k.name === 'pagedown' || t === ' ') to(v?.at + bodyH - 2);
        else if (k.name === 'pageup' || t === 'b') to(v?.at - bodyH + 2);
        else if (k.name === 'home' || t === 'g') to(0);
        else if (k.name === 'end' || t === 'G') to(rows.length - 1);
        else if (k.name === 'right' || k.name === 'tab' || t === 'l') open(file + 1);
        else if (k.name === 'left' || k.name === 'backtab') open(file - 1);
        else if (t === 'n' || t === ']') {
          const i = rows.findIndex((r, j) => j > v.at && r.k === '@');
          if (i >= 0) to(i), (v.top = i);
          else if (file < st.files.length - 1) open(file + 1);
        } else if (t === 'p' || t === '[') {
          const i = rows.findLastIndex((r, j) => j < v.at && r.k === '@');
          if (i >= 0) to(i), (v.top = i);
          else open(file - 1);
        } else if (t && '123'.includes(t) && t.length === 1) f.run(load(SCOPES[t - 1][0]));
        else if (t === 's') f.run(load(SCOPES[(SCOPES.findIndex((x) => x[0] === which) + 1) % 3][0]));
        else if (t === 'r') f.run(load(which, true));
        else if (t === 'f' || t === '/') st.files.length && (find = fileBox());
        else if (t === 'c' && rows[v.at]) comment(rows[v.at].k === '@' ? rows.filter((r) => r.hunk === rows[v.at].hunk) : [rows[v.at]]);
        else if (t === 'h' && rows[v.at]) comment(rows.filter((r) => r.hunk === rows[v.at].hunk));
        else if (t === 'd' && cur() && which !== 'branch') {
          const x = cur();
          const w = which;
          const fresh = x.status === '??' || x.status === 'A';
          f.ask(fresh ? `${x.path} is new. Move it to the recycle bin?` : `Put ${x.path} back to ${w === 'turn' ? 'the start of the last turn' : 'the last commit'}? What changed in it since is gone for good.`, {
            y: [fresh ? 'move it' : 'put it back', async () => {
              const r = await ui.call('putback', { ...spot(), which: w, file: x.path });
              await load(w);
              f.tell(r.message);
            }],
          });
        } else return false;
        return true;
      },
    });
  }
  /** A box whose `at` is the place in a list, with its own caret kept aside: only typing at the end matters there. */
  const fileBox = () => {
    const b = new Box();
    return {
      at: 0,
      get text() { return b.text; },
      put: (t) => b.put(t),
      key: (k) => (k.name === 'left' || k.name === 'right' || k.name === 'home' || k.name === 'end' ? false : b.key(k)),
    };
  };

  // ── /find ──

  function find(words0) {
    const q = fileBox();
    q.put(words0);
    let hits = null;
    let asked = '';
    let timer;
    let dead = false;
    let bad = '';
    const look = (now) => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const s = q.text.trim();
        asked = s;
        if (s.length < 2) return void ((hits = null), ui.draw());
        try {
          const r = (await ui.call('findall', { q: s })).hits;
          if (asked !== s || dead) return;
          hits = r;
          q.at = 0;
          bad = '';
        } catch (e) {
          bad = clean(e.message);
        }
        ui.draw();
      }, now ? 0 : 350);
    };
    /** The words looked for stand out. */
    const lit = (t) => {
      const s = asked.toLowerCase();
      const i = t.toLowerCase().indexOf(s);
      return i < 0 || !s ? [[t, C.dim]] : [[t.slice(0, i), C.dim], [t.slice(i, i + s.length), `${C.bold};${C.accent}`], [t.slice(i + s.length), C.dim]];
    };
    ui.page({
      closed() {
        dead = true;
        clearTimeout(timer);
      },
      draw(w, h) {
        const top = [head([[' Find in every thread', C.bold]], hits ? `${hits.length}${hits.length >= 40 ? ' or more' : ''} thread${hits.length === 1 ? '' : 's'}` : '', w), '', line([['  > ', C.accent], [q.text, ''], [' ', '7'], [q.text ? '' : ' words from a message or a title', C.dim]], w), ''];
        const low = [paint([['─'.repeat(w), C.dim]]), line([['  enter', C.accent2], [' opens it   ', C.dim], ['up down', C.accent2], [' pick   ', C.dim], ['esc', C.accent2], [' back', C.dim]], w)];
        const free = h - top.length - low.length;
        const n = Math.max(1, Math.floor(free / 2));
        const ls = [];
        if (bad) ls.push(line([[`  ${bad}`, C.red]], w));
        else if (!hits) ls.push(line([[q.text.trim().length > 1 ? '  Looking.' : '  Two letters or more.', C.dim]], w));
        else if (!hits.length) ls.push(line([['  No thread has that.', C.dim]], w));
        else {
          const from = windowOf(hits.length, q.at, n);
          hits.slice(from, from + n).forEach((x, i) => {
            const on = from + i === q.at;
            ls.push(line([[on ? '  ❯ ' : '    ', C.accent], [clean(x.title), on ? C.bold : ''], [`  ${ago(x.at)} · ${clean(x.folder)} · ${clean(x.ai)}`, C.dim]], w));
            ls.push(line([['      ', ''], ...(x.snippet ? lit(clean(x.snippet).replace(/\n/g, ' ').trim()) : [['in its title', C.dim]])], w));
          });
        }
        while (ls.length < free) ls.push('');
        return [...top, ...ls.slice(0, free), ...low];
      },
      key(k) {
        const n = hits?.length ?? 0;
        if (k.name === 'escape' || (k.ctrl && k.name === 'c')) return false;
        if (k.name === 'up') q.at = Math.max(0, q.at - 1);
        else if (k.name === 'down') q.at = Math.max(0, Math.min(n - 1, q.at + 1));
        else if (k.name === 'pageup' || k.name === 'home') q.at = k.name === 'home' ? 0 : Math.max(0, q.at - 8);
        else if (k.name === 'pagedown' || k.name === 'end') q.at = Math.max(0, k.name === 'end' ? n - 1 : Math.min(n - 1, q.at + 8));
        else if (k.name === 'enter') {
          // Words typed since the list was made: enter looks for them, it does not open what is about to go.
          if (asked !== q.text.trim()) return look(true), true;
          const x = hits?.[q.at];
          if (x) {
            ui.closePage();
            if (x.id !== ui.tid) void ui.show(x.id, true);
          }
        } else {
          const was = q.text;
          if (k.paste !== undefined) q.put(clean(k.paste).replace(/\n/g, ' '));
          else q.key(k);
          if (q.text !== was) look();
        }
        return true;
      },
    });
    look(true);
  }

  // ── /last ──

  async function last() {
    if (!ui.need()) return;
    const r = await ui.call('receipt', { thread: ui.tid });
    const w = ui.cols();
    const out = (title, x, extra) => {
      const ls = [...extra, ...(x ? receiptLines(x, r.plan) : [['Tokens', 'the AI gave no numbers for this']])].map(([a, b]) => [clean(a), clean(b)]);
      const lw = Math.min(28, Math.max(...ls.map((l) => width(l[0]))));
      return [paint([['● ', C.accent], [title, C.bold]]), ...ls.flatMap(([a, b]) => ui.lines([[b, '']], w, [[`  ${cut(a, lw)}${' '.repeat(Math.max(0, lw - width(cut(a, lw))))}  `, C.dim]])), ''];
    };
    if (!r.result && !r.thread) return ui.tell(ui.running ? 'It is still on its first turn: the receipt comes with its end.' : 'Nothing was counted in this thread yet.');
    const did = r.result
      ? [
          ...(r.result.ms > 0 ? [['Took', r.result.ms < 1000 ? 'under a second' : ui.took(Math.round(r.result.ms / 1000))]] : []),
          ...(r.did.tools ? [['Steps', `${r.did.tools}${r.did.failed ? `, ${r.did.failed} failed` : ''}`]] : []),
          ...(r.result.tps ? [['Speed', `${Math.round(r.result.tps)} tokens a second${r.result.rough ? ' (an estimate)' : ''}`]] : []),
        ]
      : [];
    ui.say('', ...(r.result ? out(ui.running ? 'The last finished turn' : 'The last turn', r.turn, did) : []), ...(r.thread ? out(`This thread, ${r.thread.turns} turn${r.thread.turns === 1 ? '' : 's'} counted`, r.thread, []) : []));
  }

  // ── /export ──

  async function exportIt(arg) {
    if (!ui.need()) return;
    const full = /^full(\s|$)/i.test(arg);
    const name = (full ? arg.slice(4) : arg).trim().replace(/^"(.*)"$/, '$1');
    const r = await ui.call('export', { thread: ui.tid, full });
    let to = path.resolve(ui.cwd, name);
    const dir = fs.statSync(to, { throwIfNoEntry: false })?.isDirectory();
    if (dir) to = path.join(to, `${fileName(r.title)}.md`);
    else if (!path.extname(to)) to += '.md';
    const f = writeNew(to, r.text, !dir);
    ui.note(`Written: ${path.relative(ui.cwd, f).startsWith('..') ? f : path.relative(ui.cwd, f)}${full ? '' : '. /export full puts the steps and their output in too.'}`);
  }

  // ── /ship ──

  async function ship(arg) {
    const f = foot();
    const did = [];
    let s = await ui.call('shipstate', spot());
    if (!s.isRepo) return ui.tell(clean(s.why));
    if (!s.files.length && s.ahead === 0 && s.stay) return ui.tell('Nothing to commit, and nothing to push.');
    let stage = s.files.length ? 'commit' : 'push';
    let busy = '';
    let dead = false;
    let note = '';
    const box = new Box(arg);
    const branch = () => clean(s.branch);
    const step = async (words, verb, body) => {
      busy = words;
      ui.draw();
      try {
        return await ui.call(verb, { ...spot(), ...body });
      } finally {
        busy = '';
      }
    };
    const draft = async () => {
      note = 'Writing a message. Type your own if you like.';
      const r = await ui.call('shipwords', spot()).catch((e) => ({ text: '', why: e.message }));
      if (dead || stage !== 'commit') return;
      if (r.text && !box.text) box.set(clean(r.text));
      note = r.text ? '' : `No draft: ${clean(r.why)} Write the message yourself.`;
      ui.draw();
    };
    const said = (r) => {
      did.push([r.ok, clean(r.message)]);
      ui.draw();
    };
    function next() {
      if (dead) return;
      if (stage === 'push') {
        if (s.ahead === 0) stage = 'pull';
        else if (!s.remote) {
          did.push([false, 'There is no remote called origin, so there is nowhere to push to.']);
          stage = 'end';
        } else {
          return f.ask(`Push ${branch()} to origin?${s.ahead ? ` ${s.ahead} commit${s.ahead === 1 ? '' : 's'}.` : ''}`, {
            y: ['push', async () => {
              const r = await step('Pushing.', 'shippush');
              said(r);
              stage = r.ok ? 'pull' : 'end';
              next();
            }],
          });
        }
      }
      if (stage === 'pull') {
        if (s.stay) {
          did.push([true, `No pull request from ${branch()}: that needs its own branch.`]);
          stage = 'end';
        } else {
          const go = (d) => async () => {
            said(await step('Writing it and opening the pull request.', 'shippull', { draft: d }));
            stage = 'end';
          };
          return f.ask(`Open a pull request for ${branch()}?`, { y: ['open it', go(false)], ...(ui.tid ? { d: ['open it as a draft', go(true)] } : {}) });
        }
      }
      ui.draw();
    }
    const commit = () => {
      const text = box.text.trim();
      if (!text) return f.tell('Write a commit message first.');
      const files = s.files;
      f.ask(`Commit ${files.length === 1 ? 'this file' : `these ${files.length} files`} on ${branch()}?`, {
        y: ['commit', async () => {
          const r = await step('Committing.', 'shipcommit', { message: text, files });
          if (!r.ok) {
            f.tell(r.message);
            if (r.moved) s = await ui.call('shipstate', spot());
            return;
          }
          said(r);
          s = await ui.call('shipstate', spot());
          stage = 'push';
          next();
        }],
      });
    };
    ui.page({
      every: 500,
      closed() {
        dead = true;
        if (did.length) ui.say('', ...did.flatMap(([ok, t]) => ui.lines([[t, '']], ui.cols(), [[ok ? '● ' : '✗ ', ok ? C.green : C.red]])), '');
      },
      draw(w, h) {
        const top = [head([[' Ship ', C.bold], [branch(), C.accent]], stage === 'commit' ? `${s.files.length} file${s.files.length === 1 ? '' : 's'}` : '', w), '', ...did.flatMap(([ok, t]) => ui.lines([[t, '']], w, [[ok ? '  ● ' : '  ✗ ', ok ? C.green : C.red]])), ...(did.length ? [''] : [])];
        const low = busy ? [paint([['─'.repeat(w), C.dim]]), line([[`  ${busy}`, C.accent]], w)] : f.draw(w, stage === 'commit' ? [['enter', 'commits it, after a question'], ['ctrl+j', 'new line'], ['ctrl+n', 'new branch'], ['esc', 'leave']] : stage === 'end' ? [['esc', 'back']] : [['enter', 'goes on'], ['esc', 'back']]);
        const free = Math.max(4, h - top.length - low.length);
        const ls = [];
        if (stage === 'commit') {
          const b = box.draw(w - 6);
          const bh = Math.max(3, Math.min(b.lines.length, Math.floor(free / 2)));
          const max = Math.max(2, free - bh - 7);
          ls.push(...s.files.slice(0, max).map((x) => line([[`  ${kindOf(x.status).padEnd(9)}`, x.status === 'D' ? C.red : x.status === '??' || x.status === 'A' ? C.green : C.dim], [clean(x.path), SECRETS.test(x.path) ? C.yellow : '']], w)));
          if (s.files.length > max) ls.push(line([[`  … ${s.files.length - max} more. /diff shows them all.`, C.dim]], w));
          const keys = s.files.filter((x) => SECRETS.test(x.path));
          if (keys.length) ls.push(line([[`  ${clean(keys[0].path)} looks like it holds secrets. It would be committed too.`, C.yellow]], w));
          else if (s.stay) ls.push(line([[`  On ${branch()} there is no pull request to open. Ctrl+n makes a branch and takes these along.`, C.dim]], w));
          else if (s.running) ls.push(line([['  The AI is still working in this folder.', C.yellow]], w));
          ls.push('', line([['  Message', C.bold], [note ? `  ${note}` : '', C.dim]], w));
          const from = Math.max(0, b.row - bh + 1);
          const g = graphemes(b.lines[b.row] ?? '');
          let i = 0;
          for (let n = 0; i < g.length && n < b.col; i++) n += width(g[i]);
          ls.push(...b.lines.slice(from, from + bh).map((x, j) => paint([['  │ ', C.accent], ...(from + j === b.row && !f.q && !f.box ? [[g.slice(0, i).join(''), ''], [g[i] ?? ' ', '7'], [g.slice(i + 1).join(''), '']] : [[x, '']])])));
        }
        while (ls.length < free) ls.push('');
        return [...top, ...ls.slice(0, free), ...low].slice(0, h);
      },
      key(k) {
        if (busy) return true; // git is at it: closing now would hide how it went
        if (f.key(k)) {
          // A no to a push or a pull request leaves nothing else to do here.
          if (!f.q && !f.box && k.name === 'escape' && stage !== 'commit') ui.closePage();
          else if (!f.q && k.text === 'n' && stage !== 'commit') ui.closePage();
          return true;
        }
        if (k.name === 'escape' || (k.ctrl && k.name === 'c')) return false;
        if (stage !== 'commit') {
          if (k.name === 'enter' && stage !== 'end') next();
          else if (k.name === 'enter') ui.closePage();
          return true;
        }
        if (k.ctrl && k.name === 'n') {
          f.type('Name of the new branch', async (name) => {
            if (!name) return;
            const r = await step('Making it.', 'shipbranch', { name });
            f.tell(r.message);
            if (r.ok) s = await ui.call('shipstate', spot());
          });
        } else if (k.name === 'enter' && !k.ctrl && !k.alt && !k.shift) commit();
        else if (k.name === 'enter') box.put('\n');
        else if (k.paste !== undefined) box.put(clean(k.paste));
        else box.key(k) || (k.name === 'up' ? box.vertical(-1) : k.name === 'down' && box.vertical(1));
        return true;
      },
    });
    if (stage === 'commit' && !arg) void draft();
    if (stage !== 'commit') next();
  }

  return {
    commands: [
      ['diff', 'What changed: read it, comment on a line, put a file back'],
      ['board', 'Every thread that works or needs you. Answer it there'],
      ['find', 'Search what was said in every thread', '[words]'],
      ['last', 'What the last turn and this thread used'],
      ['export', 'This thread as a Markdown file in this folder', '[full] [file]'],
      ['ship', 'Commit, push, pull request. Each asks first', '[message]'],
    ],
    run: { board, diff, find, last, export: exportIt, ship },
    alias: { top: 'board', cost: 'last', receipt: 'last', search: 'find' },
  };
}
