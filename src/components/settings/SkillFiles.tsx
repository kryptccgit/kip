import { useEffect, useState } from 'react';
import type { SkillFile } from '@shared/types';
import { useApp } from '../../state/store';
import { projectPicks } from '../../lib/newThread';
import { BTN, BTN_DANGER, BTN_PRIMARY, Card, Heading } from './parts';

// Skill files: the person's own SKILL.md folders (for every project, or inside one project). Made and changed
// here; every agent gets them when a thread's session starts (electron/agentkit.ts), and so do the ones in other agents' folders. Plugin skills are not listed: they belong to
// their plugin.

const FIELD = 'input py-1.5 text-xs';
const LABEL = 'mb-1 text-xs font-semibold text-white/80';
const STARTER = '# What this skill does\n\nSteps the agent should follow.\n';

export function Editor({ skill, where, onDone }: { skill?: SkillFile; where: string; onDone: (saved?: string) => void }) {
  const toast = useApp((s) => s.toast);
  const [name, setName] = useState(skill?.name ?? '');
  const [description, setDescription] = useState(skill?.description ?? '');
  const [body, setBody] = useState<string | null>(skill ? null : STARTER);
  useEffect(() => {
    if (skill) void window.krypt.skillFiles.read(skill.where, skill.name).then((r) => (setBody(r?.body ?? ''), r && setDescription(r.description)));
  }, [skill]);
  const save = async (): Promise<void> => {
    const err = await window.krypt.skillFiles.save({ where, name: name.trim(), description, body: body ?? '', fresh: !skill });
    if (err) return toast('warn', err);
    toast('ok', 'Saved. Threads see it when their session next starts.');
    onDone(name.trim());
  };
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[200px_1fr] gap-3">
        <div>
          <div className={LABEL}>Name</div>
          <input className={`${FIELD} w-full font-mono`} disabled={!!skill} value={name} maxLength={64} placeholder="release-notes" onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))} />
        </div>
        <div>
          <div className={LABEL}>When to use it</div>
          <input className={`${FIELD} w-full`} value={description} maxLength={1000} placeholder="Use when asked to write release notes from the commits since the last tag" onChange={(e) => setDescription(e.target.value)} />
        </div>
      </div>
      <div>
        <div className={LABEL}>Instructions (SKILL.md)</div>
        {body === null ? (
          <div className="text-xs text-krypt-muted">Reading…</div>
        ) : (
          <textarea className="input h-44 w-full resize-y py-2 font-mono text-[12px] leading-relaxed" value={body} onChange={(e) => setBody(e.target.value)} />
        )}
      </div>
      <div className="flex items-center gap-2">
        <button disabled={!name.trim() || !description.trim() || body === null} onClick={() => void save()} className={BTN_PRIMARY}>
          {skill ? 'Save' : 'Add skill'}
        </button>
        {skill && (
          <>
            <button onClick={() => void window.krypt.skillFiles.reveal(skill.where, skill.name)} className={BTN}>
              Show folder
            </button>
            <button
              onClick={() =>
                void window.krypt.skillFiles.remove(skill.where, skill.name).then((err) => {
                  if (err) return toast('warn', err);
                  toast('ok', `Moved ${skill.name} to the bin.`);
                  onDone();
                })
              }
              className={`${BTN_DANGER} ml-auto`}
            >
              Remove
            </button>
          </>
        )}
        {!skill && (
          <button onClick={() => onDone()} className={BTN}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}

export function SkillFiles() {
  const projects = projectPicks(useApp((s) => s.projects), useApp((s) => s.threads));
  const toast = useApp((s) => s.toast);
  const [list, setList] = useState<SkillFile[] | null>(null);
  const [where, setWhere] = useState('');
  const [adding, setAdding] = useState(false);
  const load = (): void => void window.krypt.skillFiles.list().then(setList, () => setList([]));
  useEffect(load, []);
  const done = (): void => {
    setAdding(false);
    load();
    // The picker above lists what the engine reports: ask it again in the background.
    void window.krypt.listSkills(true).catch(() => undefined);
  };
  return (
    <>
      <Heading note="A skill is a folder with a SKILL.md: instructions an agent loads when its one-line description fits the task. Yours work in every project and with every agent: Codex, Cursor, Gemini CLI, free and local models too. The ones already in another agent's folder count as well. A project's own travel with its repository.">
        Your skill files
      </Heading>
      <div className="space-y-2">
        {list?.map((s) => (
          <Card key={`${s.where}/${s.name}`} title={<span className="font-mono">{s.name}</span>} sub={`${s.label} · ${s.description || 'No description: agents will not know when to use it'}`}>
            {s.from ? <div className="text-xs text-krypt-muted">Kept in {s.from === 'Every agent' ? 'the shared folder' : `${s.from}'s folder`}, and changed there: <span className="font-mono">{s.dir}</span></div> : <Editor skill={s} where={s.where} onDone={done} />}
          </Card>
        ))}
        {list && !list.length && !adding && <div className="text-xs text-krypt-muted">None yet.</div>}
        {adding && (
          <div className="glass-card rounded-xl p-3.5">
            <Editor where={where} onDone={() => done()} />
          </div>
        )}
        <div className="flex items-center gap-2">
          <select className={FIELD} value={where} onChange={(e) => setWhere(e.target.value)} title="Where a new or imported skill goes">
            <option value="" className="bg-krypt-panel">For every project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id} className="bg-krypt-panel">Only {p.name}</option>
            ))}
          </select>
          {!adding && (
            <button onClick={() => setAdding(true)} className={`${BTN} shrink-0 whitespace-nowrap`}>
              New skill
            </button>
          )}
          <button
            onClick={() =>
              void window.krypt.skillFiles.importFolder(where).then((r) => {
                if (!r) return;
                if (r.error) return toast('warn', r.error);
                toast('ok', `Added ${r.name}. Read its SKILL.md before you rely on it: it is someone else's instructions.`);
                done();
              })
            }
            className={`${BTN} shrink-0 whitespace-nowrap`}
            title="Copy a skill folder someone gave you into your skills"
          >
            Import a folder…
          </button>
        </div>
      </div>
    </>
  );
}
