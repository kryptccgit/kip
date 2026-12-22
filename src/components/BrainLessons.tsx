import { useEffect, useRef, useState } from 'react';
import type { BrainNote } from '@shared/brain';
import type { LearnView, LessonState, LessonView, Side } from '@shared/learn';
import { lines, spent, type Route } from '@shared/routes';
import { cls, timeAgo } from '../lib/format';
import { useApp } from '../state/store';
import { BTN } from './settings/parts';
import { Toggle } from './ui';

// What it learned: the lessons written by looking back at finished work, and whether each one helps (electron/learn.ts).
// Every figure here is counted from the person's own threads.

const STATE: Record<LessonState, { label: string; note: string; tone: string }> = {
  trying: { label: 'On trial', note: 'Two threads in three that fit get it; the rest do without, to compare.', tone: 'bg-white/[0.08] text-white/70' },
  helps: { label: 'Helps', note: 'Threads that had it needed putting right less. Every one that fits gets it.', tone: 'bg-emerald-400/15 text-emerald-300' },
  faster: { label: 'Saves work', note: 'Threads that had it took at least a quarter fewer tool calls.', tone: 'bg-emerald-400/15 text-emerald-300' },
  same: { label: 'No difference', note: 'Threads did as well without it, so it is not sent any more. Agents can still look it up.', tone: 'bg-white/[0.06] text-white/45' },
  worse: { label: 'Made it worse', note: 'Threads that had it needed putting right more, so it is not sent any more.', tone: 'bg-rose-400/15 text-rose-300' },
  always: { label: 'Always used', note: 'You said so. It is not rewritten or tested.', tone: 'bg-krypt-purple/25 text-violet-200' },
  off: { label: 'Stopped', note: 'You stopped it.', tone: 'bg-white/[0.06] text-white/45' },
};

const went = (s: Side): string => (s.n ? `${s.n - s.rough} of ${s.n} went right first time, ${s.tools} tool ${s.tools === 1 ? 'call' : 'calls'} in the middle one` : 'none yet');

function Row({ l, go, set }: { l: LessonView; go: (id: string) => void; set: (to: 'always' | 'off' | null) => void }) {
  const st = STATE[l.state];
  const toast = useApp((s) => s.toast);
  const mine = l.state === 'always' || l.state === 'off';
  return (
    <div data-lesson={l.lesson} data-state={l.state} className="border-b border-white/[0.06] py-4">
      <div className="flex items-center gap-2.5">
        <button className="min-w-0 truncate text-left text-[15px] font-semibold text-white hover:text-white/80" onClick={() => go(l.note)}>
          {l.title}
        </button>
        <span title={st.note} className={cls('shrink-0 rounded-md px-2 py-0.5 text-[11px] font-semibold', st.tone)}>
          {st.label}
        </span>
      </div>
      <div className="mt-0.5 text-[13px] text-white/55">For {l.when}</div>
      <dl className="mt-2 grid max-w-xl grid-cols-[7rem_1fr] gap-x-3 gap-y-0.5 text-xs">
        <dt className="text-white/45">With it</dt>
        <dd className="text-white/80">{went(l.given)}</dd>
        <dt className="text-white/45">Without it</dt>
        <dd className="text-white/80">{went(l.held)}</dd>
        <dt className="text-white/45">Learned from</dt>
        <dd className="truncate text-white/60">
          {l.because ?? 'a thread'}
          {l.from ? `, in "${l.from}"` : ''}
        </dd>
      </dl>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {mine ? (
          <button className={BTN} onClick={() => set(null)}>
            Let the count decide
          </button>
        ) : (
          <>
            <button className={BTN} onClick={() => set('always')}>
              Always use it
            </button>
            <button className={BTN} onClick={() => set('off')}>
              Stop using it
            </button>
          </>
        )}
        <button className={BTN} title="A copy as a SKILL.md of your own: type its name in any thread, or share it" onClick={() => void window.krypt.learn.skill(l.lesson).then((r) => toast(r.ok ? 'ok' : 'warn', r.ok ? `Saved as the skill /${r.value}. Every agent has it from its next session.` : r.error))}>
          Save as a skill
        </button>
      </div>
    </div>
  );
}

/** The person shows a task once (Windows) or writes it down: the steps are theirs to correct before anything is kept. */
function Teach({ kept }: { kept: (v: LearnView) => void }) {
  const [at, setAt] = useState<'closed' | 'watching' | 'edit'>('closed');
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState('');
  const [body, setBody] = useState('');
  const [err, setErr] = useState('');
  const showing = window.krypt.platform === 'win32';
  const live = useRef(false);
  live.current = at === 'watching';
  useEffect(() => () => void (live.current && window.krypt.desktop.watched()), []);
  const watch = async (): Promise<void> => {
    setErr('');
    const no = await window.krypt.desktop.watch();
    if (no) setErr(no);
    setAt(no ? 'edit' : 'watching');
  };
  const done = async (): Promise<void> => {
    try {
      const got = await window.krypt.desktop.watched();
      setBody(got);
      if (!got) setErr('I saw no named button or field. Write the steps yourself, or try again.');
    } catch (e) {
      setErr((e as Error).message);
    }
    setAt('edit');
  };
  const close = (): void => {
    setAt('closed');
    setTitle('');
    setWhen('');
    setBody('');
    setErr('');
  };
  const save = async (): Promise<void> => {
    const r = await window.krypt.learn.teach({ title, when, body });
    if (!r.ok) return setErr(r.error);
    kept(r.value);
    close();
  };
  if (at === 'closed')
    return (
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {showing && (
          <button data-teach className={BTN} onClick={() => void watch()} title="Do the task once in your own apps. Kip writes down the buttons you press, never what you type.">
            Show Kip how
          </button>
        )}
        <button data-teach-write className={BTN} onClick={() => setAt('edit')}>
          Write it down
        </button>
        <span className="text-xs text-white/45">Teach a task once, and any AI you use can do it.</span>
      </div>
    );
  if (at === 'watching')
    return (
      <div data-teach-on className="mt-4 flex max-w-3xl flex-wrap items-center gap-3 rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-white">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-rose-400" />
        <span className="min-w-0 flex-1">Watching. Do the task in your own apps now, then come back here. Kip notes which buttons and fields you use, never what you type.</span>
        <button data-teach-done className={BTN} onClick={() => void done()}>
          Done
        </button>
      </div>
    );
  return (
    <div data-teach-edit className="mt-4 max-w-3xl space-y-2 rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <input autoFocus aria-label="Name" className="input w-full text-sm" placeholder="Name: Send the weekly invoice" value={title} onChange={(e) => setTitle(e.target.value)} />
      <input aria-label="When" className="input w-full text-sm" placeholder="When to use it: sending, making or mailing the weekly invoice" value={when} onChange={(e) => setWhen(e.target.value)} />
      <textarea aria-label="Steps" rows={8} className="input w-full resize-y font-mono text-xs leading-relaxed" placeholder={'1. In Invoices: press "New"\n2. Fill in "Client" with the name I give'} value={body} onChange={(e) => setBody(e.target.value)} />
      <div className="text-xs text-white/45">Correct what is wrong and add what to type where. It goes to the AI you use when a thread asks for this, so leave passwords out.</div>
      {err && <div className="text-xs text-amber-200/90">{err}</div>}
      <div className="flex gap-2">
        <button data-teach-save className={BTN} disabled={!title.trim() || !when.trim() || !body.trim()} onClick={() => void save()}>
          Keep it
        </button>
        <button className={BTN} onClick={close}>
          Throw it away
        </button>
      </div>
    </div>
  );
}

/** The quickest way that worked in the person's own apps, by task: counted and timed, never estimated. */
function Routes({ list, forget }: { list: Route[]; forget: (id: string) => void }) {
  return (
    <div data-routes className="mt-8 max-w-3xl">
      <h3 className="text-lg font-bold text-white">On your computer</h3>
      <p className="mt-1 text-[13px] leading-relaxed text-white/55">
        When an agent gets something done in your apps, Kip keeps the quickest way that worked and gives it to the next one, whichever AI that is. It keeps your request and the names of buttons and fields, not what is typed into them. Correct the agent and that try is forgotten.
      </p>
      {list.slice(0, 40).map((r) => (
        <div key={r.id} data-route={r.id} className="border-b border-white/[0.06] py-4">
          <div className="flex items-baseline gap-2.5">
            <span className="min-w-0 truncate text-[15px] font-semibold text-white">{r.task}</span>
            <span className="shrink-0 text-xs text-white/45">{r.app}</span>
          </div>
          <dl className="mt-2 grid max-w-xl grid-cols-[7rem_1fr] gap-x-3 gap-y-0.5 text-xs">
            <dt className="text-white/45">First time</dt>
            <dd className="text-white/80">{spent(r.first)}</dd>
            {r.runs > 1 && (
              <>
                <dt className="text-white/45">Quickest</dt>
                <dd className={r.best.calls < r.first.calls ? 'text-emerald-300' : 'text-white/80'}>{spent(r.best)}</dd>
                <dt className="text-white/45">Last time</dt>
                <dd className="text-white/80">{spent(r.last)}</dd>
              </>
            )}
            <dt className="text-white/45">Done</dt>
            <dd className="text-white/60">
              {r.runs === 1 ? 'once' : `${r.runs} times`}, last {timeAgo(new Date(r.at).toISOString())}
            </dd>
          </dl>
          <details className="mt-2 text-xs text-white/60">
            <summary className="cursor-pointer select-none hover:text-white">The way it goes</summary>
            <ol className="mt-1.5 list-decimal space-y-0.5 pl-5">
              {lines(r).map((l, i) => (
                <li key={i}>{l}</li>
              ))}
            </ol>
            {r.avoid.length > 0 && <div className="mt-1.5 text-white/45">Did not work: {r.avoid.join(' ')}</div>}
          </details>
          <button className={cls(BTN, 'mt-2.5')} onClick={() => forget(r.id)}>
            Forget it
          </button>
        </div>
      ))}
    </div>
  );
}

export function Lessons({ go, notes }: { go: (id: string) => void; notes: BrainNote[] }) {
  const [v, setV] = useState<LearnView | null>(null);
  const [routes, setRoutes] = useState<Route[]>([]);
  const save = useApp((s) => s.saveSettings);
  const learn = useApp((s) => s.settings.learn !== false);
  const brain = useApp((s) => s.settings.brain !== false);
  const threads = useApp((s) => s.threads);
  // `notes` is new each time something in the Brain or a count changed.
  useEffect(() => {
    let live = true;
    void window.krypt.learn.view().then((x) => live && setV(x));
    void window.krypt.learn.routes().then((x) => live && setRoutes(x));
    return () => {
      live = false;
    };
  }, [notes, learn, brain]);
  if (!v) return null;
  return (
    <div className="h-full overflow-y-auto px-8 py-6" data-lessons>
      <div className="flex max-w-3xl items-start gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-bold tracking-tight text-white">What it learned</h2>
          <p className="mt-1 text-sm leading-relaxed text-krypt-muted">
            When you put an agent right, a failed check gets fixed, or a long task works out, your text model looks back and writes down how to do it next time. Every agent and model gets the lesson when a new thread asks for that kind of work. Each one is tested on your own threads, and dropped if it makes no difference.
          </p>
        </div>
        <Toggle on={learn && brain} onChange={(on) => void save(on ? { learn: true, brain: true } : { learn: false })} />
      </div>
      <div className="mt-3 text-xs text-white/45">
        {v.on ? `Looked back ${v.today} of at most ${v.max} times today. Each look is one call to the text model, on your usage page. Type /learn in a thread to do it now.` : 'Off. Nothing is written down, and no thread is given a lesson.'}
      </div>
      {v.on && <Teach kept={setV} />}
      <div className="mt-4 max-w-3xl">
        {v.lessons.map((l) => (
          <Row key={l.lesson} l={l} go={go} set={(to) => void window.krypt.learn.set(l.lesson, to).then(setV)} />
        ))}
        {!v.lessons.length && <div className="py-6 text-sm text-white/50">No lessons yet. The first one comes when a thread goes wrong and you put it right.</div>}
      </div>
      {routes.length > 0 && <Routes list={routes} forget={(id) => void window.krypt.learn.forgetRoute(id).then(setRoutes)} />}
      {v.looks.length > 0 && (
        <div className="mt-8 max-w-3xl">
          <div className="mb-1.5 text-xs font-semibold text-white/55">Looking back</div>
          {v.looks.slice(0, 15).map((k) => (
            <div key={`${k.at}${k.tid}`} className="flex gap-3 border-b border-white/[0.04] py-1.5 text-xs">
              <span className="w-20 shrink-0 text-white/35">{timeAgo(new Date(k.at).toISOString())}</span>
              <button disabled={!threads.some((t) => t.id === k.tid)} className="w-44 shrink-0 truncate text-left text-white/75 enabled:hover:text-white" onClick={() => void useApp.getState().selectThread(k.tid)}>
                {k.title}
              </button>
              <span className="min-w-0 flex-1 text-white/50">
                {k.why}. {k.error ?? (k.wrote.length ? `Wrote ${k.wrote.map((w) => w.split('/').pop()).join(', ')}.` : 'Nothing worth keeping.')}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
