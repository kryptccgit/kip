import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { deskChosen } from '@shared/desk';
import { PRESET_REAL, TOKEN_PRESETS, presetStart, tokenPresetOf, tokenPresetPatch, type TokenPresetId } from '@shared/tokenPresets';
import type { OpenAgent } from '@shared/types';
import { useApp } from '../../state/store';
import { cls } from '../../lib/format';
import { Toggle } from '../ui';
import { BTN, Heading, Row } from './parts';
import { SkillFiles } from './SkillFiles';
import { SavedSummary } from '../SavedSummary';
import { UsageScan } from './UsageScan';

// Token use: what every Claude Code request carries before the conversation
// (tools, skills), how long a conversation may grow, and which MCP servers
// unattended work loads. Applied in electron/runner.ts when a session starts.

type Skill = { name: string; description: string; builtin: boolean };

const SELECT = 'input py-1.5 text-xs';

const CACHE: [string, string][] = [
  ['auto', 'Automatic'],
  ['1h', 'One hour'],
  ['5m', 'Five minutes'],
];

const OUTLINE: [number, string][] = [
  [0, 'Off: read whole'],
  [1500, 'From 1,500 lines'],
  [1000, 'From 1,000 lines'],
  [600, 'From 600 lines'],
];

const PAGES: [string, string][] = [
  ['full', 'Whole page'],
  ['lean', 'Lean'],
  ['tight', 'Tight'],
];

const COMPACT: [number, string][] = [
  [0, 'Automatic'],
  [400_000, 'At 400k tokens'],
  [200_000, 'At 200k tokens'],
  [150_000, 'At 150k tokens'],
  [100_000, 'At 100k tokens'],
];

/**
 * What a thread's every request carried before the conversation under each preset, measured on one
 * Windows machine on 2026-12-14: a thread on Claude itself (claude-sonnet-5-5), the bytes a mock server
 * received at 3.2 characters a token, with the Chrome extension in use and 30 skills. Plain Claude Code in
 * a terminal sent about 24k on the same machine. A thread on another server carries less (one shell, a
 * shorter skill list). Yours differs with your skills and MCP servers.
 */
const PRESET_SIZE = (id: TokenPresetId, desk: boolean): string => `starts at ${presetStart(id, desk) / 1000}k`;

/** What the preset did to a whole task in the benchmark (PRESET_REAL), or why there is no figure. */
const realLine = (id: TokenPresetId): string => {
  const r = PRESET_REAL[id];
  if (id === 'full') return 'Nothing left out.';
  return r === null ? 'Not measured on real tasks yet.' : `Our benchmark: about ${r}% less per task.`;
};

export function TokensTab() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const win = window.krypt.platform === 'win32';
  const [bash, setBash] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (win) void window.krypt.gitBash().then(setBash, () => setBash(null));
  }, [win]);
  const own = settings.ownMcp ?? { kip: false, automations: false };

  const preset = tokenPresetOf(settings);

  return (
    <>
      <SavedSummary />
      <Heading note="One click sets the options below, and the subagent cap in Auto model, together. Each stays its own setting: change any of them and this shows Custom. Applies when a thread's session next starts. The size is each request before your words; a long task re-reads its whole conversation on every step, so the saving on real work is smaller. The benchmark is three coding tasks run three times each on Opus 5.5, against Claude Code without Kip Agent, so another model will differ: scan yours on this page; the model you pick (Auto model) changes the cost far more.">
        Preset{preset === null ? ': Custom' : ''}
      </Heading>
      <div className="grid grid-cols-2 gap-2">
        {TOKEN_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-pressed={preset === p.id}
            onClick={() => void save(tokenPresetPatch(p.id, settings))}
            className={cls('flex flex-col items-start justify-start rounded-xl border p-3.5 text-left', preset === p.id ? 'border-white/40 bg-white/[0.07]' : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]')}
          >
            <div className="flex items-baseline gap-2 text-sm font-semibold text-white">
              {p.label}
              <span className="font-mono text-[11px] font-normal text-white/45">{PRESET_SIZE(p.id, deskChosen(settings, window.krypt.platform) !== 'off')}</span>
            </div>
            <div className="mt-1 text-xs leading-relaxed text-white/55">{p.note}</div>
            <div className="mt-1 text-xs leading-relaxed text-white/70">{realLine(p.id)}</div>
            {p.cost && <div className="mt-1 text-xs leading-relaxed text-white/35">Gives up: {p.cost}</div>}
          </button>
        ))}
      </div>

      <UsageScan />

      <Heading note="Every request on Claude, free models and model servers carries the built-in engine's tool definitions and skill list before the conversation. Agents like Codex and Gemini CLI carry their own. The cache bills them at a tenth or less, but they still count against your plan on every step. Changes apply when a thread's session next starts.">Tools and skills</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Leave out unused tools" hint="The engine's Workflow, ScheduleWakeup, ReportFindings and ListAgents do nothing useful in this app. A thread with Ultracode on keeps Workflow. About 4,700 tokens a request.">
          <Toggle on={settings.leanTools !== false} onChange={(v) => void save({ leanTools: v })} />
        </Row>
        {win && (
          <Row
            label="Bash only"
            hint={
              bash === null
                ? 'Git Bash is not installed, so PowerShell stays: it is the only shell agents have.'
                : 'Agents get Git Bash and not PowerShell as well, and can still run powershell from it. About 3,200 tokens a request on Claude; threads on other servers already get one shell.'
            }
          >
            <Toggle on={settings.bashOnly !== false && bash !== null} onChange={(v) => void save({ bashOnly: v })} />
          </Row>
        )}
      </div>
      <Skills />
      <SkillFiles />

      <Heading note="A long conversation sends all of itself again on every step. Compacting earlier summarizes the older turns sooner: each step costs less, but the details of early work are kept only as a summary. Every compaction also writes the summary, your instruction files and the skills in use to the cache again, so with large instruction files an early setting can cost more than it saves.">Long conversations</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Compact" hint="Left alone, the engine compacts at about 400k tokens on current models with a million-token window, and near the whole window on smaller ones.">
          <select className={`${SELECT} w-[200px]`} value={settings.compactAt ?? 0} onChange={(e) => void save({ compactAt: Number(e.target.value) })}>
            {COMPACT.map(([v, l]) => (
              <option key={v} value={v} className="bg-krypt-panel">
                {l}
              </option>
            ))}
          </select>
        </Row>
        <Row
          label="Keep the conversation cached"
          hint="How long Claude keeps a conversation ready after a turn. Automatic is an hour on a Claude plan and five minutes on an API key. With an API key, an hour costs twice as much to write (five minutes: a quarter more) and saves sending everything again when you come back after a short break. Only threads you talk to on Claude itself. Automation runs always use five minutes, because they don't pause; Kip stays on Automatic. With Cache fit on (Plugins), a thread with enough of your messages gets the length its own pauses call for."
        >
          <select className={`${SELECT} w-[200px]`} value={settings.cacheTtl ?? 'auto'} onChange={(e) => void save({ cacheTtl: e.target.value as 'auto' | '5m' | '1h' })}>
            {CACHE.map(([v, l]) => (
              <option key={v} value={v} className="bg-krypt-panel">
                {l}
              </option>
            ))}
          </select>
        </Row>
      </div>

      <Heading note="What a tool hands back stays in the conversation and is read again on every later step, so one long file or web page is paid for many times over. These keep the bulk out and leave the agent a cheap way to the part it needs. They work the same on Claude, free models and model servers; another agent (Codex, Gemini CLI) reads with its own tools and is not touched. The presets above set all three. None has been measured on real tasks yet.">
        What reading brings in
      </Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Outline long files first" hint="A whole read of a file this long is answered with its first 40 lines and an outline of the rest by line number, and the agent reads the parts it needs. A read that names its own lines is never touched, and a file with no outline to give (data, a log) is read whole. Takes effect on the next read.">
          <select className={`${SELECT} w-[200px]`} aria-label="Outline long files first" value={settings.readOutline ?? 1500} onChange={(e) => void save({ readOutline: Number(e.target.value) })}>
            {OUTLINE.map(([v, l]) => (
              <option key={v} value={v} className="bg-krypt-panel">
                {l}
              </option>
            ))}
            {!OUTLINE.some(([v]) => v === (settings.readOutline ?? 1500)) && (
              <option value={settings.readOutline} className="bg-krypt-panel">
                From {(settings.readOutline ?? 0).toLocaleString()} lines
              </option>
            )}
          </select>
        </Row>
        <Row label="Web page reads" hint="How much one read of a page hands back, in the Chrome tools and the preview. Whole page: the text and up to 200 links and buttons. Lean: 4,000 characters and 60. Tight: 2,500 and 30. The links and buttons on screen come first, and the agent asks for the others by their words. At any size the agent can ask a page about some words and get only the passages that hold them. Takes effect on the next read.">
          <select className={`${SELECT} w-[200px]`} aria-label="Web page reads" value={settings.pageRead ?? 'lean'} onChange={(e) => void save({ pageRead: e.target.value as 'full' | 'lean' | 'tight' })}>
            {PAGES.map(([v, l]) => (
              <option key={v} value={v} className="bg-krypt-panel">
                {l}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Browse in a helper" hint="Threads get a web helper: a subagent that reads pages and works the browser on the quick model (Haiku on Claude; on another service, the thread's own model) and hands back only the answer, so the pages never sit in the thread's own conversation. The thread decides when to use it. Changing this reopens idle sessions.">
          <Toggle on={!!settings.webHelper} onChange={(v) => void save({ webHelper: v })} />
        </Row>
      </div>
      <div className="pt-3 text-xs text-white/45" data-save-plugins-note>
        The presets set three more switches, which live on the Plugins page under Spend less: Checks helper, Fresh thread offer and Cache fit.
      </div>

      <Heading note="Work that starts without you can keep itself going. These stop it and wait for a word from you.">Unattended work</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="PR Watch wake-ups in a row" hint="After this many wake-ups with no message from you, PR Watch holds what is new and says so in the thread. Nothing is lost: it all arrives once you write.">
          <select className={`${SELECT} w-[200px]`} value={settings.prWatchWakes ?? 4} onChange={(e) => void save({ prWatchWakes: Number(e.target.value) })}>
            {[
              [2, '2'],
              [4, '4'],
              [8, '8'],
              [0, 'No limit'],
            ].map(([v, l]) => (
              <option key={v} value={v} className="bg-krypt-panel">
                {l}
              </option>
            ))}
          </select>
        </Row>
      </div>

      <Heading note="A thread's agent keeps running after its turn, so the next message starts at once. Each one is a process of its own, with a copy of every MCP server in its config: many threads touched close together can take gigabytes of memory. Closing one costs a second at its next message and nothing else: the conversation resumes, and the prompt cache lives with the provider.">Agents kept open</Heading>
      <div className="divide-y divide-white/[0.06]">
        <OpenAgents />
        <Row label="Close an idle agent after" hint="Counted from the end of its last turn.">
          <select className={`${SELECT} w-[200px]`} value={settings.idleClose ?? 15} onChange={(e) => void save({ idleClose: Number(e.target.value) })}>
            {[
              [2, '2 minutes'],
              [5, '5 minutes'],
              [15, '15 minutes'],
              [30, '30 minutes'],
              [60, '1 hour'],
            ].map(([v, l]) => (
              <option key={v} value={v} className="bg-krypt-panel">
                {l}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Idle agents kept at once" hint="Past this, the one idle longest closes as another goes idle. For Claude, model servers and free models; agents at work are never closed.">
          <select className={`${SELECT} w-[200px]`} value={settings.idleKeep ?? 4} onChange={(e) => void save({ idleKeep: Number(e.target.value) })}>
            {[
              [1, '1'],
              [2, '2'],
              [4, '4'],
              [8, '8'],
              [0, 'No limit'],
            ].map(([v, l]) => (
              <option key={v} value={v} className="bg-krypt-panel">
                {l}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Keep an agent open for its background work" hint="Off: an idle agent closes after the time above, and a dev server or watcher it left running stops with it (the thread says so). On: it stays open while that work runs, four hours at most, and keeps its memory.">
          <Toggle on={settings.idleKeepBusy === true} onChange={(v) => void save({ idleKeepBusy: v })} />
        </Row>
        <Row label="Start the agent while you type" hint="Off: a closed thread's agent starts when you press Send. On: it opens as you begin to write, so the reply starts sooner. Costs no tokens. One at a time; it closes a minute after your last key if you send nothing, and is left out when memory is short or a hook of yours runs when an agent starts or ends.">
          <Toggle on={settings.openAhead === true} onChange={(v) => void save({ openAhead: v })} />
        </Row>
        {window.krypt.platform !== 'darwin' && (
          <Row label="Close idle agents when memory is short" hint="Checked every 30 seconds: when the computer has less free memory than this, every idle agent closes. Agents at work are never closed.">
            <select className={`${SELECT} w-[200px]`} value={settings.idleLowMem ?? 1024} onChange={(e) => void save({ idleLowMem: Number(e.target.value) })}>
              {[
                [0, 'Never'],
                [512, 'Under 500 MB free'],
                [1024, 'Under 1 GB free'],
                [2048, 'Under 2 GB free'],
              ].map(([v, l]) => (
                <option key={v} value={v} className="bg-krypt-panel">
                  {l}
                </option>
              ))}
            </select>
          </Row>
        )}
      </div>

      <Heading note="For the built-in engine (Claude, free, hosted and local models): servers from a project's .mcp.json and from Claude Code's settings and plugins, if you use it. They load on demand, so they add few tokens, but each one slows a session's start and gives the agent its tools. The connectors in Settings, Connectors always load.">Your MCP servers</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="In your threads" hint="On: they load. Off: threads get the connectors from Settings, Connectors only, and no thread starts its own copy of those servers, which saves memory when they are heavy. A change reopens idle sessions.">
          <Toggle on={settings.ownMcpThreads !== false} onChange={(v) => void save({ ownMcpThreads: v })} />
        </Row>
        <Row label="In Kip" hint="Off: Kip gets his own tools, Chrome and your connectors only.">
          <Toggle on={own.kip} onChange={(v) => void save({ ownMcp: { ...own, kip: v } })} />
        </Row>
        <Row label="In automation runs" hint="Off: runs and their teammates start faster and can't reach tools nobody is watching them use. Turn on if an automation needs a project's own MCP server.">
          <Toggle on={own.automations} onChange={(v) => void save({ ownMcp: { ...own, automations: v } })} />
        </Row>
        <OwnServers />
      </div>
    </>
  );
}

/** One switch per MCP server of the person's own, as sessions have reported them: off leaves that one out everywhere. */
function OwnServers() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const off = settings.ownMcpOff ?? [];
  const names = [...new Set([...(settings.ownMcpSeen ?? []), ...off])].sort((a, b) => a.localeCompare(b));
  return (
    <div className="py-3">
      <div className="text-sm font-medium text-white/90">One by one</div>
      <div className="mt-0.5 text-xs leading-relaxed text-white/50">
        {names.length
          ? 'Every server here starts once for each thread that is open. Switch a heavy one off and no thread, Kip or run loads it; the rest still do. A change reopens idle sessions.'
          : 'Your own servers show up here after a thread has started with them.'}
      </div>
      {names.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {names.map((n) => (
            <li key={n} className="flex items-center gap-3">
              <span className="min-w-0 flex-1 truncate font-mono text-xs text-white/75" title={n}>
                {n}
              </span>
              <span className="shrink-0 text-[11px] text-white/40">{off.includes(n) ? 'left out' : 'loads'}</span>
              <Toggle on={!off.includes(n)} onChange={(v) => void save({ ownMcpOff: v ? off.filter((x) => x !== n) : [...off, n] })} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The agents held open right now and what they take, with a way to let the idle ones go. Read when the tab opens and on Refresh: it asks the system for every process. */
function OpenAgents() {
  const [list, setList] = useState<OpenAgent[] | null>(null);
  const [low, setLow] = useState<{ at: number; free: number; n: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try {
      setList(await window.krypt.agentsOpen());
      setLow(await window.krypt.agentsLowMem());
    } catch {
      setList([]);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const idle = list?.filter((a) => !a.running && !a.background).length ?? 0;
  const known = list?.filter((a) => a.mb !== null) ?? [];
  const total = known.reduce((n, a) => n + (a.mb ?? 0), 0);
  const size = (mb: number) => (mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`);
  return (
    <div className="py-3">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium text-white/90">Open now</div>
          <div className="mt-0.5 text-xs text-white/50">
            {list === null
              ? 'Reading.'
              : list.length === 0
                ? 'No agent is open.'
                : `${list.length} ${list.length === 1 ? 'agent' : 'agents'}, ${idle} idle${known.length ? `, ${size(total)} with everything they started` : ''}.`}
          </div>
        </div>
        <button type="button" className={BTN} disabled={busy} onClick={() => void load()} title="Read again">
          <RefreshCw className={busy ? 'h-3 w-3 animate-spin' : 'h-3 w-3'} />
        </button>
        <button
          type="button"
          className={BTN}
          disabled={busy || idle === 0}
          onClick={() => {
            setBusy(true);
            void window.krypt
              .closeIdleAgents()
              .then(() => new Promise((r) => setTimeout(r, 900)))
              .then(load, load);
          }}
        >
          Close idle now
        </button>
      </div>
      {list && list.length > 0 && (
        <ul className="mt-2 space-y-1">
          {list.slice(0, 8).map((a) => (
            <li key={a.tid} className="flex items-center gap-2 text-xs text-white/60">
              <span className="min-w-0 flex-1 truncate">{a.thread}</span>
              <span className="shrink-0 text-white/40">{a.running ? 'at work' : a.background ? 'background work' : 'idle'}</span>
              <span className="w-[180px] shrink-0 whitespace-nowrap text-right tabular-nums text-white/70">{a.mb === null ? 'size unknown' : `${size(a.mb)} in ${a.procs} ${a.procs === 1 ? 'process' : 'processes'}`}</span>
              <button
                type="button"
                className="w-[44px] shrink-0 rounded px-1.5 py-0.5 text-[11px] text-white/55 hover:bg-white/10 hover:text-white disabled:invisible"
                disabled={busy || a.running}
                title={a.background ? 'Close this agent. Its background work stops with it; the conversation is kept.' : 'Close this agent. The conversation is kept: the next message opens it again.'}
                aria-label={`Close the agent of ${a.thread}`}
                onClick={() => {
                  setBusy(true);
                  void window.krypt
                    .closeAgent(a.tid)
                    .then(() => new Promise((r) => setTimeout(r, 900)))
                    .then(load, load);
                }}
              >
                Close
              </button>
            </li>
          ))}
          {list.length > 8 && <li className="text-xs text-white/40">and {list.length - 8} more</li>}
        </ul>
      )}
      {low && (
        <div className="mt-2 text-xs text-amber-200/80">
          {new Date(low.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}: free memory was down to {size(low.free)}, so {low.n} idle {low.n === 1 ? 'agent was' : 'agents were'} closed.
        </div>
      )}
    </div>
  );
}

/** Which skills threads see. Every skill in the list costs tokens in every request, used or not. Kip sees none. */
function Skills() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const pick = settings.threadSkills ?? 'all';
  const [list, setList] = useState<Skill[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = (fresh = false): void => {
    setBusy(true);
    setErr('');
    window.krypt.listSkills(fresh).then(
      (l) => (setList(l), setBusy(false)),
      (e: Error) => (setErr(e.message || 'Could not list skills.'), setBusy(false)),
    );
  };
  useEffect(() => load(), []);

  const mode = pick === 'all' ? 'all' : pick.length === 0 ? 'none' : 'some';
  const chosen = new Set(pick === 'all' ? (list ?? []).map((s) => s.name) : pick);
  const toggle = (name: string, on: boolean): void => {
    const next = new Set(chosen);
    if (on) next.add(name);
    else next.delete(name);
    void save({ threadSkills: [...next] });
  };
  const groups: [string, Skill[]][] = list
    ? [
        ['Built in', list.filter((s) => s.builtin)],
        ['Yours and your plugins', list.filter((s) => !s.builtin)],
      ]
    : [];

  return (
    <div className="divide-y divide-white/[0.06]">
      <Row label="Skills threads see" hint={`Each one sits in every request, used or not: the list cost about 6,000 tokens with 30 skills on a Claude model, and about 2,200 on other models.${list ? ` You have ${list.length}.` : ''} Kip sees none.`}>
        <select
          className={`${SELECT} w-[200px]`}
          value={mode}
          onChange={(e) => {
            const v = e.target.value;
            // Nothing to pick from yet: saving it now would turn every skill off.
            if (v === 'some' && !list?.length) return;
            void save({ threadSkills: v === 'all' ? 'all' : v === 'none' ? [] : (list ?? []).map((s) => s.name) });
          }}
        >
          <option value="all" className="bg-krypt-panel">
            All of them
          </option>
          <option value="some" disabled={!list?.length && mode !== 'some'} className="bg-krypt-panel">
            The ones I pick{!list && !err && mode !== 'some' ? ' (loading)' : ''}
          </option>
          <option value="none" className="bg-krypt-panel">
            None
          </option>
        </select>
      </Row>
      {mode !== 'some' && err && (
        <div className="flex items-center gap-3 py-3">
          <span className="min-w-0 text-xs text-rose-300">Could not list your skills, so there is nothing to pick from yet. {err}</span>
          <button className={`${BTN} shrink-0`} disabled={busy} onClick={() => load(true)}>
            Look again
          </button>
        </div>
      )}
      {mode === 'some' && (
        <div className="py-3">
          <div className="mb-2 flex items-center gap-2 text-xs text-krypt-muted">
            <span>
              {chosen.size} of {list?.length ?? '…'} on
            </span>
            <button className={`${BTN} inline-flex items-center gap-1.5`} disabled={busy} onClick={() => load(true)}>
              <RefreshCw className={busy ? 'h-3 w-3 animate-spin' : 'h-3 w-3'} />
              Look again
            </button>
          </div>
          {err && <div className="mb-2 text-xs text-rose-300">{err}</div>}
          {!list && !err && <div className="text-xs text-krypt-muted">Asking…</div>}
          {groups.map(([label, items]) =>
            items.length ? (
              <div key={label} className="mb-3">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-white/40">{label}</div>
                <div className="grid grid-cols-2 gap-x-4 gap-y-1">
                  {items.map((s) => (
                    <label key={s.name} className="flex cursor-pointer items-start gap-2 rounded-lg px-1.5 py-1 hover:bg-white/[0.04]" title={s.description}>
                      <input type="checkbox" className="mt-0.5 accent-white" checked={chosen.has(s.name)} onChange={(e) => toggle(s.name, e.target.checked)} />
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-white">{s.name}</span>
                        <span className="block truncate text-[11px] text-krypt-muted">{s.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ) : null,
          )}
        </div>
      )}
    </div>
  );
}
