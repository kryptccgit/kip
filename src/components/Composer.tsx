import { memo, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { LiveSpeed } from './LiveSpeed';
import { BackgroundJobs } from './BackgroundJobs';
import { KryptCodeTip } from './KryptCodeTip';
import { FreshTip } from './FreshTip';
import { openPlate, usePlates } from '../lib/plates';
import { IssueLine } from './IssueModal';
import { ContextMeter, ThreadNotes, openGoalEditor } from './ContextMeter';
import { ArrowUp, AtSign, Bot, Check, Columns3, ListChecks, CornerDownRight, FileText, ListOrdered, Loader2, Mic, Paperclip, Pause, Pencil, Play, Slash, Square, X } from 'lucide-react';
import { EFFORTS, KIP, MODES, type AgentTemplate, type CommandInfo, type OutgoingAttachment, type PromptCheck, type QueuedMessage, type SkillFile, type ThreadMeta } from '@shared/types';
import { cls, smallUsd, timeAgo } from '../lib/format';
import { claudeShare } from '../lib/planCost';
import { keyLabel, matchKey } from '../lib/keys';
import { keepDraft, recallList, recallStep, rememberSent, savedDrafts, stash, stashed, subscribeStash, unstash, type Recall } from '../lib/drafts';
import { CompareDialog } from './CompareDialog';
import { typingDue } from '../lib/typing';
import { simpleAgentModes, simpleModes, useSimple } from '../lib/simple';
import { useApp } from '../state/store';
import { hold } from '../lib/hold';
import { useThreadPick } from '../lib/threadPick';
import { TOKEN_PRESETS } from '@shared/tokenPresets';
import { ULTRA_COST, ultraBar } from '@shared/ultra';
import { ModelMenu } from './ModelMenu';
import { PLAN_COST_NOTE, usePlanCost } from './SimpleStart';
import { ReceiptButton } from './Receipt';
import { CostHint } from './Checks';
import { useDictation } from '../lib/voice';
import { TALK } from './VoiceSetup';
import { GlassSegmented } from './glass/GlassSegmented';
import { cash } from '../lib/screen';
import { useShell } from '../lib/shell';

const SELECT = 'glass-chip max-w-[240px] cursor-pointer appearance-none truncate [field-sizing:content] rounded-lg bg-transparent px-2.5 py-1.5 text-xs font-semibold text-white/80 outline-none hover:text-white focus:border-krypt-purple/60';

/** The down arrow a bare select lost with `appearance-none`: without it a menu reads as a label. */
const ARROW = {
  backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-opacity='.45' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")`,
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'right 8px center',
  backgroundSize: '12px',
  paddingRight: 26,
};

const NO_TEMPLATES: AgentTemplate[] = [];

export function Select<T extends string>({ value, onChange, options, title }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string }>; title: string }) {
  return (
    <select value={value} title={title} onChange={(e) => onChange(e.target.value as T)} className={SELECT} style={ARROW}>
      {options.map((o) => (
        <option key={o.value} value={o.value} className="bg-krypt-panel">
          {o.label}
        </option>
      ))}
    </select>
  );
}

export { AUTO, MANAGE, ModelMenu } from './ModelMenu';

/** A file waiting in the composer. */
interface Pending extends OutgoingAttachment {
  id: string;
  /** A data URL, for images we hold the bytes of. */
  preview?: string;
}

const MAX_BYTES = 20 * 1024 * 1024;
let pendingSeq = 1;

/** Each thread's unsent text and files. Outside the component, so they outlive it (the pane unmounts while a thread loads). The text outlives the app too. */
const drafts = new Map<string, { text: string; atts: Pending[] }>(savedDrafts().map((d) => [d.tid, { text: d.text, atts: [] }]));
// Files are only here, and so is a text too long to save.
hold(() => [...drafts].some(([tid, d]) => d.atts.length > 0 || (!!d.text.trim() && !savedDrafts().some((x) => x.tid === tid && x.text === d.text))));
/** The threads whose message box is on screen now. */
const boxes = new Set<string>();

function readFile(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}

/** Turn dropped or pasted files into pending attachments: images by their bytes (for a preview), the rest by path. */
async function fromFiles(list: File[]): Promise<{ ok: Pending[]; skipped: string[] }> {
  const ok: Pending[] = [];
  const skipped: string[] = [];
  for (const f of list) {
    const path = window.krypt.pathForFile(f);
    const mime = f.type || 'application/octet-stream';
    if (mime.startsWith('image/') && f.size <= MAX_BYTES) {
      const data = await readFile(f);
      ok.push({ id: `p${pendingSeq++}`, name: f.name || 'pasted-image.png', mime, data, preview: `data:${mime};base64,${data}` });
    } else if (path) ok.push({ id: `p${pendingSeq++}`, name: f.name, mime, path });
    else if (f.size <= MAX_BYTES) ok.push({ id: `p${pendingSeq++}`, name: f.name || 'pasted-file', mime, data: await readFile(f) });
    else skipped.push(f.name);
  }
  return { ok, skipped };
}

/** How well a project path matches what was typed after @: name first, then anywhere, then in order. */
function score(file: string, q: string): number {
  if (!q) return 1;
  const p = file.toLowerCase();
  const base = p.slice(p.lastIndexOf('/') + 1);
  if (base.startsWith(q)) return 300 - base.length;
  if (base.includes(q)) return 200 - base.length;
  if (p.includes(q)) return 100 - p.length / 100;
  let i = 0;
  for (const ch of p) if (ch === q[i]) i++;
  return i === q.length ? 10 - p.length / 1000 : -1;
}

/** What the caret is typing: a command at the very start, or an @ mention anywhere. */
function triggerAt(text: string, caret: number): { kind: '/' | '@'; query: string; start: number } | null {
  const before = text.slice(0, caret);
  const cmd = /^\/([^\s]*)$/.exec(before);
  if (cmd) return { kind: '/', query: cmd[1], start: 0 };
  const at = /(^|\s)@([^\s@]*)$/.exec(before);
  if (at) return { kind: '@', query: at[2], start: caret - at[2].length - 1 };
  return null;
}

type MenuRow = { key: string; label: string; detail?: string; insert: string };

/** The app's own command: a side question that doesn't stop the thread. */
const GOAL_COMMAND: CommandInfo = { name: 'goal', description: 'Keep taking turns until this is done (a check command and the number of turns are set in the box that opens)', hint: '<what done looks like>' };
const FORK_COMMAND: CommandInfo = { name: 'fork', description: 'A copy of this thread from here, to try another way without losing this one' };
const LEARN_COMMAND: CommandInfo = { name: 'learn', description: 'Look back over this thread and write down how to do this kind of work next time, for every agent' };
const SIDE_COMMAND: CommandInfo = { name: 'btw', description: 'Ask a side question without stopping this thread (a side chat)', hint: '<question>' };

/** A message waiting for the turn to end: edit it, steer with it now, or drop it. */
function QueueRow({ tid, q, n, onEditing }: { tid: string; q: QueuedMessage; n: number; onEditing: (on: boolean) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(q.text);
  useEffect(() => setText(q.text), [q.text]);
  /** Saves the edit; when the message went while it was being rewritten, the new wording goes to the message box. */
  const put = (t: string): void =>
    void window.krypt.queue.update(tid, q.id, t).then((there) => {
      const s = useApp.getState();
      if (there || !s.threads.some((x) => x.id === tid)) return;
      s.setDraft(tid, t, true);
      s.toast('warn', 'That message had already been sent. Your new wording is in the message box.');
    });
  const save = (): void => {
    open.current = null;
    setEditing(false);
    if (text.trim() && text !== q.text) put(text.trim());
    else setText(q.text);
  };
  // The row goes when its message is sent, and on a thread switch: an edit still open is saved then.
  const open = useRef<string | null>(null);
  open.current = editing && text.trim() && text !== q.text ? text.trim() : null;
  useEffect(() => () => void (open.current !== null && put(open.current)), []);
  // While it is being rewritten it is not sent. After the line above, so the new wording is in the queue before it may go.
  useEffect(() => {
    if (!editing) return;
    void window.krypt.queue.editing(tid, q.id);
    onEditing(true);
    return () => {
      void window.krypt.queue.editing(tid, null);
      onEditing(false);
    };
  }, [editing, tid, q.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="group flex items-start gap-2 rounded-lg px-2 py-1.5 text-[12px] hover:bg-white/[0.04]">
      <span className="mt-0.5 w-4 shrink-0 text-right font-mono text-[10px] text-white/30">{n}</span>
      {editing ? (
        <textarea
          autoFocus
          value={text}
          rows={Math.min(6, text.split('\n').length + 1)}
          onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              save();
            }
            if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              open.current = null;
              setText(q.text);
              setEditing(false);
            }
          }}
          className="input min-w-0 flex-1 resize-none py-1 text-[12px]"
        />
      ) : (
        <button onClick={() => setEditing(true)} title="Edit" className="min-w-0 flex-1 truncate text-left text-white/75">
          {q.text || <span className="text-white/40">(files only)</span>}
          {q.attachments?.length ? <span className="ml-1.5 text-white/35">+{q.attachments.length} file{q.attachments.length === 1 ? '' : 's'}</span> : null}
        </button>
      )}
      <div className="flex shrink-0 items-center gap-0.5 opacity-60 group-hover:opacity-100">
        {editing ? (
          <button onMouseDown={(e) => (e.preventDefault(), save())} title="Save" className="rounded p-1 text-white/60 hover:bg-white/10 hover:text-white">
            <Check className="h-3 w-3" />
          </button>
        ) : (
          <button onClick={() => setEditing(true)} title="Edit" className="rounded p-1 text-white/50 hover:bg-white/10 hover:text-white">
            <Pencil className="h-3 w-3" />
          </button>
        )}
        <button onClick={() => void window.krypt.queue.steer(tid, q.id)} title="Steer with it now: it goes into the running turn" className="rounded p-1 text-white/50 hover:bg-white/10 hover:text-krypt-purple">
          <CornerDownRight className="h-3 w-3" />
        </button>
        <button onClick={() => void window.krypt.queue.remove(tid, q.id)} title="Remove" className="rounded p-1 text-white/50 hover:bg-white/10 hover:text-rose-300">
          <X className="h-3 w-3" />
        </button>
      </div>
    </div>
  );
}

/** side: a second composer (the side chat's): no global shortcuts, and it doesn't take the focus. */
export const Composer = memo(ComposerImpl);

function ComposerImpl({ meta, running, side = false, beside = false }: { meta: ThreadMeta; running: boolean; side?: boolean; /** A second thread's own box, beside the one on screen: laid out like a side chat's, worded like a thread's. */ beside?: boolean }) {
  const [text, setText] = useState(() => drafts.get(meta.id)?.text ?? '');
  const simple = useSimple();
  // Check before send: the result belongs to the exact text it read; any edit hides it.
  // Next-prompt suggestion: asked once per finished turn, for this thread while it is on screen, shown while the box is empty.
  const suggestOn = useApp((s) => s.settings.suggestNext === true);
  const lastResult = useApp((s) => {
    const items = s.views[meta.id]?.items;
    const last = items?.[items.length - 1];
    return last && last.kind === 'result' && last.ok ? last.id : null;
  });
  const [next, setNext] = useState<{ id: string; text: string } | null>(null);
  useEffect(() => {
    if (!suggestOn || !lastResult || running || side || meta.projectId === KIP) return setNext(null);
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // The window can see a turn end a moment before main has stored it: ask again a little later (a real "none" is cached).
    const ask = (left: number): void =>
      void window.krypt
        .suggestNext(meta.id, lastResult)
        .then((t) => {
          if (!live) return;
          if (t) setNext({ id: lastResult, text: t });
          else if (left > 0) timer = setTimeout(() => ask(left - 1), 1500);
        })
        .catch(() => undefined);
    ask(2);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [suggestOn, lastResult, running, side, meta.id, meta.projectId]);
  const ghost = next && next.id === lastResult && !text && !running ? next.text : null;
  const [checked, setChecked] = useState<{ tid: string; text: string; r?: PromptCheck; err?: string } | null>(null);
  const runCheck = async (): Promise<void> => {
    const t = text;
    setChecked({ tid: meta.id, text: t });
    try {
      const r = await window.krypt.checkPrompt(meta.id, t);
      setChecked((c) => (c && c.text === t && c.tid === meta.id ? { ...c, r } : c));
    } catch (e) {
      setChecked((c) => (c && c.text === t ? { ...c, err: (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') || 'The text model could not answer.' } : c));
    }
  };
  const shownCheck = checked && checked.tid === meta.id && checked.text === text ? checked : null;
  const [atts, setAtts] = useState<Pending[]>(() => drafts.get(meta.id)?.atts ?? []);
  const [caret, setCaret] = useState(0);
  const [sel, setSel] = useState(0);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const [files, setFiles] = useState<string[] | null>(null);
  const [dragging, setDragging] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const toast = useApp((s) => s.toast);
  const voiceKey = useApp((s) => s.voiceKey);
  const voiceEnd = useApp((s) => s.settings.voiceEnd) ?? 'box';
  // Shortcuts as bound in Settings, Keys: the handlers below match against them and the hints print them.
  const keys = useApp((s) => s.settings.keys);
  const mac = window.krypt.platform === 'darwin';
  /** Prompt recall under way (Up and Down through sent messages), if any: see recallStep. */
  const recall = useRef<Recall | null>(null);
  const stashList = useSyncExternalStore(subscribeStash, stashed);
  const [stashOpen, setStashOpen] = useState(false);
  const stashBox = useRef<HTMLSpanElement>(null);
  const [comparing, setComparing] = useState(false);

  // Dictation drops the words in at the cursor, with a space on either side as needed.
  /** The thread the microphone was started in: this box is shared by every thread that is loaded. */
  const spokeFor = useRef(meta.id);
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => void (live.current = false);
  }, []);
  useEffect(() => {
    boxes.add(meta.id);
    return () => void boxes.delete(meta.id);
  }, [meta.id]);
  const voice = useDictation(
    (said) => {
      const from = spokeFor.current;
      if (from !== meta.id || !live.current) {
        // Another thread or page is open now. The words go to the box they were said for, and are never sent from here.
        const s = useApp.getState();
        const t = s.threads.find((x) => x.id === from);
        if (!t) return;
        if (boxes.has(from)) s.setDraft(from, said, true);
        else {
          const was = drafts.get(from);
          const all = was?.text.trim() ? `${was.text.replace(/\s+$/, '')} ${said}` : said;
          drafts.set(from, { text: all, atts: was?.atts ?? [] });
          keepDraft(from, all);
        }
        return toast('ok', `What you said is in the message box of "${t.projectId === KIP ? 'Kip' : t.title}".`);
      }
      const el = ref.current;
      const cur = el?.value ?? '';
      const at = el ? el.selectionStart : cur.length;
      const before = cur.slice(0, at);
      const after = cur.slice(el ? el.selectionEnd : at);
      const piece = (before && !/\s$/.test(before) ? ' ' : '') + said + (after && !/^\s/.test(after) ? ' ' : '');
      // "Send it" (Settings, General, Voice input): said is sent, with whatever was already in the box.
      if (voiceEnd === 'send') return send(undefined, before + piece + after);
      setText(before + piece + after);
      const pos = before.length + piece.length;
      setCaret(pos);
      requestAnimationFrame(() => {
        ref.current?.focus();
        ref.current?.setSelectionRange(pos, pos);
      });
    },
    (msg) => toast('warn', msg),
    voiceEnd === 'press',
    true,
  );
  const toggleVoice = (): void => {
    if (voice.state === 'recording') return void voice.stop();
    if (voice.state === 'working') return;
    if (!voiceKey) {
      return useApp.setState({ showVoice: true });
    }
    talk();
  };
  const talk = (): void => {
    if (voice.state !== 'idle') return;
    spokeFor.current = meta.id;
    void voice.start();
  };
  // Another thread was opened while it listened: what was said so far is finished for the one it was said in.
  useEffect(() => {
    if (voice.state === 'recording' && spokeFor.current !== meta.id) void voice.stop();
  }, [voice.state, meta.id]);
  const toggleRef = useRef(toggleVoice);
  toggleRef.current = toggleVoice;
  const talkRef = useRef(talk);
  talkRef.current = talk;
  // "Start talking" in the microphone's setup, once Parakeet is here.
  useEffect(() => {
    if (side) return;
    const go = (e: Event): void => {
      // Taken: with no message box on screen nobody does, and the setup says so.
      e.preventDefault();
      talkRef.current();
    };
    window.addEventListener(TALK, go);
    return () => window.removeEventListener(TALK, go);
  }, [side]);
  // The voice shortcut (Ctrl+Shift+Space unless rebound) starts and stops dictation. Esc while recording throws it away
  // (captured first, so it doesn't also stop the agent).
  useEffect(() => {
    if (side) return;
    const onKey = (e: KeyboardEvent): void => {
      if (matchKey(e, 'dictate', useApp.getState().settings.keys)) {
        e.preventDefault();
        toggleRef.current();
      } else if (e.key === 'Escape' && voice.state === 'recording') {
        e.preventDefault();
        e.stopPropagation();
        void voice.cancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [voice, side]);

  // Each thread keeps its own unsent draft and files.
  const shownFor = useRef(meta.id);
  const stale = useRef(false);
  /** The box opened on a thread: the cursor goes behind its unsent text, once that is in the box. */
  const toEnd = useRef(true);
  useEffect(() => {
    if (shownFor.current !== meta.id) {
      const d = drafts.get(meta.id);
      setText(d?.text ?? '');
      setAtts(d?.atts ?? []);
      setFiles(null);
      recall.current = null;
      shownFor.current = meta.id;
      // This render still holds the last thread's text: don't file it under the new one.
      stale.current = true;
      toEnd.current = true;
    }
    if (!side) ref.current?.focus();
  }, [meta.id, side]);
  useEffect(() => {
    const wasStale = stale.current;
    if (wasStale) stale.current = false;
    else {
      if (text || atts.length) drafts.set(meta.id, { text, atts });
      else drafts.delete(meta.id);
      keepDraft(meta.id, text);
    }
    const el = ref.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = `${Math.min(el.scrollHeight, 260)}px`;
      if (toEnd.current && !wasStale) {
        toEnd.current = false;
        el.setSelectionRange(el.value.length, el.value.length);
        el.scrollTop = el.scrollHeight;
      }
    }
  }, [text, atts, meta.id]);

  // A rewind or a side chat's "Bring back" hands text over to edit: once, then it's spent.
  // One that replaces the box puts what was typed there in the stash first, so it is not lost.
  const draft = useApp((s) => (s.draft && s.draft.tid === meta.id ? s.draft : null));
  useEffect(() => {
    if (!draft) return;
    // The box's text for this thread: `drafts` is kept in step by the effect above, and on a thread switch this render still holds the last thread's text.
    const had = drafts.get(meta.id)?.text ?? '';
    if (!draft.append && had.trim() && had.trim() !== draft.text.trim() && useApp.getState().draft?.n === draft.n) {
      stash(had);
      toast('ok', 'What you had typed is in Stashed.');
    }
    setText((was) => (draft.append && was.trim() ? `${was.replace(/\s+$/, '')}\n\n${draft.text}` : draft.text));
    ref.current?.focus();
    if (useApp.getState().draft?.n === draft.n) useApp.setState({ draft: null });
  }, [draft]);

  const providers = useApp((s) => s.providers);
  const prov = providers.find((p) => p.id === (meta.provider ?? 'claude'));
  const kind = prov?.kind ?? 'claude';
  const ultraNo = ultraBar(meta, kind, prov?.name ?? 'This model');

  // Commands: this thread's, else the latest list another thread on the same runtime reported.
  const threads = useApp((s) => s.threads);
  const canSide = !meta.side;
  // Skills this agent has no command for itself: typed as /name, the app hands it the skill (agentkit.slash).
  const [skills, setSkills] = useState<SkillFile[]>([]);
  useEffect(() => {
    let live = true;
    if (meta.projectId !== KIP) void window.krypt.skillFiles.list().then((l) => live && setSkills(l.filter((s) => s.from || kind === 'acp').filter((s) => !s.where || s.from || s.where === meta.projectId)), () => undefined);
    return () => void (live = false);
  }, [meta.id, meta.projectId, kind]);
  const commands: CommandInfo[] = useMemo(() => {
    const own = (): CommandInfo[] => {
      if (meta.commands?.length) return meta.commands;
      const same = threads.filter((t) => t.id !== meta.id && t.commands?.length && (kind === 'acp' ? t.provider === meta.provider : providers.find((p) => p.id === (t.provider ?? 'claude'))?.kind !== 'acp'));
      return same.sort((a, b) => b.updatedAt - a.updatedAt)[0]?.commands ?? [];
    };
    const goal = meta.projectId !== KIP && !meta.side ? [GOAL_COMMAND, FORK_COMMAND, LEARN_COMMAND] : [];
    const theirs = own();
    const extra = skills.filter((s) => !theirs.some((c) => c.name.toLowerCase() === s.name.toLowerCase())).map((s) => ({ name: s.name, description: s.description }) as CommandInfo);
    return [...(canSide ? [SIDE_COMMAND] : []), ...goal, ...theirs, ...extra];
  }, [skills, meta.commands, meta.id, meta.provider, threads, providers, kind, canSide]);

  const trig = triggerAt(text, caret);
  const trigKey = trig ? `${trig.kind}${trig.start}` : null;
  // Asked again for each new @ (main keeps the list a few seconds), so new files show; a late answer for another thread or a closed @ is dropped.
  useEffect(() => {
    if (!trigKey?.startsWith('@')) return;
    let live = true;
    void window.krypt.listFiles(meta.id).then((f) => {
      if (live) setFiles(f);
    });
    return () => {
      live = false;
    };
  }, [trigKey, meta.id]);

  const rows: MenuRow[] = useMemo(() => {
    if (!trig || trigKey === closedFor) return [];
    const q = trig.query.toLowerCase();
    if (trig.kind === '/') {
      return commands
        .filter((c) => c.name.toLowerCase().includes(q))
        .sort((a, b) => Number(b.name.toLowerCase().startsWith(q)) - Number(a.name.toLowerCase().startsWith(q)))
        .slice(0, 50)
        .map((c) => ({ key: c.name, label: `/${c.name}`, detail: c.hint ? `${c.hint} · ${c.description}` : c.description, insert: `/${c.name} ` }));
    }
    return (files ?? [])
      .map((f) => [f, score(f, q)] as const)
      .filter(([, n]) => n >= 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([f]) => ({ key: f, label: f.slice(f.lastIndexOf('/') + 1), detail: f.includes('/') ? f : undefined, insert: `@${/\s/.test(f) ? `"${f}"` : f} ` }));
  }, [trig, trigKey, closedFor, commands, files]);
  const menuOpen = rows.length > 0;
  useEffect(() => setSel(0), [trigKey, trig?.query]);

  const choose = (r: MenuRow): void => {
    if (!trig) return;
    const next = text.slice(0, trig.start) + r.insert + text.slice(caret);
    const pos = trig.start + r.insert.length;
    setText(next);
    setCaret(pos);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(pos, pos);
    });
  };

  const addFiles = async (list: File[]): Promise<void> => {
    if (!list.length) return;
    const { ok, skipped } = await fromFiles(list);
    if (ok.length) setAtts((a) => [...a, ...ok]);
    if (skipped.length) toast('warn', `Too big to attach: ${skipped.join(', ')}`);
  };

  const followUp = useApp((s) => s.settings.followUp);
  const sandboxOn = useApp((s) => (s.settings.sandbox?.mode ?? 'off') !== 'off');
  const other = followUp === 'queue' ? 'steer' : 'queue';
  const send = (how?: 'queue' | 'steer', said?: string): void => {
    const body = (said ?? text).trim();
    if (!body && !atts.length) return;
    // /btw <question>: a side chat, so the thread keeps going.
    const btw = /^\/(btw|side)\b\s*([\s\S]*)$/i.exec(body);
    // Kept for recall with the Up key (localStorage: it never leaves the window).
    if (body) rememberSent(meta.id, body);
    recall.current = null;
    // /goal <what done looks like>: opens the goal box above, filled in, where a check command and the turns can be set.
    const goal = /^\/goal\b\s*([\s\S]*)$/i.exec(body);
    if (goal && !atts.length) {
      setText('');
      openGoalEditor(meta.id, goal[1].trim());
      return;
    }
    if (/^\/learn\s*$/i.test(body) && !atts.length && meta.projectId !== KIP && !meta.side) {
      setText('');
      useApp.getState().toast('ok', 'Looking back over this thread.');
      void window.krypt.learn.now(meta.id).then((m) => useApp.getState().toast('ok', m || 'It found nothing worth keeping for next time.'), (e: Error) => useApp.getState().toast('warn', e.message));
      return;
    }
    // /login: Claude Code's own error says to type it, and the engine has no such command here. The app's sign-in opens.
    if (/^\/login\s*$/i.test(body) && !atts.length && kind === 'claude') {
      setText('');
      useApp.setState({ showClaudeSignIn: true });
      return;
    }
    // /fork: what the Fork button does, from the keyboard.
    if (/^\/fork\s*$/i.test(body) && !atts.length && meta.projectId !== KIP && !meta.side) {
      setText('');
      void useApp.getState().forkThread(meta.id);
      return;
    }
    if (btw && canSide) {
      setText('');
      void useApp.getState().openSide(meta.id, btw[2]);
      return;
    }
    const out: OutgoingAttachment[] = atts.map(({ name, mime, path, data }) => ({ name, mime, path, data }));
    setText('');
    setAtts([]);
    // Not "not sent": it can fail after the message is in the thread.
    void window.krypt.send(meta.id, body, out, how).catch((e: Error) => toast('error', `Something went wrong with that message: ${e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`));
  };
  /** Put text in the box with the caret at its end. A recalled "/command" or "@file" doesn't open its menu: the arrows keep stepping. */
  const put = (t: string, quiet = false): void => {
    setText(t);
    setCaret(t.length);
    if (quiet) {
      const tr = triggerAt(t, t.length);
      setClosedFor(tr ? `${tr.kind}${tr.start}` : null);
    }
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(t.length, t.length);
    });
  };

  /**
   * Step through sent messages: this thread's first, then other threads', newest first; forward again ends
   * at the draft the person had. True when the key was used; otherwise the arrow just moves the caret.
   */
  const stepRecall = (dir: -1 | 1, el: HTMLTextAreaElement): boolean => {
    const step = recallStep(recall.current, dir, { text, start: el.selectionStart, end: el.selectionEnd }, () => recallList(meta.id));
    if (!step) return false;
    recall.current = step.next;
    if (step.changed) put(step.next.shown, true);
    return true;
  };

  /** Put the draft aside and clear the box. With an empty box, the newest stashed draft comes back. */
  const stashDraft = (): void => {
    recall.current = null;
    if (text.trim()) {
      stash(text);
      put('');
    } else if (stashList[0]) {
      const back = unstash(stashList[0].id);
      if (back) put(back.text);
    }
  };
  /** Bring a stashed draft back. What is in the box now goes to the stash, so neither is lost. */
  const unstashDraft = (id: string): void => {
    const back = unstash(id);
    if (!back) return;
    if (text.trim()) stash(text);
    recall.current = null;
    setStashOpen(false);
    put(back.text);
  };
  useEffect(() => {
    if (!stashOpen) return;
    const away = (e: MouseEvent): void => {
      if (stashBox.current && !stashBox.current.contains(e.target as Node)) setStashOpen(false);
    };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [stashOpen]);
  useEffect(() => {
    if (!stashList.length) setStashOpen(false);
  }, [stashList.length]);

  // A template is picked before the first message, in an ordinary thread.
  const templates = useApp((s) => s.settings.templates) ?? NO_TEMPLATES;
  const plates = usePlates();
  const begun = useApp((s) => !!s.views[meta.id]?.items.some((i) => i.kind === 'user'));
  const canTemplate = !side && !meta.side && !meta.crew && !meta.reviewOf && meta.projectId !== KIP && !begun && !running && (templates.length > 0 || !!meta.template);
  const canPlate = !side && !meta.side && !meta.crew && !meta.reviewOf && meta.projectId !== KIP && !begun && !running && plates.length > 0;
  // Compare: the same prompt to several models. Not from a side chat, and not from Kip (his threads aren't in a project).
  const canCompare = !side && !meta.side && meta.projectId !== KIP;
  const planCost = usePlanCost(meta.provider);
  // The thread's cost so far goes by what each turn ran on, not by what the thread is on now.
  const onPlan = usePlanCost('claude');
  const share = useApp((s) => claudeShare(s.views[meta.id]?.items ?? [], meta.provider));
  const sendKey = keyLabel('send', keys, mac);
  const otherKey = keyLabel('sendOther', keys, mac);
  const voiceHint = keyLabel('dictate', keys, mac);
  const queued = meta.queue ?? [];
  // Messages wait and no turn runs (the app was closed in the middle of one): nothing would send them. A second first,
  // because one queued message follows another a moment after a turn ends.
  const [stuck, setStuck] = useState(false);
  /** A queued message's editor is open: the queue stops at that one (queue.editing in main). */
  const [rewriting, setRewriting] = useState(false);
  // A card standing off the window's bottom edge (settings.shell). A side pane has no room for the margin, and a low window none for more than the usual one.
  const floating = useShell().composer === 'floating' && !side;
  useEffect(() => {
    setStuck(false);
    if (running || !queued.length) return;
    const t = setTimeout(() => setStuck(true), 1000);
    return () => clearTimeout(t);
  }, [running, queued.length, meta.id]);

  // The model menu's groups and what a pick does: shared with the start card of an empty thread (`useThreadPick`).
  const { autoOn, menu } = useThreadPick(meta);
  const agent = meta.agent;
  const routing = useApp((s) => s.settings.routing);
  const autoHides = (o: { id: string; category?: string }): boolean => autoOn && (o.category === 'model' || (!!routing?.autoEffort && o.category === 'thought_level'));
  // Codex reports how much it may do twice, as its modes and as an option (shared/agentmodes.ts): only the mode buttons are drawn.
  const isMode = (o: { category?: string; choices: Array<{ value: string }> }): boolean => o.category === 'mode' && o.choices.every((c) => agent?.modes.some((m) => m.id === c.value));
  // A side chat and a review stay in their mode (runner.setMode): only that one is shown. An older one left in a freer mode can still go back to Plan.
  const reads = !!meta.side || !!meta.reviewOf;
  // The agent's models are in the model menu once it has listed them: no second menu for the same choice.
  const inMenu = (o: { category?: string; choices: Array<{ value: string }> }): boolean => o.category === 'model' && !!prov?.agentModels?.length && o.choices.every((c) => prov.agentModels!.some((m) => m.value === c.value));

  return (
    <div className={cls('mx-auto w-full max-w-[var(--k-read)]', floating ? 'px-10 pb-10 pt-1 [@media(max-height:700px)]:px-8 [@media(max-height:700px)]:pb-6 [@media(max-height:700px)]:pt-0' : 'px-8 pb-6')}>
      <ThreadNotes meta={meta} running={running} />
      <div className="relative">
        {menuOpen && (
          <div className="glass-card absolute bottom-[calc(100%+8px)] left-0 right-0 z-30 max-h-[300px] overflow-y-auto rounded-xl p-1.5">
            <div className="flex items-center gap-1.5 px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted">
              {trig?.kind === '/' ? <Slash className="h-3 w-3" /> : <AtSign className="h-3 w-3" />}
              {trig?.kind === '/' ? 'Commands and skills' : 'Files'}
              <span className="ml-auto normal-case tracking-normal text-white/30">Tab or Enter to pick · Esc to close</span>
            </div>
            {rows.map((r, i) => (
              <button
                key={r.key}
                onMouseDown={(e) => (e.preventDefault(), choose(r))}
                onMouseEnter={() => setSel(i)}
                className={cls('flex w-full items-baseline gap-3 rounded-lg px-2.5 py-1.5 text-left', i === sel ? 'bg-krypt-purple/20 text-white' : 'text-white/75')}
              >
                <span className="shrink-0 font-mono text-[12px] font-semibold">{r.label}</span>
                {r.detail && <span className="min-w-0 truncate text-[11px] text-white/40">{r.detail}</span>}
              </button>
            ))}
          </div>
        )}
        <IssueLine meta={meta} />
        <KryptCodeTip meta={meta} />
        <FreshTip meta={meta} />
        <BackgroundJobs meta={meta} />
        {queued.length > 0 && (
          <div className="glass-card mb-2 rounded-xl p-1.5">
            <div className="flex items-center gap-1.5 px-2 pb-0.5 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted">
              <ListOrdered className="h-3 w-3" /> Queued · {queued.length}
              {meta.queuePaused || stuck ? (
                <span className="ml-auto flex items-center gap-2 normal-case tracking-normal">
                  <span className="flex items-center gap-1 text-amber-200/80">
                    <Pause className="h-3 w-3" /> {meta.queuePaused ? 'Paused: the last turn stopped' : rewriting ? 'Waiting until you finish this edit' : 'Waiting: nothing is running'}
                  </span>
                  <button onClick={() => void window.krypt.queue.resume(meta.id)} className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-white/70 hover:bg-white/10 hover:text-white">
                    <Play className="h-3 w-3" /> Send next
                  </button>
                </span>
              ) : (
                <span className="ml-auto normal-case tracking-normal text-white/30">Sent one by one as each turn ends</span>
              )}
            </div>
            {queued.map((q, i) => (
              <QueueRow key={q.id} tid={meta.id} q={q} n={i + 1} onEditing={setRewriting} />
            ))}
          </div>
        )}
        {shownCheck && (
          <div className="glass-card mb-2 rounded-xl px-3 py-2.5 text-xs" role="status">
            <div className="flex items-start gap-2">
              <ListChecks className={cls('mt-0.5 h-3.5 w-3.5 shrink-0', shownCheck.r ? (shownCheck.r.clear ? 'text-emerald-300' : 'text-amber-200') : 'text-white/50')} />
              <div className="min-w-0 flex-1">
                {!shownCheck.r && !shownCheck.err && (
                  <span className="flex items-center gap-1.5 text-white/60">
                    <Loader2 className="h-3 w-3 animate-spin" /> Reading your message…
                  </span>
                )}
                {shownCheck.err && <span className="text-rose-300/90">{shownCheck.err}</span>}
                {shownCheck.r && (
                  <>
                    <div className="font-semibold text-white/90">{shownCheck.r.clear ? 'Clear enough to send.' : 'The agent would have to guess:'}</div>
                    {shownCheck.r.gaps.length > 0 && (
                      <ul className="mt-1 list-disc space-y-0.5 pl-4 text-white/70">
                        {shownCheck.r.gaps.map((g, i) => (
                          <li key={i}>{g}</li>
                        ))}
                      </ul>
                    )}
                    {shownCheck.r.rewrite && (
                      <div className="mt-2 whitespace-pre-wrap rounded-lg border border-white/[0.08] bg-black/30 px-2.5 py-2 text-white/80">{shownCheck.r.rewrite}</div>
                    )}
                  </>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                {shownCheck.r?.rewrite && (
                  <button onClick={() => setText(shownCheck.r!.rewrite!)} className="rounded-md px-2 py-0.5 font-semibold text-white/85 hover:bg-white/10 hover:text-white" title="Put this version in the message box: fill in the parts in angle brackets, then send">
                    Use this
                  </button>
                )}
                <button onClick={() => setChecked(null)} title="Dismiss" aria-label="Dismiss the check" className="rounded p-1 text-white/45 hover:bg-white/10 hover:text-white">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        )}
        <div
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              setDragging(true);
            }
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void addFiles([...e.dataTransfer.files]);
          }}
          className={cls(
            floating
              ? 'glass-card rounded-3xl p-3.5 [box-shadow:var(--glass-highlight),0_28px_60px_-16px_rgb(0_0_0/calc(0.9*var(--k-shade,1))),0_0_0_1px_rgb(var(--k-ink)_/_0.08)] focus-within:[box-shadow:var(--glass-highlight),0_28px_60px_-16px_rgb(0_0_0/calc(0.9*var(--k-shade,1))),0_0_0_1px_rgb(var(--k-ink)_/_0.2)]'
              : 'glass-card rounded-2xl p-3 focus-within:shadow-[var(--glass-highlight),var(--glass-shadow),0_0_0_1px_rgb(var(--k-ink)_/_0.14)]',
            dragging && 'shadow-[0_0_0_1px_rgb(var(--k-ink)_/_0.4)]',
          )}
        >
          {atts.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2 px-1">
              {atts.map((a) => (
                <div key={a.id} className="group relative flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] p-1 pr-2 text-[11px] text-white/75" title={a.path ?? a.name}>
                  {a.preview ? <img data-shot src={a.preview} alt="" className="h-10 w-10 rounded-md object-cover" /> : <FileText className="ml-1 h-4 w-4 text-krypt-muted" />}
                  <span className="max-w-[160px] truncate">{a.name}</span>
                  <button onClick={() => setAtts((l) => l.filter((x) => x.id !== a.id))} title="Remove" className="rounded p-0.5 text-white/40 hover:bg-white/10 hover:text-white">
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <textarea
            ref={ref}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              // A moment later: the letter is on the screen first.
              if (!running && e.target.value.trim() && typingDue(`${meta.id} ${meta.provider} ${meta.model} ${meta.effort} ${meta.mode}`)) setTimeout(() => window.krypt.typing(meta.id), 50);
              setCaret(e.target.selectionStart);
            }}
            onSelect={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart)}
            onPaste={(e) => {
              const list = [...e.clipboardData.files];
              // Text that comes with a picture of itself (cells copied from Excel) pastes as text; a screenshot or a copied file attaches.
              // A file copied in Finder carries its own name as the text: that still attaches.
              const plain = e.clipboardData.getData('text/plain').trim();
              if (list.length && (!plain || list.every((f) => plain.includes(f.name)))) {
                e.preventDefault();
                void addFiles(list);
              }
            }}
            onKeyDown={(e) => {
              if (menuOpen) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  setSel((i) => (i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length);
                  return;
                }
                if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                  e.preventDefault();
                  choose(rows[sel] ?? rows[0]);
                  return;
                }
                if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setClosedFor(trigKey);
                  return;
                }
              }
              if (e.key === 'Tab' && !e.shiftKey && ghost) {
                e.preventDefault();
                setText(ghost);
                return;
              }
              // Earlier and later sent messages. The menus above keep their own arrow keys.
              const back = matchKey(e, 'recallPrev', keys);
              if ((back || matchKey(e, 'recallNext', keys)) && !e.nativeEvent.isComposing && stepRecall(back ? -1 : 1, e.currentTarget)) {
                e.preventDefault();
                return;
              }
              if (matchKey(e, 'stash', keys)) {
                e.preventDefault();
                stashDraft();
                return;
              }
              const otherWay = matchKey(e, 'sendOther', keys);
              if ((otherWay || matchKey(e, 'send', keys)) && !e.nativeEvent.isComposing) {
                e.preventDefault();
                // The other way while the agent works: steer instead of queue, or the reverse.
                send(running && otherWay ? other : undefined);
              }
            }}
            rows={2}
            placeholder={
              ghost
                ? `${ghost}    (Tab)`
                : running
                ? followUp === 'queue'
                  ? 'Queue a follow-up: it goes when this turn ends.'
                  : 'Steer: it goes in at the next step.'
                : side && !beside
                  ? 'Ask about the thread. It keeps working.'
                  : meta.settledAt
                  ? 'Archived. A new message brings this thread back.'
                  : meta.projectId === KIP
                  ? 'Ask Kip: start a thread on something, check on one, or say what is waiting'
                  : 'Ask for a change, a fix, a review…  / for commands, @ for files'
            }
            className="block max-h-[260px] w-full resize-none bg-transparent px-2 py-1.5 text-sm text-white outline-none placeholder:text-white/30"
          />
          <div className="mt-2 flex items-end gap-2">
           <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <button
              onClick={() => void window.krypt.pickAttachments().then((l) => l.length && setAtts((a) => [...a, ...l.map((x) => ({ ...x, id: `p${pendingSeq++}` }))]))}
              title="Attach files or images (or paste, or drop them here)"
              className="glass-chip flex h-[30px] w-[30px] items-center justify-center rounded-lg text-krypt-muted hover:text-white"
            >
              <Paperclip className="h-3.5 w-3.5" />
            </button>
            <button
              onClick={toggleVoice}
              title={
                voice.state === 'recording'
                  ? `${voiceEnd === 'press' ? 'Stop and transcribe' : voiceEnd === 'send' ? 'Sends when you stop talking. Press to send now' : 'Ends when you stop talking. Press to end it now'} (${voiceHint}). Esc throws it away.`
                  : voice.state === 'working'
                    ? 'Transcribing…'
                    : voiceKey
                      ? `Talk instead of type (${voiceHint})`
                      : 'Talk instead of type: runs on this computer, one download'
              }
              className={cls(
                'flex h-[30px] items-center justify-center gap-1.5 rounded-lg',
                voice.state === 'recording' ? 'border border-rose-400/50 bg-rose-500/15 px-2.5 text-rose-100' : 'glass-chip w-[30px] text-krypt-muted hover:text-white',
              )}
            >
              {voice.state === 'working' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : voice.state === 'recording' ? (
                <>
                  <span className="h-2 w-2 animate-pulse rounded-full bg-rose-400" />
                  <span className="font-mono text-[11px]">
                    {Math.floor(voice.ms / 60000)}:{String(Math.floor(voice.ms / 1000) % 60).padStart(2, '0')}
                  </span>
                </>
              ) : (
                <Mic className="h-3.5 w-3.5" />
              )}
            </button>
            {canTemplate && !simple && (
              <Select
                title="Agent: one of your own, with its standing instructions, model and mode for this thread. Picked before its first message."
                value={meta.template?.id ?? ''}
                onChange={(v) => {
                  const tid = meta.id;
                  void window.krypt.templates.apply(tid, v || null).then((note) => {
                    if (note) toast('warn', note);
                    const starter = templates.find((t) => t.id === v)?.starter;
                    // Only into the same thread's box, and only if it is still empty.
                    if (starter && shownFor.current === tid) setText((was) => (was.trim() ? was : starter));
                  });
                }}
                options={[{ value: '', label: 'No agent' }, ...templates.map((t) => ({ value: t.id, label: `As ${t.name}` })), ...(meta.template && !templates.some((t) => t.id === meta.template?.id) ? [{ value: meta.template.id, label: `As ${meta.template.name}` }] : [])]}
              />
            )}
            {canPlate && !simple && (
              <Select
                title="Boilerplate: start this thread from one of your plates. Its message goes into the box; nothing is sent until you send it."
                value=""
                onChange={(v) => {
                  const b = plates.find((p) => p.id === v);
                  if (!b) return;
                  // Blanks to fill or files to write: the dialog shows both first.
                  if (b.blanks.length || b.files) return openPlate(b.id, meta.id);
                  const tid = meta.id;
                  void window.krypt.plates.get(b.id).then((p) => {
                    const body = p?.body;
                    if (!body || shownFor.current !== tid) return;
                    setText((was) => (was.trim() ? `${was.trim()}\n\n${body}` : body));
                  });
                }}
                options={[{ value: '', label: 'Boilerplate' }, ...plates.map((p) => ({ value: p.id, label: p.name }))]}
              />
            )}
            {begun && (meta.preset || meta.tuned) && (
              <span title={`${meta.preset ? "This thread's own Token use preset, picked before its first message." : 'The Token use preset your scan found for the model this thread began on.'} Its tool list stays as it started.`} className="glass-chip flex h-[30px] items-center rounded-lg px-2.5 text-[11px] text-white/60">
                {meta.preset ? 'Usage' : 'Tuned:'} {TOKEN_PRESETS.find((p) => p.id === (meta.preset ?? meta.tuned))?.label.replace('Everything on', 'Everything') ?? meta.preset}
              </span>
            )}
            {!canTemplate && meta.template && (
              <span title={`Started as your "${meta.template.name}" agent. It keeps the instructions the agent had then.`} className="glass-chip flex h-[30px] max-w-[160px] items-center truncate rounded-lg px-2.5 text-[11px] text-white/70">
                As {meta.template.name}
              </span>
            )}
            <ModelMenu {...menu} />
            {text.trim().length >= 3 && !simple && (
              <button
                onClick={() => void runCheck()}
                disabled={!!shownCheck && !shownCheck.r && !shownCheck.err}
                title="Check before send: would the agent know what to do? The text model reads this message and points out what is missing. Nothing is sent."
                aria-label="Check this message before sending"
                className="glass-chip flex h-[30px] w-[30px] items-center justify-center rounded-lg text-krypt-muted hover:text-white disabled:opacity-50"
              >
                <ListChecks className="h-3.5 w-3.5" />
              </button>
            )}
            {canCompare && !simple && (
              <button onClick={() => setComparing(true)} title="Compare: send this prompt to several models, one thread each" className="glass-chip flex h-[30px] w-[30px] items-center justify-center rounded-lg text-krypt-muted hover:text-white">
                <Columns3 className="h-3.5 w-3.5" />
              </button>
            )}
            {kind === 'claude' && !simple && !(autoOn && routing?.autoEffort) && (
              <Select title="Effort: how hard the model thinks" value={meta.effort} onChange={(v) => void window.krypt.setEffort(meta.id, v)} options={EFFORTS.map((e) => ({ value: e, label: `Effort ${e}` }))} />
            )}
            {(!simple || meta.ultra) && (
              <button
                onClick={() => {
                  const on = !meta.ultra || !!ultraNo;
                  void window.krypt.setUltra(meta.id, on).then((no) => {
                    if (no) toast('warn', no);
                    else if (on) toast('ok', 'Ultracode is on for this thread. It runs many agents and uses your plan much faster.');
                  });
                }}
                aria-pressed={!!meta.ultra && !ultraNo}
                aria-disabled={!!ultraNo}
                title={ultraNo ?? (meta.ultra && meta.ultraOut ? "Ultracode is on, but Claude Code can't use it with this model or your settings. Click to turn it off." : `${ULTRA_COST}${meta.ultra ? ' On. Click to turn it off.' : ''}`)}
                className={cls('glass-chip flex h-[30px] items-center gap-1.5 rounded-lg px-2.5 text-[11px]', ultraNo ? 'text-white/30' : !meta.ultra ? 'text-krypt-muted hover:text-white' : meta.ultraOut ? 'text-amber-200' : 'text-white ring-1 ring-white/40')}
              >
                <Bot className="h-3.5 w-3.5" /> Ultracode
              </button>
            )}
            {kind === 'acp' && !simple &&
              agent?.options.filter((o) => !autoHides(o) && !inMenu(o) && !isMode(o)).map((o) => (
                <Select key={o.id} title={o.name} value={o.value} onChange={(v) => void window.krypt.setOption(meta.id, o.id, v)} options={o.choices.map((c) => ({ value: c.value, label: c.name }))} />
              ))}
            {kind === 'acp' && !agent?.options.length && !agent?.modes.length && <span className="text-[11px] text-krypt-muted">{running ? 'Starting the agent…' : `${agent ? '' : `Starts on "${(simple ? simpleModes(meta.mode) : MODES).find((m) => m.id === meta.mode)?.label ?? meta.mode}". `}Its ${prov?.agentModels?.length ? '' : 'models and '}modes show once it starts.`}</span>}
            {kind !== 'acp' ? (
              <GlassSegmented
                size="xs"
                wrap
                className="max-w-full"
                value={meta.mode}
                onChange={(v) => void window.krypt.setMode(meta.id, v)}
                options={(reads ? MODES.filter((m) => m.id === 'plan' || m.id === meta.mode) : simple ? simpleModes(meta.mode) : MODES).map((m) => ({ value: m.id, label: m.label, title: m.note }))}
              />
            ) : reads && agent ? (
              agent.modes
                .filter((m) => m.id === agent.mode)
                .map((m) => (
                  <span key={m.id} className="text-[11px] text-krypt-muted" title={m.description}>
                    {m.name}
                  </span>
                ))
            ) : agent && agent.modes.length > 0 && agent.modes.length <= 5 ? (
              <GlassSegmented
                size="xs"
                wrap
                className="max-w-full"
                value={agent.mode ?? agent.modes[0].id}
                onChange={(v) => void window.krypt.setMode(meta.id, v)}
                options={(simple ? simpleAgentModes(agent.modes, agent.mode) : agent.modes).map((m) => ({ value: m.id, label: m.name, title: m.description }))}
              />
            ) : agent && agent.modes.length > 5 ? (
              <Select title="Mode" value={agent.mode ?? agent.modes[0].id} onChange={(v) => void window.krypt.setMode(meta.id, v)} options={agent.modes.map((m) => ({ value: m.id, label: m.name }))} />
            ) : null}
           </div>
            <div className="flex shrink-0 items-center gap-2">
              {running && (
                <button onClick={() => void window.krypt.interrupt(meta.id)} title={`Stop (${keyLabel('stop', keys, mac)})`} className="krypt-btn-danger flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold text-rose-200">
                  <Square className="h-3 w-3 fill-current" /> Stop
                </button>
              )}
              <button
                onClick={() => send()}
                disabled={!text.trim() && !atts.length}
                title={running ? (followUp === 'queue' ? `Queue (${sendKey}). ${otherKey} steers.` : `Steer (${sendKey}). ${otherKey} queues.`) : `Send (${sendKey})`}
                className={cls('krypt-btn-primary flex h-9 w-9 items-center justify-center rounded-xl text-white transition active:scale-95 disabled:opacity-35 disabled:shadow-none')}
              >
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
      {/* No shortcuts here: they are on the Keyboard page in Settings. */}
      <div className="mt-2 flex min-h-[18px] justify-end gap-4 px-1 text-[10px] text-white/30">
        <span className="flex items-center gap-3 font-mono">
          {stashList.length > 0 && (
            <span ref={stashBox} className="relative">
              <button onClick={() => setStashOpen((v) => !v)} title={`Drafts you put aside (${keyLabel('stash', keys, mac)}). Click to put one back.`} className={cls('rounded px-1 font-sans hover:text-white', stashOpen ? 'text-white' : 'text-white/50')}>
                Stashed ({stashList.length})
              </button>
              {stashOpen && (
                <div className="glass-card absolute bottom-[calc(100%+8px)] right-0 z-30 max-h-[300px] w-[340px] overflow-y-auto rounded-xl p-1.5 font-sans">
                  <div className="flex items-center px-2 pb-1 pt-0.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-krypt-muted">
                    Stashed drafts
                    <span className="ml-auto normal-case tracking-normal text-white/30">Click one to put it back</span>
                  </div>
                  {stashList.map((d) => (
                    <div key={d.id} className="group flex items-start gap-2 rounded-lg px-2 py-1.5 text-[12px] hover:bg-white/[0.05]">
                      <button onClick={() => unstashDraft(d.id)} title={d.text.length > 600 ? `${d.text.slice(0, 600)}…` : d.text} className="min-w-0 flex-1 text-left">
                        <span className="line-clamp-2 whitespace-pre-wrap break-words text-white/80">{d.text.trim()}</span>
                        <span className="font-mono text-[10px] text-white/30">{timeAgo(new Date(d.at).toISOString())}</span>
                      </button>
                      <button onClick={() => void unstash(d.id)} title="Delete this draft" className="shrink-0 rounded p-1 text-white/40 opacity-60 hover:bg-white/10 hover:text-rose-300 group-hover:opacity-100">
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </span>
          )}
          {meta.sandboxed && sandboxOn && (
            <span className={meta.sandboxOff ? 'text-amber-200/80' : undefined} title={meta.sandboxOff ? "The sandbox couldn't start on this computer: this thread's commands run without it. See Settings, Rules." : "This thread's shell commands run in a sandbox: kept to its folder and to the sites in Settings, Rules."}>
              {meta.sandboxOff ? 'No sandbox' : 'Sandboxed'}
            </span>
          )}
          {!simple && <LiveSpeed tid={meta.id} running={running} />}
          {!running && !simple && <CostHint tid={meta.id} text={text} plan={!!planCost} />}
          {!simple && <ContextMeter meta={meta} running={running} />}
          {meta.costUsd > 0 &&
            (onPlan && share === 'all' ? (
              <ReceiptButton tid={meta.id} title={`What this thread used and saved. ${PLAN_COST_NOTE}`}>
                ≈ {cash(meta.costUsd < 1 ? smallUsd(meta.costUsd) : `$${meta.costUsd.toFixed(2)}`)} at API prices
              </ReceiptButton>
            ) : (
              <ReceiptButton tid={meta.id} title={onPlan && share === 'some' ? 'What this thread used and saved. Part of it ran on your Claude plan, which covers that part: press to see how much.' : 'What this thread used and saved'}>
                {onPlan && share === 'some' ? '≈ ' : ''}
                {cash(meta.costUsd < 1 ? smallUsd(meta.costUsd) : `$${meta.costUsd.toFixed(2)}`)} this thread
              </ReceiptButton>
            ))}
        </span>
      </div>
      {comparing && (
        <CompareDialog
          meta={meta}
          text={text}
          atts={atts.map(({ name, mime, path, data }) => ({ name, mime, path, data }))}
          onClose={() => setComparing(false)}
          onSent={() => {
            recall.current = null;
            setText('');
            setAtts([]);
          }}
        />
      )}
    </div>
  );
}
