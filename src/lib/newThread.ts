import { KIP, type Project, type ThreadMeta } from '@shared/types';

/** Where "New thread" starts one: the open thread's project, else the first real one. Undefined: there is none, so a scratch chat. */
export function newThreadProject(s: { threads: Pick<ThreadMeta, 'id' | 'projectId'>[]; projects: Pick<Project, 'id' | 'scratch' | 'scan'>[]; activeThreadId: string | null }): string | undefined {
  const pid = s.threads.find((t) => t.id === s.activeThreadId)?.projectId;
  if (pid && pid !== KIP && s.projects.some((p) => p.id === pid)) return pid;
  return s.projects.find((p) => !p.scratch && !p.scan)?.id;
}

/** The chat with no project worked in last: Home offers to go on there, since a message sent from Home starts in a new empty folder. */
export function lastScratch<T extends Pick<ThreadMeta, 'projectId' | 'updatedAt' | 'side' | 'settledAt'>>(threads: T[], projects: Pick<Project, 'id' | 'scratch' | 'scan'>[]): T | undefined {
  const scratch = new Set(projects.filter((p) => p.scratch && !p.scan).map((p) => p.id));
  return threads.filter((t) => scratch.has(t.projectId) && !t.side && !t.settledAt).sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/** Projects as a list to pick from: every chat without a project is called "Scratch", so each says which chat it is. A usage scan's own folder is left out. */
export function projectPicks(projects: Pick<Project, 'id' | 'name' | 'scratch' | 'scan'>[], threads: Pick<ThreadMeta, 'projectId' | 'title' | 'side'>[]): Array<{ id: string; name: string }> {
  return projects.filter((p) => !p.scan).map((p) => {
    const chat = p.scratch ? (threads.find((t) => t.projectId === p.id && !t.side)?.title ?? '') : '';
    return { id: p.id, name: chat ? `${p.name}: ${chat}` : p.name };
  });
}

/** The projects left once a thread is gone: main removes a scratch chat's folder with its last thread and says nothing. */
export function withoutEmptyScratch<P extends Pick<Project, 'id' | 'scratch'>>(projects: P[], pid: string | undefined, threads: Pick<ThreadMeta, 'projectId'>[]): P[] {
  return projects.filter((p) => p.id !== pid || !p.scratch || threads.some((t) => t.projectId === pid));
}
