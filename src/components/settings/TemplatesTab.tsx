import { useEffect, useState } from 'react';
import { EFFORTS, MODES, type AgentTemplate, type Effort, type PermissionMode } from '@shared/types';
import { KIP_NAME } from '@shared/kipsay';
import type { ParsedTemplate } from '@shared/templates';
import { TEMPLATE_LIMITS } from '@shared/templates';
import { useApp } from '../../state/store';
import { hold } from '../../lib/hold';
import { modelGroups } from '../../lib/models';
import { BTN, BTN_DANGER, BTN_PRIMARY, Card, Heading } from './parts';

// The Agents page: the person's own agents (called templates in the code and the saved data), named starting points for threads. Words and names only (no key, address or command), so one can
// be handed to someone else. An imported one is shown in full before it is added.

type Skill = { name: string; description: string; builtin: boolean };

const SELECT = 'input py-1.5 text-xs';
const LABEL = 'mb-1 text-xs font-semibold text-white/80';
const BLANK: AgentTemplate = { id: '', name: '', instructions: '' };

/** What is typed and not saved, by agent ('' is the new one): leaving the page must not throw it away. Gone when the app closes. */
const drafts = new Map<string, AgentTemplate>();
hold(() => drafts.size > 0);

const setList = (list: AgentTemplate[]): void => useApp.setState((s) => ({ settings: { ...s.settings, templates: list } }));

function Editor({ t, skills, onDone, onCancel }: { t: AgentTemplate; skills: Skill[] | null; onDone?: () => void; onCancel?: () => void }) {
  const providers = useApp((s) => s.providers);
  const routing = useApp((s) => s.settings.routing);
  const toast = useApp((s) => s.toast);
  const [d, setD] = useState<AgentTemplate>(() => drafts.get(t.id) ?? t);
  useEffect(() => setD(drafts.get(t.id) ?? t), [t]);
  const dirty = JSON.stringify(d) !== JSON.stringify(t);
  const groups = modelGroups(providers);
  const set = (patch: Partial<AgentTemplate>): void => {
    const next = { ...d, ...patch };
    // Typed back to what is saved: nothing to keep.
    if (JSON.stringify(next) === JSON.stringify(t)) drafts.delete(t.id);
    else drafts.set(t.id, next);
    setD(next);
  };
  const save = async (): Promise<void> => {
    const r = await window.krypt.templates.save(d);
    if (!r.error) drafts.delete(t.id);
    setList(r.list);
    if (r.error) toast('warn', r.error);
    else (toast('ok', 'Saved. Threads started from it before keep what it said then.'), onDone?.());
  };
  const picked = d.skills;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className={LABEL}>Name</div>
          <input className="input w-full py-1.5 text-xs" maxLength={TEMPLATE_LIMITS.name} value={d.name} placeholder="Reviewer" onChange={(e) => set({ name: e.target.value })} />
        </div>
        <div>
          <div className={LABEL}>What it is for</div>
          <input className="input w-full py-1.5 text-xs" maxLength={TEMPLATE_LIMITS.about} value={d.about ?? ''} placeholder="Reads a change and lists what could break" onChange={(e) => set({ about: e.target.value || undefined })} />
        </div>
      </div>
      <div>
        <div className={LABEL}>Standing instructions</div>
        <textarea
          className="input h-36 w-full resize-y py-2 font-mono text-[12px] leading-relaxed"
          maxLength={TEMPLATE_LIMITS.instructions}
          value={d.instructions}
          placeholder="How this agent should work, in your own words. It joins the prompt of every thread started as this agent."
          onChange={(e) => set({ instructions: e.target.value })}
        />
      </div>
      <div className="grid grid-cols-3 gap-3">
        <div>
          <div className={LABEL}>Model</div>
          <select className={`${SELECT} w-full`} value={d.model ?? ''} onChange={(e) => set({ model: e.target.value || undefined })}>
            <option value="" className="bg-krypt-panel">Your default</option>
            {routing?.enabled && <option value="auto" className="bg-krypt-panel">Auto model</option>}
            {groups.map((g) => (
              <optgroup key={g.label} label={g.label}>
                {g.options.map((o) => (
                  <option key={o.value} value={o.value} className="bg-krypt-panel">{o.label}</option>
                ))}
              </optgroup>
            ))}
            {d.model && d.model !== 'auto' && !groups.some((g) => g.options.some((o) => o.value === d.model)) && <option value={d.model} className="bg-krypt-panel">{d.model.replace('::', ' · ')} (not set up)</option>}
          </select>
        </div>
        <div>
          <div className={LABEL}>Effort</div>
          <select className={`${SELECT} w-full`} value={d.effort ?? ''} onChange={(e) => set({ effort: (e.target.value || undefined) as Effort | undefined })}>
            <option value="" className="bg-krypt-panel">Your default</option>
            {EFFORTS.map((e) => (
              <option key={e} value={e} className="bg-krypt-panel">{e}</option>
            ))}
          </select>
        </div>
        <div>
          <div className={LABEL}>Mode</div>
          <select className={`${SELECT} w-full`} value={d.mode ?? ''} onChange={(e) => set({ mode: (e.target.value || undefined) as PermissionMode | undefined })}>
            <option value="" className="bg-krypt-panel">Your default</option>
            {MODES.map((m) => (
              <option key={m.id} value={m.id} className="bg-krypt-panel">{m.label}</option>
            ))}
          </select>
        </div>
      </div>
      <div>
        <div className={LABEL}>Skills its threads see</div>
        <select className={SELECT} value={picked ? 'some' : ''} onChange={(e) => set({ skills: e.target.value ? [] : undefined })}>
          <option value="" className="bg-krypt-panel">What Token use says</option>
          <option value="some" className="bg-krypt-panel">Only the ones picked here</option>
        </select>
        {picked && (
          <div className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-white/[0.06] p-2">
            {skills === null ? (
              <div className="text-xs text-krypt-muted">Listing skills…</div>
            ) : (
              [...new Set([...skills.map((s) => s.name), ...picked])].map((name) => (
                <label key={name} className="flex cursor-pointer items-center gap-2 py-0.5 text-xs text-white/85">
                  <input type="checkbox" checked={picked.includes(name)} onChange={(e) => set({ skills: e.target.checked ? [...picked, name] : picked.filter((n) => n !== name) })} />
                  <span className="font-mono">{name}</span>
                  {!skills.some((s) => s.name === name) && <span className="text-amber-200/80">not installed here</span>}
                </label>
              ))
            )}
            {skills?.length === 0 && !picked.length && <div className="text-xs text-krypt-muted">No skills found. None picked means its threads see none.</div>}
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <div className={LABEL}>First message, offered in the box</div>
          <textarea className="input h-16 w-full resize-y py-1.5 text-xs" maxLength={TEMPLATE_LIMITS.starter} value={d.starter ?? ''} onChange={(e) => set({ starter: e.target.value || undefined })} />
        </div>
        <div>
          <div className={LABEL}>Connectors it expects, one per line</div>
          <textarea
            className="input h-16 w-full resize-y py-1.5 text-xs"
            value={(d.needs ?? []).join('\n')}
            placeholder="Names only. Someone who imports it is told which they lack."
            onChange={(e) => set({ needs: e.target.value.split('\n').map((x) => x.trimStart()).slice(0, TEMPLATE_LIMITS.needs) })}
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button disabled={!d.name.trim() || (!dirty && !!t.id)} onClick={() => void save()} className={BTN_PRIMARY}>
          {t.id ? 'Save' : 'Add agent'}
        </button>
        {onCancel && (
          <button onClick={onCancel} className={BTN}>
            Cancel
          </button>
        )}
        {t.id && (
          <>
            <button
              onClick={() =>
                void window.krypt.templates.exportFile(t.id).then((f) => {
                  if (f) toast('ok', `Saved to ${f}`);
                })
              }
              className={BTN}
              title="A file to hand to someone else. It holds no key and no history."
            >
              Export
            </button>
            <button
              onClick={() =>
                void window.krypt.templates.text(t.id).then((x) => {
                  if (x) void navigator.clipboard.writeText(x).then(() => toast('ok', 'Copied. Paste it to whoever should have it.'));
                })
              }
              className={BTN}
            >
              Copy as text
            </button>
            <button
              onClick={() =>
                void window.krypt.templates.remove(t.id).then((l) => {
                  drafts.delete(t.id);
                  setList(l);
                  // Saved again under the same id, so plates and automations that name it still find it.
                  toast('ok', `Removed "${t.name}".`, {
                    label: 'Undo',
                    run: () =>
                      void window.krypt.templates.save(t).then((r) => {
                        setList(r.list);
                        if (r.error) toast('warn', r.error);
                      }),
                  });
                })
              }
              className={`${BTN_DANGER} ml-auto`}
            >
              Remove
            </button>
          </>
        )}
        {dirty && t.id && (
          <>
            <button onClick={() => (drafts.delete(t.id), setD(t))} className={BTN}>
              Cancel
            </button>
            <span className="text-[11px] text-amber-200/80">Not saved</span>
          </>
        )}
      </div>
    </div>
  );
}

function Import() {
  const toast = useApp((s) => s.toast);
  const [text, setText] = useState('');
  const [got, setGot] = useState<ParsedTemplate | null>(null);
  const show = (r: ParsedTemplate | null): void => {
    if (!r) return;
    if (r.error) return void toast('warn', r.error);
    setGot(r);
  };
  const t = got?.template;
  return (
    <div className="space-y-2">
      {!t ? (
        <>
          <textarea className="input h-20 w-full resize-y py-1.5 font-mono text-[11px]" placeholder="Paste an agent someone sent you" value={text} onChange={(e) => setText(e.target.value)} />
          <div className="flex gap-2">
            <button disabled={!text.trim()} onClick={() => void window.krypt.templates.read(text).then(show)} className={BTN}>
              Read it
            </button>
            <button onClick={() => void window.krypt.templates.openFile().then(show)} className={BTN}>
              From a file…
            </button>
          </div>
        </>
      ) : (
        <div className="glass-card space-y-2 rounded-xl p-3.5">
          <div className="text-sm font-semibold text-white">{t.name}</div>
          {t.about && <div className="text-xs text-krypt-muted">{t.about}</div>}
          <div className="text-xs text-white/70">
            Read its instructions before adding it. They become part of the prompt of every thread you start from it, and they are someone else&apos;s words.
          </div>
          <pre className="max-h-56 overflow-auto whitespace-pre-wrap rounded-lg border border-white/[0.06] bg-black/30 p-2.5 font-mono text-[11px] leading-relaxed text-white/85">{t.instructions || '(no instructions)'}</pre>
          <div className="text-[11px] text-white/55">
            {[t.model ? `Model ${t.model.replace('::', ' · ')}` : 'Your default model', t.effort ? `effort ${t.effort}` : '', t.mode ? `mode ${MODES.find((m) => m.id === t.mode)?.label ?? t.mode}` : 'your default mode', t.skills ? `${t.skills.length} skills` : '']
              .filter(Boolean)
              .join(', ')}
          </div>
          {t.starter && <div className="text-[11px] text-white/55">First message it offers: {t.starter.slice(0, 200)}</div>}
          {got.notes.map((n) => (
            <div key={n} className="text-[11px] text-amber-200/85">{n}</div>
          ))}
          <div className="flex gap-2">
            <button
              onClick={() =>
                void window.krypt.templates.save({ ...t, id: '', from: t.from ?? 'Imported' }).then((r) => {
                  setList(r.list);
                  if (r.error) return toast('warn', r.error);
                  setGot(null);
                  setText('');
                  toast('ok', `Added "${t.name}".`);
                })
              }
              className={BTN_PRIMARY}
            >
              Add it
            </button>
            <button onClick={() => setGot(null)} className={BTN}>
              Don&apos;t add
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Kip is the one agent that comes with the app: he is listed first, with the way to him and to his own settings. */
function KipCard() {
  const openKip = useApp((s) => s.openKip);
  const openSettings = useApp((s) => s.openSettings);
  return (
    <div data-agents-kip className="glass-card mb-6 flex items-center gap-3 rounded-xl p-3.5">
      <img src="./kip.png" alt="" className="h-9 w-9 shrink-0 rounded-lg" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-white">{KIP_NAME}</span>
        <span className="block text-xs text-krypt-muted">Your chief of staff. He starts and watches threads for you, and tells you what finished.</span>
      </span>
      <button onClick={() => void openKip()} className={BTN}>
        Talk to Kip
      </button>
      <button onClick={() => openSettings('kip')} className={BTN}>
        His settings
      </button>
    </div>
  );
}

export function TemplatesTab() {
  const list = useApp((s) => s.settings.templates) ?? [];
  const [adding, setAdding] = useState(() => drafts.has(''));
  const [skills, setSkills] = useState<Skill[] | null>(null);
  useEffect(() => {
    window.krypt.listSkills(false).then(setSkills, () => setSkills([]));
  }, []);
  return (
    <>
      <KipCard />
      <Heading note="An agent is a named way to start a thread: standing instructions, a model, a mode and skills. Pick one in a new thread's message box, or from the command palette. A thread keeps a copy of what its agent said when it started. The programs that do the work (Codex, Gemini CLI, Claude Code and the rest) are in Settings, Agent programs.">
        Your agents
      </Heading>
      <div className="space-y-2">
        {list.map((t) => (
          <Card key={t.id} title={t.name} sub={[t.about, t.from].filter(Boolean).join(' · ') || undefined}>
            <Editor t={t} skills={skills} />
          </Card>
        ))}
        {!list.length && !adding && <div className="text-xs text-krypt-muted">None yet.</div>}
        {adding ? (
          <div className="glass-card rounded-xl p-3.5">
            <Editor t={BLANK} skills={skills} onDone={() => setAdding(false)} onCancel={() => (drafts.delete(''), setAdding(false))} />
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className={BTN}>
            New agent
          </button>
        )}
      </div>
      <Heading note="A shared agent holds only words and names: no key, no connector address, no command and no history. A mode freer than asking first is never taken from someone else's agent.">
        Import one
      </Heading>
      <Import />
    </>
  );
}
