import { useEffect, useMemo, useState } from 'react';
import { Check, Pencil, Trash2, X } from 'lucide-react';
import { DEFAULT_CLAUDE, firstModel, KIP, MODES, type PermissionMode } from '@shared/types';
import { useApp } from '../../state/store';
import { Toggle } from '../ui';
import { BTN, BTN_PRIMARY, Heading, Row } from './parts';

// Kip's settings: what he remembers for every thread, and his standing jobs.

export function KipTab() {
  const all = useApp((s) => s.facts);
  const facts = useMemo(() => all.filter((f) => !f.proposed), [all]);
  const proposed = useMemo(() => all.filter((f) => f.proposed), [all]);
  const threads = useApp((s) => s.threads);
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const automations = useApp((s) => s.automations);
  const toast = useApp((s) => s.toast);
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);

  const add = async (): Promise<void> => {
    const t = draft.trim();
    if (!t) return;
    const r = await window.krypt.memory.add(t);
    if (r.dropped) toast('warn', 'Added. The list was full (200), so the oldest fact was removed.');
    setDraft('');
  };
  const job = (name: string) => automations.find((a) => a.projectId === KIP && a.name === name);
  const brief = job('Morning brief');
  const checkins = job('Check-ins');
  const toggleJob = async (kind: 'brief' | 'checkin', on: boolean): Promise<void> => {
    const a = kind === 'brief' ? brief : checkins;
    if (on && !a) {
      await window.krypt.setUpChief(kind);
      toast('ok', kind === 'brief' ? 'Morning brief on: weekdays at 8:30. Change the time in Automations.' : 'Check-ins on: every 3 hours, skipped when nothing happened.');
    } else if (a) await window.krypt.saveAutomation({ ...a, enabled: on });
  };
  const when = (ms?: number): string => (ms ? new Date(ms).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '');

  // What Kip runs on: Claude, a model server, or another agent that takes the app's tools (kip.ts, acp.ts).
  const providers = useApp((s) => s.providers);
  const kipChoices = providers.filter((p) => p.kind === 'claude' || (p.enabled && (p.kind === 'acp' || (p.models ?? []).length > 0))).sort((a, b) => a.name.localeCompare(b.name));
  const kipNow = settings.kipProvider && kipChoices.some((p) => p.id === settings.kipProvider) ? settings.kipProvider : '';
  const def = providers.find((p) => p.id === settings.defaultProvider);
  const sameNote = def?.enabled ? `what new threads start on (${def.id === 'claude' ? 'Claude' : def.name})` : 'Claude';

  return (
    <>
      <Row label="Kip runs on" hint="A new conversation with Kip starts on this. One already started keeps its model; switch it in its model menu. On another agent he starts in a mode that asks before it runs a command. His morning brief and check-ins run on that agent too when you turn them on after picking it; ones already on keep theirs (change it in Automations).">
        <select
          value={kipNow}
          onChange={(e) => {
            const p = kipChoices.find((x) => x.id === e.target.value);
            void save(p ? { kipProvider: p.id, kipModel: p.id === 'claude' ? DEFAULT_CLAUDE : p.id === 'free' ? 'auto' : p.kind === 'acp' ? '' : firstModel(p) } : { kipProvider: undefined, kipModel: undefined });
          }}
          className="input w-64 cursor-pointer py-1.5 text-xs"
          aria-label="Kip runs on"
        >
          <option value="" className="bg-krypt-panel">
            Same as {sameNote}
          </option>
          {kipChoices.map((p) => (
            <option key={p.id} value={p.id} className="bg-krypt-panel">
              {p.id === 'claude' ? 'Claude' : p.name}
            </option>
          ))}
        </select>
      </Row>
      <KipReach />
      <KipPermissions />
      <Heading note="Kip and your threads propose facts when they learn something lasting. Every thread is told the ones you keep, on every agent. Add, fix or remove them here.">Memory</Heading>
      <Row label="Share with every thread" hint="Off: only Kip knows them.">
        <Toggle on={settings.shareMemory} onChange={(v) => void save({ shareMemory: v })} />
      </Row>
      <Row label="Agents use the Brain" hint="They look things up in your notes and add new ones. Off: the Brain is only yours. Conversations already open keep what they have until they start again.">
        <Toggle on={settings.brain !== false} onChange={(v) => void save({ brain: v })} />
      </Row>
      <Row label="Learn from finished work" hint="After work you put right, the text model writes down how to do it next time, and tests each lesson on your threads. At most 20 short calls a day.">
        <Toggle on={settings.learn !== false && settings.brain !== false} onChange={(v) => void save(v ? { learn: true, brain: true } : { learn: false })} />
      </Row>
      <Row label="Ask before a Brain note goes in" hint="Off: agents add notes at once and say so, and you take out what you don't want. On: each one waits for your yes.">
        <Toggle on={settings.brainAsk === true} onChange={(v) => void save({ brainAsk: v })} />
      </Row>
      <Row label="Ask before keeping a fact" hint="What an agent wants remembered shows as a card in its thread (and here) until you keep it. Off: it is kept at once.">
        <Toggle on={settings.confirmMemories} onChange={(v) => void save({ confirmMemories: v })} />
      </Row>
      {proposed.length > 0 && (
        <div className="mb-3 mt-1 space-y-1 rounded-xl border border-krypt-purple/25 bg-krypt-purple/[0.06] p-2">
          <div className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-violet-200/70">Waiting for you</div>
          {proposed.map((f) => (
            <div key={f.id} className="flex items-start gap-2 rounded-lg px-1 py-1">
              <span className="min-w-0 flex-1 text-sm text-white/85">
                {f.text}
                {f.tid && <span className="ml-2 text-[11px] text-white/35">from {threads.find((t) => t.id === f.tid)?.title ?? 'a thread'}</span>}
              </span>
              <button title="Keep it" onClick={() => void window.krypt.memory.decide(f.id, true)} className="rounded p-1 text-white/50 hover:text-emerald-300">
                <Check className="h-3.5 w-3.5" />
              </button>
              <button title="Don't keep it" onClick={() => void window.krypt.memory.decide(f.id, false)} className="rounded p-1 text-white/50 hover:text-rose-300">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-2">
        <input
          className="input flex-1 py-1.5 text-sm"
          placeholder="Uses pnpm, not npm. Deploys go through Vercel."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void add()}
        />
        <button disabled={!draft.trim()} onClick={() => void add()} className={BTN_PRIMARY}>
          Remember
        </button>
      </div>
      <div className="mt-2 space-y-1">
        {facts.length === 0 && <div className="py-2 text-xs text-white/40">Nothing yet. Tell Kip &quot;remember that…&quot;, or add a fact above.</div>}
        {[...facts].reverse().map((f) => (
          <div key={f.id} className="group flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-white/[0.04]">
            {editing?.id === f.id ? (
              <>
                <input
                  autoFocus
                  className="input flex-1 py-1 text-sm"
                  value={editing.text}
                  onChange={(e) => setEditing({ id: f.id, text: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void window.krypt.memory.update(f.id, editing.text).then(() => setEditing(null));
                    if (e.key === 'Escape') {
                      // Cancels the edit, not the whole Settings window.
                      e.preventDefault();
                      e.stopPropagation();
                      setEditing(null);
                    }
                  }}
                />
                <button title="Save" onClick={() => void window.krypt.memory.update(f.id, editing.text).then(() => setEditing(null))} className="rounded p-1 text-white/50 hover:text-white">
                  <Check className="h-3.5 w-3.5" />
                </button>
                <button title="Cancel" onClick={() => setEditing(null)} className="rounded p-1 text-white/50 hover:text-white">
                  <X className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <>
                <span className="min-w-0 flex-1 text-sm text-white/85">{f.text}</span>
                <span className="shrink-0 pt-0.5 font-mono text-[10px] text-white/30">{new Date(f.at).toLocaleDateString()}</span>
                <button title="Edit" onClick={() => setEditing({ id: f.id, text: f.text })} className="rounded p-1 text-white/35 opacity-0 hover:text-white group-hover:opacity-100">
                  <Pencil className="h-3.5 w-3.5" />
                </button>
                <button title="Forget" onClick={() => void window.krypt.memory.remove(f.id)} className="rounded p-1 text-white/35 opacity-0 hover:text-rose-300 group-hover:opacity-100">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </>
            )}
          </div>
        ))}
      </div>

      <Heading note="Kip watches your threads and automations for you and keeps the task list in the island up to date. Each one is an automation in Kip's own folder: change its time or model in Automations.">Chief of staff</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Morning brief" hint={brief?.enabled ? `What got done, what failed, what needs you. Next: ${when(brief.nextRun) || 'not scheduled'}.` : 'Weekdays at 8:30: what happened overnight, what needs you, what to do first.'}>
          <Toggle on={!!brief?.enabled} onChange={(v) => void toggleJob('brief', v)} />
        </Row>
        <Row label="Check-ins" hint={checkins?.enabled ? `Next: ${when(checkins.nextRun) || 'not scheduled'}. Skipped when nothing happened, so they cost nothing on quiet days.` : 'Every few hours Kip looks for anything stuck, failed or waiting on you, and tells you in the island.'}>
          <Toggle on={!!checkins?.enabled} onChange={(v) => void toggleJob('checkin', v)} />
        </Row>
      </div>
      <TaskEditor />
      <Heading note="Kip can start and follow threads on your other computers that run Kip Agent, linked over Tailscale. It is set up under Plugins (on the sidebar's rail), Linked computers.">Other computers</Heading>
      <button onClick={() => useApp.getState().openPlugins()} className={BTN}>
        Open Linked computers
      </button>
      <div className="mt-4">
        <button onClick={() => (useApp.getState().setShowSettings(false), useApp.getState().setShowAutomations(true))} className={BTN}>
          Open automations
        </button>
      </div>
    </>
  );
}

/** The ways to write to Kip from outside the app, and whether each is on. */
function KipReach() {
  const phone = useApp((s) => s.phone);
  const setPhone = useApp((s) => s.setPhone);
  const settings = useApp((s) => s.settings);
  useEffect(() => void window.krypt.phone.state().then(setPhone), [setPhone]);
  const ways = [
    { name: 'Telegram', on: settings.telegram && !!phone?.telegram.linked },
    { name: 'Discord', on: !!settings.discordBot && !!phone?.discord?.linked },
    { name: 'Phone page', on: settings.phone },
  ];
  return (
    <Row label="Write to Kip from anywhere" hint="The same Kip and the same conversation: he starts, checks and stops threads from there, and approvals come with buttons.">
      <div className="flex flex-wrap justify-end gap-2">
        {ways.map((w) => (
          <button key={w.name} data-kip-way={w.name} onClick={() => useApp.getState().openSettings('phone')} className={BTN}>
            {w.name} <span className={w.on ? 'text-emerald-300/80' : 'text-white/40'}>{w.on ? 'on' : 'set up'}</span>
          </button>
        ))}
      </div>
    </Row>
  );
}

function TaskEditor() {
  const tasks = useApp((s) => s.tasks);
  const [draft, setDraft] = useState('');
  const open = tasks.filter((t) => t.status !== 'done');
  return (
    <>
      <Heading note="Kip adds and moves these as work happens. Add your own too.">Task list</Heading>
      <div className="flex gap-2">
        <input className="input flex-1 py-1.5 text-sm" placeholder="Review the billing PR" value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && draft.trim() && void window.krypt.memory.addTask(draft).then(() => setDraft(''))} />
        <button disabled={!draft.trim()} onClick={() => void window.krypt.memory.addTask(draft).then(() => setDraft(''))} className={BTN_PRIMARY}>
          Add
        </button>
      </div>
      <div className="mt-2 space-y-1">
        {open.length === 0 && <div className="py-2 text-xs text-white/40">Nothing open.</div>}
        {open.map((t) => (
          <div key={t.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/[0.04]">
            <span className={t.status === 'needs' ? 'h-2 w-2 shrink-0 rounded-full bg-amber-400' : 'h-2 w-2 shrink-0 rounded-full bg-krypt-purple'} />
            <span className="min-w-0 flex-1 truncate text-sm text-white/85">{t.title}</span>
            <span className="text-[11px] text-white/40">{t.status === 'needs' ? 'Needs you' : 'Being handled'}</span>
            <button onClick={() => void window.krypt.memory.updateTask(t.id, { status: 'done' })} className="rounded px-1.5 py-0.5 text-[11px] text-white/50 hover:bg-white/10 hover:text-white">
              Done
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

/** What Kip may do to your other work, and how threads reach him. Each switch acts at once: nothing restarts Kip. */
const RANK: PermissionMode[] = ['plan', 'default', 'acceptEdits', 'auto', 'bypassPermissions'];
export function KipPermissions() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  // Up to your own default, or Full access when you say so here (kip.ts, kipMode).
  const limit = RANK.indexOf(settings.defaultMode);
  const can = (m: PermissionMode): boolean => m === 'bypassPermissions' || RANK.indexOf(m) <= limit;
  const offered = MODES.filter((m) => RANK.includes(m.id));
  const max = settings.kipMaxMode && can(settings.kipMaxMode) ? settings.kipMaxMode : '';
  return (
    <>
      <Heading note="What Kip may do to your other work. He never answers a thread's approvals, never changes these himself, and stops at your spending ceiling.">Permissions</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Acts without asking" hint={settings.kipAsk ? 'Off: Kip asks you before he starts, messages or stops a thread, runs an automation or starts a job. Reading and looking never ask.' : 'Kip starts, messages and stops threads, runs automations and starts jobs, and tells you what he did. Off: each of those asks you first.'}>
          <Toggle on={!settings.kipAsk} onChange={(v) => void save({ kipAsk: !v })} />
        </Row>
        <Row label="Threads he starts run in" hint={max === 'bypassPermissions' ? 'Full access: every thread Kip starts edits files and runs commands without asking you, and he may write to your threads that are in it.' : 'Your default for new threads, or stricter. Full access: his threads start in it, whatever your own default is. For anything freer than you pick here, he asks you on a card.'}>
          <select value={max} onChange={(e) => void save({ kipMaxMode: (e.target.value || undefined) as PermissionMode | undefined })} className="input w-56 cursor-pointer py-1.5 text-xs" aria-label="Threads Kip starts run in">
            <option value="" className="bg-krypt-panel">
              Your default ({MODES.find((m) => m.id === RANK[limit])?.label ?? RANK[limit]})
            </option>
            {offered.map((m) => (
              <option key={m.id} value={m.id} disabled={!can(m.id)} className="bg-krypt-panel">
                {m.label}
              </option>
            ))}
          </select>
        </Row>
        <Row label="Threads report to Kip" hint="Every thread gets a tell_kip tool: done, stuck, or needs you. A report waits for your next message to Kip; needs you also goes on his list. Off: the tool is not there (open threads change at their next start).">
          <Toggle on={settings.kipReports !== false} onChange={(v) => void save({ kipReports: v })} />
        </Row>
        <Row label="Reports wake Kip" hint="On: a report starts a turn of Kip's at once, which costs that turn. Off: he reads them with your next message.">
          <Toggle on={!!settings.kipWake} onChange={(v) => void save({ kipWake: v })} />
        </Row>
      </div>
    </>
  );
}
