import { useEffect, useState } from 'react';
import type { ModelScore, WorkKind } from '@shared/types';
import { SCORE_MIN, bestValue } from '@shared/work';
import { smallUsd } from '../lib/format';
import { claudeLabel, parsePick } from '../lib/models';
import { cash } from '../lib/screen';
import { useApp } from '../state/store';

// Activity's Models tab: how each model did on the person's own work, by the project's own checks. From the run
// journal on this computer. Small numbers are shown as counts, never as a rate.

const KINDS: Array<[WorkKind | '', string]> = [['', 'All work'], ['fix', 'Bug fixes'], ['build', 'New work'], ['tests', 'Writing tests'], ['tidy', 'Clean-ups'], ['other', 'Everything else']];

export function ModelsTab() {
  const projects = useApp((s) => s.projects);
  const providers = useApp((s) => s.providers);
  const [project, setProject] = useState('');
  const [kind, setKind] = useState<WorkKind | ''>('');
  const [list, setList] = useState<ModelScore[] | null>(null);
  useEffect(() => {
    let live = true;
    void window.krypt.workScores({ project: project || undefined, kind: kind || undefined }).then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, [project, kind]);
  const name = (key: string): string => {
    const { pid, model } = parsePick(key);
    const p = providers.find((x) => x.id === pid);
    return pid === 'claude' ? claudeLabel(model) : `${p?.name ?? pid}${model ? ` / ${model}` : ''}`;
  };
  const best = list ? bestValue(list) : null;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto py-1.5 text-xs" aria-label="Project" value={project} onChange={(e) => setProject(e.target.value)}>
          <option value="" className="bg-krypt-panel">All projects</option>
          {projects.filter((p) => !p.scan && !p.scratch).map((p) => (
            <option key={p.id} value={p.id} className="bg-krypt-panel">{p.name}</option>
          ))}
        </select>
        <select className="input w-auto py-1.5 text-xs" aria-label="Kind of work" value={kind} onChange={(e) => setKind(e.target.value as WorkKind | '')}>
          {KINDS.map(([k, l]) => (
            <option key={k} value={k} className="bg-krypt-panel">{l}</option>
          ))}
        </select>
        <span className="text-xs text-white/50">Your last 90 days, judged by your projects&apos; own checks.</span>
      </div>
      {list && !list.length && (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-5 py-8 text-center">
          <div className="text-sm font-semibold text-white">No checked work{project || kind ? ' matches this' : ' yet'}</div>
          <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-white/60">Turn on checks for a project, and every task the app checks counts here: which model did it, whether it passed, and what it cost.</p>
          <button onClick={() => useApp.setState({ showChecks: { pid: project || undefined } })} className="mt-4 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/85 hover:bg-white/10">
            Set up checks
          </button>
        </div>
      )}
      {!!list?.length && (
        <table className="w-full text-xs" data-scores>
          <thead>
            <tr className="text-left text-white/50">
              <th className="pb-2 font-semibold">Model</th>
              <th className="pb-2 text-right font-semibold">Passed</th>
              <th className="pb-2 text-right font-semibold">First try</th>
              <th className="pb-2 text-right font-semibold" title="Average, with every fix it needed, at API prices">Cost per task</th>
            </tr>
          </thead>
          <tbody>
            {list.map((m) => (
              <tr key={m.key} className="border-t border-white/[0.06]">
                <td className="py-2 text-white/90">
                  {name(m.key)}
                  {best === m.key && <span className="ml-2 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300" title="The cheapest of your models that passes at least four in five">Best value</span>}
                  {m.tasks < SCORE_MIN && <span className="ml-2 text-[11px] text-white/45">too few to judge</span>}
                </td>
                <td className="py-2 text-right text-white/80">{m.passed} of {m.tasks}</td>
                <td className="py-2 text-right text-white/80">{m.first} of {m.tasks}</td>
                <td className="py-2 text-right text-white/80">{m.cost === null ? 'price not known' : cash(m.cost < 1 ? smallUsd(m.cost) : `$${m.cost.toFixed(2)}`)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!!list?.length && <p className="text-xs leading-relaxed text-white/50">A task is your message plus any fixes the app asked for, and counts for the model it started on. Harder tasks may go to bigger models, so this is a record, not a fair race.</p>}
    </div>
  );
}
