import { useEffect, useState } from 'react';
import { Check, ChevronDown, Folder, FolderOpen, FolderPlus, Github, MessageSquareDashed } from 'lucide-react';
import { useApp } from '../state/store';
import { RepoPick } from './GitHubCard';
import { MENU_HEAD, MENU_ITEM, PopMenu } from './PopMenu';

/**
 * Where a thread works: the projects, a folder of your own, a new folder by name, or none (a scratch folder).
 * On Home it picks for the next thread; on an empty thread it moves it. '' is no project.
 */
export function FolderPick({ value, name, onPick, disabled }: { value: string; /** What the closed menu says when `value` is not a listed project. */ name?: string; onPick: (pid: string) => void; disabled?: string }) {
  const all = useApp((s) => s.projects);
  const projects = all.filter((p) => !p.scratch && !p.scan);
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [root, setRoot] = useState('');
  const [repos, setRepos] = useState(false);
  useEffect(() => {
    if (naming !== null && !root) void window.krypt.home().then((h) => setRoot(h.path));
  }, [naming, root]);
  const close = (): void => (setAnchor(null), setNaming(null), setError(''));
  const pick = (pid: string): void => (close(), onPick(pid));
  const open = async (): Promise<void> => {
    close();
    const p = await window.krypt.addProject();
    if (p) (useApp.getState().knowProject(p), onPick(p.id));
  };
  const make = async (): Promise<void> => {
    if (!naming?.trim()) return;
    const r = await window.krypt.makeProject(naming);
    if (!r.project) return setError(r.error ?? 'That did not work.');
    useApp.getState().knowProject(r.project);
    pick(r.project.id);
  };
  return (
    <>
      <button
        type="button"
        data-menu-anchor
        data-folder-pick
        disabled={!!disabled}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        title={disabled || 'Where it works'}
        onClick={(e) => (anchor ? close() : setAnchor(e.currentTarget.getBoundingClientRect()))}
        className="glass-chip inline-flex h-8 min-w-0 max-w-[220px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-white/85 hover:text-white disabled:opacity-60"
      >
        <Folder className="h-3.5 w-3.5 shrink-0 text-krypt-muted" />
        <span className="truncate">{projects.find((p) => p.id === value)?.name ?? name ?? 'No project'}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-krypt-muted" />
      </button>
      {anchor && (
        <PopMenu anchor={anchor} onClose={close} width={270}>
          {naming === null ? (
            <>
              {projects.length > 0 && <div className={MENU_HEAD}>Projects</div>}
              <div className="max-h-[260px] overflow-y-auto">
                {projects.map((p) => (
                  <button key={p.id} role="menuitemradio" aria-checked={p.id === value} data-folder={p.id} title={p.path} onClick={() => pick(p.id)} className={MENU_ITEM}>
                    <Folder className="h-3.5 w-3.5 shrink-0 text-krypt-muted" />
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    {p.id === value && <Check className="h-3.5 w-3.5 shrink-0" />}
                  </button>
                ))}
              </div>
              {projects.length > 0 && <div className="my-1 border-t border-white/[0.07]" />}
              <button role="menuitem" data-folder-open onClick={() => void open()} className={MENU_ITEM}>
                <FolderOpen className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> Choose a folder…
              </button>
              <button role="menuitem" data-folder-new onClick={() => setNaming('')} className={MENU_ITEM}>
                <FolderPlus className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> New folder…
              </button>
              <button role="menuitem" data-folder-github onClick={() => (close(), setRepos(true))} className={MENU_ITEM}>
                <Github className="h-3.5 w-3.5 shrink-0 text-krypt-muted" /> From GitHub…
              </button>
              <button role="menuitemradio" aria-checked={!value} data-folder="" onClick={() => pick('')} className={MENU_ITEM}>
                <MessageSquareDashed className="h-3.5 w-3.5 shrink-0 text-krypt-muted" />
                <span className="flex-1">No project, just a chat</span>
                {!value && <Check className="h-3.5 w-3.5 shrink-0" />}
              </button>
            </>
          ) : (
            <form
              className="p-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                void make();
              }}
            >
              <div className="text-[13px] font-semibold text-white">New folder</div>
              <input autoFocus aria-label="Folder name" value={naming} onChange={(e) => (setNaming(e.target.value), setError(''))} placeholder="my-website" className="input mt-2 w-full py-1.5 text-sm" />
              <div className={`mt-1.5 break-words text-[11px] leading-snug ${error ? 'text-rose-200' : 'text-white/45'}`}>{error || (root ? `Made in ${root}${root.includes('\\') ? '\\' : '/'}Projects` : '\u00a0')}</div>
              <div className="mt-2 flex justify-end gap-2">
                <button type="button" onClick={() => setNaming(null)} className="krypt-btn-ghost rounded-lg border px-3 py-1.5 font-semibold text-white/80">
                  Back
                </button>
                <button type="submit" disabled={!naming.trim()} className="krypt-btn-primary rounded-lg px-3 py-1.5 font-semibold text-white disabled:opacity-40">
                  Make it
                </button>
              </div>
            </form>
          )}
        </PopMenu>
      )}
      {repos && <RepoPick onClose={() => setRepos(false)} onPick={(p) => (setRepos(false), useApp.getState().knowProject(p), onPick(p.id))} />}
    </>
  );
}
