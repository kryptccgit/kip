import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type Dispatch, type SetStateAction } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { kept } from '../lib/kept';
import { Brain, Check, ListTree, Images, Quote, ChevronDown, ChevronLeft, ChevronRight, CircleAlert, Copy, FileText, GitFork, Loader2, ShieldAlert, Undo2, X, ClipboardList, HelpCircle, KeyRound, Gauge, Hand, BookmarkPlus, MonitorPlay, Square, Volume2 } from 'lucide-react';
import { deskPatch, deskReach, pinned } from '@shared/desk';
import { KIP, TIERS, firstModel } from '@shared/types';
import type { Attachment, Item, QuestionSpec } from '@shared/types';
import { cls, smallUsd } from '../lib/format';
import { keyLabel } from '../lib/keys';
import * as speech from '../lib/speak';
import { ALLOW_DENY, answerName, askTitle, automationAsk, plainAsk, useSimple } from '../lib/simple';
import { useApp } from '../state/store';
import { goesAlong, hold } from '../lib/hold';
import { settingsLinks } from './hubNav';
import { RotateTip } from './Loops';
import { askFields, kipWaits, waitsFirst, WAITS_NOTE } from '@shared/plain';
import { CHECKS_HEAD } from '@shared/work';
import { DidLine, SentBack, VerdictButton, VerdictDetail, verdict } from './Checks';
import { FindBar } from './FindBar';
import { PLAN_COST_NOTE, usePlanCost, useClaudeAccount } from './SimpleStart';
import { Markdown } from './Markdown';
import { ThreadId, useThreadId } from '../lib/threadCtx';
import { openRef } from '../lib/fileLinks';
import { madePage } from '../lib/madePage';
import { all, around, cut, fill, pace, sound, within, type Drawn, type Gap } from '../lib/drawn';
import { useRowsIn } from '../lib/enter';
import { answers, quietBefore, saidTwice } from '../lib/working';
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

/** On the newest Auto line: the same thing again, one step up. Auto stays on. */
function BiggerModel() {
  const tid = useThreadId();
  const toast = useApp((s) => s.toast);
  const [busy, setBusy] = useState(false);
  const go = async (): Promise<void> => {
    setBusy(true);
    const err = await window.krypt.biggerModel(tid).catch((e) => (e as Error).message);
    setBusy(false);
    if (err) toast('warn', err);
  };
  return (
    <button data-bigger type="button" disabled={busy} onClick={() => void go()} title="Not good enough? The agent tries again on a bigger model. Auto stays on." className="shrink-0 rounded px-1 font-semibold text-white/55 hover:bg-white/10 hover:text-white disabled:opacity-40">
      Bigger model
    </button>
  );
}

const UserBubble = memo(function UserBubble({ item, bigger }: { item: Extract<Item, { kind: 'user' }>; bigger: boolean }) {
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
      {item.text && <div data-find="" className="k-mine k-read glass-tile max-w-[80%] whitespace-pre-wrap break-words rounded-2xl rounded-br-md px-4 py-2.5 text-sm text-white/95">{tidy(item.text)}</div>}
      {item.routed && (
        <div className="mt-1 flex max-w-[80%] items-center gap-1.5 text-[10.5px] text-white/35">
          <span className="min-w-0 truncate" title={item.routed.why}>
            {simple ? `Auto picked ${item.routed.label.split(' · ')[0]}` : `Auto → ${item.routed.label} · ${item.routed.why}`}
          </span>
          {bigger && <BiggerModel />}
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
    <div data-guard className="glass-card animate-pop-in rounded-2xl p-4" style={{ boxShadow: 'inset 0 0 0 1px rgba(251,191,36,0.35), 0 0 30px -14px rgba(245,158,11,0.55), var(--glass-shadow)' }}>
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
    <div data-guard data-secret-card="pending" className="glass-card animate-pop-in rounded-2xl p-4" style={{ boxShadow: 'inset 0 0 0 1px rgb(var(--k-ink) / 0.22), var(--glass-shadow)' }}>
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
    <div data-guard className="glass-card animate-pop-in rounded-2xl p-4" style={{ boxShadow: 'inset 0 0 0 1px rgb(var(--k-ink) / 0.22), var(--glass-shadow)' }}>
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
    <div data-guard className="glass-card animate-pop-in rounded-2xl p-4">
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
  const live = useApp((s) => s.showLive || s.activeThreadId !== tid);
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
      {tid && !live && (
        <button onClick={() => useApp.getState().setShowLive(true)} className="shrink-0 text-krypt-purple hover:text-white">
          Watch live
        </button>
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
  // The mode an automation of Kip's gets: the one named on this card, else within these (kipMode in kip.ts).
  const waits = useApp((s) => item.input?.mode ? waitsFirst(String(item.input.mode)) : kipWaits(s.settings));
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
      data-guard={pending || undefined}
      className={cls('glass-card rounded-2xl p-4', pending && 'animate-pop-in')}
      style={pending ? { boxShadow: 'inset 0 0 0 1px rgba(251,191,36,0.35), 0 0 30px -14px rgba(245,158,11,0.55), var(--glass-shadow)' } : undefined}
    >
      <div className="flex items-start gap-3">
        <ShieldAlert className={cls('mt-0.5 h-4 w-4 shrink-0', pending ? 'text-amber-300' : item.status === 'allowed' ? 'text-emerald-400' : 'text-rose-400')} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white">{simple ? (named?.title ?? askTitle(item.toolName, item.toolKind)) : item.title || (item.toolName === 'mcp__desktop__handover' ? 'Let this thread use your computer?' : `Allow ${look.verb.toLowerCase()}?`)}</div>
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
              <ToolInputBody name={item.toolName} input={named?.fields ?? askFields(item.toolName, item.input, item.toolName === 'mcp__krypt__organize_threads' ? useApp.getState().threads : [])} />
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
hold(() => [...unsent.values()].some((v) => (v && typeof v === 'object' ? Object.values(v).some((x) => x?.length) : !!v)));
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
    <div data-guard={pending || undefined} className="glass-card rounded-2xl p-4" style={pending ? { boxShadow: 'inset 0 0 0 1px rgb(var(--k-ink) / 0.22), var(--glass-shadow)' } : undefined}>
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
    <div data-guard={pending || undefined} className="glass-card rounded-2xl p-5" style={pending ? { boxShadow: 'inset 0 0 0 1px rgb(var(--k-ink) / 0.22), var(--glass-shadow)' } : undefined}>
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
    <div data-guard className="glass-card animate-pop-in rounded-2xl p-4" style={{ boxShadow: 'inset 0 0 0 1px rgb(var(--k-ink) / 0.22), var(--glass-shadow)' }}>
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
/** Turns Desktop control on, on a press. The message is sent again by the person, who then sees the card that hands it over. */
function DesktopOn() {
  const tid = useThreadId();
  const pin = useApp((s) => pinned(s.threads.find((t) => t.id === tid)));
  const on = useApp((s) => deskReach(s.settings, window.krypt.platform, pin) !== 'off');
  if (on) return <span className="ml-3 text-white/70">It is on now. Send your message again. If this agent still can’t, start a new thread.</span>;
  return (
    <button data-desktop-on onClick={() => void useApp.getState().saveSettings(deskPatch(useApp.getState().settings, 'act', pin))} title="Agents can then work in your open apps. Each thread still asks you first, and Ctrl+Alt+End takes it back." className="ml-3 font-semibold text-white/85 underline decoration-white/25 underline-offset-2 hover:text-white">
      Turn it on
    </button>
  );
}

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
      {item.desktopOff && <DesktopOn />}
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

/**
 * A piece of the agent's reply. The end of a finished answer has its buttons under it, always there, and `answer` is what
 * Copy takes. The pieces between tool calls show theirs over the top right corner on hover, so they take no room.
 */
const TextBlock = memo(function TextBlock({ id, text, nested, answer }: { id: string; text: string; nested: boolean; answer?: string }) {
  const piperOn = useApp((s) => !!s.settings.piper && !!s.settings.piperProgram && !!s.settings.piperModel);
  const readOn = useApp((s) => s.settings.readAloud !== false) && (speech.available() || piperOn);
  const voice = useApp((s) => s.settings.readVoice);
  const rate = useApp((s) => s.settings.readRate);
  const reading = useSyncExternalStore(speech.subscribe, speech.current) === id;
  const [copied, setCopied] = useState(false);
  const act = 'rounded-md p-1 text-white/45 hover:bg-white/10 hover:text-white';
  return (
    <div className={cls('group/t relative', nested && 'border-l border-krypt-purple/30 pl-4')}>
      <div data-find="" className="k-reply k-read">
        <Markdown source={text} />
      </div>
      <div
        className={cls(
          'flex gap-0.5',
          answer ? '-ml-1 mt-1.5' : 'absolute -top-3 right-0 rounded-lg border border-white/10 bg-krypt-panel/95 p-0.5 opacity-0 transition group-hover/t:opacity-100 has-[:focus-visible]:opacity-100',
          reading && 'opacity-100',
        )}
      >
        <button
          onClick={() => {
            void navigator.clipboard.writeText(answer ?? text).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              },
              () => useApp.getState().toast('warn', 'That could not be copied.'),
            );
          }}
          title={copied ? 'Copied' : 'Copy'}
          aria-label="Copy this reply"
          className={act}
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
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

const Row = memo(function Row({ item, decide, live, answer, bigger = false }: { item: Item; decide: Decide; live: boolean; answer?: string; /** Offer a bigger model on its Auto line. */ bigger?: boolean }) {
  switch (item.kind) {
    case 'user':
      if (item.text.startsWith(CHECKS_HEAD)) return <SentBack text={item.text} />;
      return <UserBubble item={item} bigger={bigger} />;
    case 'text':
      return item.text ? <TextBlock id={item.id} text={item.text} nested={!!item.parentToolId} answer={answer} /> : null;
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

/** Made once: a thread's outline has hundreds of times in it, and making one takes longer than drawing it. */
const CLOCK = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
/** It throws on a time that is none, which an old or imported message can have. */
const clock = (at: number): string => (Number.isFinite(at) ? CLOCK.format(at) : '');

/** findable: Find in thread (Ctrl+F) searches this transcript. The side chat's copy is not. */
/**
 * The thread's outline: the person's own messages, to jump between in a long thread. The one being read is marked
 * as the transcript scrolls. Inside the transcript's frame (absolute, not fixed), so nothing floats over a glass panel.
 */
const Outline = memo(function Outline({ items, root }: { items: Item[]; root: React.RefObject<HTMLDivElement> }) {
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
              <span className="shrink-0 font-mono text-[10px] text-white/30">{clock(a.at)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
});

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
  // Further back than what is drawn: the transcript draws what is around it first. It also stops following the end.
  root?.dispatchEvent(new CustomEvent('krypt:show', { detail: id }));
  const n = find();
  if (!n) return;
  n.scrollIntoView({ block, behavior: 'smooth' });
  n.classList.add('outline-hit');
  setTimeout(() => n.classList.remove('outline-hit'), 1200);
}

/** The thread's pictures in one place: a grid next to the outline button, and one at a time large. */
const MediaStrip = memo(function MediaStrip({ items, root }: { items: Item[]; root: React.RefObject<HTMLDivElement> }) {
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
});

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

/** Where the reader had scrolled up to in a thread they left: the first item drawn, how far down, and how many items there were. */
const places = goesAlong<{ from: number; gaps?: readonly Gap[]; top: number; count: number }>('places');

/** How many items of a thread are drawn when it opens. */
const OPEN_WITH = 80;
/** How many more come at a time while scrolling up: few, so none of them holds up a frame for long. */
const MORE = 40;
/** Past this many, a transcript that follows its end lets go of its oldest rows again: a long run would only ever grow. */
const DRAWN_MAX = 400;
/**
 * Whether a long thread is drawn in pieces. Off for the rest of the session once that failed (`whole` below): a jump and Find then draw
 * everything at once, as they did before there were gaps. Set to false, that is all there is.
 */
let pieces = true;
/** So many frames in a row without a step forward, or with the reader's place lost: something is wrong. */
const STUCK = 90;
const LOST = 2;
/** A gap this near the view is drawn, from the side the reader is on. */
const NEAR = 1500;

const NONE: readonly Gap[] = [];
/** How many items share a block of rows. */
const BLOCK = 64;
interface RowsProps {
  items: Item[];
  /** The block: from this item up to that one. */
  at: number;
  to: number;
  /** What of it is drawn, and the same to compare (lib/drawn.ts). */
  drawn: Drawn;
  cut: string;
  decide: Decide;
  live?: string;
  ends: ReadonlyMap<string, string>;
  twice: ReadonlySet<string>;
  autoLine?: string;
  mark: (to: number, el: HTMLElement | null) => void;
}
/** A block is drawn again only when a row in it would be: in a thread of thousands, going over all of them took longer than drawing a few more. */
const sameRows = (a: RowsProps, b: RowsProps): boolean => {
  if (a.at !== b.at || a.to !== b.to || a.cut !== b.cut || a.decide !== b.decide || a.mark !== b.mark) return false;
  if (a.items === b.items && a.live === b.live && a.ends === b.ends && a.twice === b.twice && a.autoLine === b.autoLine) return true;
  for (let i = a.at; i < a.to; i++) {
    const it = a.items[i];
    if (it !== b.items[i]) return false;
    const { id } = it;
    if ((id === a.live) !== (id === b.live) || (id === a.autoLine) !== (id === b.autoLine) || a.ends.get(id) !== b.ends.get(id) || a.twice.has(id) !== b.twice.has(id)) return false;
  }
  return true;
};
const Rows = memo(function Rows({ items, at, to, drawn, decide, live, ends, twice, autoLine, mark }: RowsProps) {
  const out: JSX.Element[] = [];
  for (let i = Math.max(at, drawn.from); i < to; i++) {
    const gap = drawn.gaps.find((g) => i >= g[0] && i < g[1]);
    const it = items[i];
    if (gap) {
      // It stands in the block it starts in.
      const [a, b] = gap;
      if (i === a)
        out.push(
          <div key={`gap-${b}`} ref={(el) => mark(b, el)} data-gap="" className="mx-auto select-none px-3 py-1.5 text-xs text-krypt-muted">
            {b - a} more
          </div>,
        );
      i = b - 1;
    } else if (!twice.has(it.id)) out.push(<Row key={it.id} item={it} decide={decide} live={it.id === live} answer={ends.get(it.id)} bigger={it.id === autoLine} />);
  }
  return <>{out}</>;
}, sameRows);

export function Transcript({ items, running, decide, actions, findable = false, quoteTo, outline = false }: { items: Item[]; running: boolean; decide: Decide; actions: ThreadActions; findable?: boolean; /** The thread whose message box a quoted selection goes to. */ quoteTo?: string; /** The list of the person's messages, top left. */ outline?: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  useRowsIn(rows);
  const finding = useApp((s) => findable && s.find > 0);
  const onPlan = usePlanCost('claude');
  const nowOn = useApp((s) => (quoteTo ? s.threads.find((t) => t.id === quoteTo)?.provider ?? 'claude' : 'none'));
  const planCost = useCallback((provider?: string) => onPlan && (provider ?? nowOn) === 'claude', [onPlan, nowOn]);
  // Back on a thread, or back from Settings: where the reader was, unless something new was written since.
  const [place] = useState(() => {
    const p = quoteTo ? places.get(quoteTo) : undefined;
    return p && !running && p.count === items.length ? p : undefined;
  });
  const stick = useRef(!place);
  const moved = useRef(false);
  /** On the way to a row that was asked for: its end, to call when it is there. */
  const jump = useRef<((next?: boolean) => void) | null>(null);
  /** The reader's own wheel or button is on until then: setting the scroll place would stop it, so nothing is drawn above. */
  const still = useRef(0);

  // A long thread opens on its end: drawing six thousand items at once froze the window for three seconds. Earlier ones
  // come as the reader scrolls up. A jump (the outline, the pictures) draws what is around its target and Find wants all of
  // them: what is still missing then is a gap, drawn a few rows a frame.
  const [drawn, setDrawn] = useState(place ? items.length - place.from : OPEN_WITH);
  const [missing, setMissing] = useState<readonly Gap[]>(place?.gaps ?? []);
  let from = Math.max(0, items.length - drawn);
  let gaps = pieces ? within(missing, items.length) : NONE;
  /** How many it takes to fill the view. Never fewer than that again: rows with nothing in them would be let go and drawn without end. */
  const least = useRef(OPEN_WITH);
  const kept = useRef<{ top: number; height: number; row?: Element | null; y?: number } | null>(null);
  /** The part of a pixel a scroll place could not take: over a hundred small steps they add up. */
  const rest = useRef(0);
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
    // What the person sends is shown to them, wherever they were reading.
    if (items.slice(-grown).some((i) => i.kind === 'user' && !i.machine)) stick.current = true;
    count.current = items.length;
    // A thread whose items arrive after it opened is still an opening, not news.
    if (items.length - grown > 0) setDrawn((d) => d + grown);
  } else {
    count.current = items.length;
    // Not while items come in: `from` is a step behind then, and this is drawn again at once.
    if (!sound({ from, gaps }, items.length)) {
      // It cannot be: everything, then.
      pieces = false;
      console.error(`[transcript] drawn whole from now on: ${JSON.stringify({ from, gaps, items: items.length })}`);
      from = 0;
      gaps = NONE;
    }
  }
  const moreRef = useRef({ more, from, gaps, items });
  moreRef.current = { more, from, gaps, items };
  /** Where the gaps are on the page, by where each ends. */
  const marks = useRef(new Map<number, HTMLElement>());
  const mark = useCallback((to: number, el: HTMLElement | null): void => void (el ? marks.current.set(to, el) : marks.current.delete(to)), []);
  const missingAt = useCallback((): HTMLElement[] => moreRef.current.gaps.flatMap((g) => marks.current.get(g[1]) ?? []), []);
  /** above: the new rows come in over what the reader is on, who stays on the same words. */
  const put = (d: Drawn, above: boolean): void => {
    const el = scroller.current;
    if (el && above) kept.current = { top: el.scrollTop, height: el.scrollHeight };
    setDrawn(count.current - d.from);
    setMissing(d.gaps);
  };
  /** The way back: drawing in pieces failed, so everything that is asked for is drawn at once, now and from here on. */
  const whole = useRef((_why: unknown): void => {});
  whole.current = (why) => {
    if (pieces) console.error(`[transcript] drawn whole from now on: ${why instanceof Error ? (why.stack ?? why.message) : String(why)}`);
    pieces = false;
    const el = scroller.current;
    const top = el?.getBoundingClientRect().top ?? 0;
    // What the reader is on stays where it is.
    const row = el && [...(rows.current?.children ?? [])].find((c) => !c.hasAttribute('data-gap') && c.getBoundingClientRect().bottom > top);
    kept.current = el ? { top: el.scrollTop, height: el.scrollHeight, row, y: row?.getBoundingClientRect().top } : null;
    rest.current = 0;
    flushSync(() => {
      if (finding) setDrawn(1e9);
      setMissing(NONE);
    });
    kept.current = null;
  };
  // Find looks through everything, and it stays drawn: closing it must not take the message it found off the page.
  useLayoutEffect(() => {
    const d = moreRef.current;
    if (finding && (d.from > 0 || (!pieces && d.gaps.length))) put(pieces ? all(d) : { from: 0, gaps: NONE }, true);
  }, [finding]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (place && el) el.scrollTop = place.top;
    // Used up: an old place must not go along when the window is unloaded (lib/rest.ts has the one on screen).
    if (quoteTo) places.delete(quoteTo);
    return () => {
      if (!quoteTo || !el) return;
      if (stick.current) places.delete(quoteTo);
      else places.set(quoteTo, { from: moreRef.current.from, gaps: moreRef.current.gaps, top: el.scrollTop, count: count.current });
    };
  }, [place, quoteTo]);
  useLayoutEffect(() => {
    const el = scroller.current;
    const k = kept.current;
    if (!el || !k) return;
    kept.current = null;
    // The reader stays on the same words: what came in above pushed them down by this much.
    if (stick.current) return;
    if (!k.row || k.y === undefined) return void (el.scrollTop = k.top + (el.scrollHeight - k.height));
    const to = el.scrollTop + k.row.getBoundingClientRect().top - k.y + rest.current;
    el.scrollTop = to;
    rest.current = Math.abs(to - el.scrollTop) < 1 ? to - el.scrollTop : 0;
  }, [drawn, missing]);
  useLayoutEffect(() => {
    const el = scroller.current;
    const now = items.length - from;
    if (gaps !== missing) setMissing(gaps);
    // One-line steps can leave a tall window with no room to scroll up in, and scrolling is what brings the earlier ones.
    if (el?.clientHeight && from > 0 && el.scrollHeight < el.clientHeight + 600) setDrawn((least.current = now + OPEN_WITH));
    else if (stick.current && !finding && now > least.current + DRAWN_MAX - OPEN_WITH && document.getSelection()?.type !== 'Range') {
      setDrawn(least.current);
      setMissing([]);
    }
  }, [items.length, drawn, missing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Follow the stream while the reader is at the bottom; stop following once they scroll up.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onScroll = (): void => {
      // The app's own move to a question is not the reader scrolling up.
      if (moved.current) return void (moved.current = false);
      if (jump.current) return;
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    };
    // A diagram drawn after its words: still at the end, unless a question has the screen.
    const grew = (): void => void (stick.current && !el.querySelector('[data-ask="pending"]') && (el.scrollTop = el.scrollHeight));
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('krypt:grew', grew);
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('krypt:grew', grew);
    };
  }, []);
  // After the one above: a single jump to the top has left the end by the time this looks.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const near = (): void => {
      if (!jump.current && moreRef.current.from > 0 && el.scrollTop < 1500 && !stick.current) moreRef.current.more(MORE);
    };
    const show = (e: Event): void => {
      const d = moreRef.current;
      const i = d.items.findIndex((x) => x.id === (e as CustomEvent<string>).detail);
      if (i < 0) return;
      // Something further up is looked for: the end is not followed for now.
      stick.current = false;
      jump.current?.(true);
      try {
        const next = pieces ? around(d, i) : i < d.from ? { from: 0, gaps: NONE } : d;
        if (next !== d) {
          const gap = missingAt()[d.gaps.findIndex((g) => i >= g[0] && i < g[1])];
          const above = i < d.from || (!!gap && gap.getBoundingClientRect().bottom <= el.getBoundingClientRect().top);
          flushSync(() => put(next, above));
        }
      } catch (e) {
        whole.current(e);
        if (moreRef.current.from > i) flushSync(() => put({ from: 0, gaps: NONE }, true));
      }
      // On its way until the scrolling ends. The first frame may still tell of the scroll place set just now.
      const landed = (next?: unknown): void => {
        clearTimeout(late);
        el.removeEventListener('scrollend', landed);
        jump.current = null;
        if (next === true) return;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        near();
      };
      const late = setTimeout(landed, 1500);
      jump.current = landed;
      requestAnimationFrame(() => requestAnimationFrame(() => jump.current === landed && el.addEventListener('scrollend', landed)));
    };
    const moving = (): void => void (still.current = performance.now() + 150);
    const down = (): void => void (still.current = performance.now() + 10_000);
    const up = (): void => void (still.current > performance.now() && moving());
    el.addEventListener('scroll', near, { passive: true });
    el.addEventListener('krypt:show', show);
    el.addEventListener('wheel', moving, { passive: true });
    el.addEventListener('keydown', moving);
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('scroll', near);
      el.removeEventListener('krypt:show', show);
      el.removeEventListener('wheel', moving);
      el.removeEventListener('keydown', moving);
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, []);
  // The gaps, a few rows a frame: all of them for Find, else those the reader comes near or selects across. From the start, where
  // Find's first match is; from the end when the reader is just below. Rows go in beside the gap, so what is drawn far above
  // stays where it is.
  const filling = gaps.length > 0;
  useEffect(() => {
    const el = scroller.current;
    if (!filling || !el) return;
    const total = moreRef.current.gaps.reduce((sum, g) => sum + g[1] - g[0], 0);
    let n = 12;
    let frame = 0;
    let done = 0;
    let stuck = 0;
    let lost = 0;
    const step = (): void => {
      frame = 0;
      try {
        draw();
      } catch (e) {
        whole.current(e);
      }
    };
    const draw = (): void => {
      const t0 = performance.now();
      const d = moreRef.current;
      const at = missingAt().map((mark) => ({ mark, row: mark.nextElementSibling, r: mark.getBoundingClientRect() }));
      // On the way to a row, or something else is being drawn: a moment later.
      if (jump.current || kept.current || at.length !== d.gaps.length) {
        if (jump.current) stuck = 0;
        else if (++stuck > STUCK) return whole.current(`no step in ${STUCK} frames, ${at.length} of ${d.gaps.length} gaps on the page`);
        return go();
      }
      const view = el.getBoundingClientRect();
      const sel = document.getSelection();
      const picked = sel?.type === 'Range' ? sel.getRangeAt(0) : null;
      let k = at.findIndex(({ r }) => r.bottom > view.top - NEAR && r.top < view.bottom + NEAR);
      const near = k >= 0;
      if (!near) k = finding ? 0 : at.findIndex(({ mark }) => picked?.intersectsNode(mark));
      if (!at[k]) return;
      go();
      const { row, r } = at[k];
      // On screen: whatever is below it stays when it stands in the upper half, whatever is above it when in the lower.
      const above = r.bottom <= view.top + view.height / 2;
      if (above && !near && t0 < still.current) return;
      const rest = done ? t0 - done : 0;
      const y = row?.getBoundingClientRect().top ?? 0;
      if (above) kept.current = { top: el.scrollTop, height: el.scrollHeight, row, y: row ? y : undefined };
      flushSync(() => setMissing(fill(d.gaps, k, n, above && near)));
      // Read, so that laying it out counts.
      void el.scrollHeight;
      if (above && row && !stick.current) lost = Math.abs(row.getBoundingClientRect().top - y) > 3 ? lost + 1 : 0;
      stuck = moreRef.current.gaps === d.gaps ? stuck + 1 : 0;
      if (lost > LOST || stuck > STUCK) return whole.current(lost > LOST ? 'the reading place does not hold' : 'a gap does not fill');
      done = performance.now();
      n = pace(n, done - t0, rest, finding ? total : 0);
    };
    const go = (): void => void (frame ||= requestAnimationFrame(step));
    go();
    el.addEventListener('scroll', go, { passive: true });
    document.addEventListener('selectionchange', go);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', go);
      document.removeEventListener('selectionchange', go);
    };
  }, [filling, finding, missingAt]);
  const asking = useMemo(() => items.some((i) => i.kind === 'approval' && i.status === 'pending'), [items]);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !stick.current) return;
    // Several steps can be asked at once: the ones after the first would push its Yes and No off the top.
    // Looked for on the page only when there is one: that goes over all of a long thread.
    const ask = asking && el.querySelector('[data-ask="pending"]');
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
  const ends = useMemo(() => answers(items, running, twice), [items, running, twice]);
  // Not mid-turn: there is nothing to judge yet. A model picked by hand clears the route.
  const canGoUp = useApp((s) => {
    const m = quoteTo ? s.views[quoteTo]?.meta : undefined;
    return !running && !!m?.route && m.auto !== false && !!s.settings.routing?.enabled && m.route.tier !== TIERS[TIERS.length - 1];
  });
  const autoLine = useMemo(() => (canGoUp ? items.reduce<string | undefined>((id, i) => (i.kind === 'user' && i.routed ? i.id : id), undefined) : undefined), [canGoUp, items]);

  const live = running && lastItem && lastItem.id === lastThinking ? lastThinking : undefined;
  const shown: JSX.Element[] = [];
  for (let at = 0; at < items.length; at += BLOCK) {
    const to = Math.min(at + BLOCK, items.length);
    const now = cut({ from, gaps }, at, to);
    if (now) shown.push(<Rows key={at} items={items} at={at} to={to} drawn={{ from, gaps }} cut={now} decide={decide} live={live} ends={ends} twice={twice} autoLine={autoLine} mark={mark} />);
  }

  return (
    <ThreadId.Provider value={quoteTo ?? ''}>
    <Actions.Provider value={actions}>
     <PlanCost.Provider value={planCost}>
    {/* The find bar sits over the transcript, outside what scrolls. */}
    <div className="relative flex min-h-0 flex-1 flex-col">
    {finding && <FindBar root={scroller} missing={missingAt} drawing={filling} />}
    {quoteTo && <QuoteSelection root={scroller} tid={quoteTo} />}
    {outline && (
      <div className="no-drag absolute left-4 top-3 z-20 flex items-start gap-1.5 [&>div>button]:bg-krypt-void/85 [&>div>button]:backdrop-blur-md">
        <Outline items={items} root={scroller} />
        <MediaStrip items={items} root={scroller} />
      </div>
    )}
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
      {/* With the outline and media buttons floating top left, the first message starts below them. */}
      <div ref={rows} className={cls('mx-auto flex max-w-[var(--k-read)] flex-col gap-4 px-8 pb-10', outline ? 'pt-12' : 'pt-6')}>
        {from > 0 && (
          <button onClick={() => more(OPEN_WITH)} className="mx-auto rounded-lg px-3 py-1.5 text-xs text-krypt-muted hover:bg-white/5 hover:text-white">
            {from} earlier
          </button>
        )}
        {shown}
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
