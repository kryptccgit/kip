import { useEffect, useState } from 'react';
import { FlaskConical, Plus, Trash2 } from 'lucide-react';
import { DEFAULT_RULES, DEFAULT_SANDBOX, type ApprovalRule, type Hook, type RuleIdea, type RuleTest, type RunLimits, type SandboxPrefs, type Settings, type SpendCap } from '@shared/types';
import { useApp } from '../../state/store';
import { cls } from '../../lib/format';
import { projectPicks } from '../../lib/newThread';
import { Toggle } from '../ui';
import { GlassSegmented } from '../glass/GlassSegmented';
import { BTN, Heading, Row } from './parts';
import { HideSecretsRow } from './HideSecrets';

// Standing approval rules and the run guards. Rules run before every tool call
// in Claude Code threads, whatever the mode; other agents follow deny rules
// when they ask permission.

/**
 * Save settings one at a time, each built from the last saved copy: a field's blur and the click that
 * caused it are two saves, and the second must not put back what the first changed.
 */
let saving: Promise<void> = Promise.resolve();
function saveWith(fn: (now: Settings) => Partial<Settings>): Promise<void> {
  saving = saving.catch(() => {}).then(() => useApp.getState().saveSettings(fn(useApp.getState().settings)));
  return saving;
}

type EditRules = (fn: (now: ApprovalRule[]) => ApprovalRule[]) => void;

export function RulesTab() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const rules = settings.rules;
  const setRules: EditRules = (fn) => void saveWith((s) => ({ rules: fn(s.rules) }));
  const patch = (id: string, p: Partial<ApprovalRule>): void => setRules((now) => now.map((r) => (r.id === id ? { ...r, ...p } : r)));

  return (
    <>
      <Heading
        note={
          <>
            Checked before every tool call, even in Auto and Full access. <b className="text-white/70">Ask</b> shows the approval card (in the app, the island or on your phone); <b className="text-white/70">Never</b> refuses the call and tells the agent why. <b className="text-white/70">Allow</b> answers the approval card for you: it must name tools or words, never applies in Plan mode, and Never and Ask win over it. For a shell command its words must be how the command starts, and every command chained on the line must start that way. A rule can be for one project. Other agents (Codex, Gemini CLI…) follow Never and Allow rules when they ask permission, but an Ask rule can only add to what they already ask.
          </>
        }
      >
        Rules for tool calls
      </Heading>
      <div className="space-y-2">
        {rules.map((r) => (
          <RuleRow key={r.id} r={r} onChange={(p) => patch(r.id, p)} onRemove={() => setRules((now) => now.filter((x) => x.id !== r.id))} />
        ))}
      </div>
      <div className="mt-2 flex gap-2">
        <button onClick={() => setRules((now) => [...now, { id: crypto.randomUUID(), name: 'New rule', enabled: true, tools: 'Bash, PowerShell', match: '', action: 'ask' }])} className={cls(BTN, 'flex items-center gap-1.5')}>
          <Plus className="h-3.5 w-3.5" /> Add a rule
        </button>
        {DEFAULT_RULES.some((d) => !rules.some((r) => r.id === d.id)) && (
          <button onClick={() => setRules((now) => [...now, ...DEFAULT_RULES.filter((d) => !now.some((r) => r.id === d.id))])} className={BTN}>
            Put back the built-in ones
          </button>
        )}
      </div>

      <Ideas rules={rules} setRules={setRules} />

      <TryRules rules={rules} />

      <Hooks />

      <Sandbox />

      <Heading>Run guards</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Checked work" hint="When a turn changes files, the project's own checks run (types, tests), and what fails goes back to the agent. Set per project; nothing runs until you say which commands.">
          <button className="shrink-0 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-white/85 hover:bg-white/10" onClick={() => useApp.setState({ showChecks: {} })}>
            {Object.values(settings.checks ?? {}).some((c) => c.on) ? `On in ${Object.values(settings.checks ?? {}).filter((c) => c.on).length}` : 'Set up'}
          </button>
        </Row>
        <Row label="Say what the app did" hint="A line in the thread when it moves up a model, blocks a repeated call or changes the cache length.">
          <Toggle on={settings.showDid !== false} onChange={(v) => void save({ showDid: v })} />
        </Row>
        <Row label="Guess the cost before sending" hint="Under the message box, once enough tasks like it have run in the project. From the run journal on this computer; no model is asked.">
          <Toggle on={settings.costGuess !== false} onChange={(v) => void save({ costGuess: v })} />
        </Row>
        <Row label="Loop guard" hint="The same call with the same input 3 times in a row is refused with a nudge to try something else; 5 times stops the turn. Scrolling, pressing keys, waiting and screenshots get more room.">
          <Toggle on={settings.loopGuard} onChange={(v) => void save({ loopGuard: v })} />
        </Row>
        <Row label="Retry empty replies" hint="A turn that ends with no words and no work is asked once more to continue.">
          <Toggle on={settings.emptyRetry} onChange={(v) => void save({ emptyRetry: v })} />
        </Row>
        <HideSecretsRow />
        <Row label="Guard deletes on empty variables" hint="A recursive delete whose path becomes the root, your home folder or everything in the working folder when a variable is empty (rm -rf &quot;$DIR&quot;/* with DIR unset) is refused before it runs, and the agent is told how to write it safely. On Claude, free models and model servers.">
          <Toggle on={settings.wipeGuard !== false} onChange={(v) => void save({ wipeGuard: v })} />
        </Row>
        <Row label="Guard files two AIs work on" hint="When two threads work in the same folder, an edit to a file the other one just changed is held once, and the AI reads the file again before it goes on. An AI that never asks before it edits is told after its turn, if it wrote over something. You get a line in both threads.">
          <Toggle on={settings.fileGuard !== false} onChange={(v) => void save({ fileGuard: v })} />
        </Row>
      </div>

      <Heading note="Nobody watches an automation run. Past these it pauses with a Keep going? card (you get a notification, and it shows in the island and on your phone). An automation can set its own.">Limits for automation runs</Heading>
      <LimitsEditor value={settings.runLimits} onChange={(_v, p) => void saveWith((s) => ({ runLimits: { ...s.runLimits, ...p } }))} />

      <Heading note="A ceiling on what the app spends, across every project and model. Once it is reached nothing starts by itself until the day or the month turns: automations skip, Kip and teammates start no threads, a goal pauses and PR Watch holds what is new. Your own messages always go, and a turn already running finishes. The sidebar shows it from half way.">Spending ceiling</Heading>
      <CapEditor value={settings.spendCap ?? { day: 0, month: 0 }} onChange={(p) => void saveWith((s) => ({ spendCap: { ...(s.spendCap ?? { day: 0, month: 0 }), ...p } }))} />

      <Heading note="Work that starts or carries on without you at the keyboard.">Unwatched work</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Limit threads nobody typed into" hint="The limits above also apply to threads Kip, a teammate or the kip command started, and to turns PR Watch woke. Writing in the thread yourself lifts them.">
          <Toggle on={settings.unattendedLimits !== false} onChange={(v) => void save({ unattendedLimits: v })} />
        </Row>
        <Row label="Hold unattended work when a model is out" hint="This only decides whether work that starts without you is held. On: automations, Kip and teammates start nothing on a model that is out, with no backup to use instead, until it resets (30 minutes when a limit has no known end, 6 hours without credit). Off: they try it anyway. Your own messages always go, and backups and waiting work the same either way.">
          <Toggle on={settings.breaker !== false} onChange={(v) => void save({ breaker: v })} />
        </Row>
        <Row label="Carry on when a limit resets" hint="A thread stopped by a usage limit that says when it resets picks the task up by itself then. A bar above the message box shows the wait and stops it.">
          <Toggle on={settings.resumeAtReset !== false} onChange={(v) => void save({ resumeAtReset: v })} />
        </Row>
        <Row label="Carry on after the app closes mid-turn" hint="Off: a thread that was working when the app quit or crashed is listed on the home screen with Carry on and Dismiss. On: it carries on by itself when the app opens again, with the unattended limits, and waits in its queue past the spending ceiling. Automations, Repings and teammates have their own restart rules.">
          <Toggle on={!!settings.pickUpCutOff} onChange={(v) => void save({ pickUpCutOff: v })} />
        </Row>
      </div>
    </>
  );
}

/** Claude Code's command sandbox: where shell commands may write and which sites they may reach. */
function Sandbox() {
  const settings = useApp((s) => s.settings);
  const p: SandboxPrefs = { ...DEFAULT_SANDBOX, ...(settings.sandbox ?? {}) };
  const set = (patch: Partial<SandboxPrefs>): void => void saveWith((s) => ({ sandbox: { ...DEFAULT_SANDBOX, ...(s.sandbox ?? {}), ...patch } }));
  const [domains, setDomains] = useState(p.domains.join('\n'));
  const on = p.mode !== 'off';
  return (
    <>
      <Heading note="Shell commands run by threads on Claude, free models and model servers are kept to the thread's folder and to the sites listed here. File edits made with the agent's own edit tools still follow the thread's mode and your rules. Other agents (Codex, Gemini CLI…) use their own sandboxes. The built-in engine decides whether its sandbox can run on a computer: on Windows it is often not available yet, and then the choice below applies. Changing this reopens idle sessions.">
        Sandbox for commands
      </Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Use it for" hint="Unwatched work: automation runs, and threads Kip, a teammate or the kip command started. Once a thread is sandboxed it stays that way.">
          <GlassSegmented<SandboxPrefs['mode']>
            size="xs"
            value={p.mode}
            onChange={(mode) => set({ mode })}
            options={[
              { value: 'off', label: 'Off' },
              { value: 'unattended', label: 'Unwatched work' },
              { value: 'all', label: 'Every thread' },
            ]}
          />
        </Row>
        {on && (
          <>
            <Row label="If it can't start" hint="Some computers need a one-time setup first (run claude in a terminal, then /sandbox). Stop: the thread fails and says why. Otherwise commands run with no sandbox, and a warning goes to the log.">
              <GlassSegmented<'stop' | 'run'> size="xs" value={p.required ? 'stop' : 'run'} onChange={(v) => set({ required: v === 'stop' })} options={[{ value: 'stop', label: 'Stop the thread' }, { value: 'run', label: 'Run without it' }]} />
            </Row>
            <Row label="No way out" hint="Off: the agent may ask to run one command outside the sandbox, and you get the usual approval card. On: that request is ignored.">
              <Toggle on={p.noEscape} onChange={(v) => set({ noEscape: v })} />
            </Row>
            <Row label="Refuse other sites" hint="Off: a command that reaches for a site not on the list asks first. On: it is refused.">
              <Toggle on={p.strictNetwork} onChange={(v) => set({ strictNetwork: v })} />
            </Row>
            <div className="py-3">
              <div className="mb-1 text-sm font-semibold text-white">Sites commands may reach</div>
              <div className="mb-2 text-xs text-krypt-muted">One per line. A * stands for any subdomain.</div>
              <textarea
                rows={5}
                spellCheck={false}
                className="input resize-y py-2 font-mono text-xs"
                value={domains}
                onChange={(e) => setDomains(e.target.value)}
                onBlur={() => {
                  const list = [...new Set(domains.split(/[\s,]+/).map((d) => d.trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '')).filter((d) => /^[\w*.-]+$/.test(d)))].slice(0, 200);
                  setDomains(list.join('\n'));
                  if (list.join() !== p.domains.join()) set({ domains: list });
                }}
              />
            </div>
          </>
        )}
      </div>
    </>
  );
}

function RuleRow({ r, onChange, onRemove }: { r: ApprovalRule; onChange: (p: Partial<ApprovalRule>) => void; onRemove: () => void }) {
  const [name, setName] = useState(r.name);
  const [tools, setTools] = useState(r.tools);
  const [match, setMatch] = useState(r.match);
  const projects = projectPicks(useApp((s) => s.projects), useApp((s) => s.threads));
  const tooWide = r.action === 'allow' && !match.trim() && !tools.split(',').some((t) => t.trim() && t.trim() !== '*');
  const shell = r.tools.split(',').some((t) => /^(bash|powershell)$/i.test(t.trim()));
  const badRegex = (() => {
    const m = /^\/(.+)\/([a-z]*)$/s.exec(match.trim());
    if (!m) return false;
    try {
      new RegExp(m[1], m[2]);
      return false;
    } catch {
      return true;
    }
  })();
  return (
    <div className={cls('glass-card rounded-xl px-3.5 py-3', !r.enabled && 'opacity-60')}>
      <div className="flex flex-wrap items-center gap-2">
        <input className="input min-w-[180px] flex-1 py-1 text-sm font-semibold" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== r.name && onChange({ name: name.trim() })} />
        <select className="input w-[110px] py-1 text-xs" value={r.action} onChange={(e) => onChange({ action: e.target.value as ApprovalRule['action'], ...(e.target.value === 'allow' && badRegex ? { match } : {}) })}>
          <option value="ask">Ask</option>
          <option value="deny">Never</option>
          <option value="allow">Allow</option>
        </select>
        <select className="input w-[140px] py-1 text-xs" value={r.projectId ?? ''} title="Which projects this rule applies to" onChange={(e) => onChange({ projectId: e.target.value || undefined })}>
          <option value="">Every project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          {r.projectId && !projects.some((p) => p.id === r.projectId) && <option value={r.projectId}>Project gone</option>}
        </select>
        <Toggle on={r.enabled} onChange={(v) => onChange({ enabled: v })} />
        <button title="Remove" onClick={onRemove} className="rounded p-1 text-white/40 hover:text-rose-300">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <div>
          <div className="mb-0.5 text-[11px] text-white/45">Tools (comma separated, * for any)</div>
          <input className="input py-1 font-mono text-xs" value={tools} placeholder="Bash, mcp__chrome__*" onChange={(e) => setTools(e.target.value)} onBlur={() => tools !== r.tools && onChange({ tools })} />
        </div>
        <div>
          <div className="mb-0.5 text-[11px] text-white/45">When the {r.action === 'allow' && shell ? 'command starts with' : 'call contains'} (or /regex/; empty: every call)</div>
          <input className={cls('input py-1 font-mono text-xs', badRegex && 'border-rose-400/60')} value={match} placeholder="Empty: every call" onChange={(e) => setMatch(e.target.value)} onBlur={() => (!badRegex || r.action === 'allow') && match !== r.match && onChange({ match })} />
        </div>
      </div>
      {/* A broken pattern on an Allow rule is saved: it allows nothing, where the empty one it would leave behind allows everything. */}
      {badRegex && <div className="mt-2 text-xs text-rose-200/90">This pattern has a mistake{r.action === 'allow' ? ', so the rule allows nothing.' : match === r.match ? ', so the rule catches nothing.' : ' and is not saved.'}</div>}
      {r.enabled && r.action === 'allow' && shell && !r.match.trim() && <div className="mt-2 text-xs text-amber-200/90">This approves every shell command without asking.</div>}
      {tooWide && <div className="mt-2 text-xs text-amber-200/90">An Allow rule has to name tools or words. As it stands it matches nothing.</div>}
    </div>
  );
}

/** The spending ceiling: a day and a month in USD, and whether Claude turns count. */
function CapEditor({ value, onChange }: { value: SpendCap; onChange: (p: Partial<SpendCap>) => void }) {
  const field = (k: 'day' | 'month', label: string) => (
    <label className="flex-1">
      <div className="mb-0.5 text-[11px] text-white/45">{label}</div>
      <div className="flex items-center gap-1.5">
        <input
          type="number"
          min={0}
          step={1}
          data-private
          className="input w-full py-1.5 text-sm"
          defaultValue={value[k]}
          onBlur={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n) && n >= 0 && n !== value[k]) onChange({ [k]: n });
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <span className="text-xs text-white/40">USD</span>
      </div>
    </label>
  );
  return (
    <div>
      <div className="flex gap-3">
        {field('day', 'A day')}
        {field('month', 'A month')}
      </div>
      <div className="mt-1 text-[11px] text-white/35">0 turns one off. It counts what the usage page counts: API prices for Claude, your own or OpenRouter&apos;s prices for other servers, nothing for free and local models.</div>
      <div className="mt-2 divide-y divide-white/[0.06]">
        <Row label="Count Claude turns" hint="At API prices. Turn it off when Claude runs on a plan login: a turn there costs nothing extra, and the plan's own limits show in the sidebar.">
          <Toggle on={value.claude !== false} onChange={(v) => onChange({ claude: v })} />
        </Row>
      </div>
    </div>
  );
}

/** onChange gets the whole edited copy and, second, only the field that changed (to save on top of the latest copy). */
export function LimitsEditor({ value, onChange }: { value: RunLimits; onChange: (v: RunLimits, p: Partial<RunLimits>) => void }) {
  const field = (k: keyof RunLimits, label: string, unit: string, step = 1) => (
    <label className="flex-1">
      <div className="mb-0.5 text-[11px] text-white/45">{label}</div>
      <div className="flex items-center gap-1.5">
        <input
          type="number"
          min={0}
          step={step}
          className="input w-full py-1.5 text-sm"
          defaultValue={value[k]}
          onBlur={(e) => {
            const n = Number(e.target.value);
            if (Number.isFinite(n) && n >= 0 && n !== value[k]) onChange({ ...value, [k]: n }, { [k]: n });
          }}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
        />
        <span className="text-xs text-white/40">{unit}</span>
      </div>
    </label>
  );
  return (
    <div>
      <div className="flex gap-3">
        {field('minutes', 'Pause after', 'min')}
        {field('tools', 'Pause after', 'tool calls')}
        {field('usd', 'Stop past', 'USD', 0.5)}
      </div>
      <div className="mt-1 text-[11px] text-white/35">0 turns a limit off. The spending limit is an estimate and applies on Claude only.</div>
    </div>
  );
}

/**
 * A dry run before a rule goes on: how each rule (on or off) would have
 * treated the tool calls of the last two weeks, and a made-up call to try.
 */
const HOOK_TELL: Array<[Hook['tell'], string]> = [
  ['fail', 'Tell the agent when it fails'],
  ['always', 'Always tell the agent'],
  ['never', 'Never tell the agent'],
];

/** One hook. What is typed is saved when the field is left: main trims what it saves, so saving each key ate the spaces. */
function HookRow({ h, fileVar, onChange, onRemove }: { h: Hook; fileVar: string; onChange: (p: Partial<Hook>) => void; onRemove: () => void }) {
  const projects = projectPicks(useApp((s) => s.projects), useApp((s) => s.threads));
  const [name, setName] = useState(h.name);
  const [tools, setTools] = useState(h.tools ?? '');
  const [command, setCommand] = useState(h.command);
  const [secs, setSecs] = useState(String(h.timeoutSec ?? 60));
  const FIELD = 'input py-1.5 text-xs';
  const saveName = (): void => {
    const v = name.trim() || h.name;
    setName(v);
    if (v !== h.name) onChange({ name: v });
  };
  const saveTools = (): void => {
    const v = tools.trim();
    setTools(v);
    if (v !== (h.tools ?? '')) onChange({ tools: v });
  };
  const saveCommand = (): void => {
    const v = command.trim();
    setCommand(v);
    if (v !== h.command) onChange({ command: v });
  };
  const saveSecs = (): void => {
    const n = Math.round(Number(secs));
    const v = n > 0 ? Math.min(600, n) : 60;
    setSecs(String(v));
    if (v !== (h.timeoutSec ?? 60)) onChange({ timeoutSec: v });
  };
  return (
    <div className="glass-card space-y-2 rounded-xl p-3">
      <div className="flex items-center gap-2">
        <Toggle on={h.enabled} onChange={(v) => onChange({ enabled: v })} />
        <input className={cls(FIELD, 'w-44 shrink-0')} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName} placeholder="Name" />
        <select className={cls(FIELD, 'w-44 shrink-0')} value={h.on} onChange={(e) => onChange({ on: e.target.value as Hook['on'] })}>
          <option value="afterTool" className="bg-krypt-panel">After a tool call</option>
          <option value="turnEnd" className="bg-krypt-panel">When a turn ends</option>
        </select>
        {h.on === 'afterTool' && <input className={cls(FIELD, 'min-w-0 flex-1')} maxLength={300} value={tools} onChange={(e) => setTools(e.target.value)} onBlur={saveTools} placeholder="Tools: Edit, Write (empty: every tool)" />}
        <button onClick={onRemove} title="Remove this hook" className="ml-auto rounded-lg p-1.5 text-krypt-muted hover:bg-white/10 hover:text-rose-200">
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </div>
      <input className={cls(FIELD, 'w-full font-mono')} maxLength={1000} value={command} onChange={(e) => setCommand(e.target.value)} onBlur={saveCommand} placeholder={h.on === 'afterTool' ? `npx prettier --write "${fileVar}"` : 'npm run lint'} />
      <div className="flex flex-wrap items-center gap-2">
        <select className={cls(FIELD, 'w-52')} value={h.tell} onChange={(e) => onChange({ tell: e.target.value as Hook['tell'] })}>
          {HOOK_TELL.map(([v, l]) => (
            <option key={v} value={v} className="bg-krypt-panel">{l}</option>
          ))}
        </select>
        <select className={cls(FIELD, 'w-44')} value={h.projectId ?? ''} onChange={(e) => onChange({ projectId: e.target.value || undefined })}>
          <option value="" className="bg-krypt-panel">Every project</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id} className="bg-krypt-panel">{p.name}</option>
          ))}
        </select>
        <span className="shrink-0 whitespace-nowrap text-[11px] text-krypt-muted">Stop it after</span>
        <input className={cls(FIELD, 'w-20')} type="number" min={1} max={600} value={secs} onChange={(e) => setSecs(e.target.value)} onBlur={saveSecs} />
        <span className="shrink-0 whitespace-nowrap text-[11px] text-krypt-muted">seconds</span>
      </div>
    </div>
  );
}

/** Commands the app runs after tool calls and turns. */
function Hooks() {
  const list = useApp((s) => s.settings.hooks) ?? [];
  const set = (fn: (now: Hook[]) => Hook[]): void => void saveWith((s) => ({ hooks: fn(s.hooks ?? []) }));
  const patch = (id: string, p: Partial<Hook>): void => set((now) => now.map((h) => (h.id === id ? { ...h, ...p } : h)));
  // The command runs in the system shell: cmd on Windows, sh elsewhere.
  const fileVar = window.krypt.platform === 'win32' ? '%KRYPT_FILE%' : '$KRYPT_FILE';
  return (
    <>
      <Heading note={`A command of yours that the app runs in the thread's folder: after a tool call ends (format the file the agent just edited: its path is in "${fileVar}", quotes included; a command with that in it runs once for each file, and not when there is none) or when a turn ends well (lint, tests). It can tell the agent how it went, so a failure is fixed in the same thread. After a turn that is a new turn, three in a row at most before you write again, and never past your spending ceiling. Hooks run outside the command sandbox. Not in Kip's thread, side chats or reviews.`}>
        Hooks
      </Heading>
      <div className="space-y-2">
        {list.map((h) => (
          <HookRow key={h.id} h={h} fileVar={fileVar} onChange={(p) => patch(h.id, p)} onRemove={() => set((now) => now.filter((x) => x.id !== h.id))} />
        ))}
      </div>
      <button onClick={() => set((now) => [...now, { id: crypto.randomUUID(), name: 'New hook', enabled: false, on: 'afterTool', tools: 'Edit, Write', command: '', tell: 'fail' }])} className={cls(BTN, 'mt-2 flex items-center gap-1.5')}>
        <Plus className="h-3.5 w-3.5" /> Add a hook
      </button>
    </>
  );
}

/** Rules read from the person's own answers. Nothing is added until they press Add. */
function Ideas({ rules, setRules }: { rules: ApprovalRule[]; setRules: EditRules }) {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const on = settings.ruleIdeas !== false;
  const [list, setList] = useState<RuleIdea[] | null>(null);
  const sig = `${on}|${rules.length}|${(settings.ruleIdeasOff ?? []).length}|${rules.filter((r) => r.enabled).length}`;
  useEffect(() => {
    if (!on) return setList([]);
    let live = true;
    void window.krypt.ruleIdeas().then((l) => live && setList(l));
    return () => {
      live = false;
    };
  }, [sig, on]);
  return (
    <>
      <Heading note="Read from your own answers to approval cards over the last 30 days, on this computer: a plain command you allowed three times and never refused, or one you refused twice and never allowed. Commands that delete, download, run other code or reach out are never offered as an allow rule. Nothing is added until you press Add.">
        Suggested from your answers
      </Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Suggest rules" hint="Off: this list stays empty. Your answers are still in the activity log.">
          <Toggle on={on} onChange={(v) => void save({ ruleIdeas: v })} />
        </Row>
      </div>
      {on && (
        <div className="mt-1 space-y-2">
          {list?.map((i) => (
            <div key={i.key} className="glass-card flex items-start gap-3 rounded-xl px-3.5 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-white">{i.rule.name}</div>
                <div className="mt-0.5 text-xs text-krypt-muted">
                  You {i.rule.action === 'allow' ? 'allowed' : 'refused'} this {i.times} times in {i.threads} {i.threads === 1 ? 'thread' : 'threads'}, and never {i.rule.action === 'allow' ? 'refused' : 'allowed'} it.
                  {i.rule.action === 'allow' ? ' The rule answers the card for you, for that one command with nothing chained on. Not in Plan mode.' : ' The rule refuses that command before it runs.'}
                </div>
                {i.examples.length > 0 && <div className="mt-1 truncate font-mono text-[11px] text-white/45">{i.examples.join('   ·   ')}</div>}
              </div>
              <div className="flex shrink-0 gap-2">
                <button onClick={() => setRules((now) => [...now, { id: crypto.randomUUID(), enabled: true, ...i.rule }])} className={BTN}>
                  Add
                </button>
                <button onClick={() => void saveWith((s) => ({ ruleIdeasOff: [...(s.ruleIdeasOff ?? []), i.key].slice(-200) }))} className={BTN} title="Don't suggest this one again">
                  Not this
                </button>
              </div>
            </div>
          ))}
          {list && !list.length && <div className="text-xs text-krypt-muted">Nothing to suggest yet.</div>}
        </div>
      )}
    </>
  );
}

function TryRules({ rules }: { rules: ApprovalRule[] }) {
  const [report, setReport] = useState<RuleTest | null>(null);
  const [busy, setBusy] = useState(false);
  const [tool, setTool] = useState('Bash');
  const [call, setCall] = useState('');
  const [hit, setHit] = useState<{ rule: ApprovalRule | null } | null>(null);
  const run = (): void => {
    setBusy(true);
    void window.krypt
      .testRules(rules)
      .then((r) => setReport(r.report ?? null))
      .finally(() => setBusy(false));
  };
  const tryOne = (): void => void window.krypt.testRules(rules, { tool, text: call }).then((r) => setHit({ rule: r.hit ?? null }));
  return (
    <>
      <Heading note="See what a rule catches before you turn it on: every rule, on or off, against the tool calls your threads made in the last two weeks. Nothing runs.">Try your rules</Heading>
      <div className="flex items-center gap-2">
        <button disabled={busy} onClick={run} className={cls(BTN, 'flex items-center gap-1.5')}>
          <FlaskConical className="h-3.5 w-3.5" /> {busy ? 'Checking…' : 'Check against recent calls'}
        </button>
        {report && (
          <span className="text-xs text-white/40">
            {report.calls.toLocaleString()} calls in {report.threads} thread{report.threads === 1 ? '' : 's'}
          </span>
        )}
      </div>
      {report && (
        <div className="mt-2 space-y-1.5">
          {rules.map((r) => {
            const o = report.rules.find((x) => x.id === r.id);
            if (!o) return null;
            return (
              <div key={r.id} className="glass-card rounded-xl px-3 py-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-white/85">{r.name}</span>
                  {!r.enabled && <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/50">off</span>}
                  <span className={cls('ml-auto', o.hits ? (r.action === 'deny' ? 'text-rose-200' : 'text-amber-200') : 'text-white/40')}>
                    {o.hits ? `Would ${r.action === 'deny' ? 'have refused' : r.action === 'allow' ? 'have allowed' : 'have asked about'} ${o.hits} call${o.hits === 1 ? '' : 's'}` : 'Caught nothing'}
                  </span>
                </div>
                {o.examples.map((e, i) => (
                  <div key={i} className="mt-1 truncate font-mono text-[11px] text-white/45" title={`${e.tool} in ${e.thread}`}>
                    {e.line} <span className="text-white/25">· {e.thread}</span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}
      <div className="mt-3 grid grid-cols-[140px_1fr_auto] items-end gap-2">
        <label>
          <div className="mb-0.5 text-[11px] text-white/45">Tool</div>
          <input className="input py-1 font-mono text-xs" value={tool} onChange={(e) => setTool(e.target.value)} />
        </label>
        <label>
          <div className="mb-0.5 text-[11px] text-white/45">The call (a command, a path, a URL)</div>
          <input className="input py-1 font-mono text-xs" value={call} placeholder="git push --force origin main" onChange={(e) => setCall(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && tryOne()} />
        </label>
        <button onClick={tryOne} className={BTN}>
          Try it
        </button>
      </div>
      {hit && (
        <div className="mt-1.5 text-xs text-white/60">
          {hit.rule ? (
            <>
              <b className={hit.rule.action === 'deny' ? 'text-rose-200' : hit.rule.action === 'allow' ? 'text-emerald-200' : 'text-amber-200'}>{hit.rule.action === 'deny' ? 'Never' : hit.rule.action === 'allow' ? 'Allow' : 'Ask'}</b>: {hit.rule.name}
              {!hit.rule.enabled && ' (this rule is off, so today it would run)'}
            </>
          ) : (
            'No rule catches it: it runs as the thread\'s mode decides.'
          )}
        </div>
      )}
    </>
  );
}
