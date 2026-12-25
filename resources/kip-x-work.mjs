// The terminal chat's bigger jobs: /goal, /review, /checks, /compare, /btw, /tasks, /auto, /agents.
// The app's side of each: electron/cliextra/work.ts.

// ── Words (no terminal needed, so tests read them) ────────────────────────

/** "/goal all tests pass check: npm test tries: 8" → its parts. */
export function goalOf(arg) {
  let text = arg.trim();
  const g = {};
  const n = /\s+tries:\s*(\d+)\s*$/i.exec(text) ?? /(?:^|\s)tries:\s*(\d+)(?=\s+check:)/i.exec(text);
  if (n) {
    g.attempts = Number(n[1]);
    text = `${text.slice(0, n.index)}${text.slice(n.index + n[0].length)}`.trim();
  }
  const c = /(?:^|\s)check:\s*([\s\S]+)$/i.exec(text);
  if (c) {
    g.check = c[1].trim();
    text = text.slice(0, c.index).trim();
  }
  return { text, ...g };
}

/** How a goal stands, in one line. */
export function goalLine(g) {
  if (g.status === 'met') return `Goal met on turn ${g.tries}`;
  if (g.status === 'gaveUp') return `Goal not met after ${g.tries} ${g.tries === 1 ? 'turn' : 'turns'}`;
  return `Goal ${g.status === 'paused' ? 'paused, ' : ''}turn ${g.tries} of ${g.attempts}`;
}

/** The picked findings as one message to the thread that made the change, in file order: the window's words for the same. */
export function findingsMessage(list) {
  const all = [...list].sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  const parts = all.map((f, i) => {
    const code = (f.code ?? '').trimEnd();
    return `${i + 1}. \`${f.path}:${f.line}\`\n${code.trim() ? `> ${code.length > 240 ? `${code.slice(0, 240)}…` : code}` : '> (a blank line)'}\n[review, ${f.severity}] ${f.text.trim()}`;
  });
  return `${all.length === 1 ? 'I have a comment on the changes. Look into it:' : `I have ${all.length} comments on the changes. Look into each one:`}\n\n${parts.join('\n\n')}`;
}

/** What /auto was asked: a thing to do with one of them, or a new one in words (Kip makes it). */
export function autoAsk(arg, list) {
  const m = /^(run|stop|on|off)\s+(.+)$/i.exec(arg.trim());
  const find = (q) => {
    const w = q.trim().toLowerCase();
    return list.find((a) => a.name.toLowerCase() === w) ?? list.find((a) => a.name.toLowerCase().includes(w));
  };
  const hit = m && find(m[2]);
  if (hit) return { do: m[1].toLowerCase(), a: hit };
  const named = list.find((a) => a.name.toLowerCase() === arg.trim().toLowerCase());
  return named ? { a: named } : { make: arg.trim() };
}

/** When something is due, as short as it can be said: "in 12 min", "14:30", "Fri 08:30". */
export function due(t, now = Date.now()) {
  const m = Math.round((t - now) / 60_000);
  if (m < 1) return 'now';
  if (m < 60) return `in ${m} min`;
  const d = new Date(t);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (d.toDateString() === new Date(now).toDateString()) return time;
  return t - now < 6 * 86_400_000 ? `${d.toLocaleDateString([], { weekday: 'short' })} ${time}` : `${d.toLocaleDateString([], { day: 'numeric', month: 'short' })} ${time}`;
}

const secs = (ms) => (ms < 9950 ? `${(ms / 1000).toFixed(1)}s` : ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`);
const one = (s) => s.replace(/\s*\n\s*/g, ' ').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export default (ui) => {
  const { call, say, note, tell, paint, clean, cut, lines, C } = ui;
  const p = (t, s = '') => paint([[t, s]]);
  const head = (t, more = '') => paint([['● ', C.accent], [cut(clean(t), ui.cols() - 4 - Math.min(40, more.length)), C.bold], [more ? `  ${cut(clean(more), 38)}` : '', C.dim]]);
  const para = (t, style = '', first = '  ') => lines([[clean(t), style]], ui.cols(), [[first, style === C.dim ? C.dim : '']], [[' '.repeat(first.length), '']]);
  const fail = (e) => say(...para(e.message, C.red, '✗ '), '');
  /** Something the app may first ask the person about in its own window. */
  async function slow(work, doing) {
    tell(doing, 60_000);
    const t = setTimeout(() => tell(`${doing} If Kip Agent shows a question, answer it there.`, 600_000), 6000);
    try {
      return await work;
    } finally {
      clearTimeout(t);
      tell('', 1);
    }
  }
  const fresh = () => ({ cwd: ui.cwd, pick: ui.draft, mode: ui.draft.mode, effort: ui.draft.effort, worktree: ui.worktree });
  const anAi = () => ui.draft.provider || (tell('No AI is set up yet. /open shows Kip Agent: Settings, Models.', 5000), false);
  /** This thread, or a new one in this folder. */
  async function thread() {
    if (ui.tid) return ui.tid;
    if (!anAi()) return null;
    const { id } = await call('begin', fresh());
    await ui.show(id);
    return id;
  }

  // ── /goal ──
  function goalLines(g) {
    return [
      head(goalLine(g)), ...para(g.text),
      ...(g.check ? para(`Checked by: ${g.check}`, C.dim) : [p('  The AI says when it is met.', C.dim)]),
      ...(g.note ? para(g.note, g.status === 'on' ? C.dim : C.yellow) : []),
    ];
  }
  async function setGoal(g) {
    const id = await thread();
    if (!id) return;
    await slow(call('goal', { thread: id, do: 'set', ...g }), 'Setting the goal.');
    note(`Goal set. It keeps going until ${g.check ? `\`${g.check}\` passes` : 'it says the goal is met'}, or its turns run out. /goal shows it, esc pauses it.`);
  }
  async function goal(arg) {
    const g = ui.meta?.goal;
    const word = arg.toLowerCase();
    if (/^(pause|resume|clear|off|stop)$/.test(word)) {
      if (!g) return tell('This thread has no goal.');
      const what = word === 'off' ? 'clear' : word === 'stop' ? 'pause' : word;
      if (what === 'pause' && g.status !== 'on') return tell('The goal is not going.');
      if (what === 'resume' && (g.status === 'on' || g.status === 'met')) return tell(g.status === 'on' ? 'The goal is going already.' : 'The goal is met.');
      await slow(call('goal', { thread: ui.tid, do: what }), 'One moment.');
      return tell({ pause: 'Goal paused. What it is doing now still finishes; /goal resume carries on.', resume: 'Carrying on toward the goal.', clear: 'Goal cleared.' }[what], 5000);
    }
    if (!arg) {
      const words = { label: g ? 'Set another' : 'Say what done looks like', value: 'new', ask: true, must: true };
      if (g) say('', ...goalLines(g), '');
      return ui.open({
        title: g ? 'This goal' : 'A goal: it keeps taking turns until this is true',
        options: [...(g?.status === 'on' ? [{ label: 'Pause it', value: 'pause' }] : g && g.status !== 'met' ? [{ label: g.status === 'gaveUp' ? 'Give it its turns again' : 'Carry on', value: 'resume' }] : []), ...(g ? [{ label: 'Clear it', value: 'clear' }] : []), words],
        done: (v, t) => void goal(v === 'new' ? t : v).catch(fail),
      });
    }
    const want = goalOf(arg);
    if (!want.text) return tell('Say what done looks like: /goal and the words, then check: and a command if one can tell.', 5000);
    if (want.check) return setGoal(want);
    const { commands } = await call('checks', { thread: ui.tid || undefined, cwd: ui.cwd });
    ui.open({
      title: 'How does it know the goal is met?',
      options: [...commands.map((c) => ({ label: c, note: 'done when this passes', value: c })), { label: 'The AI says so', value: '' }, { label: 'Another command', note: 'done when it ends with 0', value: 'own', ask: true, must: true }],
      done: (v, t) => void setGoal({ ...want, check: (v === 'own' ? t : v) || undefined }).catch(fail),
    });
  }

  // ── /review ──
  const SEV = { high: C.red, medium: C.yellow, low: C.dim };
  const going = new Map(); // thread → since when its review runs
  let last = null; // the findings on screen: { tid, findings }
  function pickFindings(r) {
    if (!r.findings.length) return tell('The last review found nothing.');
    ui.open({
      title: 'Which findings go back to the thread?', multi: true,
      options: r.findings.map((f) => ({ label: `${f.path}:${f.line}`, note: `${f.severity} · ${one(f.text)}`, value: f })),
      done: (list) => list.length ? void call('say', { thread: r.tid, text: findingsMessage(list) }).then(() => tell(`${count(list.length, 'finding')} sent.`)).catch(fail) : tell('Nothing ticked, nothing sent. /review send opens this again.', 4000),
    });
  }
  async function watch(id) {
    going.set(id, Date.now());
    try {
      for (;;) {
        await sleep(700);
        const r = await call('review', { thread: id });
        if (r.going) continue;
        if (!r.last) return note('The review ended without an answer.');
        const found = { tid: id, findings: r.last.findings };
        const here = id === ui.tid;
        if (here) last = found;
        say('', head(here ? 'Review' : 'Review of another thread'), ...para(r.last.note, C.dim));
        if (r.last.tour?.length) say(p('  What changed, in the order to read it:', C.dim), ...r.last.tour.flatMap((t) => para(`${t.path}: ${t.text}`, C.dim, '    ')));
        r.last.findings.forEach((f, i) => say('', ...lines([[`${f.severity}  `, SEV[f.severity]], [clean(`${f.path}:${f.line}`), C.accent2]], ui.cols(), [[`  ${i + 1}. `, C.dim]]), ...(f.code.trim() ? [p(`     ${cut(clean(f.code).trim(), ui.cols() - 7)}`, C.dim)] : []), ...para(f.text, '', '     ')));
        say('');
        if (!here || !found.findings.length) return;
        // Never over something the person is typing or answering.
        if (ui.busy || ui.running) note('/review send picks which of these go back to the thread.');
        else pickFindings(found);
        return;
      }
    } finally {
      going.delete(id);
    }
  }
  async function startReview(scope) {
    const id = ui.tid;
    await slow(call('review', { thread: id, do: 'start', scope }), 'Reading the changes.');
    note('Another reader looks at it now, in a thread of its own that can change nothing. You can go on working here.');
    void watch(id).catch(fail);
  }
  async function review(arg) {
    const id = await thread();
    if (!id) return;
    const w = arg.toLowerCase();
    if (w === 'stop') return going.has(id) ? (await call('review', { thread: id, do: 'stop' }), tell('Stopping the review.')) : tell('No review is going.');
    if (w === 'send') {
      if (last?.tid !== id) {
        const r = (await call('review', { thread: id })).last;
        last = r && { tid: id, findings: r.findings };
      }
      return last ? pickFindings(last) : tell('No review of this thread yet. /review starts one.');
    }
    if (going.has(id)) return tell('A review is going. /review stop ends it.');
    const scope = { last: 'turn', turn: 'turn', branch: 'branch', changes: 'uncommitted', uncommitted: 'uncommitted' }[w];
    if (scope) return startReview(scope);
    if (arg) return tell('/review last, /review changes, /review branch, /review send or /review stop.', 5000);
    ui.open({
      title: 'Review what?',
      options: [{ label: 'What is not committed yet', value: 'uncommitted' }, { label: 'What the last turn changed', value: 'turn' }, { label: 'Everything on this branch', value: 'branch' }],
      done: (v) => void startReview(v).catch(fail),
    });
  }

  // ── /checks ──
  let checking = null;
  async function runChecks(only) {
    const where = { thread: ui.tid || undefined, cwd: ui.cwd };
    let r = await call('checks', { ...where, do: 'run', only });
    let had = 0;
    say('');
    try {
      for (;;) {
        for (const s of r.job.steps.slice(had)) {
          const out = clean(s.output).split('\n').filter((l, i, a) => l.trim() || (i && a[i - 1].trim()));
          const max = s.ok ? 6 : 40;
          say(paint([['● ', s.ok ? C.green : C.red], [cut(clean(s.command), ui.cols() - 24), C.bold], [`  ${s.ok ? 'passed' : 'did not pass'}, ${secs(s.ms)}`, C.dim]]), ...(out.length > max ? [p(`    … ${out.length - max} earlier lines`, C.dim)] : []), ...out.slice(-max).map((l) => p(`    ${cut(l, ui.cols() - 5)}`, s.ok ? C.dim : '')), '');
        }
        had = r.job.steps.length;
        if (r.job.done) break;
        checking = { command: r.job.commands[had] ?? '', at: Date.now() - r.job.now };
        ui.draw();
        await sleep(300);
        r = await call('checks', where);
      }
    } finally {
      checking = null;
      ui.draw();
    }
    const bad = r.job.steps.find((s) => !s.ok);
    const left = r.job.commands.length - had;
    if (left) note(`${count(left, 'check')} after it did not run.`);
    if (!bad || bad.output.trim().endsWith('Stopped.')) return;
    if (!ui.tid) return;
    if (ui.busy || ui.running) return note('/checks fix sends this to the AI.');
    ui.open({ title: 'Send it to the AI to fix?', options: [{ label: 'Yes', value: true }, { label: 'No', value: false }], done: (v) => v && void call('checks', { ...where, do: 'fix' }).catch(fail) });
  }
  async function checks(arg) {
    const where = { thread: ui.tid || undefined, cwd: ui.cwd };
    if (arg === 'stop') return checking ? (await call('checks', { ...where, do: 'stop' }), tell('Stopping them.')) : tell('No checks are running.');
    if (arg === 'fix') return ui.need() && void (await call('checks', { ...where, do: 'fix' }));
    if (checking) return tell('Checks are running. /checks stop ends them.');
    const c = await call('checks', where);
    if (!c.commands.length) return note('No checks for this folder: no test or type check was found in it. You can name your own in Kip Agent, on the project\'s settings.');
    const how = c.set ? (c.auto ? `They also run by themselves after a turn that changed files, and a failure goes back to the AI up to ${count(c.tries, 'time')}.` : 'They do not run by themselves.') : 'Found in this folder. To have them run after every turn, turn them on in Kip Agent.';
    ui.open({
      title: 'The checks of this project', body: para(how, C.dim),
      options: [...(c.commands.length > 1 ? [{ label: 'Run them all', note: 'stops at the first that does not pass', value: null }] : []), ...c.commands.map((x, i) => ({ label: x, value: i }))],
      done: (v) => void runChecks(v ?? undefined).catch(fail),
    });
  }

  // ── /compare ──
  const STATE = { working: ['working', C.accent], needs: ['needs you', C.yellow], done: ['done', C.green], failed: ['failed', C.red], idle: ['not started', C.dim] };
  const letter = (n) => String.fromCharCode(64 + n);
  function comparePage(set, shared) {
    let v = null;
    let at = 0;
    let files = null;
    let off = false;
    let view = null; // a list of files, or one diff: { title, ls, top }
    let sure = false;
    let bad = '';
    const load = async () => {
      while (!off) {
        try {
          v = await call('compare', { set });
          const busy = v.copies.some((c) => c.state === 'working' || c.state === 'needs');
          if (!busy && !shared && !files) files = await call('compare', { set, do: 'files' });
          if (busy) files = null;
          bad = '';
        } catch (e) {
          bad = e.message;
        }
        ui.draw();
        await sleep(800);
      }
    };
    void load();
    const mine = (id) => files?.files.filter((f) => f.by[id]) ?? [];
    ui.page({
      every: 1000,
      closed: () => (off = true),
      draw(w, h) {
        if (view) return [head(view.title), '', ...view.ls.slice(view.top, view.top + h - 4), ...Array(Math.max(0, h - 4 - (view.ls.length - view.top))).fill(''), '', p(cut('  up and down move, left goes back, esc leaves', w), C.dim)].slice(0, h);
        const ls = [head('Compare', v ? one(v.text) : ''), ''];
        if (bad) ls.push(...para(bad, C.red));
        const room = Math.max(1, Math.floor((h - 7) / (v?.copies.length || 1)) - 3);
        for (const [i, c] of (v?.copies ?? []).entries()) {
          const on = i === at;
          const [word, col] = STATE[c.state];
          const f = mine(c.id);
          const did = [c.ms && c.state !== 'working' ? secs(c.ms) : '', c.costUsd > 0 ? `$${c.costUsd.toFixed(c.costUsd < 0.1 ? 3 : 2)}` : '', files ? (f.length ? `${count(f.length, 'file')} +${f.reduce((n, x) => n + x.by[c.id].added, 0)} -${f.reduce((n, x) => n + x.by[c.id].removed, 0)}` : 'no files changed') : '', c.settled ? 'put away' : ''].filter(Boolean).join(' · ');
          ls.push(paint([[on ? '❯ ' : '  ', C.accent], [`${letter(c.n)} `, C.dim], [cut(clean(c.name), Math.max(8, w - 40)), on ? `${C.bold};${C.accent}` : C.bold], [`  ${word}`, col], [did ? cut(`  ${did}`, 34) : "", C.dim]]));
          const body = c.error ? para(c.error, C.red, '    ') : c.state === 'working' && c.line ? [p(`    ${cut(clean(one(c.line)), w - 5)}`, C.dim)] : [];
          const said = clean(c.said).trim() ? lines([[clean(c.said).trim().replace(/\n{2,}/g, '\n'), on ? '' : C.dim]], w, [['    ', '']]) : [];
          ls.push(...body.slice(0, 2), ...(c.state === 'working' ? said.slice(-room) : said.slice(0, room)), '');
        }
        const foot = sure ? 'k again keeps this one and puts the others away (their branches stay), any other key goes back' : `enter opens it${shared ? '' : ', d its changes'}, k keeps it, esc leaves (they work on)`;
        return [...ls.slice(0, h - 2), ...Array(Math.max(0, h - 2 - ls.length)).fill(''), ...(shared ? [p(cut('  No git here, so they all work in the one folder.', w), C.yellow)] : ['']), p(cut(`  ${foot}`, w), sure ? C.yellow : C.dim)].slice(-h);
      },
      key(k) {
        if (view) {
          const max = Math.max(0, view.ls.length - 4);
          if (k.name === 'left' || k.name === 'backspace') view = view.back ?? null;
          else if (view.pick && (k.name === 'up' || k.name === 'down')) view.move(k.name === 'up' ? -1 : 1);
          else if (view.pick && k.name === 'enter') view.pick();
          else if (k.name === 'up') view.top = Math.max(0, view.top - 1);
          else if (k.name === 'down') view.top = Math.min(max, view.top + 1);
          else if (k.name === 'pageup') view.top = Math.max(0, view.top - 15);
          else if (k.name === 'pagedown' || k.text === ' ') view.top = Math.min(max, view.top + 15);
          else return false;
          return true;
        }
        const n = v?.copies.length ?? 0;
        const c = v?.copies[at];
        const again = sure;
        sure = false;
        if (!c) return false;
        if (k.name === 'up' || k.name === 'down') at = (at + (k.name === 'up' ? -1 : 1) + n) % n;
        else if (/^[a-d]$/i.test(k.text ?? '') && k.text !== 'd' && k.text.toUpperCase().charCodeAt(0) - 65 < n) at = k.text.toUpperCase().charCodeAt(0) - 65;
        else if (k.name === 'enter') {
          ui.closePage();
          void ui.show(c.id, true).then(() => note('This is one of the compared threads. /compare shows them side by side again.'));
        } else if (k.text === 'd' && !shared) {
          if (!files) return tell('Its changes show when they have all finished.'), true;
          const list = mine(c.id);
          if (!list.length) return true;
          let i = 0;
          const row = () => list.map((f, j) => paint([[j === i ? '  ❯ ' : '    ', C.accent], [cut(clean(f.path), ui.cols() - 24), j === i ? C.bold : ''], [`  +${f.by[c.id].added}`, C.green], [` -${f.by[c.id].removed}`, C.red]]));
          const mineView = {
            title: `${letter(c.n)}  ${c.name}: ${count(list.length, 'changed file')}`, ls: row(), top: 0,
            move(d) {
              i = (i + d + list.length) % list.length;
              this.ls = row();
              this.top = Math.max(0, i - 10);
            },
            pick() {
              const f = list[i];
              void call('compare', { set, do: 'diff', copy: c.id, file: f.path }).then(({ text }) => {
                const ls = clean(text).split('\n').filter((l) => !/^(diff --git|index |--- |\+\+\+ )/.test(l)).slice(0, 3000);
                view = { title: f.path, top: 0, back: mineView, ls: ls.map((l) => p(`  ${cut(l, ui.cols() - 3)}`, l[0] === '+' ? C.green : l[0] === '-' ? C.red : l.startsWith('@@') ? C.cyan : C.dim)) };
                ui.draw();
              }, (e) => (bad = e.message));
            },
          };
          view = mineView;
        } else if (k.text === 'k') {
          if (!again) return (sure = true);
          ui.closePage();
          void call('compare', { set, do: 'keep', copy: c.id }).then(async (r) => {
            await ui.show(c.id, true);
            note(`${letter(c.n)}, ${c.name}, is kept.${r.branch ? ` Its work is on the branch ${r.branch}, in ${r.path}: ask it to commit and merge when you are happy with it.` : ''} The others are put away in Kip Agent.${r.notes.length ? ` ${r.notes.join(' ')}` : ''}`);
          }).catch(fail);
        } else return false;
        return true;
      },
    });
  }
  async function compare(arg) {
    if (!arg) {
      if (ui.meta?.compare) return comparePage(ui.meta.compare, !ui.meta.branch);
      const { sets } = await call('compared', { cwd: ui.cwd });
      const open = sets.filter((s) => !s.settled);
      if (!open.length) return tell('Say the task: /compare and what you want done. Two to four AIs do it at once.', 5000);
      return ui.open({ title: 'Compared before in this folder', search: 'Type to search', options: open.map((s) => ({ label: s.title, note: `${ui.ago(s.at)} · ${s.ais.join(', ')}`, value: s.id })), done: (v) => comparePage(v, false) });
    }
    if (!ui.tid && !anAi()) return;
    if (ui.meta?.isKip) return tell('Compare starts in a folder, not with Kip. /new first.', 4000);
    const { ais } = await call('menu');
    // The one in use comes first, then the rest of its AI's models: the others may cost money the person did not mean to spend.
    const now = { provider: ui.meta?.provider ?? ui.draft.provider, model: ui.meta?.model ?? ui.draft.model };
    const near = (v) => (v === `${now.provider}::${now.model}` ? 0 : v.startsWith(`${now.provider}::`) ? 1 : 2);
    const rows = ais.flatMap((a) => (a.models.length ? a.models : [{ id: '', name: a.name, note: 'the model it picks itself' }]).map((m) => ({ label: m.name, note: m.id ? `${a.name}${m.note ? ` · ${m.note}` : ''}` : m.note, value: `${a.id}::${m.id}` }))).sort((a, b) => near(a.value) - near(b.value));
    if (rows.length < 2) return tell('Compare needs two AIs or models. Add another in Kip Agent: Settings, Models.', 5000);
    const start = async (picks) => {
      if (picks.length < 2 || picks.length > 4) return tell('Tick two to four of them. /compare again.', 4000);
      const r = await slow(call('compare', { do: 'start', thread: ui.tid || undefined, ...fresh(), worktree: false, text: arg, picks }), 'Making a copy for each.');
      for (const e of r.errors) note(e, C.yellow);
      comparePage(r.set, r.shared);
    };
    ui.open({ title: 'Which AIs? Two to four, each in its own copy. Each is billed on its own.', multi: true, options: rows, done: (v) => void start(v).catch(fail) });
  }

  // ── /btw ──
  async function btw(arg) {
    if (!arg) return tell('/btw and a question. The thread is not stopped and does not hear of it.', 4000);
    if (!ui.need()) return;
    const { id } = await call('btw', { thread: ui.tid, text: arg });
    let open = true;
    let text = '';
    let state = 'Thinking';
    let over = false;
    let top = null; // null: follows the end
    const at = Date.now();
    const body = () => (text ? ui.markdown(text, ui.cols() - 4).map((l) => `  ${l}`) : []);
    const drop = () => call('btwdrop', { thread: id }).catch(() => {});
    const keepIt = () => {
      say('', paint([['btw ', C.dim], [cut(clean(one(arg)), ui.cols() - 6), C.bold]]), ...body(), '');
      void drop();
    };
    ui.page({
      every: 500,
      closed() {
        open = false;
        if (over) keepIt();
        else note('The side question is still being answered. It shows here when it is done.');
      },
      draw(w, h) {
        const q = lines([[clean(arg), C.bold]], w, [['❯ ', C.accent]]).slice(0, 5);
        const b = body();
        const room = Math.max(1, h - q.length - 4);
        const max = Math.max(0, b.length - room);
        if (top !== null && top >= max) top = null;
        const from = top ?? (over ? 0 : max);
        const see = b.slice(from, from + room);
        return ['', ...q, '', ...see, ...Array(Math.max(0, room - see.length)).fill(''), p(cut(over ? `  ${b.length > room ? `${Math.min(b.length, from + room)} of ${b.length} lines, up and down move, ` : ''}esc goes back to the thread` : `  ${state}, ${ui.took(Math.floor((Date.now() - at) / 1000))}. The thread goes on meanwhile. Esc goes back to it`, w), C.dim)].slice(0, h);
      },
      key(k) {
        const h = Math.max(4, ui.rows() - 8);
        const n = body().length;
        const d = { up: -1, down: 1, pageup: -h, pagedown: h }[k.name] ?? 0;
        if (!d) return false;
        top = Math.max(0, Math.min(n, (top ?? (over ? 0 : Math.max(0, n - h))) + d));
        return true;
      },
    });
    void (async () => {
      let tag = '';
      let begun = false;
      while (!over) {
        const v = await call('view', { thread: id, from: 0, tag });
        tag = v.tag;
        // After the copy of the thread comes the question, then its answer.
        const from = v.items.map((i) => i.kind).lastIndexOf('user');
        const asked = from >= 0 && clean(v.items[from].text).startsWith(clean(arg).slice(0, 60));
        const mine = asked ? v.items.slice(from + 1) : [];
        text = mine.filter((i) => i.kind === 'text' && !i.sub).map((i) => clean(i.text)).join('\n\n');
        const tool = [...mine].reverse().find((i) => i.kind === 'tool' && i.status === 'running');
        const waits = mine.some((i) => i.status === 'pending' && i.kind !== 'tool');
        state = waits ? 'It asks something: answer it in Kip Agent' : tool ? cut(clean(tool.line), 40) : text ? 'Writing' : 'Thinking';
        begun ||= v.running;
        const res = mine.find((i) => i.kind === 'result');
        if (res || (begun && !v.running && asked)) {
          const why = mine.find((i) => i.kind === 'notice' && i.level === 'error')?.text;
          if (!text.trim()) text = clean(res?.error || why || 'It gave no answer.');
          over = true;
        }
        ui.draw();
      }
      if (!open) keepIt();
    })().catch((e) => {
      over = true;
      text ||= clean(e.message);
      if (open) ui.draw();
    });
  }

  // ── /tasks ──
  async function tasks() {
    if (!ui.need()) return;
    const list = ui.meta?.tasks ?? [];
    if (!list.length) return tell('Nothing is running in the background of this thread. An AI that does not say what it leaves running shows nothing here.', 5000);
    const show = (t) => {
      let r = null;
      let off = false;
      let said = '';
      let top = null;
      const acp = t.type === 'acp_command';
      let sure = false;
      void (async () => {
        while (!off) {
          try {
            const now = await call('task', { thread: ui.tid, id: t.id });
            // What it printed stays on screen once it is over.
            r = now.output === null && r ? { ...r, live: now.live } : now;
          } catch (e) {
            said = e.message;
          }
          ui.draw();
          if (r && !r.live) return;
          await sleep(1000);
        }
      })();
      ui.page({
        every: 1000,
        closed: () => (off = true),
        draw(w, h) {
          const out = r?.output ? clean(r.output).replace(/\n+$/, '').split('\n') : [];
          const room = h - 5;
          const max = Math.max(0, out.length - room);
          if (top !== null && top >= max) top = null;
          const see = out.slice(top ?? max, (top ?? max) + room);
          const words = !r ? 'Reading' : r.output === null ? 'This AI does not show what it prints' : !out.length ? 'It has printed nothing yet' : r.truncated ? 'The end of what it printed' : '';
          const foot = sure ? 's again closes the agent, and with it everything it left running. Your next message opens it again.' : `${r && !r.live ? 'It is over, ' : `${said ? `${clean(said)} ` : ''}s stops it, `}esc goes back`;
          return [head(t.description || t.type, r ? (r.live ? 'running' : 'over') : ''), p(`  ${words}`, C.dim), '', ...see.map((l) => `  ${cut(l, w - 3)}`), ...Array(Math.max(0, room - see.length)).fill(''), '', p(cut(`  ${foot}`, w), sure ? C.yellow : C.dim)].slice(0, h);
        },
        key(k) {
          const again = sure;
          sure = false;
          const room = Math.max(4, ui.rows() - 6);
          const d = { up: -1, down: 1, pageup: -room, pagedown: room }[k.name];
          if (d) {
            const n = Math.max(0, (r?.output ?? '').split('\n').length - room);
            top = Math.max(0, (top ?? n) + d);
          } else if (k.text === 's' && r?.live) {
            // Over ACP one command cannot be stopped alone.
            if (acp && !again) return (sure = true);
            said = 'Stopping it.';
            void call('task', { thread: ui.tid, id: t.id, do: 'stop' }).then((x) => (said = x.ok ? 'Stopping it.' : 'It could not be stopped.'), (e) => (said = e.message));
          } else return false;
          return true;
        },
      });
    };
    ui.open({ title: `${count(list.length, 'thing')} running in the background`, options: list.map((t) => ({ label: one(t.description || t.type), note: { local_bash: 'command', acp_command: 'command', local_agent: t.agent ?? 'helper', monitor: 'monitor' }[t.type] ?? t.type, value: t })), done: show });
  }

  // ── /auto ──
  const autoNote = (a) => [a.live ? 'running now' : !a.on ? 'off' : a.next ? `next ${due(a.next)}` : 'on', a.when, a.last ? `last ran ${ui.ago(a.last.at)}: ${a.last.status}` : 'never run', a.folder].filter(Boolean).join(' · ');
  async function doAuto(what, a) {
    if (what === 'thread') return ui.show(a.last.thread, true);
    const r = await slow(call('auto', { id: a.id, do: what }), 'One moment.');
    tell({ run: `${r.name} is running. /auto shows how it goes.`, stop: 'Stopped.', on: `On.${r.next ? ` Next ${due(r.next)}.` : ''}`, off: 'Off. It runs only by hand now.' }[what], 5000);
  }
  function oneAuto(a) {
    ui.open({
      title: a.name, body: [...para(autoNote(a), C.dim), ...(a.last?.note ? para(a.last.note, C.dim) : [])],
      options: [a.live ? { label: 'Stop this run', value: 'stop' } : { label: 'Run it now', value: 'run' }, a.on ? { label: 'Turn it off', value: 'off' } : { label: 'Turn it on', value: 'on' }, ...(a.last?.thread ? [{ label: 'Show its last run', value: 'thread' }] : [])],
      done: (v) => void doAuto(v, a).catch(fail),
    });
  }
  async function auto(arg) {
    const { list } = await call('autos');
    if (arg) {
      const x = autoAsk(arg, list);
      if (x.make) return ui.command(`/kip Make an automation: ${x.make}`);
      return x.do ? doAuto(x.do, x.a) : oneAuto(x.a);
    }
    ui.open({
      title: list.length ? 'Automations' : 'No automations yet', options: [...list.map((a) => ({ label: a.name, note: autoNote(a), value: a })), { label: 'Make a new one', note: 'say it in words and Kip sets it up', value: null, ask: true, must: true }],
      done: (a, t) => (a ? oneAuto(a) : void ui.command(`/kip Make an automation: ${t}`).catch(fail)),
    });
  }

  // ── /agents ──
  async function agents(arg) {
    const { list } = await call('agents');
    if (!list.length) return note('No saved agents yet. One is a name, instructions and maybe a model of its own; you make them in Kip Agent, on the Agents page.');
    const start = async (a, task) => {
      if (!anAi()) return;
      const r = await call('agent', { ...fresh(), as: a.id });
      await ui.show(r.id, true);
      note(`A new thread as ${r.name}.${r.note ? ` ${r.note}` : ''}`);
      if (task) return ui.submit(task);
      if (r.starter && !ui.box.text) {
        ui.box.set(clean(r.starter));
        ui.draw();
      }
    };
    if (arg) {
      const low = arg.toLowerCase();
      const hit = [...list].sort((a, b) => b.name.length - a.name.length).find((a) => low === a.name.toLowerCase() || low.startsWith(`${a.name.toLowerCase()} `));
      if (hit) return start(hit, arg.slice(hit.name.length).trim());
      const near = ui.matches(list, arg, (a) => a.name)[0];
      if (!near) return tell(`No saved agent called "${arg}". /agents lists them.`);
      return start(near, '');
    }
    ui.open({ title: 'Start a thread as', search: 'Type to search', options: list.map((a) => ({ label: a.name, note: [a.about, a.model].filter(Boolean).join(' · '), value: a })), done: (a) => void start(a, '').catch(fail) });
  }

  return {
    commands: [
      ['goal', 'Keep going until this is true', '[what done looks like]'],
      ['review', 'Have a second reader look at what changed', '[last|changes|branch|send|stop]'],
      ['checks', "Run the project's own checks now", '[stop|fix]'],
      ['compare', 'The same task on two to four AIs at once', '[task]'],
      ['btw', 'Ask on the side, without stopping the thread', '<question>'],
      ['tasks', 'What it left running in the background'],
      ['auto', 'Your automations, or a new one in words', '[words]'],
      ['agents', 'Start a thread as one of your saved agents', '[name] [task]'],
    ],
    alias: { automations: 'auto', agent: 'agents', check: 'checks', side: 'btw', jobs: 'tasks', bashes: 'tasks' },
    run: { goal, review, checks, compare, btw, tasks, auto, agents },
    status() {
      const s = [];
      const g = ui.meta?.goal;
      if (g && g.status !== 'met') s.push([goalLine(g), g.status === 'on' ? C.accent : C.yellow]);
      if (checking || ui.meta?.checking?.status === 'running') s.push([checking ? `checking, ${ui.took(Math.floor((Date.now() - checking.at) / 1000))}` : 'running the checks', C.accent]);
      if (going.has(ui.tid)) s.push([`reviewing, ${ui.took(Math.floor((Date.now() - going.get(ui.tid)) / 1000))}`, C.accent]);
      if (ui.meta?.tasks?.length) s.push([`${ui.meta.tasks.length} in background: /tasks`, C.dim]);
      if (ui.meta?.as) s.push([clean(ui.meta.as), C.dim]);
      return s;
    },
  };
};
