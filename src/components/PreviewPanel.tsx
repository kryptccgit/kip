import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, MousePointerClick, RotateCw, Server, Share2, X } from 'lucide-react';
import { KIP, type Item, type ServerInfo, type ShareState, type ThreadMeta } from '@shared/types';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { MENU_HEAD, MENU_ITEM, PopMenu } from './PopMenu';
import { Toggle } from './ui';
import { ResizeHandle, usePanelSize } from './Resize';
import { usePanel } from '../lib/shell';
import { PanelHead } from './PanelHead';
import { GlassSegmented } from './glass/GlassSegmented';

// The app a thread is building, beside the chat: a dev server the agent
// started (localhost addresses in the transcript are offered), or an HTML file
// it wrote. Reloads by itself when the agent changes files.

/** The webview element, as far as this panel uses it. */
interface WebviewEl extends HTMLElement {
  reload(): void;
  goBack(): void;
  goForward(): void;
  canGoBack(): boolean;
  canGoForward(): boolean;
  getURL(): string;
  loadURL(url: string): Promise<void>;
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
}

/** What the picker hands back about the element the person clicked. */
interface Picked {
  selector: string;
  text: string;
  html: string;
  url: string;
  /** Component names around it, innermost first, and the source line when a development build of the page says. */
  inside: string[];
  source: string;
}

// Runs in the previewed page: outlines what is under the mouse, and the next click picks it (Escape gives up).
// The page is the person's own app; nothing here reads a field's typed value.
const PICK = `new Promise((done) => {
  if (window.__kryptPick) window.__kryptPick(null);
  const box = document.createElement('div');
  box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #a78bfa;background:rgba(167,139,250,.16);border-radius:3px;left:0;top:0;width:0;height:0';
  const tag = document.createElement('div');
  tag.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;background:#0b0a12;color:#fff;font:11px/1.5 ui-monospace,Consolas,monospace;padding:1px 6px;border-radius:4px;max-width:60vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;left:0;top:0';
  document.documentElement.append(box, tag);
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : s);
  const one = (el) => {
    if (el.id) return '#' + esc(el.id);
    let s = el.tagName.toLowerCase();
    const cl = [...el.classList].filter((c) => c.length < 30 && !/[:\\[\\]\\/]/.test(c)).slice(0, 2);
    if (cl.length) s += '.' + cl.map(esc).join('.');
    const sibs = el.parentElement ? [...el.parentElement.children].filter((x) => x.tagName === el.tagName) : [];
    if (sibs.length > 1) s += ':nth-of-type(' + (sibs.indexOf(el) + 1) + ')';
    return s;
  };
  const path = (el) => {
    const parts = [];
    for (let x = el, i = 0; x && x.nodeType === 1 && x !== document.documentElement && i < 5; x = x.parentElement, i++) {
      parts.unshift(one(x));
      if (x.id) break;
    }
    return parts.join(' > ');
  };
  const react = (el) => {
    const out = { inside: [], source: '' };
    try {
      const k = Object.keys(el).find((x) => x.startsWith('__reactFiber$'));
      for (let f = k ? el[k] : null, n = 0; f && n < 60; f = f.return, n++) {
        const t = f.type;
        const name = typeof t === 'function' ? t.displayName || t.name : t && typeof t === 'object' ? t.displayName || (t.render && t.render.name) : '';
        if (name && out.inside.length < 3 && !out.inside.includes(name)) out.inside.push(name);
        if (!out.source && f._debugSource && f._debugSource.fileName) out.source = f._debugSource.fileName + ':' + f._debugSource.lineNumber;
      }
      if (!out.source) {
        const s = el.closest('[data-source],[data-inspector-relative-path]');
        if (s) out.source = s.getAttribute('data-source') || s.getAttribute('data-inspector-relative-path') + ':' + (s.getAttribute('data-inspector-line') || '');
      }
    } catch (e) {}
    return out;
  };
  let cur = null;
  const move = (e) => {
    const el = document.elementFromPoint(e.clientX, e.clientY);
    if (!el || el === box || el === tag) return;
    cur = el;
    const r = el.getBoundingClientRect();
    box.style.left = r.left + 'px'; box.style.top = r.top + 'px'; box.style.width = r.width + 'px'; box.style.height = r.height + 'px';
    tag.textContent = one(el);
    tag.style.left = Math.max(0, r.left) + 'px';
    tag.style.top = (r.top > 22 ? r.top - 22 : r.bottom + 4) + 'px';
  };
  const swallow = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
  const stop = (v) => {
    for (const t of ['mousemove', 'click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown']) window.removeEventListener(t, on[t], true);
    box.remove(); tag.remove(); window.__kryptPick = null; done(v);
  };
  const on = {
    mousemove: move, mousedown: swallow, mouseup: swallow, pointerdown: swallow, pointerup: swallow,
    click: (e) => {
      swallow(e);
      const el = cur || e.target;
      const cut = (s, n) => (s.length > n ? s.slice(0, n) + '…' : s);
      const r = react(el);
      stop({ selector: path(el), text: cut((el.innerText || el.value || el.alt || '').replace(/\\s+/g, ' ').trim(), 160), html: cut(el.outerHTML, 1200), url: location.pathname + location.search, inside: r.inside, source: r.source });
    },
    keydown: (e) => { if (e.key === 'Escape') { swallow(e); stop(null); } },
  };
  for (const t in on) window.addEventListener(t, on[t], true);
  window.__kryptPick = stop;
})`;

/** The picked element as the start of a message: where it is, then its markup, fenced. */
function describe(p: Picked): string {
  const fence = p.html.includes('```') ? '````' : '```';
  const where = [p.inside.length ? `inside ${p.inside.map((n) => `<${n}>`).join(' in ')}` : '', p.source].filter(Boolean).join(', ');
  return `In the preview (${p.url}), this element: \`${p.selector.replace(/`/g, '')}\`${where ? ` (${where})` : ''}\n${fence}html\n${p.html}\n${fence}\n`;
}

const LOCAL = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d{2,5}(?:\/[^\s'"`<>)\]]*)?/g;

/** Local addresses the agent's work mentions, newest first. */
function found(items: Item[]): string[] {
  const out: string[] = [];
  for (let i = items.length - 1; i >= 0 && out.length < 5; i--) {
    const it = items[i];
    const text = it.kind === 'text' ? it.text : it.kind === 'tool' ? it.result ?? '' : '';
    for (const m of text.match(LOCAL) ?? []) {
      const u = m.replace('0.0.0.0', 'localhost').replace(/[.,;:]+$/, '');
      if (!out.includes(u)) out.push(u);
    }
  }
  return out;
}

const EDITS = new Set(['Edit', 'MultiEdit', 'Write', 'NotebookEdit']);

/** Fix up what the person typed: a port alone, a bare host, a file path. */
function normalize(v: string): string {
  const t = v.trim();
  if (!t) return '';
  if (/^\d{2,5}$/.test(t)) return `http://localhost:${t}`;
  if (/^[a-z]:[\\/]/i.test(t) || t.startsWith('/')) return `file:///${t.replace(/\\/g, '/').replace(/^\/+/, '')}`;
  if (!/^[a-z]+:\/\//i.test(t)) return `http://${t}`;
  return t;
}

/** A temporary public link to the local site in the preview. Shown only with Share a preview on (Plugins). */
function ShareButton({ tid, url, btn }: { tid: string; url: string; btn: string }) {
  const enabled = useApp((s) => !!s.settings.previewShare);
  const toast = useApp((s) => s.toast);
  const [st, setSt] = useState<ShareState | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  useEffect(() => {
    setSt(null);
    setMenu(null);
    void window.krypt.share.state(tid).then(setSt);
    return window.krypt.share.onChange((t, s) => {
      if (t !== tid) return;
      setSt(s);
      if (!s) setMenu(null);
    });
  }, [tid]);
  if (!enabled) return null;
  const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(url);
  const copy = (link: string): void => void navigator.clipboard.writeText(link).then(() => toast('ok', 'Link copied.'));
  const click = (e: React.MouseEvent<HTMLButtonElement>): void => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (st) return setMenu(menu ? null : rect);
    setBusy(true);
    void window.krypt.share
      .start(tid, url)
      .then((r) => {
        if (typeof r === 'string') return toast('warn', r);
        setSt(r);
        setMenu(rect);
        if (!r.net) copy(r.link);
      })
      .finally(() => setBusy(false));
  };
  return (
    <>
      <button
        data-menu-anchor
        className={cls(btn, st && 'text-amber-200')}
        disabled={busy || (!st && !local)}
        onClick={click}
        title={st ? 'This site has a public link. Click to copy or stop it.' : local ? 'Make a temporary public link to this site. Anyone with the link can open it until you stop it.' : 'Only a site on this computer (localhost) can be shared.'}
      >
        <Share2 className={cls('h-3.5 w-3.5', busy && 'animate-pulse')} />
      </button>
      {menu && st && (
        <PopMenu anchor={menu} onClose={() => setMenu(null)} width={320}>
          <div className={MENU_HEAD}>Public link to {st.local.replace(/^https?:\/\//, '')}</div>
          <div className="break-all px-2.5 pb-1.5 font-mono text-[11px] text-white/85">{st.link}</div>
          <div className="px-2.5 pb-1.5 text-white/40">Anyone with it can open this site until {new Date(st.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</div>
          {st.net && (
            <div className="px-2.5 pb-1.5 text-amber-200" role="status">
              {st.net === 'waiting' ? 'Not working yet: Cloudflare is still switching this address on. Wait before you open it or send it.' : 'Cloudflare never switched this address on, so the link does not work. Stop sharing and try again later.'}
            </div>
          )}
          <button role="menuitem" className={MENU_ITEM} onClick={() => copy(st.link)}>
            Copy the link
          </button>
          <button role="menuitem" className={MENU_ITEM} onClick={() => void window.krypt.share.stop(tid)}>
            Stop sharing
          </button>
        </PopMenu>
      )}
    </>
  );
}

export function PreviewPanel({ meta, items, onClose, edge = true }: { meta: ThreadMeta; items: Item[]; onClose: () => void; /** The outermost panel: its header leaves room for the window's buttons. */ edge?: boolean }) {
  const [width, setWidth, resetWidth] = usePanelSize('preview', Math.min(window.innerWidth * 0.42, 600));
  const panel = usePanel(edge);
  const [url, setUrl] = useState(meta.preview ?? '');
  const [draft, setDraft] = useState(meta.preview ?? '');
  const [auto, setAuto] = useState(true);
  const [err, setErr] = useState('');
  const view = useRef<WebviewEl | null>(null);
  const tidNow = useRef(meta.id);
  tidNow.current = meta.id;
  // Picking an element: the next click in the page lands in the message box, not on the page.
  const [picking, setPicking] = useState(false);
  const pickRun = useRef(0);
  const pick = (): void => {
    const el = view.current;
    if (!el) return;
    if (picking) {
      pickRun.current++;
      setPicking(false);
      void el.executeJavaScript('window.__kryptPick && window.__kryptPick(null)').catch(() => {});
      return;
    }
    const run = ++pickRun.current;
    setPicking(true);
    el.focus();
    void el
      .executeJavaScript(PICK, true)
      .then((r) => {
        if (run !== pickRun.current) return;
        setPicking(false);
        const p = r as Picked | null;
        if (p && typeof p.selector === 'string' && typeof p.html === 'string') useApp.getState().setDraft(meta.id, describe({ ...p, inside: Array.isArray(p.inside) ? p.inside.map(String) : [], source: String(p.source ?? ''), url: String(p.url ?? ''), text: String(p.text ?? '') }), true);
      })
      .catch(() => run === pickRun.current && setPicking(false));
  };
  // Servers this thread's agent or terminal has listening right now.
  const [live, setLive] = useState<ServerInfo[]>([]);
  useEffect(() => {
    let on = true;
    const look = (): void => void window.krypt.servers().then((l) => on && setLive(l.filter((x) => x.tid === meta.id)));
    look();
    const t = setInterval(look, 20_000);
    return () => {
      on = false;
      clearInterval(t);
    };
  }, [meta.id]);
  const agentReach = useApp((s) => s.settings.previewTools ?? 'off');
  // The thread's browser profile (its sign-ins), when it has one that still exists. The partition name is main's (profiles.ts).
  const profiles = useApp((s) => s.settings.browserProfiles);
  const profile = profiles?.find((p) => p.id === meta.browserProfile);
  const partition = profile ? `persist:krypt-profile-${profile.id}` : 'preview';
  const suggestions = useMemo(() => {
    const own = live.map((x) => `http://localhost:${x.port}`);
    return [...own, ...found(items).filter((u) => !own.includes(u))].slice(0, 6);
  }, [items, live]);

  useEffect(() => {
    setUrl(meta.preview ?? '');
    setDraft(meta.preview ?? '');
  }, [meta.id, meta.preview]);

  // Nothing set yet: take a server this thread's own process has listening. An address that
  // only appears in text (a tool's output, a web page the agent read) is offered as a chip
  // above, never opened on its own.
  const ownFirst = live[0] ? `http://localhost:${live[0].port}` : '';
  useEffect(() => {
    if (!url && ownFirst) go(ownFirst);
  }, [ownFirst]); // eslint-disable-line react-hooks/exhaustive-deps

  // No server: the page this thread made, when it is one a browser shows as it is. Asked again after each edit.
  const [pages, setPages] = useState<Array<{ url: string; name: string; at: number }>>([]);
  const made = items.filter((i) => i.kind === 'result').length;
  useEffect(() => {
    if (url || ownFirst) return;
    let on = true;
    void window.krypt.previewPages(meta.id).then((l) => {
      if (!on) return;
      setPages(l);
      if (l[0] && l[0].at >= meta.createdAt) go(l[0].url);
    });
    return () => void (on = false);
  }, [meta.id, url, ownFirst, made]); // eslint-disable-line react-hooks/exhaustive-deps

  // The agent finished an edit: reload, once things settle.
  const edits = items.filter((i) => i.kind === 'tool' && (EDITS.has(i.name) || !!i.diffs?.length) && i.status === 'done').length;
  const seen = useRef(edits);
  useEffect(() => {
    if (edits === seen.current) return;
    seen.current = edits;
    if (!auto || !url) return;
    const t = setTimeout(() => view.current?.reload(), 900);
    return () => clearTimeout(t);
  }, [edits, auto, url]);

  // A command can change files too (sed, a build). Which ones do is not known, so once at the turn's end and only after a
  // turn that ran one: a reload wipes what the person typed in the page.
  const ran = items.filter((i) => i.kind === 'tool' && i.status === 'done' && (i.name === 'Bash' || i.name === 'PowerShell' || i.toolKind === 'execute')).length;
  const seenRan = useRef(ran);
  useEffect(() => {
    if (ran === seenRan.current) return;
    seenRan.current = ran;
    if (!auto || !url) return;
    const t = setTimeout(() => view.current?.reload(), 900);
    return () => clearTimeout(t);
  }, [made, auto, url]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const el = view.current;
    if (!el) return;
    // A failed load ends with did-finish-load as well (the browser's own blank error page): the message stays until the next load.
    let failed = false;
    const begin = (): void => {
      failed = false;
      setErr('');
    };
    const fail = (e: Event): void => {
      const ev = e as Event & { errorCode?: number; errorDescription?: string; isMainFrame?: boolean };
      // -3 is a load that was cut short by the next one.
      if (ev.isMainFrame === false || ev.errorCode === -3) return;
      failed = true;
      setErr(`Nothing answered at ${url} (${ev.errorDescription ?? ev.errorCode}). Is the dev server running?`);
    };
    const ok = (): void => {
      if (!failed) setErr('');
    };
    const nav = (): void => {
      setDraft(el.getURL());
      // A new page: the picker went with the old one.
      pickRun.current++;
      setPicking(false);
    };
    el.addEventListener('did-start-loading', begin);
    el.addEventListener('did-fail-load', fail);
    el.addEventListener('did-finish-load', ok);
    el.addEventListener('did-navigate', nav);
    el.addEventListener('did-navigate-in-page', nav);
    return () => {
      el.removeEventListener('did-start-loading', begin);
      el.removeEventListener('did-fail-load', fail);
      el.removeEventListener('did-finish-load', ok);
      el.removeEventListener('did-navigate', nav);
      el.removeEventListener('did-navigate-in-page', nav);
    };
    // The webview is keyed by its partition: another profile is another element, with no listeners yet.
  }, [url, partition]);

  function go(v: string): void {
    const u = normalize(v);
    setErr('');
    setUrl(u);
    setDraft(u);
    void window.krypt.setPreview(meta.id, u);
    // The same address again changes nothing in the page's src: load it here (the server is up now, or a link led away from it).
    if (u && u === url)
      try {
        void view.current?.loadURL(u).catch(() => {});
      } catch {
        /* not attached yet: its src is loading it */
      }
  }
  /** What was typed: a page's file name on its own is looked for in the thread's folder first. */
  const typed = async (v: string): Promise<void> => {
    const t = v.trim();
    if (!/\.html?$/i.test(t) || /^(?:[a-z]+:|[\\/])/i.test(t)) return go(v);
    const [page] = await window.krypt.previewPages(meta.id, t).catch(() => []);
    // Another thread opened meanwhile: this answer is not for it.
    if (tidNow.current === meta.id) go(page?.url ?? v);
  };

  const btn = 'rounded-md p-1 text-white/50 transition hover:bg-white/10 hover:text-white disabled:opacity-30';
  return (
    <div style={{ width, ...panel.style }} className={cls('glass-card relative z-10 flex h-full min-w-[min(300px,calc(100%-340px))] shrink flex-col overflow-hidden rounded-none', panel.border)}>
      <ResizeHandle side={panel.handle} size={width} set={setWidth} reset={resetWidth} min={300} max={panel.room} label="Preview panel" />
      <PanelHead
        lead={
          <>
        <button className={btn} title="Back" onClick={() => view.current?.goBack()} disabled={!url}>
          <ArrowLeft className="h-3.5 w-3.5" />
        </button>
        <button className={btn} title="Forward" onClick={() => view.current?.goForward()} disabled={!url}>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
        <button className={btn} title="Reload" onClick={() => view.current?.reload()} disabled={!url}>
          <RotateCw className="h-3.5 w-3.5" />
        </button>
        <form
          // Room for "localhost:5173": with less, PanelHead gives it a row of its own.
          className="min-w-[min(140px,100%)] flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            void typed(draft);
          }}
        >
          <input className="input w-full py-1 font-mono text-xs" placeholder="localhost:5173, or a file" title={draft} value={draft} onChange={(e) => setDraft(e.target.value)} />
        </form>
          </>
        }
        tools={
          <>
        <span title="Reload when the agent changes files" className="flex items-center gap-1 text-[10px] text-white/40">
          <Toggle frost on={auto} onChange={setAuto} />
        </span>
        <button className={cls(btn, picking && 'bg-krypt-purple/25 text-white')} title={picking ? 'Click an element in the page, or press Escape. Click here to stop.' : 'Pick an element: click it in the page and it lands in your message, with its markup, for the agent to work on'} onClick={pick} disabled={!url}>
          <MousePointerClick className="h-3.5 w-3.5" />
        </button>
        <button className={btn} title="Running servers" onClick={() => useApp.getState().setShowServers(true)}>
          <Server className="h-3.5 w-3.5" />
        </button>
        <ShareButton tid={meta.id} url={url} btn={btn} />
        <button className={btn} title="Open in your browser" disabled={!/^(https?|file):/i.test(url)} onClick={() => void (/^file:/i.test(url) ? window.krypt.openPreviewPage(meta.id).then((m) => m && useApp.getState().toast('warn', m)) : window.krypt.openExternal(url))}>
          <ExternalLink className="h-3.5 w-3.5" />
        </button>
        <button className={btn} title="Close" onClick={onClose}>
          <X className="h-3.5 w-3.5" />
        </button>
          </>
        }
      />
      {/* Kip has no preview tools and no profile. */}
      {meta.projectId !== KIP && <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-white/[0.06] px-3 py-1.5 text-[11px] text-white/45" title="Tools that let a thread's agent open its own hidden copy of the preview, read it, click, type, take a picture and read the console, to check what it built. They add a little to every request, and changing this reopens idle sessions; agents with their own tools (Codex, Gemini and the rest) get them when their next session starts. It never types into password, card or code fields.">
        {profiles && profiles.length > 0 && (
          <select
            className="input w-[120px] shrink-0 py-0.5 text-[11px]"
            title="Browser profile: the sign-ins this thread's preview keeps, yours and the agent's copy alike. Manage them in Settings, Connectors."
            value={profile?.id ?? ''}
            onChange={(e) => void window.krypt.profiles.setThread(meta.id, e.target.value || null)}
          >
            <option value="" className="bg-krypt-panel">
              No profile
            </option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id} className="bg-krypt-panel">
                {p.name}
              </option>
            ))}
          </select>
        )}
        <span className="min-w-[80px] flex-1 truncate">The agent may use a preview of its own</span>
        <GlassSegmented<'off' | 'local' | 'web'>
          size="xs"
          wrap
          className="max-w-full"
          value={agentReach}
          onChange={(v) => void useApp.getState().saveSettings({ previewTools: v })}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'local', label: 'This computer' },
            { value: 'web', label: 'Any site' },
          ]}
        />
      </div>}
      {suggestions.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-white/[0.06] px-3 py-1.5 text-[11px]">
          <span className="text-white/35">{live.length ? 'Running here and mentioned:' : 'From this thread:'}</span>
          {suggestions.map((s) => (
            <button key={s} onClick={() => go(s)} className={cls('rounded-md border px-1.5 py-0.5 font-mono', s === url ? 'border-krypt-purple/50 bg-krypt-purple/15 text-white' : 'border-white/10 text-white/55 hover:text-white')}>
              {s.replace(/^https?:\/\//, '')}
            </button>
          ))}
        </div>
      )}
      <div className="relative min-h-0 flex-1 bg-pure">
        {url ? (
          createElement('webview', { key: partition, ref: view, src: url, partition, style: { width: '100%', height: '100%', display: 'flex' } })
        ) : (
          <div className="flex h-full items-center justify-center bg-[#08060e] p-8 text-center text-sm text-krypt-muted">
            <div className="max-w-sm">
              <div className="text-white/85">Nothing to show yet</div>
              <div className="mt-1.5">Ask for a page or an app, and it opens here. For an app that has to run first, ask the agent to start it.</div>
              {pages.length > 0 && (
                <div className="mt-4 flex flex-wrap justify-center gap-1.5">
                  {pages.map((p) => (
                    <button key={p.url} onClick={() => go(p.url)} className="rounded-md border border-white/10 px-2 py-1 text-xs text-white/75 hover:text-white">
                      {p.name}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
        {err && url && <div className="absolute inset-x-0 top-0 bg-amber-500/90 px-3 py-1.5 text-xs text-black">{err}</div>}
      </div>
    </div>
  );
}
