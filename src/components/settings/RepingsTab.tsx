import { useMemo, useState } from 'react';
import { MODES, type PermissionMode, type RepingUse, type RepingView } from '@shared/types';
import { REPING_LIMITS } from '@shared/reping';
import { useApp } from '../../state/store';
import { modelGroups, threadPick } from '../../lib/models';
import { cash } from '../../lib/screen';
import { useRepings } from '../../lib/repings';
import { BTN, BTN_DANGER, BTN_PRIMARY, Card, Heading } from './parts';

// The Repings page: a driver model briefs and judges, worker models do the work. The person picks both, says what
// the run is for and how many rounds it may take. Every seat is an ordinary thread they can open and read.

const LABEL = 'mb-1 text-xs font-semibold text-white/80';
const SELECT = 'input w-full py-1.5 text-xs';

function ModelSelect({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const providers = useApp((s) => s.providers);
  const groups = useMemo(() => modelGroups(providers), [providers]);
  const known = groups.some((g) => g.options.some((o) => o.value === value));
  return (
    <select className={SELECT} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {!known && <option value={value} className="bg-krypt-panel">{value ? `${value.replace('::', ' · ')} (not set up)` : 'Pick a model'}</option>}
      {groups.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.options.map((o) => (
            <option key={o.value} value={o.value} disabled={o.disabled} className="bg-krypt-panel">{o.label}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function Start() {
  const projects = useApp((s) => s.projects).filter((p) => !p.scan && !p.scratch);
  const settings = useApp((s) => s.settings);
  const toast = useApp((s) => s.toast);
  const providers = useApp((s) => s.providers);
  const mine = threadPick({ provider: settings.defaultProvider, model: settings.defaultModel }, providers);
  const [pid, setPid] = useState(projects[0]?.id ?? '');
  const [task, setTask] = useState('');
  const [driver, setDriver] = useState(mine);
  const [workers, setWorkers] = useState<string[]>([mine]);
  const [mode, setMode] = useState<PermissionMode>(settings.defaultMode === 'plan' ? 'default' : settings.defaultMode);
  const [rounds, setRounds] = useState(REPING_LIMITS.defaultRounds);
  const [check, setCheck] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (): Promise<void> => {
    setBusy(true);
    const r = await window.krypt.repings.start({ pid: pid || projects[0]?.id || '', task, driver, workers, mode, rounds, check: check.trim() || undefined });
    setBusy(false);
    if (r.error) return toast('warn', r.error);
    setTask('');
    toast('ok', 'Started. The driver is writing the first briefs.');
  };
  return (
    <div className="glass-card space-y-3 rounded-xl p-3.5" data-reping-start>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className={LABEL}>Project</div>
          {projects.length ? (
            <select className={SELECT} aria-label="Project" value={pid} onChange={(e) => setPid(e.target.value)}>
              {projects.map((p) => (
                <option key={p.id} value={p.id} className="bg-krypt-panel">{p.name}</option>
              ))}
            </select>
          ) : (
            <div className="text-xs text-krypt-muted">Add a project folder first.</div>
          )}
        </div>
        <div>
          <div className={LABEL}>Rounds it may take</div>
          <input type="number" min={1} max={REPING_LIMITS.rounds} className="input w-24 py-1.5 text-xs" value={rounds} onChange={(e) => setRounds(Math.min(REPING_LIMITS.rounds, Math.max(1, Math.round(Number(e.target.value) || 1))))} />
        </div>
      </div>
      <div>
        <div className={LABEL}>What it is for</div>
        <textarea className="input h-28 w-full resize-y py-2 text-xs leading-relaxed" maxLength={REPING_LIMITS.task} value={task} placeholder="The job, and what done looks like. The driver reads this, plans, and briefs the workers." onChange={(e) => setTask(e.target.value)} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className={LABEL}>Driver</div>
          <ModelSelect value={driver} onChange={setDriver} label="Driver model" />
          <div className="mt-1 text-[11px] text-white/45">Writes the briefs and judges each round. It reads reports, not files.</div>
        </div>
        <div>
          <div className="mb-1 flex items-center gap-2">
            <div className="text-xs font-semibold text-white/80">Workers</div>
            <span className="text-[11px] text-white/45">{workers.length} of {REPING_LIMITS.workers}</span>
            <button className={`${BTN} ml-auto px-2 py-1`} disabled={workers.length >= REPING_LIMITS.workers} onClick={() => setWorkers([...workers, workers[workers.length - 1] ?? mine])} data-reping-add>
              Add a worker
            </button>
          </div>
          <div className="space-y-1.5">
            {workers.map((w, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-4 shrink-0 text-[11px] text-white/45">{i + 1}</span>
                <ModelSelect value={w} onChange={(v) => setWorkers(workers.map((x, j) => (j === i ? v : x)))} label={`Worker ${i + 1} model`} />
                {workers.length > 1 && (
                  <button className={`${BTN} px-2 py-1`} onClick={() => setWorkers(workers.filter((_, j) => j !== i))}>
                    Take out
                  </button>
                )}
              </div>
            ))}
          </div>
          <div className="mt-1 text-[11px] text-white/45">They read, run and edit in the project folder, all in the same copy of it.</div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className={LABEL}>Workers may</div>
          <select className={SELECT} aria-label="Workers' mode" value={mode} onChange={(e) => setMode(e.target.value as PermissionMode)}>
            {MODES.filter((m) => m.id !== 'plan').map((m) => (
              <option key={m.id} value={m.id} className="bg-krypt-panel">{m.label}: {m.note}</option>
            ))}
          </select>
          {mode === 'default' && <div className="mt-1 text-[11px] text-white/45">On Ask, each worker waits for your yes on edits and commands, and the run waits with it.</div>}
        </div>
        <div>
          <div className={LABEL}>Check command (optional)</div>
          <input className="input w-full py-1.5 font-mono text-[11px]" maxLength={REPING_LIMITS.check} value={check} placeholder="npm test" onChange={(e) => setCheck(e.target.value)} />
          <div className="mt-1 text-[11px] text-white/45">Run in the project folder after each round. The driver gets its result, so it does not have to take a worker&apos;s word.</div>
        </div>
      </div>
      <div className="flex items-center gap-3">
        <button className={BTN_PRIMARY} disabled={busy || !task.trim() || !projects.length || !driver || !workers.length} onClick={() => void go()} data-reping-go>
          {busy ? 'Starting' : 'Start'}
        </button>
        <span className="text-[11px] text-white/45">It runs by itself, a round at a time, and stops at the round limit, at your spending ceiling, or when the driver says it is done or asks you something.</span>
      </div>
    </div>
  );
}

const STATUS: Record<RepingView['status'], string> = {
  briefing: 'The driver is writing the first briefs',
  working: 'Workers are on it',
  checking: 'Running the check',
  judging: 'The driver is reading the reports',
  asked: 'The driver asks you something',
  paused: 'Paused',
  done: 'Done',
};

const tokens = (n: number): string => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));
const spent = (u: RepingUse): string => `${tokens(u.tokens)} tokens${u.cost === null ? '' : ` · ${cash(`$${u.cost.toFixed(2)}`)}`}`;

function Run({ r }: { r: RepingView }) {
  const toast = useApp((s) => s.toast);
  const open = (tid: string): void => void useApp.getState().selectThread(tid);
  const going = r.status !== 'done' && r.status !== 'paused';
  const waiting = (r.waiting ?? []).length;
  const left = r.workers.filter((w) => !w.gone);
  const line = `${STATUS[r.status]}${r.status === 'working' && left.length > 1 ? ` (${waiting} still working)` : ''} · round ${r.round} of ${r.rounds}`;
  return (
    <Card title={r.name} sub={line} defaultOpen={going} right={<span data-reping-status={r.status} className={r.status === 'asked' ? 'text-[11px] font-semibold text-amber-200' : r.status === 'done' ? 'text-[11px] text-emerald-300/90' : 'text-[11px] text-white/55'}>{r.status === 'asked' ? 'Needs you' : r.status === 'done' ? 'Done' : r.status === 'paused' ? 'Paused' : `Round ${r.round || 1}`}</span>}>
      <div className="space-y-2 text-xs" data-reping={r.id}>
        <div className="whitespace-pre-wrap text-white/70">{r.task.length > 400 ? `${r.task.slice(0, 400)}…` : r.task}</div>
        {r.note && <div className={r.status === 'asked' ? 'whitespace-pre-wrap text-amber-200/90' : 'whitespace-pre-wrap text-white/60'}>{r.note}</div>}
        {r.summary && <div className="whitespace-pre-wrap rounded-lg border border-white/[0.06] bg-black/30 p-2.5 text-white/85">{r.summary}</div>}
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="w-[70px] shrink-0 text-white/45">Driver</span>
            <button className="min-w-0 truncate text-left text-white/90 underline decoration-white/20 underline-offset-2 hover:decoration-white/60" onClick={() => open(r.driver.tid)}>{r.driver.label}</button>
            <span className="ml-auto shrink-0 text-white/45">{spent(r.use.driver)}</span>
          </div>
          {r.workers.map((w, i) => (
            <div key={w.tid} className="flex items-center gap-2">
              <span className="w-[70px] shrink-0 text-white/45">Worker {i + 1}</span>
              {w.gone ? <span className="text-white/45">{w.label} (its thread was deleted)</span> : <button className="min-w-0 truncate text-left text-white/90 underline decoration-white/20 underline-offset-2 hover:decoration-white/60" onClick={() => open(w.tid)}>{w.label}</button>}
              {i === 0 && <span className="ml-auto shrink-0 text-white/45">{left.length > 1 ? 'all workers: ' : ''}{spent(r.use.workers)}</span>}
            </div>
          ))}
        </div>
        {r.check && <div className="text-white/45">Check after each round: <span className="font-mono text-white/70">{r.check}</span></div>}
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {r.status === 'asked' && (
            <button className={BTN_PRIMARY} onClick={() => open(r.driver.tid)}>
              Answer in the driver&apos;s thread
            </button>
          )}
          {going && (
            <button className={BTN} onClick={() => void window.krypt.repings.pause(r.id)} data-reping-pause>
              Pause
            </button>
          )}
          {r.status === 'paused' && (
            <button
              className={BTN_PRIMARY}
              data-reping-resume
              onClick={() =>
                void window.krypt.repings.resume(r.id).then((e) => {
                  if (e) toast('warn', e);
                })
              }
            >
              Continue
            </button>
          )}
          <button className={`${BTN_DANGER} ml-auto`} onClick={() => void window.krypt.repings.remove(r.id)} title="Takes the run off this list. Its threads stay where they are.">
            Remove
          </button>
        </div>
      </div>
    </Card>
  );
}

export function RepingsTab() {
  const runs = useRepings();
  return (
    <div data-repings>
      <Heading note="Each seat is an ordinary thread you can open, and each stays on its own model. The driver has no tools: what it knows comes from the workers' reports, the files that changed each round and the check command.">
        Start a run
      </Heading>
      <Start />
      <Heading note="What a run used is counted per seat, the driver's apart from the workers'.">Runs</Heading>
      <div className="space-y-2">
        {runs.map((r) => (
          <Run key={r.id} r={r} />
        ))}
        {!runs.length && <div className="text-xs text-krypt-muted">None yet.</div>}
      </div>
    </div>
  );
}
