import { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Finding } from '@shared/types';
import { useApp } from '../state/store';
import { cls, timeAgo } from '../lib/format';

// Activity's Findings tab: the notes threads shared about their projects (electron/findings.ts). The person reads them
// and takes away any that are wrong or stale; nothing here adds one.

export function FindingsTab() {
  const projects = useApp((s) => s.projects);
  const on = useApp((s) => !!s.settings?.findings);
  const openPlugins = useApp((s) => s.openPlugins);
  const [project, setProject] = useState('');
  const [list, setList] = useState<Finding[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const load = (): void => void window.krypt.findings(project || undefined).then(setList);
  useEffect(load, [project]);
  const name = (id: string): string => projects.find((p) => p.id === id)?.name ?? 'A removed project';
  const used = [...new Set(list.map((f) => f.project))];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <select value={project} onChange={(e) => setProject(e.target.value)} className="rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-xs text-white/85">
          <option value="">Every project</option>
          {projects.filter((p) => !p.scratch).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <span className="text-xs text-white/45">Notes threads shared for each other. They stay on this computer.</span>
        {project && list.length > 0 && (
          <button onClick={() => void window.krypt.clearFindings(project).then(load)} className="ml-auto rounded-lg px-2 py-1 text-xs text-white/55 hover:bg-white/[0.06] hover:text-white/85">
            Remove all of this project's
          </button>
        )}
      </div>
      {!on && (
        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-white/65">
          Shared findings is off, so no thread shares or gets notes.{' '}
          <button onClick={() => (useApp.getState().setShowActivity(false), openPlugins())} className="text-white underline decoration-white/30 underline-offset-2 hover:decoration-white">
            Turn it on in Plugins
          </button>
        </div>
      )}
      {list.length === 0 && <div className="py-8 text-center text-xs text-white/45">No findings yet.</div>}
      <div className="divide-y divide-white/[0.05]">
        {list.map((f) => (
          <div key={f.id} className="py-2">
            <div className="flex items-start gap-3">
              <button onClick={() => setOpen(open === f.id ? null : f.id)} className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm text-white/90">{f.title}</span>
                <span className="block truncate text-[11px] text-white/40">
                  {timeAgo(new Date(f.at).toISOString())}
                  {f.who ? ` · ${f.who}` : ''}
                  {!project || used.length > 1 ? ` · ${name(f.project)}` : ''}
                  {f.uses ? ` · handed out ${f.uses} time${f.uses === 1 ? '' : 's'}` : ''}
                </span>
              </button>
              <button onClick={() => void window.krypt.removeFinding(f.id).then(load)} title="Remove this finding" className="shrink-0 rounded-lg p-1.5 text-white/35 hover:bg-white/[0.06] hover:text-white/80">
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
            {open === f.id && (
              <div className={cls('mt-1.5 whitespace-pre-wrap rounded-lg bg-black/30 px-3 py-2 text-xs text-white/75')}>
                {f.body}
                {f.files.length > 0 && <div className="mt-1.5 font-mono text-[11px] text-white/50">{f.files.join('  ')}</div>}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
