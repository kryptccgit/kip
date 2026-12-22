import { useCallback, useEffect, useState } from 'react';
import { FileInput, Loader2, Plus, Trash2 } from 'lucide-react';
import type { BrowserProfile } from '@shared/types';
import { useApp } from '../../state/store';
import { BTN, BTN_DANGER, BTN_PRIMARY, Card, Heading } from './parts';

// Browser profiles: sign-ins the preview keeps. Everything here is the person's own doing; no agent can make,
// pick or fill a profile. Cookie values never come to this window: main sends site names and counts.

type Site = { site: string; cookies: number };
type Held = { token: string; sites: Array<{ site: string; cookies: number; expired: number }>; skipped: number };

export function BrowserProfiles() {
  // The fallback sits outside the selector: a selector that makes a new list on every call never settles, and React
  // stops the page with "maximum update depth" (that took the whole Connectors page down where no profile was saved).
  const profiles = useApp((s) => s.settings.browserProfiles) ?? [];
  const toast = useApp((s) => s.toast);
  const [name, setName] = useState('');
  const add = (): void =>
    void window.krypt.profiles.save({ name }).then((r) => {
      if (r.error) return toast('warn', r.error);
      setName('');
    });
  return (
    <>
      <Heading note="A profile keeps the preview signed in: sign in once in a thread's Preview panel, and that thread's agent sees the same signed-in pages in its own copy. Pick a thread's profile in its Preview panel. Without one the preview forgets everything when the app closes. An agent reaches sites beyond this computer only when its preview is set to Any site.">
        Browser profiles
      </Heading>
      <div className="space-y-2">
        {profiles.map((p) => (
          <Profile key={p.id} p={p} />
        ))}
        <div className="flex gap-2">
          <input className="input flex-1 py-1.5 text-xs" placeholder="A name, like Work or Staging" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && name.trim() && add()} />
          <button disabled={!name.trim()} onClick={add} className={BTN_PRIMARY}>
            <Plus className="mr-1 inline h-3 w-3" />
            New profile
          </button>
        </div>
      </div>
    </>
  );
}

function Profile({ p }: { p: BrowserProfile }) {
  const toast = useApp((s) => s.toast);
  const [sites, setSites] = useState<Site[] | null>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [sure, setSure] = useState(false);
  const look = useCallback(() => void window.krypt.profiles.sites(p.id).then(setSites), [p.id]);
  useEffect(look, [look]);
  // A file left unpicked is dropped in main too.
  useEffect(() => () => void window.krypt.profiles.dropFile(), []);

  const pick = (): void =>
    void window.krypt.profiles.pickCookies().then((r) => {
      if (!r) return;
      if (r.error || !r.token) return toast('warn', r.error ?? 'That file could not be read.');
      setHeld({ token: r.token, sites: r.sites, skipped: r.skipped });
      setPicked(new Set());
      setQ('');
    });
  const shown = held ? held.sites.filter((s) => !q.trim() || s.site.includes(q.trim().toLowerCase())) : [];
  const bring = (): void => {
    if (!held) return;
    setBusy(true);
    void window.krypt.profiles
      .importCookies(p.id, held.token, [...picked])
      .then((r) => {
        if (r.error) toast('warn', r.error);
        else toast(r.failed ? 'warn' : 'ok', `${r.added} cookie${r.added === 1 ? '' : 's'} added to ${p.name}.${r.failed ? ` ${r.failed} were refused by the browser.` : ''}`);
        setHeld(null);
        look();
      })
      .finally(() => setBusy(false));
  };
  const total = sites?.reduce((n, s) => n + s.cookies, 0) ?? 0;
  return (
    <Card title={p.name} sub={sites === null ? 'Reading…' : sites.length ? `${sites.length} site${sites.length === 1 ? '' : 's'}, ${total} cookie${total === 1 ? '' : 's'}` : 'Empty: nothing signed in yet'}>
      <div className="space-y-3 text-xs">
        {sites && sites.length > 0 && (
          <div className="max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-white/[0.06] p-2">
            {sites.map((s) => (
              <div key={s.site} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-mono text-white/80">{s.site}</span>
                <span className="shrink-0 text-white/40">{s.cookies}</span>
                <button title={`Sign out of ${s.site} in this profile`} onClick={() => void window.krypt.profiles.clear(p.id, s.site).then(look)} className="shrink-0 rounded p-0.5 text-white/40 hover:text-rose-300">
                  <Trash2 className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        )}
        {!held ? (
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={pick} className={BTN}>
              <FileInput className="mr-1 inline h-3 w-3" />
              Import cookies from a file…
            </button>
            {sites && sites.length > 0 && (
              <button onClick={() => void window.krypt.profiles.clear(p.id).then(look)} className={BTN}>
                Sign out of everything
              </button>
            )}
            {sure ? (
              <>
                <button onClick={() => void window.krypt.profiles.remove(p.id)} className={BTN_DANGER}>
                  Remove it and its sign-ins
                </button>
                <button onClick={() => setSure(false)} className={BTN}>
                  Keep it
                </button>
              </>
            ) : (
              <button onClick={() => setSure(true)} className={BTN}>
                Remove
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2 rounded-lg border border-white/[0.08] p-2.5">
            <div className="text-krypt-muted">
              Cookies are sign-ins: a thread on this profile browses as you on the sites you tick. Tick only what the work needs.{held.skipped ? ` ${held.skipped} line${held.skipped === 1 ? '' : 's'} in the file were not cookies and are left out.` : ''}
            </div>
            <div className="flex gap-2">
              <input className="input flex-1 py-1 text-xs" placeholder={`Filter ${held.sites.length} sites`} value={q} onChange={(e) => setQ(e.target.value)} />
              <button onClick={() => setPicked(new Set([...picked, ...shown.map((s) => s.site)]))} className={BTN}>
                Tick shown
              </button>
              <button onClick={() => setPicked(new Set())} className={BTN}>
                None
              </button>
            </div>
            <div className="max-h-44 space-y-0.5 overflow-y-auto">
              {shown.map((s) => (
                <label key={s.site} className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-white/[0.04]">
                  <input
                    type="checkbox"
                    checked={picked.has(s.site)}
                    onChange={(e) => {
                      const n = new Set(picked);
                      if (e.target.checked) n.add(s.site);
                      else n.delete(s.site);
                      setPicked(n);
                    }}
                  />
                  <span className="min-w-0 flex-1 truncate font-mono text-white/80">{s.site}</span>
                  <span className="shrink-0 text-white/40">
                    {s.cookies}
                    {s.expired ? `, ${s.expired} out of date` : ''}
                  </span>
                </label>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button disabled={!picked.size || busy} onClick={bring} className={BTN_PRIMARY}>
                {busy && <Loader2 className="mr-1 inline h-3 w-3 animate-spin" />}
                Add {picked.size} site{picked.size === 1 ? '' : 's'} to {p.name}
              </button>
              <button onClick={() => (setHeld(null), void window.krypt.profiles.dropFile())} className={BTN}>
                Don&apos;t import
              </button>
            </div>
          </div>
        )}
        <div className="text-[11px] text-white/35">
          The file is a cookies.txt or JSON export from your browser (a cookie export extension writes one). Kip does not read another browser&apos;s cookie store itself.
        </div>
      </div>
    </Card>
  );
}
