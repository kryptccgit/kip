import { useEffect, useRef, useState } from 'react';
import { Copy, FolderOpen, Lightbulb, Loader2, LogIn, LogOut, Pencil, Plug, Plus, Search, Settings2, Trash2 } from 'lucide-react';
import { CONNECTOR_CATEGORIES, CONNECTOR_PRESETS, type ConnectorCategory, type ConnectorField, type ConnectorPreset } from '@shared/presets';
import { CONNECTOR_PROMPTS } from '@shared/connectorPrompts';
import { KIP, type Connector, type ExternalConnector } from '@shared/types';
import { useApp } from '../../state/store';
import { GlassSegmented } from '../glass/GlassSegmented';
import { ConfirmDelete, Toggle } from '../ui';
import { cls } from '../../lib/format';
import { kept } from '../../lib/kept';
import { projectPicks } from '../../lib/newThread';
import { GitHubCard } from '../GitHubCard';
import { BrowserProfiles } from './BrowserProfiles';
import { BTN, BTN_PRIMARY, DocsLink, Heading, Pill, joinArgs, parsePairs, showPairs, splitArgs } from './parts';
import { plainServerName } from '@shared/servers';

/** The projects a connector is limited to that still exist. Empty: every project. */
const scopeOf = (c: Connector, projects: Array<{ id: string; name: string }>): Array<{ id: string; name: string }> => projects.filter((p) => c.projects?.includes(p.id));
const orphan = (c: Connector, projects: Array<{ id: string; name: string }>): boolean => (c.projects?.length ?? 0) > 0 && scopeOf(c, projects).length === 0;
const detailOf = (c: Connector): string => (c.type === 'stdio' ? joinArgs([c.command ?? '', ...(c.args ?? [])]) : c.url ?? '');

function Editor({ start, preset, onDone }: { start: Connector; preset?: ConnectorPreset; onDone: (c: Connector | null) => void | Promise<void> }) {
  const [c, setC] = useState<Connector>(start);
  const [line, setLine] = useState(joinArgs([start.command ?? '', ...(start.args ?? [])]).trim());
  const [env, setEnv] = useState(showPairs(start.env, '='));
  const [headers, setHeaders] = useState(showPairs(start.headers, ':'));
  // Preset fields (a token, a key, an address, your own OAuth app) write into the connector.
  const baseArgs = preset?.make().args ?? [];
  const [arg, setArg] = useState((start.args ?? [])[baseArgs.length] ?? '');
  const fieldValue = (f: ConnectorField): string => {
    if (f.where === 'url') return c.url ?? '';
    if (f.where === 'arg') return arg;
    if (f.where === 'clientId') return c.oauthClient?.id ?? '';
    if (f.where === 'clientSecret') return c.oauthClient?.secret ?? '';
    const raw = (f.where === 'env' ? parsePairs(env, '=') : parsePairs(headers, ':'))[f.key] ?? '';
    return f.prefix && raw.startsWith(f.prefix) ? raw.slice(f.prefix.length) : raw;
  };
  const setField = (f: ConnectorField, v: string): void => {
    if (f.where === 'url') return setC({ ...c, url: v.trim() });
    if (f.where === 'arg') return setArg(v);
    if (f.where === 'clientId' || f.where === 'clientSecret') {
      const oc = { id: c.oauthClient?.id ?? '', secret: c.oauthClient?.secret, [f.where === 'clientId' ? 'id' : 'secret']: v.trim() || undefined };
      return setC({ ...c, oauthClient: oc.id || oc.secret ? { id: oc.id ?? '', secret: oc.secret } : undefined });
    }
    if (f.where === 'env') {
      const r = parsePairs(env, '=');
      if (v) r[f.key] = v;
      else delete r[f.key];
      setEnv(showPairs(r, '='));
    } else {
      const r = parsePairs(headers, ':');
      if (v) r[f.key] = `${f.prefix ?? ''}${v}`;
      else delete r[f.key];
      setHeaders(showPairs(r, ':'));
    }
  };
  const save = (): void => {
    const [command, ...rest] = splitArgs(line);
    const args = preset && c.type === 'stdio' ? [...baseArgs, ...(arg.trim() ? [arg.trim()] : [])] : rest;
    onDone({
      ...c,
      name: c.name.trim() || 'connector',
      ...(c.type === 'stdio' ? { command: preset ? c.command : command, args, env: parsePairs(env, '='), url: undefined, headers: undefined } : { url: c.url?.trim(), headers: parsePairs(headers, ':'), command: undefined, args: undefined, env: undefined }),
    });
  };
  const missing = preset?.fields?.some((f) => !f.optional && !fieldValue(f).trim());
  const ok = c.name.trim() && !missing && (c.type === 'stdio' ? (preset ? !!c.command : splitArgs(line).length > 0) : /^https?:\/\//.test(c.url ?? ''));
  // The form opens under Your connectors, far above the directory it is opened from: bring it into view.
  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    form.current?.scrollIntoView({ block: 'nearest' });
    [...(form.current?.querySelectorAll<HTMLInputElement>('input, textarea') ?? [])].find((x) => !x.value)?.focus({ preventScroll: true });
  }, []);
  return (
    <div ref={form} className="glass-card scroll-my-16 space-y-3 rounded-xl p-3.5">
      <div className="flex items-center justify-between">
        <div className="text-sm font-semibold text-white">{preset ? `${useApp.getState().connectors.some((x) => x.id === start.id) ? 'Edit' : 'Add'} ${preset.name}` : start.name ? `Edit ${start.name}` : 'Custom MCP server'}</div>
        {preset && <DocsLink href={preset.docs} />}
      </div>
      <div className="flex gap-2">
        <div className="flex flex-col gap-1">
          <input className="input w-[200px] py-1.5 text-xs" placeholder="Name" value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} />
          {c.name.trim() && plainServerName(c.name, '').endsWith('-mcp') && !c.name.trim().toLowerCase().endsWith('-mcp') && (
            <div className="w-[200px] text-[11px] text-white/45">The app has its own tools by this name, so this one's tools show as {plainServerName(c.name, '')}.</div>
          )}
        </div>
        {!preset && (
          <GlassSegmented
            size="xs"
            value={c.type}
            onChange={(type) => setC({ ...c, type })}
            options={[
              { value: 'stdio', label: 'Command' },
              { value: 'http', label: 'HTTP' },
              { value: 'sse', label: 'SSE' },
            ]}
          />
        )}
      </div>
      {preset?.setup && <div className="text-xs leading-relaxed text-white/60">{preset.setup}</div>}
      {preset?.fields?.map((f) => (
        <div key={f.key}>
          <div className="mb-1 text-xs font-semibold text-white/80">{f.label}</div>
          <input type={f.secret ? 'password' : 'text'} placeholder={f.placeholder} className="input py-1.5 font-mono text-xs" value={fieldValue(f)} onChange={(e) => setField(f, e.target.value)} />
        </div>
      ))}
      {!preset &&
        (c.type === 'stdio' ? (
          <>
            <div>
              <div className="mb-1 text-xs font-semibold text-white/80">Command</div>
              <input className="input py-1.5 font-mono text-xs" placeholder="npx -y some-mcp-server" value={line} onChange={(e) => setLine(e.target.value)} />
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold text-white/80">Environment, one KEY=value per line</div>
              <textarea rows={2} className="input resize-y py-1.5 font-mono text-xs" value={env} onChange={(e) => setEnv(e.target.value)} />
            </div>
          </>
        ) : (
          <>
            <div>
              <div className="mb-1 text-xs font-semibold text-white/80">URL</div>
              <input className="input py-1.5 font-mono text-xs" placeholder="https://example.com/mcp" value={c.url ?? ''} onChange={(e) => setC({ ...c, url: e.target.value })} />
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold text-white/80">Headers, one &quot;Name: value&quot; per line</div>
              <textarea rows={2} className="input resize-y py-1.5 font-mono text-xs" placeholder="Authorization: Bearer …" value={headers} onChange={(e) => setHeaders(e.target.value)} />
            </div>
          </>
        ))}
      <div className="text-[11px] text-white/35">Tokens and keys here: {kept().replace(/^K/, 'k')}.</div>
      <div className="flex gap-2">
        <button disabled={!ok} onClick={save} className={BTN_PRIMARY}>
          Save
        </button>
        <button onClick={() => onDone(null)} className={BTN}>
          Cancel
        </button>
      </div>
    </div>
  );
}

/** Sign a connector in through the browser. Never throws: a failure (a busy port, a second sign-in) becomes a toast. */
async function signIn(id: string, later = ''): Promise<void> {
  const { setSignedIn, setSigningIn, toast } = useApp.getState();
  // One at a time: a second one would find the callback port taken.
  if (useApp.getState().signingIn) return toast('warn', 'Finish or cancel the sign-in that is open first.');
  setSigningIn(id);
  try {
    const r = await window.krypt.signInConnector(id);
    setSignedIn(r.signedIn);
    toast(r.ok ? 'ok' : 'warn', r.ok ? r.message : `${r.message}${later}`);
  } catch (e) {
    toast('warn', `Sign-in failed: ${(e as Error)?.message ?? String(e)}${later}`);
  } finally {
    setSigningIn(null);
  }
}

function SignIn({ c }: { c: Connector }) {
  const signedIn = useApp((s) => s.signedIn.includes(c.id));
  const setSignedIn = useApp((s) => s.setSignedIn);
  const signingIn = useApp((s) => s.signingIn);
  if (c.auth !== 'oauth') return null;
  const go = (): Promise<void> => signIn(c.id);
  if (signingIn === c.id)
    return (
      <span className="flex items-center gap-1.5 text-xs text-white/60">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Finish in your browser
        <button onClick={() => void window.krypt.cancelSignIn()} className="ml-1 text-white/40 underline hover:text-white">
          Cancel
        </button>
      </span>
    );
  if (signedIn)
    return (
      <span className="flex items-center gap-1.5">
        <Pill tone="ok">Signed in</Pill>
        <button title="Sign out" onClick={() => void window.krypt.signOutConnector(c.id).then(setSignedIn)} className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white">
          <LogOut className="h-3.5 w-3.5" />
        </button>
      </span>
    );
  return (
    <button onClick={() => void go()} disabled={!!signingIn} title={signingIn ? 'Another sign-in is open' : undefined} className={cls(BTN_PRIMARY, 'flex items-center gap-1.5 disabled:opacity-40')}>
      <LogIn className="h-3.5 w-3.5" /> Sign in
    </button>
  );
}

/** Desktop control and the phone emulators live under Plugins now. */
function MovedToPlugins() {
  const open = useApp((s) => s.openPlugins);
  return (
    <div className="mt-6 text-xs text-krypt-muted">
      Desktop control, the Android emulator and the iPhone are under{' '}
      <button onClick={() => open()} className="text-krypt-purple hover:text-white">
        Plugins
      </button>
      .
    </div>
  );
}

/** The Kip Agent extension: load it unpacked, and every agent can use the person's own Chrome. */
/** The code that pairs the extension with this app, to copy into it once. */
function PairCode({ connected, unpaired }: { connected: boolean; unpaired: boolean }) {
  const toast = useApp((s) => s.toast);
  const [code, setCode] = useState('');
  const [shown, setShown] = useState(false);
  useEffect(() => {
    void window.krypt.browserPairCode().then(setCode);
  }, []);
  const copy = (): void => void navigator.clipboard.writeText(code).then(() => toast('ok', 'Pairing code copied. Paste it in the extension and press Save.'));
  return (
    <div className="mt-3 border-t border-white/10 pt-3">
      <div className="text-xs text-white/70">
        {connected
          ? 'Paired. Both sides prove they hold this code each time they connect, so no other program on this computer can pose as either.'
          : 'Pair it once: click the extension (Chrome\'s puzzle icon, then Kip Agent), paste this code and press Save. Until then it does nothing for any program.'}
      </div>
      {unpaired && !connected && <div className="mt-1 text-xs text-amber-300">An extension tried to connect without this code. Paste the code below into it.</div>}
      <div className="mt-2 flex items-center gap-2">
        <div data-private className="min-w-0 flex-1 truncate rounded-lg bg-black/40 px-2.5 py-1.5 font-mono text-[11px] tracking-wider text-white/80">
          {shown ? code : code ? '•'.repeat(32) : '…'}
        </div>
        <button className={BTN} onClick={() => setShown((v) => !v)}>
          {shown ? 'Hide' : 'Show'}
        </button>
        <button className={BTN} title="Copy the pairing code" disabled={!code} onClick={copy}>
          <Copy className="h-3.5 w-3.5" />
        </button>
        <button
          className={BTN}
          title="Make a new code. The extension connected now is dropped until it gets the new one."
          onClick={() => void window.krypt.browserNewPairCode().then((c) => (setCode(c), toast('ok', 'New code made. Paste it in the extension.')))}
        >
          New code
        </button>
      </div>
    </div>
  );
}

function ChromeSection() {
  const b = useApp((s) => s.browser);
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const toast = useApp((s) => s.toast);
  if (!b) return null;
  // The path sits under Library, which a Mac's folder window hides.
  const mac = window.krypt.platform === 'darwin';
  const state = !b.listening ? 'Port 47825 is taken' : b.connected ? 'Connected' : b.unpaired ? 'Not paired' : 'Waiting for Chrome';
  return (
    <>
      <Heading note="Your agents and Kip use your own Chrome, signed in as you: open pages, read them, click, type and fill forms. Looking runs on its own; clicks and typing follow the thread's permission mode. Banking, payment and sign-in pages always ask you first, and it never types passwords or card numbers.">
        Chrome
      </Heading>
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <div className="flex items-center gap-3">
          <span className={cls('h-2 w-2 rounded-full', b.connected ? 'bg-emerald-400' : b.listening ? 'animate-pulse bg-amber-400' : 'bg-rose-500')} />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-white">
              Kip Agent for Chrome <span className={cls('ml-1 text-xs font-medium', b.connected ? 'text-emerald-300' : 'text-white/45')}>{state}{b.connected && b.version ? ` · ${b.version}` : ''}</span>
            </div>
            <div className="text-xs text-krypt-muted">{settings.browser ? (b.connected ? 'Threads get the chrome tools from their next message.' : 'Add the extension once; it connects whenever Chrome and Kip are both open.') : 'Off: agents do not get the chrome tools.'}</div>
          </div>
          <Toggle on={settings.browser} onChange={(v) => void save({ browser: v })} />
        </div>
        {!b.connected && settings.browser && (
          <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-white/70">
            <li>
              In Chrome (or Edge, Brave, Arc), open <span className="font-mono text-white/90">chrome://extensions</span> and turn on Developer mode.
            </li>
            <li>{mac ? 'Click Load unpacked, press Cmd+Shift+G, paste this path, press Return, then click Select:' : 'Click Load unpacked and pick this folder:'}</li>
          </ol>
        )}
        <div className="mt-2 flex items-center gap-2">
          <div className="min-w-0 flex-1 truncate rounded-lg bg-black/40 px-2.5 py-1.5 font-mono text-[11px] text-white/70" title={b.folder}>
            {b.folder}
          </div>
          <button
            className={BTN}
            title="Copy the folder path"
            onClick={() => void navigator.clipboard.writeText(b.folder).then(() => toast('ok', mac ? 'Folder path copied. In the Load unpacked window, press Cmd+Shift+G and paste it.' : 'Folder path copied. Paste it in the Load unpacked window.'))}
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button className={BTN} title="Show the folder" onClick={() => void window.krypt.revealExtension()}>
            <FolderOpen className="h-3.5 w-3.5" />
          </button>
        </div>
        {settings.browser && <PairCode connected={b.connected} unpaired={!!b.unpaired} />}
      </div>
    </>
  );
}

export function ConnectorsTab() {
  const list = useApp((s) => s.connectors);
  const save = useApp((s) => s.saveConnectors);
  const signedIn = useApp((s) => s.signedIn);
  const setSignedIn = useApp((s) => s.setSignedIn);
  const toast = useApp((s) => s.toast);
  const projectId = useApp((s) => s.threads.find((t) => t.id === s.activeThreadId)?.projectId);
  const project = useApp((s) => s.projects.find((p) => p.id === projectId));
  const [editing, setEditing] = useState<{ c: Connector; preset?: ConnectorPreset } | null>(null);
  const projects = projectPicks(useApp((s) => s.projects), useApp((s) => s.threads));
  /** The connector whose project list is open. */
  const [scoping, setScoping] = useState<string | null>(null);
  /** The connector whose starter prompts are open. */
  const [trying, setTrying] = useState<string | null>(null);
  /**
   * A starter prompt goes into a message box and is never sent: the thread that is open when it can use this
   * connector (not Kip, not a side chat, and one of the connector's projects when it is limited to some), else a
   * new thread in a project that can.
   */
  const tryPrompt = async (c: Connector, text: string): Promise<void> => {
    const st = useApp.getState();
    const scope = (c.projects ?? []).filter((id) => st.projects.some((x) => x.id === id));
    const fits = (pid: string): boolean => pid !== KIP && (!scope.length || scope.includes(pid));
    const open = st.threads.find((t) => t.id === st.activeThreadId);
    if (open && !open.side && !open.settledAt && fits(open.projectId)) await st.selectThread(open.id);
    else {
      const last = [...st.threads].sort((a, b) => b.updatedAt - a.updatedAt).find((t) => fits(t.projectId) && st.projects.some((x) => x.id === t.projectId));
      const pid = last?.projectId ?? st.projects.find((x) => fits(x.id))?.id;
      if (!pid) return toast('warn', 'Add a project first: a thread needs a folder to work in.');
      await st.newThread(pid);
    }
    const tid = useApp.getState().activeThreadId;
    if (tid) useApp.getState().setDraft(tid, text, true);
  };
  const [external, setExternal] = useState<ExternalConnector[]>([]);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<ConnectorCategory | 'All'>('All');

  useEffect(() => {
    void window.krypt.externalConnectors(projectId).then(setExternal);
  }, [projectId]);

  const take = async (x: ExternalConnector): Promise<void> => {
    const r = await window.krypt.takeConnector(x.id, projectId);
    if (!r.list) return toast('warn', r.error ?? 'Could not bring it in.');
    useApp.setState({ connectors: r.list });
    setExternal((l) => l.map((y) => (y.name.toLowerCase() === x.name.toLowerCase() ? { ...y, here: true } : y)));
    toast('ok', `Added ${x.name}. Every agent has it from its next session.`);
  };
  const fromPreset = (p: ConnectorPreset): Connector => ({ id: crypto.randomUUID(), name: p.id, enabled: true, preset: p.id, ...(p.auth === 'oauth' ? { auth: 'oauth' as const } : {}), ...(p.search ? { search: true } : {}), ...p.make() });
  const startPreset = async (p: ConnectorPreset): Promise<void> => {
    const c = fromPreset(p);
    // Nothing to fill in: add it now, and for a sign-in app, go straight to the browser.
    if (!p.fields?.length) {
      await save([...list, c]);
      if (p.auth !== 'oauth') return toast('ok', `Added ${p.name}.`);
      return signIn(c.id, ' You can sign in later from the list above.');
    }
    setEditing({ c, preset: p });
  };
  const done = async (c: Connector | null): Promise<void> => {
    setEditing(null);
    if (!c) return;
    const isNew = !list.some((x) => x.id === c.id);
    await save(isNew ? [...list, c] : list.map((x) => (x.id === c.id ? c : x)));
    if (isNew && c.auth === 'oauth') await signIn(c.id, ' You can sign in later from the list above.');
  };

  const needle = q.trim().toLowerCase();
  const shown = CONNECTOR_PRESETS.filter((p) => (cat === 'All' || p.category === cat) && (!needle || `${p.name} ${p.blurb} ${p.category}`.toLowerCase().includes(needle)));
  const searchOn = list.some((c) => c.enabled && c.search);

  return (
    <div>
      <GitHubCard />
      <ChromeSection />
      <BrowserProfiles />
      <MovedToPlugins />
      <Heading note="Apps and tools agents can use: GitHub, Linear, Notion, Stripe, a browser, web search and more. Claude threads and local models get all of them. Other agents get the ones they support. Changes apply from the next message.">Your connectors</Heading>
      <div className="space-y-2">
        {list.length === 0 && !editing && <div className="text-xs text-white/40">None yet. Add one from the directory below.</div>}
        {list.map((c) =>
          editing?.c.id === c.id ? (
            <Editor key={c.id} start={c} preset={CONNECTOR_PRESETS.find((p) => p.id === c.preset)} onDone={done} />
          ) : (
            <div key={c.id} className="glass-card rounded-xl px-3.5 py-2.5">
             <div className="flex items-center gap-3">
              <Plug className="h-4 w-4 shrink-0 text-krypt-purple" />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white">
                  {CONNECTOR_PRESETS.find((p) => p.id === c.preset)?.name ?? c.name} <span className="ml-1 text-[10px] uppercase tracking-wider text-white/35">{c.search ? 'search' : c.type}</span>
                  {scopeOf(c, projects).length > 0 && <span className="ml-2 text-[10px] font-normal text-white/45">{scopeOf(c, projects).length === 1 ? scopeOf(c, projects)[0].name : `${scopeOf(c, projects).length} projects`} only</span>}
                  {orphan(c, projects) && <span className="ml-2 text-[10px] font-normal text-amber-200/80">its project was removed: used nowhere</span>}
                </div>
                <div className="truncate font-mono text-[11px] text-white/45">{detailOf(c)}</div>
              </div>
              <SignIn c={c} />
              {!!CONNECTOR_PROMPTS[c.preset ?? '']?.length && c.enabled && !orphan(c, projects) && (
                <button
                  data-try={c.preset}
                  title="Things to ask with this connector"
                  aria-expanded={trying === c.id}
                  onClick={() => setTrying(trying === c.id ? null : c.id)}
                  className={cls('rounded-lg p-1.5 hover:bg-white/10 hover:text-white', trying === c.id ? 'text-white/80' : 'text-white/40')}
                >
                  <Lightbulb className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                title={orphan(c, projects) ? 'Limited to a project that was removed, so no thread gets it. Pick projects, or Every project.' : scopeOf(c, projects).length ? `Only in: ${scopeOf(c, projects).map((p) => p.name).join(', ')}` : 'In every project. Pick projects to keep it out of the rest.'}
                aria-expanded={scoping === c.id}
                onClick={() => setScoping(scoping === c.id ? null : c.id)}
                className={cls('rounded-lg p-1.5 hover:bg-white/10 hover:text-white', scoping === c.id || c.projects?.length ? 'text-white/80' : 'text-white/40')}
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
              {(c.auth !== 'oauth' || CONNECTOR_PRESETS.find((p) => p.id === c.preset)?.fields) && (
                <button title="Edit" onClick={() => setEditing({ c, preset: CONNECTOR_PRESETS.find((p) => p.id === c.preset) })} className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-white">
                  <Pencil className="h-3.5 w-3.5" />
                </button>
              )}
              <ConfirmDelete question="Remove it?" title="Remove. Its saved key or sign-in goes too." onConfirm={() => void save(list.filter((x) => x.id !== c.id)).then(() => setSignedIn(signedIn.filter((id) => id !== c.id)))} className="rounded-lg p-1.5 text-white/40 hover:bg-rose-500/15 hover:text-rose-200">
                <Trash2 className="h-3.5 w-3.5" />
              </ConfirmDelete>
              <Toggle on={c.enabled} onChange={(v) => void save(list.map((x) => (x.id === c.id ? { ...x, enabled: v } : x)))} />
             </div>
              {trying === c.id && (
                <div data-try-list className="mt-2.5 border-t border-white/[0.06] pt-2.5">
                  <div className="mb-1.5 text-[11px] text-white/45">Things to ask. A click puts one in the message box; nothing is sent. Fill in what is in angle brackets.</div>
                  <div className="flex flex-col gap-1">
                    {(CONNECTOR_PROMPTS[c.preset ?? ''] ?? []).map((t) => (
                      <button key={t} onClick={() => void tryPrompt(c, t)} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-left text-xs text-white/75 transition hover:border-white/25 hover:bg-white/[0.05] hover:text-white">
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {scoping === c.id && (
                <div className="mt-2.5 border-t border-white/[0.06] pt-2.5">
                  <div className="mb-1.5 text-[11px] text-white/45">
                    {orphan(c, projects) ? 'It was limited to a project that has been removed, so no thread gets it now.' : scopeOf(c, projects).length ? 'Only threads in the picked projects get this connector. Kip does not.' : 'Every project gets this connector. Pick some to keep its tools (and their tokens) out of the rest.'} A change reopens idle sessions.
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {projects.length === 0 && <span className="text-[11px] text-white/35">No projects yet.</span>}
                    {projects.map((p) => {
                      const on = scopeOf(c, projects).some((x) => x.id === p.id);
                      return (
                        <button
                          key={p.id}
                          aria-pressed={on}
                          onClick={() => {
                            const next = on ? scopeOf(c, projects).filter((x) => x.id !== p.id).map((x) => x.id) : [...scopeOf(c, projects).map((x) => x.id), p.id];
                            void save(list.map((x) => (x.id === c.id ? { ...x, projects: next.length ? next : undefined } : x)));
                          }}
                          className={cls('rounded-lg border px-2 py-1 text-[11px]', on ? 'border-white/30 bg-white/15 text-white' : 'border-white/10 text-white/55 hover:bg-white/10 hover:text-white')}
                        >
                          {p.name}
                        </button>
                      );
                    })}
                    {(c.projects?.length ?? 0) > 0 && (
                      <button onClick={() => void save(list.map((x) => (x.id === c.id ? { ...x, projects: undefined } : x)))} className="rounded-lg px-2 py-1 text-[11px] text-white/45 hover:bg-white/10 hover:text-white">
                        Every project
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          ),
        )}
        {editing && !list.some((x) => x.id === editing.c.id) && <Editor key={editing.c.id} start={editing.c} preset={editing.preset} onDone={done} />}
      </div>

      <Heading
        note={
          searchOn
            ? 'Local and hosted models search the web with your search connector. Claude threads can use it too, next to Claude’s own search.'
            : 'Claude threads can already search the web. Local and hosted models can’t until you add a search connector: Exa, Tavily, Brave, Firecrawl, Perplexity, Parallel or Jina.'
        }
      >
        Web search
      </Heading>

      <Heading>App directory</Heading>
      <div className="mb-2 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/35" />
          <input className="input py-1.5 pl-8 text-xs" placeholder={`Search ${CONNECTOR_PRESETS.length} apps and tools`} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-1.5">
        {(['All', ...CONNECTOR_CATEGORIES] as Array<ConnectorCategory | 'All'>).map((k) => (
          <button key={k} onClick={() => setCat(k)} className={cls('rounded-lg border px-2 py-1 text-[11px] font-semibold', cat === k ? 'border-krypt-purple/50 bg-krypt-purple/20 text-white' : 'border-white/10 text-white/45 hover:text-white')}>
            {k}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {shown.map((p) => {
          const have = list.some((c) => c.preset === p.id);
          return (
            <button key={p.id} disabled={have} onClick={() => void startPreset(p)} className="glass-card flex flex-col rounded-xl px-3 py-2.5 text-left transition hover:border-krypt-purple/40 disabled:opacity-50">
              <div className="flex items-center justify-between gap-2 text-[13px] font-semibold text-white">
                <span className="truncate">{p.name}</span>
                {have ? <Pill tone="ok">Added</Pill> : p.auth === 'oauth' ? <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-krypt-purple">Sign in</span> : p.fields?.some((f) => f.secret && !f.optional) ? <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wider text-white/35">Key</span> : <Plus className="h-3.5 w-3.5 shrink-0 text-white/40" />}
              </div>
              <div className="mt-0.5 text-xs text-krypt-muted">{p.blurb}</div>
            </button>
          );
        })}
        {cat === 'All' && !needle && (
          <button onClick={() => setEditing({ c: { id: crypto.randomUUID(), name: '', enabled: true, type: 'stdio' } })} className="glass-card flex flex-col rounded-xl px-3 py-2.5 text-left transition hover:border-krypt-purple/40">
            <div className="flex items-center justify-between text-[13px] font-semibold text-white">
              Custom server <Plus className="h-3.5 w-3.5 text-white/40" />
            </div>
            <div className="mt-0.5 text-xs text-krypt-muted">Any MCP server: a command, or an HTTP or SSE address.</div>
          </button>
        )}
      </div>
      {shown.length === 0 && (
        <div className="mt-2 text-xs text-white/45">
          Nothing matches. For an app that isn&apos;t here, add Composio, Zapier or Pipedream under App hubs (thousands of apps behind one connector), or add it as a custom server.
        </div>
      )}

      <Heading note={`Connectors your other AI apps have in their own settings${project ? `, ${project.name} included` : ''}. Bring one in and every agent and model here gets it. The app it came from is not changed.`}>In your other apps</Heading>
      {external.length === 0 ? (
        <div className="text-xs text-white/40">None found.</div>
      ) : (
        <div className="space-y-1">
          {external.map((x) => (
            <div key={x.id} data-external={x.name} className="flex items-center gap-3 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-1.5">
              <span className="text-[13px] font-semibold text-white/85">{x.name}</span>
              <span className="text-[10px] uppercase tracking-wider text-white/35">
                {x.app}{x.scope === 'user' ? '' : ', this project'}
              </span>
              <span className="min-w-0 flex-1 truncate text-right font-mono text-[11px] text-white/35" title={x.missing ? `Needs ${x.missing.join(', ')}` : undefined}>{x.missing ? `needs ${x.missing.join(', ')}` : x.off ? `${x.detail}, off there` : x.detail}</span>
              {x.here ? (
                <span className="shrink-0 text-xs text-white/40">Here</span>
              ) : (
                <button className={BTN} onClick={() => void take(x)}>
                  Bring in
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
