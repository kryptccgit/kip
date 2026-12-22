import { cronOk } from '@shared/cron';
import { flowBlocks } from '@shared/flow';
import { KIP, type Automation } from '@shared/types';

// What the automation form says about itself: why it can't be saved yet, and what its closed "More options" hold.

/** What its event trigger still needs, or null. */
export function eventMissing(e: Automation['event']): string | null {
  if (e?.kind === 'github') {
    if (!/^[\w.-]+\/[\w.-]+$/.test(e.repo.trim())) return 'Type the GitHub repository as owner/repo.';
    if (!e.on.length) return 'Pick what on GitHub starts it.';
  }
  if (e?.kind === 'sentry') {
    if (!e.org.trim()) return 'Type the Sentry organization.';
    if (!e.project.trim()) return 'Type the Sentry project.';
  }
  return null;
}

/** The first thing that keeps it from being saved, in words, or null. */
export function formMissing(a: Automation, o: { projects: string[]; agent: boolean; canvas?: boolean; now: number }): string | null {
  const s = a.schedule;
  if (!a.name.trim()) return 'Give it a name to save.';
  if (!a.prompt.trim()) return o.canvas ? 'Start needs a first prompt.' : 'Say what to do.';
  if (a.projectId !== KIP && !o.projects.includes(a.projectId)) return 'Pick a project.';
  if (s.kind === 'daily' && !s.days.length) return 'Pick at least one day.';
  if (s.kind === 'cron' && !cronOk(s.expr)) return 'Fix the cron line.';
  // One that is off may keep its past time: it does not run.
  if (s.kind === 'once' && a.enabled && s.at <= o.now) return 'That time has passed. Pick a later one.';
  if (!o.agent && !a.model) return 'Pick a model.';
  return eventMissing(a.event) ?? (flowBlocks(a.flow) ? 'Fix what the canvas lists to save.' : null);
}

/** What is set under "More options", so a closed fold hides nothing. */
export function moreSet(a: Automation): string[] {
  const out: string[] = [];
  if (a.event) out.push('starts on an event');
  if (a.precheck) out.push('check first');
  if (a.goal) out.push('a goal');
  if (a.templateId) out.push('one of your agents');
  if (a.worktree) out.push('its own worktree');
  if (a.threadPer === 'automation') out.push(a.fresh ? 'one thread, clean each run' : 'one thread');
  if (a.whenBusy === 'wait' && a.threadPer === 'automation') out.push('waits for a busy thread');
  if (a.hook) out.push('starts from a URL');
  if (a.quietSkip) out.push('skips when nothing happened');
  if (!a.catchUp && ['daily', 'once', 'cron'].includes(a.schedule.kind)) out.push('no catching up');
  if (a.limits) out.push('its own limits');
  if (a.grants?.on) out.push('only what is granted');
  return out;
}
