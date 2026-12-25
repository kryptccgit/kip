// The chat's memory: # and /memory (facts every AI is told), /brain (notes), /lessons (what it learned), /findings, and
// /past (old conversations of every coding agent on this computer). The app's side: electron/cliextra/mind.ts.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Box, graphemes } from './kip-tui.mjs';

/** Whether a line that begins with # is something to remember, or a message: a heading, an issue's number, a paste. */
export const isFact = (rest) => !!rest && !/\n/.test(rest) && !/^#|^\d+\b/.test(rest) && !/\[(?:Pasted text|Picture) \d/.test(rest);

const WINDOWED = /^(?:notepad(?:\+\+)?|code(?:-insiders)?|cursor|windsurf|zed|subl(?:ime_text)?|atom|gedit|kate|mousepad|gvim|mate|open|start|typora)$/i;
/** The person's editor for a file: the command, and whether it opens a window of its own (else it needs this terminal). */
export function editorFor(env, platform) {
  const cmd = (env.VISUAL || env.EDITOR || '').trim();
  if (!cmd) return platform === 'win32' ? { cmd: 'notepad', own: true } : { cmd: 'nano', own: false };
  const first = /^"([^"]+)"|^(\S+)/.exec(cmd);
  const name = (first[1] ?? first[2]).replace(/^.*[\\/]/, '').replace(/\.(?:exe|cmd|bat)$/i, '');
  const own = WINDOWED.test(name);
  // These come back at once unless told to wait.
  const waits = /^(?:code(?:-insiders)?|cursor|windsurf|zed|subl(?:ime_text)?|atom|mate)$/i.test(name) && !/(?:^|\s)(?:-w|--wait)\b/.test(cmd);
  return { cmd: waits ? `${cmd} --wait` : cmd, own };
}

/** A lesson's standing in words, with the counts it rests on. */
export function standing(l) {
  const of = (s) => `${s.rough} of ${s.n} went wrong`;
  const n = l.given.n || l.held.n ? ` With it ${of(l.given)}, without it ${of(l.held)}.` : ' No thread has tried it yet.';
  const what = { trying: 'On trial.', helps: 'It helps.', faster: 'It makes work shorter.', same: 'It made no difference, so it is not used.', worse: 'It made things worse, so it is not used.', always: 'Always used: your word.', off: 'Off: your word.' }[l.state];
  return `${what}${l.state === 'always' || l.state === 'off' ? '' : n}`;
}
const STATE = { trying: 'on trial', helps: 'helps', faster: 'faster', same: 'no difference', worse: 'worse', always: 'always', off: 'off' };

export default function mind(ui) {
  const { C, clean, cut, width } = ui;
  const at = () => ({ cwd: ui.cwd, ...(ui.tid ? { thread: ui.tid } : {}) });
  const one = (s) => clean(s).replace(/\s+/g, ' ').trim();
  const row = (spans, w) => {
    // Cut as a whole, so no line is wider than the window.
    const out = [];
    let left = w;
    for (const [t, s] of spans) {
      if (left <= 0) break;
      const c = cut(t, left);
      out.push([c, s]);
      left -= width(c);
    }
    return ui.paint(out);
  };
  const word = (t, s) => ({ t, s: s ?? C.accent, until: Date.now() + 6000 });

  // ── Pages ──
  let top = null; // the page on screen, or null
  function show(p) {
    if (top && top !== p) top.off?.();
    top = p;
    ui.page({ draw: (w, h) => p.draw(w, h), key: (k) => p.key(k), closed: () => (top?.off?.(), (top = null)) });
  }
  /** Back to the page before, or to the chat. */
  const back = (p) => {
    if (!p) return ui.closePage();
    show(p);
    p.again?.();
  };
  /** Runs `job` for page `p`: what goes wrong is said on it. */
  async function on(p, job) {
    try {
      return await job();
    } catch (e) {
      p.msg = word(clean(e.message), C.red);
      if (top !== p) ui.note(e.message, C.red);
      ui.draw();
    }
  }
  /** What was just done, or the keys: two lines at most. */
  const foot = (p, hint, w) => (p.msg && p.msg.until > Date.now() ? ui.lines([[p.msg.t, p.msg.s]], w, [['  ', '']]) : ui.lines([[hint, C.dim]], w, [['  ', '']])).slice(0, 2);
  /** What is typed, with a caret drawn: a page hides the terminal's own. */
  const typed = (box, w) => {
    const b = box.draw(Math.max(4, w));
    return b.lines.map((l, i) => {
      if (i !== b.row) return [[l, '']];
      const g = graphemes(l);
      let j = 0;
      for (let n = 0; j < g.length && n < b.col; j++) n += width(g[j]);
      return j < g.length ? [[g.slice(0, j).join(''), ''], [g[j], '7'], [g.slice(j + 1).join(''), '']] : [[l, ''], ['█', C.accent]];
    });
  };

  /**
   * A list to type into: the words narrow it.
   * o: { title, hint, load(q) → {rows, info}, wait (ms after a key before it asks), enter(row, page), keys: {x: {label, need, sure, run(row, page)}}, q, back }
   * rows: [{label, note, tag, full}]; keys go with ctrl. `sure`: pressed twice.
   */
  function browse(o) {
    const p = { box: new Box(o.q ?? ''), at: 0, rows: [], info: '', busy: true, msg: null, sure: '' };
    let n = 0;
    let timer;
    p.again = async () => {
      const me = ++n;
      p.busy = true;
      ui.draw();
      try {
        const r = await o.load(p.box.text.trim());
        if (me !== n) return;
        Object.assign(p, r);
        p.at = Math.max(0, Math.min(p.at, p.rows.length - 1));
      } catch (e) {
        if (me !== n) return;
        p.rows = [];
        p.msg = { ...word(clean(e.message), C.red), until: Infinity };
      }
      p.busy = false;
      ui.draw();
    };
    p.off = () => clearTimeout(timer);
    p.draw = (w, h) => {
      const sel = p.rows[p.at];
      const full = sel?.full ? ui.lines([[clean(sel.full).trim(), '']], w - 2, [['  ', '']]).slice(0, Math.max(2, Math.min(7, Math.floor(h / 4)))) : [];
      const end = foot(p, [o.enter ? 'enter opens' : '', ...Object.entries(o.keys ?? {}).map(([k, x]) => `ctrl+${k} ${x.label}`), 'esc goes back'].filter(Boolean).join(' · '), w);
      const room = Math.max(1, h - 5 - end.length - (full.length ? full.length + 1 : 0));
      const from = Math.max(0, Math.min(p.at - Math.floor(room / 2), p.rows.length - room));
      const list = p.rows.slice(from, from + room).map((r, i) => {
        const me = from + i === p.at;
        const tag = r.tag ? `${one(r.tag)}  ` : '';
        const label = cut(one(r.label), Math.max(10, w - 6 - width(tag)));
        return row([[me ? '  ❯ ' : '    ', C.accent], [tag, r.hot ? C.yellow : C.dim], [label, me ? `${C.bold};${C.accent}` : ''], [r.note ? `  ${one(r.note)}` : '', C.dim]], w - 1);
      });
      const none = p.busy ? '    Looking…' : `    ${p.box.text.trim() ? 'Nothing matches.' : o.none}`;
      return [
        '',
        row([[`  ${o.title}`, C.bold], [p.info ? `  ${clean(p.info)}` : '', C.dim], [p.busy && list.length ? '  looking…' : '', C.dim]], w),
        ui.paint([['  > ', C.accent], ...typed(p.box, w - 8)[0], ...(p.box.text ? [] : [[' Type to search', C.dim]])]),
        '',
        ...(list.length ? list : [row([[none, C.dim]], w)]),
        ...Array(Math.max(0, room - Math.max(1, list.length))).fill(''),
        ...(full.length ? [ui.paint([['─'.repeat(w), C.dim]]), ...full] : []),
        '',
        ...end,
      ];
    };
    p.key = (k) => {
      const sel = p.rows[p.at];
      if (k.ctrl && k.name === 'c') return false;
      if (k.name === 'escape') return back(o.back), true;
      const act = k.ctrl && Object.hasOwn(o.keys ?? {}, k.name) ? o.keys[k.name] : null;
      if (act) {
        if (act.need !== false && !sel) return true;
        if (act.sure && p.sure !== `${k.name}${p.at}`) {
          p.sure = `${k.name}${p.at}`;
          p.msg = word(`Ctrl+${k.name.toUpperCase()} again ${act.sure}.`, C.yellow);
          return true;
        }
        p.sure = '';
        void on(p, () => act.run(sel, p));
        return true;
      }
      p.sure = '';
      const room = 8;
      if (k.name === 'up' || (k.ctrl && k.name === 'p')) p.at = Math.max(0, p.at - 1);
      else if (k.name === 'down' || (k.ctrl && k.name === 'n')) p.at = Math.min(Math.max(0, p.rows.length - 1), p.at + 1);
      else if (k.name === 'pageup') p.at = Math.max(0, p.at - room);
      else if (k.name === 'pagedown') p.at = Math.min(Math.max(0, p.rows.length - 1), p.at + room);
      else if (k.name === 'enter') sel && o.enter && void on(p, () => o.enter(sel, p));
      else {
        const was = p.box.text;
        if (k.paste !== undefined) p.box.put(clean(k.paste).replace(/\n/g, ' ').trim());
        else p.box.key(k);
        if (p.box.text !== was) {
          p.at = 0;
          p.msg = null;
          clearTimeout(timer);
          timer = setTimeout(() => void p.again(), o.wait ?? 80);
        }
      }
      return true;
    };
    show(p);
    void p.again();
    return p;
  }

  /** Something to read. o: { title, sub, text (Markdown) or lines(w), keys: {x: {label, sure, run(page)}}, back } */
  function read(o) {
    const p = { ...o, y: 0, msg: null, sure: '' };
    let made = null;
    const body = (w) => {
      if (made?.w !== w || made.of !== p.text) made = { w, of: p.text, ls: p.lines ? p.lines(w) : ui.markdown(clean(p.text), w - 3).map((l) => `  ${l}`) };
      return made.ls;
    };
    let high = 10;
    p.draw = (w, h) => {
      const ls = body(w);
      const sub = p.sub ? ui.lines([[clean(p.sub), C.dim]], w, [['  ', '']]).slice(0, 3) : [];
      const keys = [...Object.entries(p.keys ?? {}).map(([k, x]) => `${k} ${x.label}`), 'esc goes back'].join(' · ');
      // With room for where one is in it, whether or not that is shown.
      const tall = foot(p, `100% · up and down scroll · ${keys}`, w).length;
      high = Math.max(1, h - 4 - tall - sub.length);
      p.y = Math.max(0, Math.min(p.y, ls.length - high));
      const part = ls.slice(p.y, p.y + high);
      const pos = ls.length > high ? `${Math.round(((p.y + high) / ls.length) * 100)}% · up and down scroll · ` : '';
      return ['', row([[`  ${one(p.title)}`, `${C.bold};${C.accent}`]], w), ...sub, '', ...part, ...Array(high - part.length).fill(''), '', ...foot(p, `${pos}${keys}`, w)];
    };
    p.key = (k) => {
      if (k.ctrl && k.name === 'c') return false;
      if (k.name === 'escape' || k.text === 'q') return back(o.back), true;
      const act = k.text && Object.hasOwn(p.keys ?? {}, k.text) ? p.keys[k.text] : null;
      if (act?.sure && p.sure !== k.text) {
        p.sure = k.text;
        p.msg = word(`${k.text} again ${act.sure}.`, C.yellow);
        return true;
      }
      p.sure = '';
      if (act) void on(p, () => act.run(p));
      else if (k.name === 'up' || k.text === 'k') p.y--;
      else if (k.name === 'down' || k.name === 'enter' || k.text === 'j') p.y++;
      else if (k.name === 'pageup' || k.text === 'b') p.y -= high - 1;
      else if (k.name === 'pagedown' || k.text === ' ') p.y += high - 1;
      else if (k.name === 'home' || k.text === 'g') p.y = 0;
      else if (k.name === 'end' || k.text === 'G') p.y = Infinity;
      return true;
    };
    show(p);
    return p;
  }

  /** One thing to type. done(text) goes on from there; what it refuses is said here, with the words still in place. */
  function ask(o) {
    const p = { box: new Box(o.text ?? ''), msg: null, busy: false };
    p.draw = (w, h) => {
      const ls = typed(p.box, w - 8).map((l, i) => ui.paint([[i ? '    ' : '  ❯ ', C.accent], ...l]));
      const about = o.about ? ui.lines([[o.about, C.dim]], w, [['  ', '']]) : [];
      const room = Math.max(1, h - 6 - about.length);
      return ['', row([[`  ${o.title}`, C.bold]], w), ...about, '', ...ls.slice(-room), '', ...foot(p, 'enter saves it · esc goes back', w)];
    };
    p.key = (k) => {
      if (k.ctrl && k.name === 'c') return false;
      if (k.name === 'escape') return back(o.back), true;
      if (k.name === 'enter') {
        const t = p.box.text.trim();
        if (!t || p.busy) return true;
        p.busy = true;
        void on(p, () => o.done(t)).finally(() => (p.busy = false));
      } else if (k.paste !== undefined) p.box.put(clean(k.paste).replace(/\s*\n\s*/g, ' '));
      else p.box.key(k) || (k.name === 'up' ? p.box.vertical(-1) : k.name === 'down' && p.box.vertical(1));
      return true;
    };
    show(p);
  }

  // ── The person's editor ──
  /** `text` as they left it in their own editor, or null when they changed nothing. `save` may refuse: their words stay in the file then. */
  async function edit(title, text, save, from) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kip-note-'));
    const file = path.join(dir, `${title.replace(/[^\p{L}\p{N} _-]+/gu, ' ').trim().slice(0, 60) || 'note'}.md`);
    fs.writeFileSync(file, text, { mode: 0o600 });
    const ed = editorFor(process.env, process.platform);
    const began = Date.now();
    const run = () =>
      new Promise((ok, no) => {
        // A shell, as git does it: the setting may hold arguments. On Kip Agent's own program stdin is no console, so it is opened by name.
        let keys = 'inherit';
        let fd;
        if (!ed.own && process.platform === 'win32') {
          try {
            keys = fd = fs.openSync('\\\\.\\CONIN$', 'r+');
          } catch {
            /* what there is, then */
          }
        }
        const child = spawn(`${ed.cmd} "${file}"`, { shell: true, windowsHide: ed.own, stdio: ed.own ? 'ignore' : [keys, 'inherit', 'inherit'] });
        const end = () => fd !== undefined && fs.closeSync(fd);
        child.on('error', (e) => (end(), no(e)));
        child.on('close', (n) => (end(), n ? no(new Error(`Your editor (${ed.cmd}) ended with ${n}. Set EDITOR to the one you want.`)) : ok()));
      });
    const wipe = () => fs.rmSync(dir, { recursive: true, force: true });
    const take = async () => {
      const now = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/^\ufeff/, '');
      if (now.trim() === text.trim()) {
        wipe();
        return null;
      }
      try {
        const r = await save(now);
        wipe();
        return r ?? true;
      } catch (e) {
        throw new Error(`${e.message} What you wrote is in ${file}`);
      }
    };
    let left = false;
    if (ed.own) {
      const wait = { title: 'Waiting for your editor', msg: null };
      wait.draw = (w) => ['', row([['  Your editor has the note', C.bold]], w), '', ...ui.lines([['Save it there and close it. If this goes on waiting, or the window was open already, press enter once you saved.', '']], w, [['  ', '']]), '', ...foot(wait, 'enter takes what you saved · esc drops it', w)];
      const pressed = new Promise((r) => {
        wait.key = (k) => {
          if (k.name === 'enter') r('take');
          else if (k.name === 'escape' || (k.ctrl && k.name === 'c')) r('drop');
          return true;
        };
        wait.off = () => r('drop');
      });
      show(wait);
      const closed = run().then(() => {
        // Back at once with nothing changed: it handed the file to a window that was open already.
        const same = fs.readFileSync(file, 'utf8') === text;
        return same && Date.now() - began < 3000 ? pressed : 'take';
      });
      left = (await Promise.race([pressed, closed]).catch((e) => {
        wipe();
        wait.off = undefined;
        from ? show(from) : ui.closePage();
        throw e;
      })) === 'drop';
      wait.off = undefined;
      if (from) show(from);
      else ui.closePage();
    } else {
      try {
        await ui.lend(run);
      } catch (e) {
        wipe();
        throw e;
      }
    }
    if (left) return wipe(), null;
    return take();
  }

  // ── # and /memory ──
  async function remember(text) {
    const r = await ui.call('factadd', { text });
    const rest = [r.dropped ? `The oldest ${r.dropped === 1 ? 'fact went' : `${r.dropped} facts went`} to make room.` : '', r.shared ? '' : 'Threads are not told: sharing memory is off in Settings, Kip.'].filter(Boolean).join(' ');
    ui.say('', ...ui.lines([[r.existed ? 'I had that already: ' : 'Remembered: ', C.bold], [clean(r.text), '']], ui.cols(), [['# ', C.accent]]), ...(rest ? ui.lines([[rest, C.dim]], ui.cols(), [['  ', '']]) : []), ...(r.existed ? [] : [row([['  Every AI is told. /memory changes it or takes it out.', C.dim]], ui.cols())].slice(r.shared ? 0 : 1)), '');
  }
  const has = (q, ...of) => q.toLowerCase().split(/\s+/).every((w) => of.some((x) => (x ?? '').toLowerCase().includes(w)));
  /** Something an agent wants kept: read it, say yes or no, or put it in your own words. */
  function suggestion(a, from) {
    const note = a.title !== undefined;
    const say = async (save, text) => {
      await ui.call('keepit', { id: a.id, save, ...(text ? { text } : {}) });
      back(from);
      if (from) from.msg = word(save ? 'Kept.' : 'Thrown out.');
      stale = true;
    };
    read({
      title: note ? a.title : 'Remember this?', sub: `${note ? `A note for ${a.folder}` : 'A fact'}${a.thread ? `, from the thread "${a.thread}"` : ''}${a.replaces ? '. It takes the place of the note of that name' : ''}`, text: note ? a.body : a.text, back: from,
      keys: {
        y: { label: 'keeps it', run: () => say(true) },
        n: { label: 'throws it out', run: () => say(false) },
        e: {
          label: 'changes the words first',
          run: async (p) => {
            if (!note) return ask({ title: 'Remember it as', text: a.text, back: p, done: (t) => say(true, t) });
            await edit(a.title, a.body, (t) => say(true, t), p);
          },
        },
      },
    });
  }
  const askRows = (asks) => asks.map((a) => ({ ask: a, label: a.title, note: `for the Brain, ${a.folder}${a.thread ? ` · ${a.thread}` : ''}`, tag: 'wants a yes', hot: true, full: a.body }));
  function facts(q) {
    browse({
      title: 'Memory', q, none: 'Nothing yet. Start a line with # to have something remembered, or press ctrl+n.',
      load: async (w) => {
        const r = await ui.call('facts');
        const kept = r.facts.filter((f) => !f.proposed).length;
        return {
          info: `${kept} fact${kept === 1 ? '' : 's'}, told to every AI${r.shared ? '' : ': off now, in Settings, Kip'}`,
          rows: [...r.facts.filter((f) => f.proposed).map((f) => ({ ask: f, label: f.text, tag: 'wants a yes', hot: true, note: f.thread ?? '', full: f.text })), ...askRows(r.asks), ...r.facts.filter((f) => !f.proposed).map((f) => ({ fact: f, label: f.text, note: ui.ago(f.at), full: f.text }))].filter((x) => has(w, x.full, x.label)),
        };
      },
      enter: (r, p) => (r.ask ? suggestion(r.ask, p) : reword(r.fact, p)),
      keys: {
        n: { label: 'new', need: false, run: (_r, p) => ask({ title: 'What should every AI remember?', about: 'One fact, in a line: how you like things done, where something lives, what never to do.', back: p, done: async (t) => { await ui.call('factadd', { text: t }); back(p); p.msg = word('Remembered.'); } }) },
        d: { label: 'forgets it', sure: 'forgets it', run: async (r, p) => { await (r.ask ? ui.call('keepit', { id: r.ask.id, save: false }) : ui.call('factdrop', { id: r.fact.id })); await p.again(); p.msg = word('Forgotten.'); } },
      },
    });
  }
  const reword = (f, p) => ask({ title: 'Change it', text: f.text, back: p, done: async (t) => { await ui.call('factset', { id: f.id, text: t }); back(p); if (p) p.msg = word('Changed.'); else ui.note(`Remembered now as: ${t}`); } });
  async function memory(arg) {
    const [verb, rest] = [/^\S*/.exec(arg)[0].toLowerCase(), arg.replace(/^\S+\s*/, '')];
    if (verb === 'add' && rest) return remember(rest);
    if (verb === 'list') {
      const r = await ui.call('facts');
      const kept = r.facts.filter((f) => !f.proposed && has(rest, f.text));
      const wait = r.facts.length - r.facts.filter((f) => !f.proposed).length + r.asks.length;
      return ui.say('', ui.paint([['● ', C.accent], ['What every AI is told', C.bold], [r.shared ? '' : '  off now, in Settings, Kip', C.yellow]]), ...(kept.length ? kept.flatMap((f) => ui.lines([[clean(f.text), '']], ui.cols(), [['  ', ''], ['- ', C.dim]])) : [ui.paint([['  Nothing yet.', C.dim]])]), ...(wait ? [ui.paint([[`  ${wait} more want${wait === 1 ? 's' : ''} a yes from you: /memory`, C.yellow]])] : []), '');
    }
    if ((verb === 'forget' || verb === 'edit') && rest) {
      const hit = (await ui.call('facts')).facts.filter((f) => !f.proposed && has(rest, f.text));
      if (!hit.length) return ui.tell(`Nothing I remember has "${cut(rest, 40)}" in it.`);
      // More than one: theirs to pick.
      if (hit.length > 1) return facts(rest);
      if (verb === 'edit') return reword(hit[0]);
      await ui.call('factdrop', { id: hit[0].id });
      return ui.note(`Forgotten: ${hit[0].text}`);
    }
    return facts(verb === 'search' ? rest : arg);
  }

  // ── The Brain ──
  const subOf = (n) => [n.folder, n.by ? `written by ${n.by}${n.thread ? ` in "${n.thread}"` : ''}` : '', n.threads ? `${n.threads} thread${n.threads === 1 ? '' : 's'} read it` : '', n.when ? `a lesson for when ${n.when}` : '', n.gone?.length ? `names files that are gone: ${n.gone.join(', ')}` : ''].filter(Boolean).join(' · ');
  async function openNote(id, from) {
    const n = await ui.call('note', { id });
    const p = read({ title: n.title, sub: subOf(n), text: n.show || '*Empty.*', back: from });
    const put = (x) => {
      Object.assign(n, x);
      Object.assign(p, { title: n.title, sub: subOf(n), text: n.show || '*Empty.*' });
      p.keys = keys();
      ui.draw();
    };
    const keys = () => ({
      e: { label: 'edits', run: async () => { const r = await edit(n.title, n.body, (body) => ui.call('notesave', { id: n.id, body, at: n.at }), p); if (r) put(r); p.msg = word(r ? 'Saved.' : 'Nothing changed.'); } },
      r: { label: 'renames', run: () => ask({ title: 'A new name', about: 'Links to it follow.', text: n.title, back: p, done: async (title) => { const r = await ui.call('notename', { id: n.id, title }); const x = await ui.call('note', { id: r.id }); show(p); put(x); p.msg = word('Renamed.'); } }) },
      ...(n.links.length ? { l: { label: `${n.links.length} link${n.links.length === 1 ? '' : 's'}`, run: () => browse({ title: `Notes "${n.title}" links to`, none: 'None.', back: p, load: (q) => ({ rows: n.links.filter((x) => has(q, x.title)).map((x) => ({ id: x.id, label: x.title, note: x.folder })) }), enter: (r, b) => openNote(r.id, b) }) } } : {}),
      ...(n.versions ? { u: { label: 'the version before', sure: 'puts back what it said before the last change', run: async () => { put(await ui.call('noteback', { id: n.id })); p.msg = word('Put back. u u again undoes that.'); } } } : {}),
      d: { label: 'bins it', sure: 'moves it to the trash folder of the Brain', run: async () => { await ui.call('notedrop', { id: n.id }); back(from); if (from) from.msg = word('Moved to the trash folder.'); } },
    });
    p.keys = keys();
    ui.draw();
  }
  const newNote = (title, from) => {
    const make = async (t) => {
      const { id } = await ui.call('notenew', { ...at(), title: t });
      await openNote(id, from);
      top?.keys?.e && (await on(top, () => top.keys.e.run(top)));
    };
    return title ? make(title) : ask({ title: 'A name for the note', about: 'Your editor opens for the rest.', back: from, done: make });
  };
  function notes(q) {
    browse({
      title: 'The Brain', q, none: 'No notes yet. ctrl+n makes one; /brain save keeps the last reply as one.',
      load: async (w) => {
        const r = await ui.call('notes', { ...at(), q: w });
        return { info: `${r.total} note${r.total === 1 ? '' : 's'}`, rows: [...askRows(r.asks.filter((a) => has(w, a.title, a.body))), ...r.notes.map((n) => ({ id: n.id, label: n.title, note: `${n.folder} · ${ui.ago(n.at)}${n.lesson ? ' · lesson' : ''}${n.threads ? ` · ${n.threads} read it` : ''}`, full: n.about }))] };
      },
      enter: (r, p) => (r.ask ? suggestion(r.ask, p) : openNote(r.id, p)),
      keys: { n: { label: 'new note', need: false, run: (_r, p) => newNote('', p) } },
    });
  }
  async function brain(arg) {
    const m = /^(save|new|search)(?:\s+([\s\S]+))?$/i.exec(arg);
    if (m?.[1].toLowerCase() === 'save') {
      if (!ui.need()) return;
      const r = await ui.call('replynote', { ...at(), title: m[2] ?? '' });
      return ui.note(`Kept in the Brain as "${r.id.split('/').pop()}", under ${r.id.split('/').slice(0, -1).join('/')}.${r.hidden ? ' Something that looked like a key was left out.' : ''}`);
    }
    if (m?.[1].toLowerCase() === 'new') return newNote(m[2]);
    return notes(m ? m[2] : arg);
  }

  // ── Lessons ──
  async function lessons(arg) {
    if (/^now$/i.test(arg)) {
      if (!ui.need()) return;
      ui.tell('Looking back over this thread. Another model reads it, so give it a moment.', 60_000);
      const { message } = await ui.call('learnnow', { thread: ui.tid }).finally(() => ui.tell('', 1));
      return ui.note(message);
    }
    const first = await ui.call('lessons');
    if (!first.on) return ui.note(first.brain ? 'Learning is off. You can turn it on in Kip Agent, on the Brain page, under What it learned.' : 'The Brain is off, and lessons are kept there. You can turn it on in Kip Agent, on the Brain page.');
    const set = (to, w) => async (r, p) => {
      await ui.call('lessonset', { lesson: r.l.lesson, to });
      await p.again();
      p.msg = word(w);
    };
    browse({
      title: 'What it learned', q: arg, none: 'Nothing yet. It looks back when work went wrong and was put right. /lessons now does it for this thread.',
      load: async (q) => {
        const v = await ui.call('lessons');
        return { info: `${v.lessons.length} lesson${v.lessons.length === 1 ? '' : 's'}`, rows: v.lessons.filter((l) => has(q, l.title, l.when)).map((l) => ({ l, tag: STATE[l.state], label: l.title, note: `when ${l.when}`, full: `${standing(l)}${l.because ? `\nLearned because: ${l.because}${l.from ? `, in "${l.from}"` : ''}.` : ''}` })) };
      },
      enter: (r, p) => openNote(r.l.note, p),
      keys: { a: { label: 'always', run: set('always', 'Every thread it fits gets it from now on.') }, o: { label: 'off', run: set('off', 'No thread gets it from now on.') }, t: { label: 'let the trial decide', run: set(null, 'What the work shows decides again.') } },
    });
  }

  // ── Findings ──
  function found(q) {
    browse({
      title: 'Findings', q, none: 'None yet. Threads of this project leave them for each other while they work.',
      load: async (w) => {
        const r = await ui.call('found', { ...at(), q: w });
        return { info: `${clean(r.project)}${r.on ? '' : ' · off now, in Settings'}`, rows: r.list.map((f) => ({ f, label: f.title, note: `${ui.ago(f.at)}${f.who ? ` · ${f.who}` : ''}`, full: f.body })) };
      },
      enter: ({ f }, p) => read({ title: f.title, sub: [f.who, f.files.join(', ')].filter(Boolean).join(' · '), text: f.body, back: p }),
    });
  }

  // ── Past conversations ──
  async function carry(s) {
    const { text } = await ui.call('pastgist', { id: s.id });
    ui.brought = { label: `${s.agent}: ${cut(one(s.title), 40)}`, text };
    ui.closePage();
    ui.note(`The gist of that ${s.agent} conversation goes along with your next message (${text.length} characters: how it began, what you asked, how it ended). /past drop takes it off.`);
  }
  async function bring(s) {
    ui.tell('Bringing it in.', 10_000);
    const r = await ui.call('pastbring', { ...at(), id: s.id });
    ui.closePage();
    ui.tell('', 1);
    await ui.show(r.id, true);
  }
  async function pastOne(s, from) {
    from.msg = word('Reading it…', C.dim);
    ui.draw();
    const r = await ui.call('pastread', { id: s.id });
    from.msg = null;
    if (!r.said.length) throw new Error('Nothing could be read from it.');
    // Left while it was read: it must not come back on screen.
    if (top !== from) return;
    read({
      title: s.title, sub: `${r.agent} · ${new Date(r.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}${r.cwd ? ` · ${r.cwd}` : ''}${r.more ? ' · long: its first message and the newest ones' : ''}`, back: from,
      lines: (w) => r.said.flatMap((m) => (m.role === 'user' ? ['', ...ui.lines([[clean(m.text), C.bold]], w - 2, [['  ❯ ', C.accent]])] : ['', ...ui.markdown(clean(m.text), w - 5).map((l) => `    ${l}`)])),
      keys: { c: { label: 'carries its gist into this chat', run: () => carry(s) }, o: { label: 'carries it on as a thread', run: () => bring(s) } },
    });
  }
  function past(arg) {
    if (/^drop$/i.test(arg)) {
      const had = ui.brought;
      ui.brought = null;
      return ui.tell(had ? 'Nothing goes along now.' : 'Nothing was going along.');
    }
    let all = null;
    browse({
      title: 'Past conversations', q: arg, wait: 500, none: 'No earlier conversations of any coding agent were found on this computer.',
      load: async (q) => {
        const byId = () => new Map(all.map((s) => [s.id, s]));
        all ??= (await ui.call('pastlist')).list;
        const line = (s, x = {}) => ({ s, tag: s.agent, label: s.title, note: `${s.folder ? `${s.folder} · ` : ''}${ui.ago(s.at)}${s.here ? ' · a thread already' : ''}`, full: s.title, ...x });
        if (!q) return { info: `${all.length} with every coding agent here`, rows: all.map((s) => line(s)) };
        const r = await ui.call('pastfind', { q });
        const known = byId();
        const hits = r.hits.map((h) => line(known.get(h.id) ?? { id: h.id, agent: h.agent, title: h.text, folder: h.folder, at: h.at }, { full: `${h.role === 'user' ? 'You' : h.agent}: ${h.text}` }));
        const seen = new Set(hits.map((h) => h.s.id));
        return { info: clean(r.scope), rows: [...hits, ...all.filter((s) => !seen.has(s.id) && has(q, s.title)).map((s) => line(s))] };
      },
      enter: (r, p) => pastOne(r.s, p),
      keys: { g: { label: 'carries its gist into this chat', run: (r) => carry(r.s) } },
    });
  }

  // ── What the thread was given ──
  let uses = { key: '', spans: null };
  let stale = false;
  function status() {
    const spans = [];
    if (ui.brought) spans.push([`with ${ui.brought.label}`, C.accent]);
    if (!ui.tid) return spans;
    // Asked again when a turn starts or ends: only then can it have changed.
    const key = `${ui.tid}${ui.running}`;
    if (key !== uses.key || stale) {
      stale = false;
      uses = { key, spans: uses.key.startsWith(ui.tid) ? uses.spans : null };
      ui.call('mindof', { thread: ui.tid }).then(
        (r) => {
          if (uses.key !== key) return;
          const t = [r.facts ? `${r.facts} fact${r.facts === 1 ? '' : 's'}` : '', r.notes.length ? `${r.notes.length} note${r.notes.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');
          uses.spans = t ? [`knows ${t}`, C.dim] : null;
          ui.draw();
        },
        () => {},
      );
    }
    return uses.spans ? [...spans, uses.spans] : spans;
  }

  return {
    commands: [
      ['memory', 'What every AI is told about you: search, add, change, forget', '[words|add|list|edit|forget]'],
      ['brain', 'Your notes: search, read, write. save keeps the last reply', '[words|new|save]'],
      ['lessons', 'What it learned from earlier work, and whether it helps', '[now]'],
      ['past', 'Old conversations with every coding agent on this computer', '[words|drop]'],
      ['findings', "What this project's threads found out for each other", '[words]'],
    ],
    alias: { notes: 'brain' },
    // /learn and /remember do what they do in the window: at once.
    run: { memory, brain, lessons, past, findings: found, learn: () => lessons('now'), remember: (t) => (t ? remember(t) : facts('')) },
    prefix: { '#': (rest) => (isFact(rest) ? remember(rest) : ui.submit(/\n/.test(rest) && !rest.startsWith('#') ? `# ${rest}` : `#${rest}`)) },
    status,
  };
}
