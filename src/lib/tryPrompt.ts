import { KIP } from '@shared/types';
import { useApp } from '../state/store';

/** Put something to ask in a message box, and send nothing: the open thread when it fits, else a new one in the project last used. */
export async function tryPrompt(text: string, fits: (projectId: string) => boolean = () => true): Promise<boolean> {
  const st = useApp.getState();
  const ok = (pid: string): boolean => pid !== KIP && fits(pid);
  const open = st.threads.find((t) => t.id === st.activeThreadId);
  if (open && !open.side && !open.settledAt && ok(open.projectId)) await st.selectThread(open.id);
  else {
    const last = [...st.threads].sort((a, b) => b.updatedAt - a.updatedAt).find((t) => ok(t.projectId) && st.projects.some((x) => x.id === t.projectId));
    const pid = last?.projectId ?? st.projects.find((x) => ok(x.id))?.id;
    if (!pid) {
      st.toast('warn', 'Add a project first: a thread needs a folder to work in.');
      return false;
    }
    await st.newThread(pid);
  }
  const tid = useApp.getState().activeThreadId;
  if (tid) useApp.getState().setDraft(tid, text, true);
  return !!tid;
}
