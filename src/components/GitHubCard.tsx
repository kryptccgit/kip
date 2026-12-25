import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, ExternalLink, Github, Loader2, Lock, Search, X } from 'lucide-react';
import { TOPIC, type AddonShare } from '@shared/addons';
import { VIA_NAME, type GitHubCode, type GitHubRepo, type GitHubVia, type GitHubView } from '@shared/github';
import type { Project } from '@shared/types';
import { cls, timeAgo } from '../lib/format';
import { useApp } from '../state/store';
import { BTN, BTN_PRIMARY } from './settings/parts';
import { Toggle, useEscape } from './ui';

// The person's GitHub, linked once (electron/githubacct.ts): the card in Settings, Connectors, and the same buttons
// wherever something needs it (opening a repository, publishing a plugin).

/** The ways to link, for somebody who has not. */
function LinkButtons({ v, onLinked }: { v: GitHubView; onLinked: (v: GitHubView) => void }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [code, setCode] = useState<GitHubCode | null>(null);
  const [token, setToken] = useState<string | null>(null);
  useEffect(
    () =>
      window.krypt.github.onSignedIn((r) => {
        setCode(null);
        setBusy('');
        if (r.ok) void window.krypt.github.view().then(onLinked);
        else setError(r.error ?? 'That did not work.');
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const go = async (via: GitHubVia, arg?: string): Promise<void> => {
    setError('');
    setBusy(via + (arg ?? ''));
    const r = await window.krypt.github.connect(via, arg);
    setBusy('');
    if (r.ok) onLinked(r.value);
    else setError(r.error);
  };
  const signIn = async (): Promise<void> => {
    setError('');
    setBusy('web');
    const r = await window.krypt.github.signIn();
    if (r.ok) return setCode(r.value);
    setBusy('');
    setError(r.error);
  };
  const spin = (k: string): JSX.Element | null => (busy === k ? <Loader2 className="mr-1.5 inline h-3.5 w-3.5 animate-spin" /> : null);
  if (code)
    return (
      <div data-github-code>
        <div className="text-sm text-white/80">Type this code on GitHub, then come back. It links by itself.</div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="select-all rounded-lg border border-white/15 bg-black/30 px-3 py-1.5 font-mono text-lg tracking-widest text-white">{code.code}</span>
          <button className={BTN_PRIMARY} onClick={() => (void navigator.clipboard.writeText(code.code), void window.krypt.openExternal(code.url))}>
            <Copy className="mr-1.5 inline h-3.5 w-3.5" /> Copy it and open GitHub
          </button>
          <button className={BTN} onClick={() => (void window.krypt.github.cancel(), setCode(null), setBusy(''))}>
            Cancel
          </button>
        </div>
      </div>
    );
  return (
    <div data-github-link>
      <div className="flex flex-wrap items-center gap-2">
        {v.desktop.map((name) => (
          <button key={name} className={BTN_PRIMARY} disabled={!!busy} onClick={() => void go('desktop', name)}>
            {spin(`desktop${name}`)}Use GitHub Desktop ({name})
          </button>
        ))}
        {v.canSignIn && (
          <button className={v.desktop.length ? BTN : BTN_PRIMARY} disabled={!!busy} onClick={() => void signIn()}>
            {spin('web')}Sign in with GitHub
          </button>
        )}
        <button className={BTN} disabled={!!busy} title="What git push uses on this computer" onClick={() => void go('git')}>
          {spin('git')}Use git's sign-in
        </button>
        <button className={BTN} disabled={!!busy} onClick={() => void go('cli')}>
          {spin('cli')}Use the GitHub CLI
        </button>
        <button className={BTN} disabled={!!busy} onClick={() => setToken(token === null ? '' : null)}>
          Paste a token
        </button>
      </div>
      {token !== null && (
        <form className="mt-3 flex max-w-lg gap-2" onSubmit={(e) => (e.preventDefault(), void go('token', token))}>
          <input autoFocus type="password" className="input flex-1 text-sm" aria-label="GitHub token" placeholder="ghp_… or github_pat_…" value={token} onChange={(e) => setToken(e.target.value)} />
          <button type="submit" className={BTN_PRIMARY} disabled={!token.trim() || !!busy}>
            Link
          </button>
          <button type="button" className={BTN} onClick={() => void window.krypt.openExternal('https://github.com/settings/tokens')}>
            Make one <ExternalLink className="ml-1 inline h-3 w-3" />
          </button>
        </form>
      )}
      {error && <div role="alert" className="mt-3 text-sm text-rose-200">{error}</div>}
    </div>
  );
}

const useGitHub = (): [GitHubView | null, (v: GitHubView) => void] => {
  const [v, setV] = useState<GitHubView | null>(null);
  useEffect(() => void window.krypt.github.view().then(setV), []);
  return [v, setV];
};

/** `plain`: inside a plugin's page, which has its own frame and tells the page what changed. */
export function GitHubCard({ plain, onChange }: { plain?: boolean; onChange?: () => void } = {}) {
  const [v, put] = useGitHub();
  const setV = (n: GitHubView): void => (put(n), onChange?.());
  const [error, setError] = useState('');
  if (!v) return null;
  const agents = async (on: boolean): Promise<void> => {
    const r = await window.krypt.github.agents(on);
    setError(r.ok ? '' : r.error);
    if (r.ok) setV(r.value);
  };
  return (
    <div data-github={v.login ?? ''} className={plain ? '' : 'glass-card mb-6 rounded-xl p-4'}>
      <div className={plain && !v.login ? 'hidden' : 'flex items-center gap-3'}>
        <Github className="h-5 w-5 shrink-0 text-white/80" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white">{v.login ? `GitHub: ${v.login}` : 'Link your GitHub'}</div>
          <div className="text-xs text-krypt-muted">{v.login ? `Through ${VIA_NAME[v.via ?? 'token']}.` : 'Open any of your repositories, watch pull requests, read issues and publish plugins.'}</div>
        </div>
        {v.login && (
          <button className={BTN} onClick={() => void window.krypt.github.unlink().then(setV)}>
            Unlink
          </button>
        )}
      </div>
      <div className={plain ? '' : 'mt-4'}>
        {v.login ? plain ? null : (
          <div className="flex items-center gap-3 border-t border-white/[0.07] pt-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm text-white/90">Let agents use it</div>
              <div className="text-xs text-krypt-muted">Every agent can then read your repositories, issues and pull requests, and change them. Each thread's access setting still decides what needs your yes.</div>
            </div>
            <Toggle on={v.agents} onChange={(on) => void agents(on)} />
          </div>
        ) : (
          <LinkButtons v={v} onLinked={setV} />
        )}
        {error && <div role="alert" className="mt-2 text-sm text-rose-200">{error}</div>}
      </div>
    </div>
  );
}

/** Pick one of the person's repositories. It is copied to this computer and opened as a project. */
export function RepoPick({ onClose, onPick }: { onClose: () => void; onPick: (p: Project) => void }) {
  const [v, setV] = useGitHub();
  const [list, setList] = useState<GitHubRepo[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  useEscape(() => (busy ? undefined : onClose()));
  useEffect(() => {
    if (v?.login) void window.krypt.github.repos().then((r) => (r.ok ? setList(r.value) : setError(r.error)));
  }, [v?.login]);
  const shown = useMemo(() => (list ?? []).filter((r) => `${r.name} ${r.about}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 200), [list, q]);
  const open = async (name: string): Promise<void> => {
    setError('');
    setBusy(name);
    const r = await window.krypt.github.open(name);
    setBusy('');
    if (r.ok) onPick(r.value);
    else setError(r.error);
  };
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 p-6" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Open from GitHub" data-repo-pick className="glass-card flex max-h-[70vh] w-full max-w-xl flex-col rounded-2xl p-5">
        <div className="flex items-center gap-2">
          <Github className="h-4 w-4 text-white/80" />
          <div className="flex-1 text-base font-semibold text-white">{v?.login ? `${v.login}'s repositories` : 'Link your GitHub'}</div>
          <button aria-label="Close" disabled={!!busy} onClick={onClose} className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white">
            <X className="h-4 w-4" />
          </button>
        </div>
        {v && !v.login && <div className="mt-4"><LinkButtons v={v} onLinked={setV} /></div>}
        {v?.login && (
          <>
            <div className="relative mt-4">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/35" />
              <input autoFocus className="input w-full pl-9 text-sm" aria-label="Search your repositories" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="mt-3 min-h-[120px] overflow-y-auto">
              {!list && !error && <Loader2 className="mx-auto mt-10 h-5 w-5 animate-spin text-white/40" />}
              {list && !shown.length && <div className="mt-10 text-center text-sm text-krypt-muted">{list.length ? 'None by that name.' : 'No repositories yet.'}</div>}
              {shown.map((r) => (
                <button key={r.name} data-repo={r.name} disabled={!!busy} onClick={() => void open(r.name)} className={cls('flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-white/[0.06]', busy && busy !== r.name && 'opacity-40')}>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-white/90">{r.name}</div>
                    {r.about && <div className="truncate text-xs text-krypt-muted">{r.about}</div>}
                  </div>
                  {r.private && <Lock aria-label="Private" className="h-3.5 w-3.5 shrink-0 text-white/35" />}
                  <span className="shrink-0 text-xs text-white/35">{busy === r.name ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : r.pushed ? timeAgo(r.pushed) : ''}</span>
                </button>
              ))}
            </div>
          </>
        )}
        {error && <div role="alert" className="mt-3 text-sm text-rose-200">{error}</div>}
      </div>
    </div>
  );
}

/** One press: a public repository with the plugin in it and the topic that lists it. */
export function PublishPlugin({ name, share }: { name: string; share: AddonShare }) {
  const [v, setV] = useGitHub();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ url: string; updated: boolean } | null>(null);
  if (!v) return null;
  const go = async (): Promise<void> => {
    setBusy(true);
    setError('');
    const r = await window.krypt.addons.publish(share);
    setBusy(false);
    if (r.ok) setDone(r.value);
    else setError(r.error);
  };
  return (
    <div data-publish={done ? 'done' : ''} className="glass-card mt-4 max-w-xl rounded-xl p-4">
      {done ? (
        <div className="flex items-center gap-3">
          <Check className="h-5 w-5 shrink-0 text-emerald-300" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white">{done.updated ? 'Updated on GitHub' : 'It is public'}</div>
            <div className="text-xs text-krypt-muted">GitHub can take a few minutes to list it under Search plugins.</div>
          </div>
          <button className={BTN} onClick={() => (void navigator.clipboard.writeText(done.url), useApp.getState().toast('ok', 'Copied.'))}>Copy the link</button>
          <button className={BTN} onClick={() => void window.krypt.openExternal(done.url)}>Open it</button>
        </div>
      ) : v.login ? (
        <>
          <button className={BTN_PRIMARY} disabled={busy} onClick={() => void go()}>
            {busy ? <Loader2 className="mr-1.5 inline h-3.5 w-3.5 animate-spin" /> : <Github className="mr-1.5 inline h-3.5 w-3.5" />} Publish to GitHub
          </button>
          <div className="mt-2 text-xs text-krypt-muted">
            Makes the public repository <span className="text-white/80">{v.login}/{name}</span>, or updates it, with the topic <span className="font-mono text-white/80">{TOPIC}</span>. Anyone can read it.
          </div>
        </>
      ) : (
        <>
          <div className="mb-3 text-sm text-white/80">Link GitHub to publish it in one press.</div>
          <LinkButtons v={v} onLinked={setV} />
        </>
      )}
      {error && <div role="alert" className="mt-3 text-sm text-rose-200">{error}</div>}
    </div>
  );
}
