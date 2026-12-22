import type { ReactNode } from 'react';
import { TOKEN_PRESETS, tokenPresetOf, type TokenPresetId } from '@shared/tokenPresets';
import { tunedOf } from '@shared/tune';
import { KIP, type AgentTemplate, type ThreadMeta } from '@shared/types';
import { openPlate, usePlates } from '../lib/plates';
import { useSimple } from '../lib/simple';
import { useApp } from '../state/store';
import { Select } from './Composer';
import { FolderPick } from './FolderPick';
import { GlassSegmented } from './glass/GlassSegmented';

/** The choice that opens the Agents page instead of picking one. */
const MAKE = '__make';

const NO_TEMPLATES: AgentTemplate[] = [];

/** One line a preset, true of the knobs a thread's own preset carries (`store.settingsFor`). */
export const USE_NOTE: Record<TokenPresetId, string> = {
  full: 'Every tool and skill, long files read whole. The most each request can carry.',
  balanced: 'Leaves out tools that do nothing here and outlines very long files.',
  lean: 'Balanced, plus helpers on the quick model and outlines from 1,000 lines.',
  saver: 'The least each request can carry: no skills, outlines from 600 lines, small subagents.',
};
const SHORT: Record<TokenPresetId, string> = { full: 'Everything', balanced: 'Balanced', lean: 'Lean', saver: 'Saver' };

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_1fr] items-start gap-x-3 py-1.5">
      <div className="pt-[7px] text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">{label}</div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">{children}</div>
        {hint && <div className="mt-1 break-words text-[11px] leading-snug text-white/40 [overflow-wrap:anywhere]">{hint}</div>}
      </div>
    </div>
  );
}

/** Whether a thread can still be set up: an ordinary one nobody has written in. */
export const canSetUp = (meta: ThreadMeta): boolean => meta.projectId !== KIP && !meta.side && !meta.crew && !meta.reviewOf && !meta.reping && !meta.compare;

/**
 * What an empty thread can start with that the message box does not show: its name, the folder it works in, usage for
 * this thread, an agent, a plate. Simple shows the first two.
 * Every row already holds the person's default, so none needs an answer. Model and access were here too, a second
 * copy of the message box's own pickers.
 */
export function ThreadSetup({ meta }: { meta: ThreadMeta }) {
  const simple = useSimple();
  const toast = useApp((s) => s.toast);
  const setDraft = useApp((s) => s.setDraft);
  const providers = useApp((s) => s.providers);
  const templates = useApp((s) => s.settings.templates) ?? NO_TEMPLATES;
  const appPreset = useApp((s) => tokenPresetOf(s.settings));
  // What a scan found for this model goes before the app-wide preset. On Auto the model is known only once a message is sent.
  const tuned = useApp((s) => (meta.auto ? undefined : tunedOf(s.settings, meta.provider, meta.model)));
  const plates = usePlates();
  const kind = providers.find((p) => p.id === (meta.provider ?? 'claude'))?.kind ?? 'claude';
  const used = meta.preset ?? tuned?.preset ?? appPreset;
  const say = (note: string | null): void => {
    if (note) toast('warn', note);
  };
  const project = useApp((s) => s.projects.find((p) => p.id === meta.projectId));
  const rename = useApp((s) => s.renameThread);
  const named = meta.title === 'New thread' ? '' : meta.title;
  const setName = (v: string): void => {
    if (v.trim() !== named) void rename(meta.id, v.trim() || 'New thread');
  };
  const place = async (pid: string): Promise<void> => {
    const r = await window.krypt.placeThread(meta.id, pid || null);
    if (r.project) useApp.getState().knowProject(r.project);
    if (r.error) return toast('warn', r.error);
    // Main dropped the scratch folder it left, when nothing else was in it.
    if (project?.scratch && r.meta?.projectId !== project.id) useApp.setState((s) => ({ projects: s.projects.filter((p) => p.id !== project.id || s.threads.some((t) => t.id !== meta.id && t.projectId === p.id)) }));
  };
  return (
    <div data-thread-setup className="no-drag mx-auto mt-5 max-w-xl rounded-2xl border border-white/10 bg-white/[0.025] px-4 py-2.5 text-left">
      <Row label="Name">
        {/* Kept when you leave the box; the header and the sidebar show it at once. */}
        <input
          key={named}
          data-thread-name
          defaultValue={named}
          maxLength={120}
          aria-label="Thread name"
          placeholder="Named from your first message"
          onBlur={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.nativeEvent.isComposing && e.currentTarget.blur()}
          className="input w-full max-w-[320px] py-1.5 text-xs"
        />
      </Row>
      <Row label="Works in" hint={project && !project.scratch ? project.path : undefined}>
        <FolderPick value={project?.scratch ? '' : meta.projectId} onPick={(pid) => void place(pid)} disabled={meta.worktree ? 'It has its own copy of the project. Start a new thread to work somewhere else.' : undefined} />
      </Row>
      {!simple && (
        <Row label="Usage" hint={`${used ? USE_NOTE[used] : 'Your own mix of Token use settings.'}${kind === 'acp' ? ' On this agent it sets what Kip adds (skills and its own tools), not the agent\'s own prompt.' : ''} For this thread only, fixed once its first message is sent.`}>
          <GlassSegmented
            size="xs"
            wrap
            className="max-w-full"
            value={meta.preset ?? ''}
            onChange={(v) => void window.krypt.setThreadPreset(meta.id, v || null).then(say)}
            options={[
              tuned
                ? { value: '', label: `Tuned: ${SHORT[tuned.preset]}`, title: 'What your last scan found for this model (Settings, Token use).' }
                : { value: '', label: `App: ${appPreset ? SHORT[appPreset] : 'Custom'}`, title: 'Follow Token use in Settings, as every other thread does.' },
              ...TOKEN_PRESETS.map((p) => ({ value: p.id as string, label: SHORT[p.id], title: p.note })),
            ]}
          />
        </Row>
      )}
      {!simple && (
        <Row label="Agent">
          <Select
            title="Agent: one of your own, with its standing instructions, model and mode for this thread."
            value={meta.template?.id ?? ''}
            onChange={(v) =>
              v === MAKE ? useApp.getState().openSettings('templates') :
              void window.krypt.templates.apply(meta.id, v || null).then((note) => {
                say(note);
                const starter = templates.find((t) => t.id === v)?.starter;
                if (starter) setDraft(meta.id, starter, true);
              })
            }
            options={[{ value: '', label: 'No agent' }, ...templates.map((t) => ({ value: t.id, label: `As ${t.name}` })), ...(meta.template && !templates.some((t) => t.id === meta.template?.id) ? [{ value: meta.template.id, label: `As ${meta.template.name}` }] : []), { value: MAKE, label: 'Make an agent…' }]}
          />
        </Row>
      )}
      {!simple && plates.length > 0 && (
        <Row label="Boilerplate">
          <Select
            title="Boilerplate: start from one of your plates. Its message goes into the box; nothing is sent until you send it."
            value=""
            onChange={(v) => {
              const b = plates.find((p) => p.id === v);
              if (!b) return;
              // Blanks to fill or files to write: the dialog shows both first.
              if (b.blanks.length || b.files) return openPlate(b.id, meta.id);
              void window.krypt.plates.get(b.id).then((p) => {
                if (p?.body) setDraft(meta.id, p.body, true);
              });
            }}
            options={[{ value: '', label: 'None' }, ...plates.map((p) => ({ value: p.id, label: p.name }))]}
          />
        </Row>
      )}
    </div>
  );
}
