import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { kept } from '../lib/kept';
import { Brain, Check, ListTree, Images, Quote, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Copy, FileText, GitFork, Loader2, ShieldAlert, Undo2, X, ClipboardList, HelpCircle, KeyRound, Gauge, Hand, BookmarkPlus, MonitorPlay, Square, Volume2 } from 'lucide-react';
import { KIP, firstModel } from '@shared/types';
import type { Attachment, Item, QuestionSpec } from '@shared/types';
import { cls, smallUsd } from '../lib/format';
import { keyLabel } from '../lib/keys';
import * as speech from '../lib/speak';
import { ALLOW_DENY, answerName, askTitle, automationAsk, plainAsk, useSimple } from '../lib/simple';
import { useApp } from '../state/store';
import { settingsLinks } from './hubNav';
import { RotateTip } from './Loops';
import { waitsFirst, WAITS_NOTE } from '@shared/plain';
import { CHECKS_HEAD } from '@shared/work';
import { DidLine, SentBack, VerdictButton, VerdictDetail, verdict } from './Checks';
import { FindBar } from './FindBar';
import { PLAN_COST_NOTE, usePlanCost, useClaudeAccount } from './SimpleStart';
import { Markdown } from './Markdown';
import { ThreadId, useThreadId } from '../lib/threadCtx';
import { openRef } from '../lib/fileLinks';
import { madePage } from '../lib/madePage';
import { quietBefore, saidTwice } from '../lib/working';
import { FileDiff, LookDetail, ToolInputBody, lookFor } from './tools';
import { ReceiptButton } from './Receipt';
import { ClaudeSignInButton } from './ClaudeSignIn';
import { cash, tidy } from '../lib/screen';

type Decide = (itemId: string, d: import('@shared/types').Decision) => void;

/** What a thread lets you do from its transcript. Null where the runtime can't (other agents). */
export interface ThreadActions {
  rewind?: (itemId: string, what: 'both' | 'chat' | 'files') => void;
  fork?: (resultItemId: string) => void;
}
const Actions = createContext<ThreadActions>({});
/** Whether a turn that ran on this provider (none: from before that was kept) is covered by a Claude plan: its cost is an API-price estimate, not a bill. */
const PlanCost = createContext<(provider?: string) => boolean>(() => false);

function AttachmentList({ list }: { list: Attachment[] }) {
  return (
    <div className="mb-1.5 flex flex-wrap justify-end gap-2">
      {list.map((a, i) =>
        a.kind === 'image' && a.url ? (
          <img data-shot key={i} src={a.url} alt={a.name} title={a.name} className="max-h-[180px] max-w-[260px] rounded-xl border border-white/10 object-contain" />
        ) : (
          <div key={i} title={a.path} className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] text-white/70">
            <FileText className="h-3.5 w-3.5 text-krypt-muted" /> {a.name}
          </div>
        ),
      )}
    </div>
  );
}

const UserBubble = memo(function UserBubble({ item }: { item: Extract<Item, { kind: 'user' }> }) {
  const simple = useSimple();
  const { rewind } = useContext(Actions);
  const [menu, setMenu] = useState<false | 'down' | 'up'>(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent): void => {
      if (box.current && !box.current.contains(e.target as Node)) setMenu(false);
    };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [menu]);
  const act = 'rounded-md p-1 text-white/35 hover:bg-white/10 hover:text-white';
  return (
    <div className="group/u flex scroll-mt-4 flex-col items-end" data-user-id={item.id}>
      {item.attachments?.length ? <AttachmentList list={item.attachments} /> : null}
      {item.text && <div data-find="" className="k-read glass-tile max-w-[80%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md px-4 py-2.5 text-sm text-white/95">{tidy(item.text)}</div>}
      {item.routed && (
        <div className="mt-1 max-w-[80%] truncate text-[10.5px] text-white/35" title={item.routed.why}>
          {simple ? `Auto picked ${item.routed.label.split(' · ')[0]}` : `Auto → ${item.routed.label} · ${item.routed.why}`}
        </div>
      )}
      <div ref={box} className="relative mt-1 flex gap-0.5 opacity-0 transition group-hover/u:opacity-100 has-[:focus-visible]:opacity-100" style={menu ? { opacity: 1 } : undefined}>
        <button onClick={() => void navigator.clipboard.writeText(item.text)} title="Copy" className={act}>
          <Copy className="h-3.5 w-3.5" />
        </button>
        {rewind && (
          <button
            onClick={(e) => {
              // Open upward when the menu would run under the composer.
              const r = e.currentTarget.getBoundingClientRect();
              setMenu(menu ? false : window.innerHeight - r.bottom < 360 ? 'up' : 'down');
            }}
            title="Rewind to before this message"
            className={act}
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
        )}
        {menu && rewind && (
          <div className={`glass-card absolute right-0 z-20 w-[300px] rounded-xl p-1.5 text-xs ${menu === 'up' ? 'bottom-[calc(100%+4px)]' : 'top-[calc(100%+4px)]'}`}>
            <div className="px-2.5 pb-1.5 pt-1 text-[11px] leading-relaxed text-krypt-muted">Go back to just before this message. The message comes back to the composer to edit.</div>
            {(
              [
                ['both', 'Files and conversation', 'Files the agent changed since here go back whole, with any edits of yours in them. The later messages go.'],
                ['chat', 'Conversation only', 'Drop the later messages. Files stay as they are now.'],
                ['files', 'Files only', 'Files the agent changed go back whole, with any edits of yours in them. Keep the conversation.'],
              ] as const
            )
              .filter(([w]) => w === 'chat' || item.checkpoint || item.tree)
              .map(([w, label, note]) => (
                <button key={w} onClick={() => (setMenu(false), rewind(item.id, w))} className="block w-full rounded-lg px-2.5 py-1.5 text-left hover:bg-white/[0.07]">
                  <div className="font-semibold text-white/90">{label}</div>
                  <div className="text-[11px] text-white/45">{note}</div>
                </button>
              ))}
          </div>
        )}
      </div>
    </div>
  );
});

const Thinking = memo(function Thinking({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="text-xs">
      <button onClick={() => setOpen(!open)} className="flex items-center gap-1.5 text-krypt-muted hover:text-white">
        <Brain className={cls('h-3.5 w-3.5', live && 'animate-pulse text-krypt-purple')} />
        {live ? 'Thinking' : 'Thought'}
        {text && (open ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />)}
      </button>
      {open && text && <div className="mt-1.5 whitespace-pre-wrap border-l border-white/10 pl-3 italic leading-relaxed text-white/50">{tidy(text)}</div>}
    </div>
  );
});

const ToolCard = memo(function ToolCard({ item }: { item: Extract<Item, { kind: 'tool' }> }) {
  const look = lookFor(item.name, item.input, item.title, item.toolKind);
  const showBodyByDefault = ['Edit', 'MultiEdit', 'TodoWrite'].includes(item.name) || !!item.diffs?.length;
  const [open, setOpen] = useState(showBodyByDefault);
  const [showResult, setShowResult] = useState(false);
  const body = item.diffs?.length ? (
    <div className="space-y-2">
      {item.diffs.map((d, i) => (
        <FileDiff key={i} {...d} />
      ))}
    </div>
  ) : (
    <ToolInputBody name={item.name} input={item.input} />
  );
  return (
    <div className="glass-card rounded-xl text-sm">
      <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2.5 px-3 py-2 text-left">
        <span className={cls('shrink-0', item.status === 'error' ? 'text-rose-300' : 'text-krypt-purple')}>{look.icon}</span>
        <span className="shrink-0 text-xs font-semibold text-white/90">{look.verb}</span>
        <span className={cls('min-w-0 flex-1 truncate text-xs text-white/60', look.mono && 'font-mono')}>
          <LookDetail look={look} recheck={item.status} />
        </span>
        {item.status === 'running' ? (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-krypt-purple" />
        ) : item.status === 'error' ? (
          <X className="h-3.5 w-3.5 shrink-0 text-rose-400" />
        ) : (
          <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
        )}
      </button>
      {open && (
        <div className="space-y-2 border-t border-white/[0.06] px-3 pb-3 pt-2">
          {/* The header has room for its first words only. */}
          {(item.name === 'Bash' || item.name === 'PowerShell') && typeof item.input?.command === 'string' && item.input.command && (
            <pre className="max-h-[240px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/40 p-3 font-mono text-[11.5px] leading-relaxed text-white/80">{tidy(item.input.command)}</pre>
          )}
          {body}
          {item.pictures?.length ? (
            <div className="flex flex-wrap gap-1.5">
              {item.pictures.map((a) => a.url && <img data-shot key={a.url} src={a.url} alt={a.name} loading="lazy" className="max-h-[140px] max-w-[220px] rounded-lg border border-white/10 object-contain" />)}
            </div>
          ) : null}
          {item.result !== undefined && item.result !== '' && (
            <div>
              <button onClick={() => setShowResult(!showResult)} className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-krypt-muted hover:text-white">
                {showResult ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />} Output
              </button>
              {showResult && (
                <pre className={cls('mt-1.5 max-h-[360px] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-white/10 bg-black/40 p-3 font-mono text-[11.5px] leading-relaxed', item.status === 'error' ? 'text-rose-200/90' : 'text-white/70')}>
                  {item.result}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

/** A run reached a limit and paused: keep going, or stop where it is. */
function CheckpointCard({ item, decide }: { item: Extract<Item, { kind: 'checkpoint' }>; decide: Decide }) {
  if (item.status !== 'pending') {
    return (
      <div className={cls('flex items-center gap-2 px-1 text-[11px]', item.status === 'continued' ? 'text-emerald-400/80' : 'text-white/45')}>
        <Gauge className="h-3 w-3 shrink-0" />
        <span className="font-semibold uppercase tracking-[0.14em]">{item.status === 'continued' ? 'kept going' : 'stopped'}</span>
        <span className="min-w-0 truncate text-white/40">{tidy(item.text.split('\n')[0])}</span>
      </div>
    );
  }
  return (
    <div className="glass-card animate-pop-in rounded-2xl p-4" style={{ boxShadow: 'inset 0 0 0 1px rgba(251,191,36,0.35), 0 0 30px -14px rgba(245,158,11,0.55), var(--glass-shadow)' }}>
      <div className="flex items-start gap-3">
        <Gauge className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
        <div className="min-w-0 flex-1">
          <div className="whitespace-pre-wrap text-sm text-white">{tidy(item.text)}</div>
          <div className="mt-3 flex gap-2">
            <button onClick={() => decide(item.id, { kind: 'checkpoint', go: true })} className="krypt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white">
              Keep going
            </button>
            <button onClick={() => decide(item.id, { kind: 'checkpoint', go: false })} className="krypt-btn-ghost rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/90">
              Stop here
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The person has the browser: the agent asked for them, or they took it. Handing it back lets the agent go on. */
/**
 * An agent asked for a secret (electron/secretask.ts). The value is typed here, sent to main through its own channel
 * and saved encrypted as an env variable: it is never in the transcript, and the app sends it to no model. `why` is the
 * agent's own sentence, drawn as plain text.
 */
function SecretCard({ item }: { item: Extract<Item, { kind: 'secret' }> }) {
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (item.status !== 'pending') {
    return (
      <div data-secret-card={item.status} className={cls('flex items-center gap-2 px-1 text-[11px]', item.status === 'saved' ? 'text-emerald-400/80' : 'text-white/45')}>
        <KeyRound className="h-3 w-3 shrink-0" />
        <span className="font-semibold uppercase tracking-[0.14em]">{item.status === 'saved' ? 'saved' : item.status === 'declined' ? 'not given' : 'request ended'}</span>
        <span className="min-w-0 truncate font-mono text-white/40">{item.name}</span>
      </div>
    );
  }
  const send = (v: string | null): void => {
    if (busy || (v !== null && !v)) return;
    setBusy(true);
    setError(null);
    void window.krypt
      .secretAnswer(item.id, v)
      .then((r) => {
        if (r.error) setError(r.error);
        else setValue('');
      })
      .finally(() => setBusy(false));
  };
  return (
    <div data-secret-card="pending" className="glass-card animate-pop-in rounded-2xl p-4" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.22), var(--glass-shadow)' }}>
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-violet-200/80">The agent asks for a secret</div>
          <div className="mt-1 font-mono text-sm text-white">{item.name}</div>
          <div className="mt-1 whitespace-pre-wrap text-xs text-white/70">{tidy(item.why)}</div>
          {item.warn && (
            <div data-secret-warn className="mt-2 rounded-lg border border-amber-300/20 bg-amber-300/[0.04] px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-100/85">
              Heads up: {item.warn}. Saving it here changes that for every thread, not this one alone.
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              data-secret-input
              aria-label={`The value for ${item.name}`}
              className="input min-w-0 flex-1 py-1.5 font-mono text-xs"
              placeholder="Type or paste the value"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && send(value)}
            />
            <button disabled={!value || busy} onClick={() => send(value)} data-secret-save className="krypt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
              Save
            </button>
            <button disabled={busy} onClick={() => send(null)} data-secret-no className="krypt-btn-ghost rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/90">
              Don&apos;t give it
            </button>
          </div>
          {error && (
            <div role="alert" className="mt-2 text-[11px] text-amber-200/85">
              {error}
            </div>
          )}
          <div className="mt-2 text-[11px] leading-relaxed text-white/40">
            The agent chose the name and wrote the line above. The value is not put in the chat: it is saved under Settings, Env variables ({kept().replace(/^K/, 'k')}), and every project&apos;s commands start with it from the next message on. An agent can still read it with a command, as it can read a .env file, so give it only if you expected this request.
          </div>
        </div>
      </div>
    </div>
  );
}

function HandoverCard({ item, decide }: { item: Extract<Item, { kind: 'handover' }>; decide: Decide }) {
  if (item.status !== 'pending') {
    return (
      <div className={cls('flex items-center gap-2 px-1 text-[11px]', item.status === 'done' ? 'text-emerald-400/80' : 'text-white/45')}>
        <Hand className="h-3 w-3 shrink-0" />
        <span className="font-semibold uppercase tracking-[0.14em]">{item.status === 'done' ? 'handed back' : 'not done'}</span>
        <span className="min-w-0 truncate text-white/40">{item.byPerson ? 'You had the browser.' : tidy(item.reason)}</span>
      </div>
    );
  }
  return (
    <div className="glass-card animate-pop-in rounded-2xl p-4" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.22), var(--glass-shadow)' }}>
      <div className="flex items-start gap-3">
        <Hand className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-violet-200/80">{item.byPerson ? 'You have the wheel' : 'Needs you in Chrome'}</div>
          <div className="mt-1 whitespace-pre-wrap text-sm text-white">{tidy(item.reason)}</div>
          {item.url && <div className="mt-1 truncate font-mono text-[11px] text-white/40">{item.url}</div>}
          {!item.byPerson && <div className="mt-1 text-[11px] text-white/40">The tab is in your Chrome. The agent&apos;s browser steps wait until you hand it back.</div>}
          <div className="mt-3 flex gap-2">
            <button onClick={() => decide(item.id, { kind: 'handover', done: true })} className="krypt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white">
              {item.byPerson ? 'Hand it back' : "Done, hand it back"}
            </button>
            {!item.byPerson && (
              <button onClick={() => decide(item.id, { kind: 'handover', done: false })} className="krypt-btn-ghost rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/90">
                I won&apos;t do this
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** The agent would like something remembered: kept only once the person says so, as written or reworded. */
/** Beside a note an agent put in the Brain: see it, or take it out again. */
function NoteActions({ item }: { item: Extract<Item, { kind: 'memory' }> }) {
  const tid = useApp((s) => s.activeThreadId);
  const say = useApp((s) => s.toast);
  const n = item.note!;
  const btn = 'shrink-0 font-semibold text-white/45 hover:text-white';
  return (
    <>
      <button className={btn} onClick={() => useApp.getState().openBrain(`${n.folder}/${n.title}`)}>
        Open
      </button>
      <button data-note-undo className={btn} onClick={() => tid && void window.krypt.brain.undo(tid, item.id).then((r) => !r.ok && say('warn', r.error))}>
        {n.replaces ? 'Undo' : 'Remove'}
      </button>
    </>
  );
}

function MemoryCard({ item, decide }: { item: Extract<Item, { kind: 'memory' }>; decide: Decide }) {
  const simple = useSimple();
  const note = item.note;
  const now = note?.body ?? item.text;
  const [text, setText] = useState(now);
  const [editing, setEditing] = useState(false);
  if (simple && note?.learned && item.status === 'saved')
    return (
      <div data-learned className="flex items-center gap-2 px-1 text-[13px] text-white/70">
        <BookmarkPlus className="h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
        <span className="min-w-0 truncate">Got it. I&apos;ll remember that for next time: {tidy(note.title)}</span>
        <NoteActions item={item} />
      </div>
    );
  if (item.status !== 'pending') {
    return (
      <div className={cls('flex items-center gap-2 px-1 text-[11px]', item.status === 'saved' ? 'text-emerald-400/80' : 'text-white/40')}>
        <BookmarkPlus className="h-3 w-3 shrink-0" />
        <span className="font-semibold uppercase tracking-[0.14em]">{item.status === 'saved' ? (note?.learned ? (note.replaces ? 'lesson improved' : 'learned') : note ? 'in the Brain' : 'remembered') : 'not kept'}</span>
        <span className={cls('min-w-0 truncate', item.status === 'saved' ? 'text-white/50' : 'text-white/30 line-through')}>{tidy(note?.title ?? item.text)}{note?.learned ? `. ${note.learned}` : ''}</span>
        {note && item.status === 'saved' && <NoteActions item={item} />}
      </div>
    );
  }
  return (
    <div className="glass-card animate-pop-in rounded-2xl p-4">
      <div className="flex items-start gap-3">
        <BookmarkPlus className="mt-0.5 h-4 w-4 shrink-0 text-krypt-purple" />
        <div className="min-w-0 flex-1">
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-krypt-muted">{note?.learned ? 'Learned from this. Keep it for next time?' : note ? (note.replaces ? 'Change this note in the Brain?' : 'Keep this note in the Brain?') : 'Remember this for every thread?'}</div>
          {note && <div className="mt-1 text-sm font-bold text-white">{tidy(note.title)}</div>}
          {editing ? (
            <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={note ? 8 : 2} className="input mt-1.5 w-full resize-none text-sm" />
          ) : (
            <div className="mt-1 whitespace-pre-wrap text-sm text-white">{tidy(now)}</div>
          )}
          <div className="mt-3 flex gap-2">
            <button disabled={!text.trim()} onClick={() => decide(item.id, { kind: 'memory', save: true, text: text.trim() !== now ? text.trim() : undefined })} className="krypt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
              {note ? 'Keep' : 'Remember'}
            </button>
            {!editing && (
              <button onClick={() => setEditing(true)} className="krypt-btn-ghost rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/90">
                Edit
              </button>
            )}
            <button onClick={() => decide(item.id, { kind: 'memory', save: false })} className="krypt-btn-ghost rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/60">
              Don&apos;t keep
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The app closed in the middle of this thread's turn: said here too, not only on Home, with the same one press to go on. */
function CutOffLine({ tid }: { tid: string }) {
  const [cut, setCut] = useState(false);
  useEffect(() => {
    let on = true;
    void window.krypt.cutOff().then((l) => on && setCut(l.some((c) => c.tid === tid)));
    const off = window.krypt.onCutOff((l) => setCut(l.some((c) => c.tid === tid)));
    return () => {
      on = false;
      off();
    };
  }, [tid]);
  if (!cut) return null;
  return (
    <div data-cut-off className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-white/60">
      The app closed while this was running.
      <button data-carry-on onClick={() => void window.krypt.carryOn(tid)} className="ml-3 font-semibold text-white/85 underline decoration-white/25 underline-offset-2 hover:text-white">
        Carry on
      </button>
    </div>
  );
}

/** The turn that just ended made a web page: one plain button to see it. Main says whether it can be shown as it is. */
function SeePage({ tid, items, onShow }: { tid: string; items: Item[]; /** It just came in under the last line. */ onShow: () => void }) {
  const file = useMemo(() => madePage(items), [items]);
  const end = items.length;
  // The preview is the open thread's, never one shown beside it. Kip's shows only once a page was opened from his thread.
  const here = useApp((s) => s.activeThreadId === tid && !(s.showPreview && (s.views[tid]?.meta.projectId !== KIP || !!s.views[tid]?.meta.preview)));
  const [ok, setOk] = useState('');
  useEffect(() => {
    if (!file) return;
    let on = true;
    void window.krypt.previewPages(tid, file).then((l) => on && setOk(l.length ? file : ''), () => undefined);
    return () => void (on = false);
  }, [tid, file, end]);
  const shown = !!file && ok === file && here;
  useLayoutEffect(() => {
    if (shown) onShow();
  }, [shown]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!shown) return null;
  const see = (): void => {
    // A running app is already set for this thread: that, not the bare file.
    if (/^https?:/i.test(useApp.getState().views[tid]?.meta.preview ?? '')) useApp.getState().setShowPreview(true);
    else void openRef(tid, file);
  };
  return (
    <button data-see-page onClick={see} title={file} className="krypt-btn-ghost flex items-center gap-1.5 self-start rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/90">
      <MonitorPlay className="h-3.5 w-3.5" /> See your page
    </button>
  );
}

/** Since when each list has had nothing new: opening another thread and coming back must not start the count again. */
const quietFrom = new WeakMap<object, number>();

/** The agent is at it and nothing new is on screen: how long that has been, so a slow model does not look stuck. */
function Working({ since, after, tid }: { tid?: string; /** Changes whenever something new arrives. */ since: object; /** Quiet seconds before it shows. */ after: number }) {
  const [quiet, setQuiet] = useState(0);
  useEffect(() => {
    const from = quietFrom.get(since) ?? Date.now();
    quietFrom.set(since, from);
    const tick = (): void => setQuiet(Math.floor((Date.now() - from) / 1000));
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [since]);
  const doing = useApp((s) => (tid ? s.doing[tid] : undefined));
  if (quiet < after) return null;
  // Heard in the last few seconds, and after the newest thing on screen: else it is about an earlier step.
  const now = doing && Date.now() - doing.at < 12_000 && doing.at > Date.now() - quiet * 1000 ? doing : undefined;
  const time = quiet < 60 ? `${quiet}s` : `${Math.floor(quiet / 60)}m ${quiet % 60}s`;
  return (
    <div data-working className="flex items-center gap-2 text-xs text-krypt-muted">
      <span className="flex shrink-0 gap-1">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-krypt-indigo" />
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-krypt-purple [animation-delay:150ms]" />
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-krypt-pink [animation-delay:300ms]" />
      </span>
      Working{quiet >= 5 && <span className="shrink-0 whitespace-nowrap tabular-nums"> · {time}</span>}
      {quiet >= 5 && now && (
        <span className="min-w-0 truncate text-white/35">
          {now.what === 'thinking' ? 'Thinking' : 'Writing the next step'}, {now.chars.toLocaleString()} characters so far{now.model ? ` · ${now.model}` : ''}
        </span>
      )}
    </div>
  );
}

function ApprovalCard({ item, decide }: { item: Extract<Item, { kind: 'approval' }>; decide: Decide }) {
  const look = lookFor(item.toolName, item.input, item.title, item.toolKind);
  const pending = item.status === 'pending';
  const alwaysLabel = item.always?.edits ? 'Allow all edits' : 'Always allow';
  // The keys that answer it, as bound now (Settings, Keys).
  const keys = useApp((s) => s.settings.keys);
  const allowKey = keyLabel('allow', keys);
  const denyKey = keyLabel('deny', keys);
  const simple = useSimple();
  const automations = useApp((s) => s.automations);
  const named = simple ? automationAsk(item.toolName, item.input, automations) : null;
  // The mode an automation of Kip's gets is the strictest of these (kipMode in kip.ts).
  const waits = useApp((s) => waitsFirst(String(item.input?.mode ?? ''), s.settings.defaultMode, s.settings.kipMaxMode));
  // Once answered, an approval shrinks to one line: the tool card above already shows what ran.
  if (!pending) {
    return (
      <div className={cls('flex items-center gap-2 px-1 text-[11px]', item.status === 'allowed' ? 'text-emerald-400/80' : item.stopped ? 'text-white/45' : 'text-rose-400/90')}>
        <ShieldAlert className="h-3 w-3 shrink-0" />
        <span className="font-semibold uppercase tracking-[0.14em]">{item.stopped ? 'stopped before you answered' : item.status}</span>
        <span className={cls('min-w-0 truncate text-white/40', look.mono && 'font-mono')}>
          {look.verb} {look.detail.split('\n')[0]}
        </span>
      </div>
    );
  }
  return (
    <div
      data-ask={item.status}
      className={cls('glass-card rounded-2xl p-4', pending && 'animate-pop-in')}
      style={pending ? { boxShadow: 'inset 0 0 0 1px rgba(251,191,36,0.35), 0 0 30px -14px rgba(245,158,11,0.55), var(--glass-shadow)' } : undefined}
    >
      <div className="flex items-start gap-3">
        <ShieldAlert className={cls('mt-0.5 h-4 w-4 shrink-0', pending ? 'text-amber-300' : item.status === 'allowed' ? 'text-emerald-400' : 'text-rose-400')} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white">{simple ? (named?.title ?? askTitle(item.toolName, item.toolKind)) : item.title || `Allow ${look.verb.toLowerCase()}?`}</div>
          {look.detail && item.toolName !== 'mcp__desktop__do' && (
            // A command keeps its line breaks: joined into one line, all of it can read as a comment.
            <div className={cls('mt-1 break-all text-xs text-white/70', look.mono && 'max-h-[240px] overflow-auto whitespace-pre-wrap font-mono')}>
              {/* Simple: the whole path. The short form hides that a file is somewhere else. */}
              {simple && look.file ? look.file : <LookDetail look={look} />}
            </div>
          )}
          {item.reason && <div className="mt-1 text-xs text-krypt-muted">{tidy(item.reason)}</div>}
          {simple && (
            <div className="mt-2 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-2 text-xs leading-relaxed text-white/70">
              {plainAsk(item.toolName, item.toolKind)} <span className="text-white/45">{ALLOW_DENY}</span>
            </div>
          )}
          {item.toolName === 'mcp__krypt__create_automation' && waits && <div className="mt-2 text-xs text-amber-200/90">{WAITS_NOTE}</div>}
          {/* An ACP agent's call is shown in full in the tool card just above. */}
          {pending && (!item.options || item.toolName === 'mcp__desktop__do') && (
            <div className="mt-2">
              <ToolInputBody name={item.toolName} input={named?.fields ?? item.input} />
            </div>
          )}
          {pending && item.options ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {item.options.map((o) => {
                const allow = o.kind.startsWith('allow');
                const firstOfKind = item.options!.find((x) => x.kind.startsWith(allow ? 'allow' : 'reject')) === o;
                return (
                  <button
                    key={o.id}
                    title={simple ? o.name : undefined}
                    onClick={() => decide(item.id, { kind: 'approval', allow, optionId: o.id })}
                    className={cls(
                      'rounded-lg px-3.5 py-1.5 text-xs font-semibold',
                      o.kind === 'allow_once' ? 'krypt-btn-primary text-white' : allow ? 'krypt-btn-ghost border text-white/90' : 'krypt-btn-danger border text-rose-200',
                    )}
                  >
                    {simple && item.options!.filter((x) => x.kind === o.kind).length === 1 ? answerName(o.kind, o.name) : o.name}
                    {firstOfKind && <kbd data-answer-key className="ml-1 rounded border border-current bg-transparent px-1 font-mono text-[10px] text-inherit opacity-60">{allow ? allowKey : denyKey}</kbd>}
                  </button>
                );
              })}
            </div>
          ) : pending ? (
            <>
            <div className="mt-3 flex flex-wrap gap-2">
              <button onClick={() => decide(item.id, { kind: 'approval', allow: true })} className="krypt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white">
                {simple ? 'Yes' : 'Allow'} <kbd data-answer-key className="ml-1 rounded border border-current bg-transparent px-1 font-mono text-[10px] text-inherit opacity-60">{allowKey}</kbd>
              </button>
              {item.canAlways && (
                <button title={tidy(item.always?.note ?? "Allow, and don't ask again for this")} onClick={() => decide(item.id, { kind: 'approval', allow: true, always: true })} className="krypt-btn-ghost rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/90">
                  {alwaysLabel}
                </button>
              )}
              <button onClick={() => decide(item.id, { kind: 'approval', allow: false })} className="krypt-btn-danger rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-rose-200">
                {simple ? 'No' : 'Deny'} <kbd data-answer-key className="ml-1 rounded border border-rose-300/25 bg-rose-500/10 px-1 font-mono text-[10px]">{denyKey}</kbd>
              </button>
            </div>
            {/* The one answer that lasts says what it covers and for how long. */}
            {item.canAlways && item.always && (
              <div className="mt-2 break-words text-[11px] text-white/45">
                {alwaysLabel}: {tidy(item.always.note).replace(/^Allow, and (.)/, (_, c: string) => c.toUpperCase())}
              </div>
            )}
            </>
          ) : (
            <div className={cls('mt-2 text-[11px] font-semibold uppercase tracking-[0.14em]', item.status === 'allowed' ? 'text-emerald-400' : 'text-rose-400')}>{item.status}</div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * What the person put into a pending card and has not sent, by card: a card unmounts when another thread
 * or a settings page is shown, and its rewrite must be there when it comes back (like the message box's
 * drafts in Composer.tsx). Dropped once the card is answered.
 */
const unsent = new Map<string, unknown>();
function useUnsent<T>(key: string, on: boolean, init: T): [T, Dispatch<SetStateAction<T>>] {
  const [v, setV] = useState<T>(() => (on && unsent.has(key) ? (unsent.get(key) as T) : init));
  useEffect(() => {
    if (on) unsent.set(key, v);
    else unsent.delete(key);
  }, [key, on, v]);
  return [v, setV];
}

function QuestionCard({ item, decide }: { item: Extract<Item, { kind: 'question' }>; decide: Decide }) {
  const pending = item.status === 'pending';
  const [picked, setPicked] = useUnsent<Record<string, string[]>>(`picked:${item.id}`, pending, {});
  const [other, setOther] = useUnsent<Record<string, string>>(`other:${item.id}`, pending, {});
  const toggle = (q: QuestionSpec, label: string): void =>
    setPicked((p) => {
      const cur = p[q.question] ?? [];
      const next = q.multiSelect ? (cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label]) : [label];
      return { ...p, [q.question]: next };
    });
  const answers = (): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const q of item.questions) {
      const parts = [...(picked[q.question] ?? [])];
      if (other[q.question]?.trim()) parts.push(other[q.question].trim());
      out[q.question] = parts.join(', ');
    }
    return out;
  };
  const complete = item.questions.every((q) => (picked[q.question]?.length ?? 0) > 0 || other[q.question]?.trim());
  return (
    <div className="glass-card rounded-2xl p-4" style={pending ? { boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.22), var(--glass-shadow)' } : undefined}>
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
        <HelpCircle className="h-4 w-4 text-krypt-purple" /> The agent has a question
      </div>
      <div className="space-y-4">
        {item.questions.map((q) => (
          <div key={q.question}>
            <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-krypt-muted">{q.header}</div>
            <div className="mt-1 text-sm text-white/90">{tidy(q.question)}</div>
            {pending ? (
              <>
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {q.options.map((o) => {
                    const on = picked[q.question]?.includes(o.label);
                    return (
                      <button
                        key={o.label}
                        onClick={() => toggle(q, o.label)}
                        className={cls('rounded-xl border px-3 py-2 text-left transition', on ? 'border-krypt-purple/60 bg-krypt-purple/15' : 'border-white/10 bg-white/[0.03] hover:border-white/20')}
                      >
                        <div className="text-[13px] font-semibold text-white">{tidy(o.label)}</div>
                        <div className="text-xs text-krypt-muted">{tidy(o.description)}</div>
                      </button>
                    );
                  })}
                </div>
                <input className="input mt-2 text-xs" placeholder="Something else…" value={other[q.question] ?? ''} onChange={(e) => setOther((s) => ({ ...s, [q.question]: e.target.value }))} />
              </>
            ) : (
              <div className="mt-1 text-sm text-krypt-purple">{tidy(item.answers?.[q.question] ?? 'Skipped')}</div>
            )}
          </div>
        ))}
      </div>
      {pending && (
        <div className="mt-4 flex gap-2">
          <button disabled={!complete} onClick={() => decide(item.id, { kind: 'question', answers: answers() })} className="krypt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40">
            Answer
          </button>
          <button onClick={() => decide(item.id, { kind: 'question', answers: null })} className="krypt-btn-ghost rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/80">
            Skip
          </button>
        </div>
      )}
    </div>
  );
}

function PlanCard({ item, decide }: { item: Extract<Item, { kind: 'plan' }>; decide: Decide }) {
  const pending = item.status === 'pending';
  const [feedback, setFeedback] = useUnsent<string>(`feedback:${item.id}`, pending, '');
  // Their own version of the plan, while they are rewriting it. null: reading the agent's.
  const [mine, setMine] = useUnsent<string | null>(`mine:${item.id}`, pending, null);
  const changed = mine !== null && mine.trim() !== '' && mine.trim() !== item.plan.trim();
  return (
    <div className="glass-card rounded-2xl p-5" style={pending ? { boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.22), var(--glass-shadow)' } : undefined}>
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <ClipboardList className="h-4 w-4 text-krypt-purple" /> Plan
        {item.edited && <span className="text-[11px] font-normal text-white/45">your version</span>}
        {pending && (
          <button
            onClick={() => setMine(mine === null ? item.plan : null)}
            title={mine === null ? 'Rewrite the plan yourself, then approve your version' : 'Back to the plan as the agent wrote it'}
            className="ml-auto rounded-lg px-2 py-1 text-[11px] font-normal text-white/55 hover:bg-white/10 hover:text-white"
          >
            {mine === null ? 'Edit' : 'Discard my edits'}
          </button>
        )}
        {!pending && <span className={cls('ml-auto text-[11px] uppercase tracking-[0.14em]', item.status === 'approved' ? 'text-emerald-400' : 'text-krypt-muted')}>{item.status}</span>}
      </div>
      {mine === null || !pending ? (
        <Markdown source={item.plan} />
      ) : (
        <textarea
          autoFocus
          spellCheck={false}
          rows={Math.min(24, Math.max(8, mine.split('\n').length + 1))}
          className="input w-full resize-y py-2 font-mono text-xs leading-relaxed"
          value={mine}
          onChange={(e) => setMine(e.target.value)}
        />
      )}
      {pending && (
        <div className="mt-4 space-y-2">
          <input className="input text-xs" placeholder="What should change? (optional, sent with Keep planning)" value={feedback} onChange={(e) => setFeedback(e.target.value)} />
          <div className="flex gap-2">
            <button onClick={() => decide(item.id, changed ? { kind: 'plan', approve: true, plan: mine! } : { kind: 'plan', approve: true })} className="krypt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white">
              {changed ? 'Approve my version and build' : 'Approve and build'}
            </button>
            <button onClick={() => decide(item.id, { kind: 'plan', approve: false, feedback })} className="krypt-btn-ghost rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/80">
              Keep planning
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function SigninCard({ item, decide }: { item: Extract<Item, { kind: 'signin' }>; decide: Decide }) {
  const pending = item.status === 'pending';
  const [opened, setOpened] = useState(false);
  if (!pending) {
    return (
      <div className="flex items-center gap-2 px-1 text-[11px] text-white/40">
        <KeyRound className="h-3 w-3" /> {item.status === 'done' ? `Signed in to ${item.agent}.` : `Skipped signing in to ${item.agent}.`}
      </div>
    );
  }
  const anyTerminal = item.methods.some((m) => m.terminal);
  return (
    <div className="glass-card animate-pop-in rounded-2xl p-4" style={{ boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.22), var(--glass-shadow)' }}>
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-krypt-purple" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white">Sign in to {item.agent}</div>
          <div className="mt-1 text-xs text-krypt-muted">
            {item.agent} needs an account before it can work.
            {item.keyEnv ? ` You can also paste a key (${item.keyEnv}) in Settings, Agent programs, then press "I signed in".` : ''}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {item.methods.map((m) => (
              <button
                key={m.id}
                title={m.description}
                onClick={() => {
                  setOpened(!m.terminal);
                  decide(item.id, { kind: 'signin', methodId: m.id });
                }}
                className="krypt-btn-primary rounded-lg px-3.5 py-1.5 text-xs font-semibold text-white"
              >
                {m.name}
                {m.terminal ? ' (terminal)' : ''}
              </button>
            ))}
            {(anyTerminal || item.keyEnv || !item.methods.length) && (
              <button onClick={() => decide(item.id, { kind: 'signin', methodId: '__retry' })} className="krypt-btn-ghost rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/90">
                I signed in
              </button>
            )}
            <button onClick={() => decide(item.id, { kind: 'signin', methodId: null })} className="krypt-btn-ghost rounded-lg border px-3.5 py-1.5 text-xs font-semibold text-white/60">
              Not now
            </button>
          </div>
          {opened && (
            <div role="status" className="mt-2 text-xs text-white/60">
              If a page opened in your browser, finish there. If none did, or you closed it, press the button again.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** Claude Code's own words when it has no sign-in (seen on 2026-12-20 on a first run with nothing set up). */
const SIGNED_OUT = /not logged in|run \/login|authentication_failed/i;

/** Under the last failed turn of a Claude Code thread with no sign-in: a way on from here, without having to know what /login is. */
function SignedOut({ tid, found = true }: { tid: string; found?: boolean }) {
  const [free, setFree] = useState<{ busy?: boolean; msg?: string }>({});
  const providers = useApp((s) => s.providers);
  const others = providers.filter((p) => p.enabled && p.kind !== 'claude' && (p.kind === 'acp' || (p.models ?? []).some((m) => m !== 'auto'))).slice(0, 4);
  const useFree = async (): Promise<void> => {
    setFree({ busy: true });
    try {
      const r = await window.krypt.free.check('kilo');
      if (!r.ok) return setFree({ msg: r.message });
      await use('free', 'auto', 'free models');
    } catch (e) {
      setFree({ msg: (e as Error).message });
    }
  };
  /** Moves the thread. The message nobody answered goes back to the box: sending it is the person's press, since a free service may keep what it reads. */
  const use = async (id: string, model: string, name: string): Promise<void> => {
    const err = await window.krypt.setProvider(tid, id, model);
    setFree(err ? { msg: err } : {});
    if (err) return;
    const s = useApp.getState();
    const last = s.views[tid]?.items.filter((i) => i.kind === 'user').at(-1);
    // Written by the app (a goal's retry): the person's own message before it was answered.
    if (last?.kind !== 'user' || last.machine) return;
    if (last.text.trim()) s.setDraft(tid, last.text, true);
    s.toast('ok', `This thread now uses ${name}. ${last.text.trim() ? 'Your message is back in the box: press send.' : 'Send your message again.'}${last.attachments?.length ? ' Attach its files again first.' : ''}`);
  };
  return (
    <div role="status" data-signed-out className="mx-auto mt-4 max-w-xl rounded-xl text-left border border-white/10 bg-white/[0.03] px-3.5 py-3 text-xs leading-relaxed text-white/70">
      <div className="text-sm font-semibold text-white">{found ? 'This thread is on Claude, and nobody is signed in to it here' : 'The built-in engine is not on this computer'}</div>
      <div className="mt-1">
        {others.length ? 'Carry on with something you already have, or sign in to Claude.' : found ? 'Sign in to Claude, or carry on with free models (no account; they may log prompts).' : 'Pick a build in Settings, General, or use another agent.'} Everything you have set up is in the model menu below.
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        {others.map((p) => (
          <button key={p.id} onClick={() => void use(p.id, p.kind === 'acp' ? '' : p.id === 'free' ? 'auto' : firstModel(p), p.name)} className="krypt-btn-ghost rounded-lg border px-3 py-1.5 font-semibold text-white/90">
            Use {p.name}
          </button>
        ))}
        {found && <ClaudeSignInButton />}
        {!others.some((p) => p.id === 'free') && (
          <button disabled={free.busy} onClick={() => void useFree()} className="krypt-btn-ghost flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-semibold text-white/90 disabled:opacity-60">
            {free.busy && <Loader2 className="h-3 w-3 animate-spin" />} Use free models instead
          </button>
        )}
      </div>
      {free.msg && <div className="mt-1.5 text-amber-200/90">{free.msg}</div>}
    </div>
  );
}

/** An empty Claude Code thread with nothing to answer it: said before the first message, not after it fails. */
export function ClaudeNotReady({ tid }: { tid: string }) {
  const [acct] = useClaudeAccount();
  if (!acct || acct.signedIn || acct.error) return null;
  return <SignedOut tid={tid} found={acct.found} />;
}

function ResultLine({ item }: { item: Extract<Item, { kind: 'result' }> }) {
  const tid0 = useThreadId();
  const pid = useApp((s) => (tid0 ? s.views[tid0]?.meta.projectId : undefined));
  const [open, setOpen] = useState(false);
  const out = useApp((s) => {
    if (item.ok || !tid0 || !SIGNED_OUT.test(item.error ?? '')) return false;
    const v = s.views[tid0];
    return !!v && (v.meta.provider ?? 'claude') === 'claude' && v.items.filter((i) => i.kind === 'result').at(-1)?.id === item.id;
  });
  return (
    <>
      <ResultRule item={item} open={open} setOpen={setOpen} />
      {open && item.verify && <VerdictDetail v={item.verify} pid={pid} />}
      {out && tid0 && <SignedOut tid={tid0} />}
    </>
  );
}

function ResultRule({ item, open, setOpen }: { item: Extract<Item, { kind: 'result' }>; open: boolean; setOpen: (o: boolean) => void }) {
  const { fork } = useContext(Actions);
  const plan = useContext(PlanCost)(item.provider);
  const tid = useThreadId();
  const secs = item.durationMs / 1000;
  const time = secs >= 60 ? `${Math.floor(secs / 60)}m ${Math.floor(secs % 60)}s` : `${secs.toFixed(1)}s`;
  const summary = (
    <>
      {/* How often the model was asked: "turns" are the person's messages everywhere else. One says nothing, and is all an agent of its own ever reports. */}
      {time}
      {item.turns > 1 ? ` · ${item.turns} steps` : ''}
      {item.costUsd > 0 ? (plan ? ` · ≈ ${cash(smallUsd(item.costUsd))} at API prices` : ` · ${cash(smallUsd(item.costUsd))}`) : ''}
      {item.saved && item.saved.pct > 0 ? <span className="text-emerald-200/80" title={`By ${item.saved.by.join(' and ')}, against the model you would have used`}>{` · saved ${item.saved.pct}%`}</span> : null}
    </>
  );
  return (
    <div className="group/r flex items-center gap-3 text-[11px] text-white/35">
      <div className="h-px flex-1 bg-white/[0.06]" />
      {item.ok ? (
        <span className="text-center font-mono">
          {/* The receipt: what the turn used and saved, from the app's own records. */}
          {tid ? (
            <ReceiptButton tid={tid} rid={item.id} checked={item.verify ? verdict(item.verify) : undefined} title={`What this turn used and saved${plan && item.costUsd > 0 ? `. ${PLAN_COST_NOTE}` : ''}`} className="font-mono">
              {summary}
            </ReceiptButton>
          ) : (
            summary
          )}
          {item.tps ? (
            <span title={item.tpsRough ? 'Estimated from the text the agent streamed (four characters a token), tool time left out' : "Output tokens a second over this turn's calls, from the first token of each to its end"}>
              {' · '}
              {item.tpsRough ? '≈ ' : ''}
              {item.tps} tok/s
            </span>
          ) : null}
        </span>
      ) : (
        <span className="flex items-center gap-1 text-rose-300">
          <CircleAlert className="h-3 w-3 shrink-0" />
          {/* "Please run /login" is for a terminal: here the card under this line signs in. */}
          <span className="min-w-0 break-words">{/please run \/login/i.test(item.error ?? '') ? 'Claude is not signed in.' : linked(item.error || 'The turn ended with an error.')}</span>
        </span>
      )}
      {item.verify && <VerdictButton v={item.verify} open={open} setOpen={setOpen} />}
      {fork && (
        <button onClick={() => fork(item.id)} title="Fork: a new thread that carries on from here" className="flex items-center gap-1 rounded-md px-1.5 py-0.5 opacity-0 transition hover:bg-white/10 hover:text-white group-hover/r:opacity-100">
          <GitFork className="h-3 w-3" /> Fork
        </button>
      )}
      <div className="h-px flex-1 bg-white/[0.06]" />
    </div>
  );
}

/** A model's provider stopped a reply on its own safety check (electron/safeguard.ts): who, on what grounds, what happened next. */
function Declined({ r }: { r: NonNullable<Extract<Item, { kind: 'notice' }>['refusal']> }) {
  const grounds = r.category ? REFUSAL_WORDS[r.category] ?? r.category.replace(/_/g, ' ') : '';
  return (
    <div role="status" data-declined className="rounded-xl border border-amber-400/30 bg-amber-500/[0.07] px-3.5 py-3 text-xs leading-relaxed text-amber-100/85">
      <div className="flex items-center gap-2 text-sm font-semibold text-amber-100">
        <ShieldAlert className="h-4 w-4 shrink-0" /> {r.model} declined this
      </div>
      <div className="mt-1.5">
        A safety check on the provider&apos;s side ({r.by}) stopped the reply{grounds ? <>. Its grounds: <span className="font-semibold text-amber-100">{grounds}</span></> : ''}. It is the provider&apos;s own check, not a Kip rule.
      </div>
      {r.explanation && (
        <div className="mt-1.5 border-l-2 border-amber-300/30 pl-2.5 text-amber-100/70">
          <span className="text-amber-100/50">The provider said: </span>
          {r.explanation}
        </div>
      )}
      {(r.fallback || r.after) && (
        <div className="mt-1.5 text-amber-100/75">
          {r.fallback
            ? r.local
              ? `Only that helper's answer was tried again, on ${r.fallback}. The thread's own model is unchanged.`
              : `The turn was tried again on ${r.fallback}, and the rest of this session stays on it.`
            : r.after === 'continued'
              ? 'The rest of that reply was withheld. The model was told, and carried on without it.'
              : 'The turn ended there. Reword the request and send it again, in a new thread if this one keeps being declined.'}
        </div>
      )}
    </div>
  );
}
const REFUSAL_WORDS: Record<string, string> = {
  cyber: 'cybersecurity',
  bio: 'biology',
  frontier_llm: 'AI development',
  reasoning_extraction: 'asking for its hidden reasoning',
  general_harms: 'possible harm',
  content_filter: "the service's content filter",
};

/** The app's own words, with each settings page they name as a link to it. */
const linked = (text: string): React.ReactNode[] =>
  settingsLinks(tidy(text)).map((p, i) =>
    p.tab ? (
      <button key={i} onClick={() => useApp.getState().openSettings(p.tab!)} className="underline decoration-white/25 underline-offset-2 hover:text-white">
        {p.text}
      </button>
    ) : (
      p.text
    ),
  );

/** What electron/runner.ts writes when a free model hands over to the next. */
const ROTATED = /^Free rotation: .* Moved to /;
function Notice({ item }: { item: Extract<Item, { kind: 'notice' }> }) {
  const tid = useThreadId();
  // The first free rotation in a thread explains itself, until the person has closed that once.
  const rotated = useApp((s) => ROTATED.test(item.text) && !!tid && s.views[tid]?.items.find((i) => i.kind === 'notice' && ROTATED.test(i.text))?.id === item.id);
  // Stopped by hand (or by a stray Esc) and nothing since: one click goes on.
  const canGoOn = useApp((s) => item.text === 'Stopped.' && !!tid && !s.running[tid] && s.views[tid]?.items.at(-1)?.id === item.id);
  if (item.refusal) return <Declined r={item.refusal} />;
  if (item.did) return <DidLine did={item.did} text={item.text} />;
  const line = (
    <div
      className={cls(
        'rounded-xl border px-3 py-2 text-xs',
        item.level === 'error' ? 'border-rose-400/30 bg-rose-500/10 text-rose-200' : item.level === 'warn' ? 'border-amber-400/30 bg-amber-500/10 text-amber-200' : 'border-white/10 bg-white/[0.03] text-krypt-muted',
      )}
    >
      {linked(item.text)}
      {item.projectRuns && !!tid && (
        <button data-project-runs onClick={() => void window.krypt.projectRuns(tid)} className="ml-3 font-semibold text-white/85 underline decoration-white/25 underline-offset-2 hover:text-white">
          Look at them
        </button>
      )}
      {canGoOn && (
        <button data-carry-on onClick={() => void window.krypt.send(tid!, 'Carry on from where you stopped.')} className="ml-3 font-semibold text-white/85 underline decoration-white/25 underline-offset-2 hover:text-white">
          Carry on
        </button>
      )}
    </div>
  );
  if (!rotated) return line;
  return (
    <div>
      {line}
      <RotateTip />
    </div>
  );
}

/** A piece of the agent's reply. Its buttons float over the top right corner on hover, so they take no room in the column. */
const TextBlock = memo(function TextBlock({ id, text, nested }: { id: string; text: string; nested: boolean }) {
  const piperOn = useApp((s) => !!s.settings.piper && !!s.settings.piperProgram && !!s.settings.piperModel);
  const readOn = useApp((s) => s.settings.readAloud !== false) && (speech.available() || piperOn);
  const voice = useApp((s) => s.settings.readVoice);
  const rate = useApp((s) => s.settings.readRate);
  const reading = useSyncExternalStore(speech.subscribe, speech.current) === id;
  const [copied, setCopied] = useState(false);
  const act = 'rounded-md p-1 text-white/45 hover:bg-white/10 hover:text-white';
  return (
    <div className={cls('group/t relative', nested && 'border-l border-krypt-purple/30 pl-4')}>
      <div data-find="" className="k-read">
        <Markdown source={text} />
      </div>
      <div
        className={cls(
          'absolute -top-3 right-0 flex gap-0.5 rounded-lg border border-white/10 bg-krypt-panel/95 p-0.5 opacity-0 transition group-hover/t:opacity-100 has-[:focus-visible]:opacity-100',
          reading && 'opacity-100',
        )}
      >
        <button
          onClick={() => {
            void navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
          }}
          title={copied ? 'Copied' : 'Copy'}
          aria-label="Copy this reply"
          className={act}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
        {readOn && (
          <button onClick={() => (reading ? speech.stop() : speech.speak(id, text, { voice, rate, piper: piperOn, onError: (m) => useApp.getState().toast('warn', m) }))} title={reading ? 'Stop reading' : 'Read aloud'} aria-label={reading ? 'Stop reading' : 'Read this reply aloud'} className={act}>
            {reading ? <Square className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
        )}
      </div>
    </div>
  );
});

const Row = memo(function Row({ item, decide, live }: { item: Item; decide: Decide; live: boolean }) {
  switch (item.kind) {
    case 'user':
      if (item.text.startsWith(CHECKS_HEAD)) return <SentBack text={item.text} />;
      return <UserBubble item={item} />;
    case 'text':
      return item.text ? <TextBlock id={item.id} text={item.text} nested={!!item.parentToolId} /> : null;
    case 'thinking':
      return <Thinking text={item.text} live={live} />;
    case 'tool':
      return (
        <div data-item-id={item.id} className={cls('scroll-mt-4', item.parentToolId && 'ml-4 border-l border-krypt-purple/30 pl-4')}>
          <ToolCard item={item} />
        </div>
      );
    case 'approval':
      return <ApprovalCard item={item} decide={decide} />;
    case 'question':
      return <QuestionCard item={item} decide={decide} />;
    case 'plan':
      return <PlanCard item={item} decide={decide} />;
    case 'signin':
      return <SigninCard item={item} decide={decide} />;
    case 'result':
      return <ResultLine item={item} />;
    case 'notice':
      return <Notice item={item} />;
    case 'checkpoint':
      return <CheckpointCard item={item} decide={decide} />;
    case 'handover':
      return <HandoverCard item={item} decide={decide} />;
    case 'secret':
      return <SecretCard item={item} />;
    case 'memory':
      return <MemoryCard item={item} decide={decide} />;
  }
});

/** findable: Find in thread (Ctrl+F) searches this transcript. The side chat's copy is not. */
/**
 * The thread's outline: the person's own messages, to jump between in a long thread. The one being read is marked
 * as the transcript scrolls. Inside the transcript's frame (absolute, not fixed), so nothing floats over a glass panel.
 */
function Outline({ items, root }: { items: Item[]; root: React.RefObject<HTMLDivElement> }) {
  const asks = items.filter((i): i is Extract<Item, { kind: 'user' }> => i.kind === 'user' && !!(i.text.trim() || i.attachments?.length));
  const [open, setOpen] = useState(false);
  const [here, setHere] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = root.current;
    if (!el || !open) return;
    // The message whose turn is on screen: the last one that starts above the middle of the view.
    const look = (): void => {
      const mid = el.getBoundingClientRect().top + el.clientHeight / 3;
      let at: string | null = null;
      for (const n of el.querySelectorAll<HTMLElement>('[data-user-id]')) if (n.getBoundingClientRect().top <= mid) at = n.dataset.userId ?? null;
      setHere(at);
    };
    look();
    el.addEventListener('scroll', look, { passive: true });
    return () => el.removeEventListener('scroll', look);
  }, [root, open, items.length]);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent): void => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open]);
  if (asks.length < 3) return null;
  const go = (id: string): void => showInThread(root.current, id, 'start');
  const time = (at: number): string => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen(!open)}
        title="Your messages in this thread"
        className={cls('glass-chip flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] text-white/55 hover:text-white', open && 'text-white')}
      >
        <ListTree className="h-3.5 w-3.5" /> {asks.length}
      </button>
      {open && (
        <div className="glass-card mt-1.5 max-h-[60vh] w-[320px] overflow-y-auto rounded-xl py-1 text-xs">
          {asks.map((a, i) => (
            <button
              key={a.id}
              onClick={() => go(a.id)}
              className={cls('flex w-full items-start gap-2 px-3 py-1.5 text-left hover:bg-white/[0.05]', here === a.id && 'bg-white/[0.06]')}
            >
              <span className={cls('w-5 shrink-0 text-right font-mono text-[10.5px]', here === a.id ? 'text-white' : 'text-white/35')}>{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className={cls('line-clamp-2 break-words', here === a.id ? 'text-white' : 'text-white/75')}>{tidy(a.text.trim()) || `${a.attachments?.length ?? 0} attached`}</span>
              </span>
              <span className="shrink-0 font-mono text-[10px] text-white/30">{time(a.at)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type Picture = { url: string; name: string; from: string; itemId: string };

/** Every picture the thread saw: what the person attached and what tools handed the model, oldest first. */
function picturesOf(items: Item[]): Picture[] {
  const out: Picture[] = [];
  for (const i of items) {
    if (i.kind === 'user') for (const a of i.attachments ?? []) if (a.kind === 'image' && a.url) out.push({ url: a.url, name: a.name, from: 'You attached', itemId: i.id });
    if (i.kind === 'tool') for (const a of i.pictures ?? []) if (a.url) out.push({ url: a.url, name: a.name, from: i.title || i.name.replace(/^mcp__[^_]+(?:_[^_]+)*?__/, ''), itemId: i.id });
  }
  return out;
}

/** Scroll the transcript to an item's row and mark it for a moment. */
function showInThread(root: HTMLElement | null, id: string, block: ScrollLogicalPosition = 'center'): void {
  const find = (): HTMLElement | null | undefined => root?.querySelector<HTMLElement>(`[data-user-id="${CSS.escape(id)}"], [data-item-id="${CSS.escape(id)}"]`);
  let n = find();
  if (!n && root) {
    // Further back than what is drawn: the transcript draws the rest at once, then it can be found.
    root.dispatchEvent(new Event('krypt:all'));
    n = find();
  }
  if (!n) return;
  n.scrollIntoView({ block, behavior: 'smooth' });
  n.classList.add('outline-hit');
  setTimeout(() => n.classList.remove('outline-hit'), 1200);
}

/** The thread's pictures in one place: a grid next to the outline button, and one at a time large. */
function MediaStrip({ items, root }: { items: Item[]; root: React.RefObject<HTMLDivElement> }) {
  const pics = useMemo(() => picturesOf(items), [items]);
  const [open, setOpen] = useState(false);
  const [big, setBig] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent): void => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || big != null) return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', esc, true);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', esc, true);
    };
  }, [open, big]);
  useEffect(() => {
    if (big == null) return;
    const keys = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setBig(null);
      else if (e.key === 'ArrowLeft') setBig((b) => (b == null ? b : Math.max(0, b - 1)));
      else if (e.key === 'ArrowRight') setBig((b) => (b == null ? b : Math.min(pics.length - 1, b + 1)));
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', keys, true);
    return () => window.removeEventListener('keydown', keys, true);
  }, [big, pics.length]);
  if (!pics.length) return null;
  const shown = big != null ? pics[Math.min(big, pics.length - 1)] : null;
  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen(!open)}
        title="Pictures in this thread"
        className={cls('glass-chip flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] text-white/55 hover:text-white', open && 'text-white')}
      >
        <Images className="h-3.5 w-3.5" /> {pics.length}
      </button>
      {open && (
        <div className="glass-card mt-1.5 max-h-[60vh] w-[340px] overflow-y-auto rounded-xl p-2">
          <div className="grid grid-cols-3 gap-1.5">
            {pics.map((p, i) => (
              <button key={p.url + i} onClick={() => setBig(i)} title={`${p.from} · ${p.name}`} className="group/m relative aspect-square overflow-hidden rounded-lg border border-white/10 bg-black/40">
                <img data-shot src={p.url} alt={p.name} loading="lazy" className="h-full w-full object-cover opacity-90 group-hover/m:opacity-100" />
                <span className="absolute inset-x-0 bottom-0 truncate bg-black/60 px-1.5 py-0.5 text-left text-[9.5px] text-white/70">{p.from}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {shown &&
        createPortal(
          <div role="dialog" aria-modal="true" aria-label={shown.name} className="no-drag fixed inset-0 z-[90] flex flex-col items-center justify-center bg-black/85 p-8" onMouseDown={(e) => e.target === e.currentTarget && setBig(null)}>
            <img src={shown.url} alt={shown.name} className="max-h-[calc(100vh-140px)] max-w-full rounded-lg border border-white/10 object-contain" />
            <div className="mt-3 flex items-center gap-2 text-xs text-white/60">
              <button disabled={big === 0} onClick={() => setBig((b) => Math.max(0, (b ?? 0) - 1))} className="glass-chip rounded-lg p-1.5 hover:text-white disabled:opacity-30" title="Earlier">
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[160px] text-center">
                {(big ?? 0) + 1} of {pics.length} · {shown.from}
              </span>
              <button disabled={big === pics.length - 1} onClick={() => setBig((b) => Math.min(pics.length - 1, (b ?? 0) + 1))} className="glass-chip rounded-lg p-1.5 hover:text-white disabled:opacity-30" title="Later">
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                onClick={() => {
                  setBig(null);
                  setOpen(false);
                  showInThread(root.current, shown.itemId);
                }}
                className="glass-chip rounded-lg px-2.5 py-1.5 hover:text-white"
              >
                Show in thread
              </button>
              <button onClick={() => setBig(null)} className="glass-chip rounded-lg p-1.5 hover:text-white" title="Close (Esc)">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}

/**
 * Quote what is selected in the transcript: a small button over the selection puts it in the message box as a quote
 * (after what is typed there). Floating, so it is portaled to the page and takes no window drag.
 */
function QuoteSelection({ root, tid }: { root: React.RefObject<HTMLDivElement>; tid: string }) {
  const [at, setAt] = useState<{ x: number; y: number; text: string } | null>(null);
  useEffect(() => {
    const look = (): void => {
      const sel = document.getSelection();
      const box = root.current;
      if (!sel || sel.isCollapsed || !sel.rangeCount || !box) return setAt(null);
      const range = sel.getRangeAt(0);
      if (!box.contains(range.commonAncestorContainer)) return setAt(null);
      const text = sel.toString().trim();
      if (!text) return setAt(null);
      const r = range.getBoundingClientRect();
      if (!r.width && !r.height) return setAt(null);
      setAt({ x: Math.min(window.innerWidth - 90, Math.max(8, r.left + r.width / 2 - 36)), y: Math.max(8, r.top - 34), text });
    };
    const hide = (): void => setAt(null);
    document.addEventListener('selectionchange', look);
    const box = root.current;
    box?.addEventListener('scroll', hide, { passive: true });
    return () => {
      document.removeEventListener('selectionchange', look);
      box?.removeEventListener('scroll', hide);
    };
  }, [root]);
  if (!at) return null;
  const quote = (): void => {
    const lines = at.text.slice(0, 4000).split(/\r?\n/);
    useApp.getState().setDraft(tid, `${lines.map((l) => (l.trim() ? `> ${l}` : '>')).join('\n')}\n\n`, true);
    document.getSelection()?.removeAllRanges();
    setAt(null);
  };
  return createPortal(
    <button
      onMouseDown={(e) => e.preventDefault()}
      onClick={quote}
      style={{ left: at.x, top: at.y }}
      className="no-drag fixed z-[90] flex items-center gap-1.5 rounded-lg border border-white/15 bg-krypt-panel/95 px-2.5 py-1 text-xs font-semibold text-white/85 shadow-lg hover:text-white"
      title="Quote this in your message"
    >
      <Quote className="h-3 w-3" /> Quote
    </button>,
    document.body,
  );
}

/** How many items of a thread are drawn when it opens, and how many more come at a time. */
const OPEN_WITH = 250;

export function Transcript({ items, running, decide, actions, findable = false, quoteTo, outline = false }: { items: Item[]; running: boolean; decide: Decide; actions: ThreadActions; findable?: boolean; /** The thread whose message box a quoted selection goes to. */ quoteTo?: string; /** The list of the person's messages, top left. */ outline?: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const finding = useApp((s) => findable && s.find > 0);
  const onPlan = usePlanCost('claude');
  const nowOn = useApp((s) => (quoteTo ? s.threads.find((t) => t.id === quoteTo)?.provider ?? 'claude' : 'none'));
  const planCost = useCallback((provider?: string) => onPlan && (provider ?? nowOn) === 'claude', [onPlan, nowOn]);
  const stick = useRef(true);
  const moved = useRef(false);

  // A long thread opens on its end: drawing six thousand items at once froze the window for three seconds. Earlier ones
  // come as the reader scrolls up, and all of them when something looks for one (find, the outline, the pictures).
  const [drawn, setDrawn] = useState(OPEN_WITH);
  const from = finding ? 0 : Math.max(0, items.length - drawn);
  // Find draws everything, and it stays drawn: closing it must not take the message it found off the page.
  useEffect(() => {
    if (finding) setDrawn((d) => Math.max(d, 1e9));
  }, [finding]);
  const kept = useRef<{ top: number; height: number } | null>(null);
  const more = (n: number): void => {
    const el = scroller.current;
    if (!el || kept.current) return;
    kept.current = { top: el.scrollTop, height: el.scrollHeight };
    setDrawn((d) => d + n);
  };
  // New items push the count up, so what is already drawn stays drawn.
  const count = useRef(items.length);
  if (items.length > count.current) {
    const grown = items.length - count.current;
    count.current = items.length;
    // A thread whose items arrive after it opened is still an opening, not news.
    if (items.length - grown > 0) setDrawn((d) => d + grown);
  } else count.current = items.length;
  const moreRef = useRef({ more, from });
  moreRef.current = { more, from };
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const near = (): void => {
      if (moreRef.current.from > 0 && el.scrollTop < 1500 && !stick.current) moreRef.current.more(OPEN_WITH);
    };
    const all = (): void => flushSync(() => moreRef.current.more(1e9));
    el.addEventListener('scroll', near, { passive: true });
    el.addEventListener('krypt:all', all);
    return () => {
      el.removeEventListener('scroll', near);
      el.removeEventListener('krypt:all', all);
    };
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current;
    const k = kept.current;
    if (!el || !k) return;
    kept.current = null;
    // The reader stays on the same words: what came in above pushed them down by this much.
    if (!stick.current) el.scrollTop = k.top + (el.scrollHeight - k.height);
  }, [drawn]);

  // Follow the stream while the reader is at the bottom; stop following once they scroll up.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onScroll = (): void => {
      // The app's own move to a question is not the reader scrolling up.
      if (moved.current) return void (moved.current = false);
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !stick.current) return;
    // Several steps can be asked at once: the ones after the first would push its Yes and No off the top.
    const ask = el.querySelector('[data-ask="pending"]');
    const end = el.scrollHeight - el.clientHeight;
    const to = ask ? Math.min(end, Math.max(0, Math.round(el.scrollTop + ask.getBoundingClientRect().top - el.getBoundingClientRect().top - 56))) : end;
    if (Math.abs(to - el.scrollTop) < 1) return;
    moved.current = to < end - 1;
    el.scrollTop = ask ? to : el.scrollHeight;
  });

  // Leaving a thread stops its reply being read. Only its own: a side chat opening or closing leaves the main thread's alone.
  const firstId = items[0]?.id;
  const mine = useRef(items);
  useEffect(
    () => () => {
      const cur = speech.current();
      if (cur && mine.current.some((i) => i.id === cur)) speech.stop();
    },
    [firstId],
  );
  // After the cleanup above has run, so it still sees the thread that is being left.
  useEffect(() => {
    mine.current = items;
  });

  const lastThinking = [...items].reverse().find((i) => i.kind === 'thinking')?.id;
  const lastItem = items[items.length - 1];
  const quiet = running ? quietBefore(items) : null;
  const twice = useMemo(() => saidTwice(items), [items]);

  return (
    <ThreadId.Provider value={quoteTo ?? ''}>
    <Actions.Provider value={actions}>
     <PlanCost.Provider value={planCost}>
    {/* The find bar sits over the transcript, outside what scrolls. */}
    <div className="relative flex min-h-0 flex-1 flex-col">
    {finding && <FindBar root={scroller} />}
    {quoteTo && <QuoteSelection root={scroller} tid={quoteTo} />}
    {outline && (
      <div className="no-drag absolute left-4 top-3 z-20 flex items-start gap-1.5 [&>div>button]:bg-krypt-void/85 [&>div>button]:backdrop-blur-md">
        <Outline items={items} root={scroller} />
        <MediaStrip items={items} root={scroller} />
      </div>
    )}
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
      {/* With the outline and media buttons floating top left, the first message starts below them. */}
      <div className={cls('mx-auto flex max-w-[var(--k-read)] flex-col gap-4 px-8 pb-10', outline ? 'pt-12' : 'pt-6')}>
        {from > 0 && (
          <button onClick={() => more(OPEN_WITH)} className="mx-auto rounded-lg px-3 py-1.5 text-xs text-krypt-muted hover:bg-white/5 hover:text-white">
            {from} earlier
          </button>
        )}
        {(from ? items.slice(from) : items).map((it) =>
          twice.has(it.id) ? null : <Row key={it.id} item={it} decide={decide} live={running && it.id === lastThinking && it === lastItem} />,
        )}
        {!running && quoteTo && lastItem && <SeePage tid={quoteTo} items={items} onShow={() => void (stick.current && scroller.current && (scroller.current.scrollTop = scroller.current.scrollHeight))} />}
        {!running && quoteTo && lastItem && <CutOffLine tid={quoteTo} />}
        {quiet !== null && <Working since={items} after={quiet} tid={quoteTo} />}
      </div>
    </div>
    </div>
     </PlanCost.Provider>
    </Actions.Provider>
    </ThreadId.Provider>
  );
}
