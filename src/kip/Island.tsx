import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppWindow, ArrowUpToLine, Check, CheckCheck, ChevronDown, ChevronUp, CircleAlert, Loader2, Mic, Monitor, Pin, PinOff, Play, Plus, Send, Square, X, Zap } from 'lucide-react';
import type { IslandAsk, IslandState, IslandThread, Task } from '@shared/types';
import { unmark } from '@shared/unmark';
import { islandKey } from '../lib/keys';
import { useDictation } from '../lib/voice';
import { Kip, KipFace, type Mood } from './Kip';

// Kip's island along the top of the screen (its own transparent window, see
// electron/island.ts). Closed it is a small black notch: Kip's face and how
// many threads are at work. It opens on hover, on Ctrl+Alt+K, while you type
// to Kip, and by itself when a thread waits on you or just finished.
// From Kippy's top bar (Kippy/src/Bar.tsx).

const cls = (...c: Array<string | false | null | undefined>): string => c.filter(Boolean).join(' ');
const LEAVE_MS = 450;
const FLASH_MS = 6000;

export const DOT: Record<IslandThread['status'], string> = {
  working: 'bg-krypt-purple animate-ping-slow',
  needs: 'bg-amber-400',
  done: 'bg-emerald-400',
  failed: 'bg-rose-500',
};

function Dots({ threads }: { threads: IslandThread[] }) {
  const live = threads.filter((t) => t.status === 'working' || t.status === 'needs').slice(0, 5);
  if (!live.length) return null;
  return (
    <div className="flex items-center gap-1">
      {live.map((t) => (
        <span key={t.id} className={cls('h-1.5 w-1.5 rounded-full', DOT[t.status])} />
      ))}
    </div>
  );
}

/** An approval or checkpoint answered where it shows (the island, the dock); anything else opens the thread. */
export function AskCard({ ask, open = (tid) => void window.krypt.island.open(tid) }: { ask: IslandAsk; open?: (tid: string) => void }) {
  const [busy, setBusy] = useState(false);
  const btn = 'flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50';
  const decide = (allow: boolean, always?: boolean): void => {
    setBusy(true);
    void window.krypt.decide(ask.tid, ask.itemId, { kind: 'approval', allow, always }).finally(() => setBusy(false));
  };
  const checkpoint = (go: boolean): void => {
    setBusy(true);
    void window.krypt.decide(ask.tid, ask.itemId, { kind: 'checkpoint', go }).finally(() => setBusy(false));
  };
  return (
    <div data-guard className="animate-pop-in rounded-xl border border-amber-400/35 bg-amber-500/[0.08] p-2.5">
      <div className="flex items-center gap-1.5 text-[11px] text-amber-200/90">
        <CircleAlert className="h-3 w-3" />
        <span className="truncate font-semibold">{ask.thread}</span>
        {ask.project && <span className="truncate text-white/40">in {ask.project}</span>}
      </div>
      <div className="mt-1 text-[13px] font-semibold text-white">{ask.title}</div>
      {ask.detail && ask.detail !== ask.title && <div className="mt-1 max-h-24 select-text overflow-y-auto whitespace-pre-wrap rounded-md bg-black/50 px-2 py-1 font-mono text-[10.5px] text-white/75 [overflow-wrap:anywhere]">{ask.detail}</div>}
      {ask.more && <div className="mt-1 text-[11px] text-amber-200/90">This is longer than shown. Press Open to read all of it before you allow it.</div>}
      <div className="mt-2 flex flex-wrap gap-1.5">
        {ask.kind === 'approval' ? (
          <>
            <button disabled={busy} className={cls(btn, 'bg-emerald-500/85 text-white hover:bg-emerald-500')} onClick={() => decide(true)}>
              <Check className="h-3.5 w-3.5" /> Allow
            </button>
            {ask.canAlways && (
              <button disabled={busy} className={cls(btn, 'bg-white/10 text-white hover:bg-white/20')} title={ask.always ?? "Allow, and don't ask again for this"} onClick={() => decide(true, true)}>
                <CheckCheck className="h-3.5 w-3.5" /> Always
              </button>
            )}
            <button disabled={busy} className={cls(btn, 'bg-white/10 text-white/80 hover:bg-white/20')} onClick={() => open(ask.tid)}>
              Open
            </button>
            <button disabled={busy} className={cls(btn, 'ml-auto bg-rose-500/75 text-white hover:bg-rose-500')} onClick={() => decide(false)}>
              <X className="h-3.5 w-3.5" /> Deny
            </button>
          </>
        ) : ask.kind === 'checkpoint' ? (
          <>
            <button disabled={busy} className={cls(btn, 'bg-emerald-500/85 text-white hover:bg-emerald-500')} onClick={() => checkpoint(true)}>
              <Play className="h-3.5 w-3.5" /> Keep going
            </button>
            <button disabled={busy} className={cls(btn, 'bg-white/10 text-white/80 hover:bg-white/20')} onClick={() => open(ask.tid)}>
              Open
            </button>
            <button disabled={busy} className={cls(btn, 'ml-auto bg-white/10 text-white hover:bg-white/20')} onClick={() => checkpoint(false)}>
              <Square className="h-3.5 w-3.5" /> Stop here
            </button>
          </>
        ) : (
          <button className={cls(btn, 'bg-white/10 text-white hover:bg-white/20')} onClick={() => open(ask.tid)}>
            <AppWindow className="h-3.5 w-3.5" /> Answer in the app
          </button>
        )}
      </div>
    </div>
  );
}

const TASK_DOT: Record<Task['status'], string> = { needs: 'bg-amber-400', handling: 'bg-krypt-purple', done: 'bg-emerald-400' };

/** Kip's list: what needs you first, then what he is on, then what got done today. */
function Tasks({ tasks }: { tasks: Task[] }) {
  if (!tasks.length) return null;
  return (
    <div>
      <div className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/35">Kip&apos;s list</div>
      {tasks.slice(0, 6).map((t) => (
        <div key={t.id} className="group flex items-center gap-2 rounded-lg px-2 py-1 text-[12px] hover:bg-white/[0.05]">
          <span className={cls('h-1.5 w-1.5 shrink-0 rounded-full', TASK_DOT[t.status])} />
          <button disabled={!t.tid} onClick={() => t.tid && void window.krypt.island.open(t.tid)} className={cls('min-w-0 flex-1 truncate text-left', t.status === 'done' ? 'text-white/40 line-through decoration-white/20' : 'text-white/85')}>
            {t.title}
          </button>
          <span className="shrink-0 text-[10px] text-white/35">{t.status === 'needs' ? 'needs you' : t.status === 'handling' ? 'on it' : 'done'}</span>
          {t.status !== 'done' && (
            <button title="Done" onClick={() => void window.krypt.memory.updateTask(t.id, { status: 'done' })} className="rounded p-0.5 text-white/35 opacity-0 hover:text-emerald-300 group-hover:opacity-100">
              <Check className="h-3 w-3" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function ThreadRow({ t }: { t: IslandThread }) {
  return (
    <button onClick={() => void window.krypt.island.open(t.id)} className="flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left transition hover:bg-white/[0.06]">
      <span className={cls('mt-1.5 h-2 w-2 shrink-0 rounded-full', DOT[t.status])} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="truncate text-[12.5px] font-semibold text-white">{t.title}</span>
          <span className="shrink-0 truncate text-[10.5px] text-white/40">
            {t.project} · {t.agent}
          </span>
        </span>
        {t.line && <span className={cls('block truncate text-[11.5px]', t.status === 'failed' ? 'text-rose-300/80' : 'text-white/55')}>{t.line}</span>}
      </span>
    </button>
  );
}

function Wave() {
  return (
    <div className="flex h-4 items-center gap-[3px]">
      {Array.from({ length: 7 }, (_, i) => (
        <span key={i} className="h-full w-[3px] animate-kip-wave rounded-full bg-krypt-pink" style={{ animationDelay: `${i * 90}ms` }} />
      ))}
    </div>
  );
}

const at = (ms: number): string => {
  const d = new Date(ms);
  const same = d.toDateString() === new Date().toDateString();
  return (same ? '' : `${d.toLocaleDateString(undefined, { weekday: 'short' })} `) + d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
};

export function Island() {
  const [s, setS] = useState<IslandState | null>(null);
  const [hover, setHover] = useState(false);
  const [typing, setTyping] = useState(false);
  const [pinned, setPinned] = useState(false);
  /** Opened by a click on the notch (auto-hide asks for a click; hover alone only shows the notch). */
  const [expanded, setExpanded] = useState(false);
  /** Minimized with the mouse still over it: hover doesn't reopen it until the mouse has left. */
  const [held, setHeld] = useState(false);
  /** What was on show when it was minimized: the same approvals or flash don't force it open again. */
  const [dismissed, setDismissed] = useState('');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  /** The next message is a job in the apps on this computer. */
  const [desk, setDesk] = useState(false);
  const [err, setErr] = useState('');
  const [, tick] = useState(0);
  const leave = useRef<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const tuckedRef = useRef(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void window.krypt.island.get().then(setS);
    const offs = [
      window.krypt.island.onState(setS),
      window.krypt.island.onHover((over) => {
        if (leave.current) window.clearTimeout(leave.current);
        leave.current = null;
        if (over) setHover(true);
        else {
          setHeld(false);
          leave.current = window.setTimeout(() => {
            setHover(false);
            setExpanded(false);
          }, LEAVE_MS);
        }
      }),
      window.krypt.island.onTyping((on) => {
        setTyping(on);
        if (!on) input.current?.blur();
      }),
      window.krypt.island.onSummon(() => {
        // The shortcut brings a tucked bar back too.
        if (tuckedRef.current) void window.krypt.island.tuck(false);
        setTyping(true);
        window.setTimeout(() => input.current?.focus(), 30);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, []);
  // The flash closes by itself: drawn once more when its time is up.
  const flashAt = s?.flash?.at;
  useEffect(() => {
    const left = (flashAt ?? 0) + FLASH_MS - Date.now();
    if (left <= 0) return;
    const t = window.setTimeout(() => tick((n) => n + 1), left + 20);
    return () => window.clearTimeout(t);
  }, [flashAt]);

  // Main lets the island take the mouse only over this box.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const send = (): void => {
      const r = el.getBoundingClientRect();
      window.krypt.island.rect({ x: r.x, y: r.y, w: r.width, h: r.height });
    };
    const ro = new ResizeObserver(send);
    ro.observe(el);
    send();
    return () => ro.disconnect();
    // The box is another element while tucked: watch the one on screen.
  }, [s?.tucked]);

  const voice = useDictation(
    // With what was already in the box, as in the message box.
    (said) => void ask([text.trim(), said].filter(Boolean).join(' ')),
    (m) => setErr(m),
    !!s?.voicePress,
  );

  async function ask(q: string, fresh = false): Promise<void> {
    const v = q.trim();
    if (!v) return;
    // One is still on its way: these words wait in the box.
    if (sending) return setText(v);
    setSending(true);
    setErr('');
    // Out of the box as it goes: what is typed or said meanwhile is a message of its own.
    setText('');
    try {
      if (desk && !fresh) {
        await window.krypt.desktop.task(v);
        setDesk(false);
      } else await window.krypt.askKip(v, fresh);
    } catch (e) {
      // Not sent: back in the box. Said out loud, the words are nowhere else.
      setText((t) => [v, t.trim()].filter(Boolean).join(' '));
      setErr((e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    } finally {
      setSending(false);
    }
  }

  const threads = s?.threads ?? [];
  const asks = s?.asks ?? [];
  const kip = s?.kip;
  const flash = s?.flash && Date.now() - s.flash.at < FLASH_MS ? s.flash : undefined;
  const working = threads.filter((t) => t.status === 'working').length;
  const recording = voice.state !== 'idle';
  const autoHide = !!s?.autoHide;
  tuckedRef.current = !!s?.tucked;
  const urgent = `${asks.map((a) => `${a.tid}:${a.itemId}`).join(',')}|${flash?.at ?? ''}`;
  const forced = (asks.length > 0 || !!flash) && urgent !== dismissed;
  const open = typing || pinned || recording || expanded || forced || (!autoHide && hover && !held);
  // Auto-hide: nothing on screen until the mouse touches the top center, unless an approval waits.
  // Tucked away with the mouse still on it (held), or approvals already dismissed, stay out of sight too.
  const hidden = autoHide && !open && (!hover || held) && (asks.length === 0 || urgent === dismissed);

  // Sliding up or down is a transform, which the ResizeObserver doesn't see: report the box again once it has moved.
  useEffect(() => {
    const send = (): void => {
      const r = box.current?.getBoundingClientRect();
      if (r) window.krypt.island.rect({ x: r.x, y: r.y, w: r.width, h: r.height });
    };
    send();
    const t = window.setTimeout(send, 190);
    return () => window.clearTimeout(t);
  }, [hidden, s?.tucked]);

  function minimize(): void {
    setExpanded(false);
    setPinned(false);
    setHeld(true);
    setDismissed(urgent);
    if (typing) window.krypt.island.typing(false);
    // Put away, not sent: also a microphone that is still opening.
    void voice.cancel();
  }

  // Esc on the window, not on the box: after a click on the microphone the box has no focus. While recording, or while
  // that is turned into text, it only throws the recording away; what was typed stays.
  useEffect(() => {
    if (!typing && voice.state === 'idle') return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      // Also when idle: the microphone may still be opening.
      void voice.cancel(true);
      if (voice.state === 'idle') setText('');
      window.krypt.island.typing(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [typing, voice.state]);

  const mood: Mood = recording ? 'listening' : asks.length ? 'alert' : kip?.running ? 'thinking' : flash && !flash.stopped && !(flash.kip && flash.ok) ? (flash.ok ? 'cheer' : 'oops') : kip?.reply && typing ? 'talking' : 'idle';

  // The closed notch: one line of what matters most.
  const summary = asks.length ? (
    <span className="text-amber-300">{asks.length === 1 ? 'Needs you' : `${asks.length} need you`}</span>
  ) : flash ? (
    // Kip's own conversation goes by its first message: that is not what he just answered.
    <span className={cls('truncate', flash.stopped || (flash.kip && flash.ok) ? 'text-white/80' : flash.ok ? 'text-emerald-300' : 'text-rose-300')}>
      {flash.kip ? (flash.ok ? 'Kip answered' : flash.stopped ? 'Kip stopped' : 'Kip stopped with an error') : `${flash.stopped ? 'Stopped' : flash.ok ? 'Done' : 'Failed'}: ${flash.title}`}
    </span>
  ) : kip?.running ? (
    <span className="truncate text-white/80">Kip: {kip.line}</span>
  ) : working ? (
    <span className="text-white/80">{working} working</span>
  ) : null;

  // Tucked by its button: nothing but a small arrow at the top edge, seen only under the mouse (or in amber while
  // something waits on the person). Hover alone never brings the bar back, so the tabs of the window under it stay
  // reachable; a click on the arrow does.
  if (s?.tucked) {
    return (
      <div className="flex h-full w-full select-none items-start justify-center">
        <div
          ref={box}
          role="button"
          title="Bring Kip's bar back"
          onClick={() => void window.krypt.island.tuck(false)}
          className={cls(
            'flex h-[14px] w-[56px] cursor-pointer items-center justify-center rounded-b-lg border border-t-0 bg-black transition-opacity duration-150',
            asks.length ? 'border-amber-400/60 text-amber-300 opacity-100' : hover ? 'border-white/20 text-white/80 opacity-100' : 'border-transparent opacity-0',
          )}
        >
          <ChevronDown className="h-3 w-3" />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full select-none items-start justify-center">
      <div
        ref={box}
        className={cls(
          'flex flex-col overflow-hidden border border-t-0 border-white/10 bg-black text-white shadow-[0_18px_50px_-12px_rgba(0,0,0,0.9)] transition-all duration-150',
          open ? 'w-[560px] rounded-b-[26px]' : summary ? 'w-[260px] rounded-b-2xl' : 'w-[150px] rounded-b-2xl',
          // Out of sight nothing moves: his eyes and the dots had this window drawn 60 times a second for as long as an agent worked.
          hidden && 'opacity-0 [&_*]:![animation:none]',
        )}
        // Hidden, the box sits just above the screen: main's hit test still counts the top edge over it, so touching it there brings the notch down.
        style={{ maxHeight: open ? 540 : 34, transform: hidden ? 'translateY(-100%)' : undefined, transitionTimingFunction: 'cubic-bezier(0.2, 0.9, 0.3, 1.1)' }}
      >
        {/* The notch line: always there, open or closed. Closed, a click opens it. */}
        <div className={cls('flex h-[34px] shrink-0 items-center gap-2 px-3', !open && 'cursor-pointer')} onClick={open ? undefined : () => { setHeld(false); setExpanded(true); }}>
          <KipFace busy={!!kip?.running || working > 0} alert={asks.length > 0} />
          <div className="flex min-w-0 flex-1 items-center gap-2 text-[11.5px] font-semibold">
            {open && !summary ? <span className="text-white/80">Kip</span> : summary}
          </div>
          {recording ? <Wave /> : <Dots threads={threads} />}
          {open && (
            <div className="flex items-center gap-0.5">
              <button title={pinned ? 'Let it close' : 'Keep it open'} onClick={() => setPinned((p) => !p)} className="rounded-md p-1 text-white/45 transition hover:bg-white/10 hover:text-white">
                {pinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
              </button>
              <button title="Open Kip" onClick={() => void window.krypt.island.open()} className="rounded-md p-1 text-white/45 transition hover:bg-white/10 hover:text-white">
                <AppWindow className="h-3.5 w-3.5" />
              </button>
              <button title="Minimize" onClick={minimize} className="rounded-md p-1 text-white/45 transition hover:bg-white/10 hover:text-white">
                <ChevronUp className="h-3.5 w-3.5" />
              </button>
              <button
                title="Tuck away: out of the way of your tabs. A small arrow at the top edge, under the mouse, brings it back."
                onClick={() => {
                  minimize();
                  void window.krypt.island.tuck(true);
                }} className="rounded-md p-1 text-white/45 transition hover:bg-white/10 hover:text-white">
                <ArrowUpToLine className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        {open && (
          <div className="flex min-h-0 flex-col gap-2.5 overflow-y-auto px-3 pb-3 pt-0.5">
            {asks.map((a) => (
              <AskCard key={`${a.tid}:${a.itemId}`} ask={a} />
            ))}

            <Tasks tasks={s?.tasks ?? []} />

            {threads.length > 0 && (
              <div>
                <div className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/35">Threads</div>
                {threads.map((t) => (
                  <ThreadRow key={t.id} t={t} />
                ))}
              </div>
            )}

            {/* Kip */}
            <div className="flex gap-2 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-2">
              <Kip mood={mood} size={62} className="-my-1" />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                {kip?.asked && <div className="truncate text-[11px] text-white/40">You: {kip.asked}</div>}
                {kip?.running ? (
                  <div className="flex items-center gap-1.5 text-[12px] text-white/70">
                    <Loader2 className="h-3 w-3 animate-spin" /> <span className="truncate">{kip.line}</span>
                  </div>
                ) : kip?.reply && kip.asked ? (
                  <div className="max-h-28 select-text overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] text-[12.5px] leading-snug text-white/90">{unmark(kip.reply)}</div>
                ) : (
                  <div className="text-[12px] text-white/50">{threads.length ? 'Ask me about these, or give me something to start.' : 'Tell me what to work on and where. I start the threads and keep an eye on them.'}</div>
                )}
                <form
                  className="flex items-center gap-1 rounded-xl border border-white/10 bg-black/60 pl-2.5 pr-1 focus-within:border-krypt-purple/60"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void ask(text);
                  }}
                >
                  <input
                    ref={input}
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onMouseDown={() => window.krypt.island.typing(true)}
                    onFocus={() => window.krypt.island.typing(true)}
                    placeholder={recording ? 'Listening…' : desk ? 'What should I do on this computer?' : 'Ask Kip'}
                    className="h-8 min-w-0 flex-1 bg-transparent text-[12.5px] text-white outline-none placeholder:text-white/35"
                  />
            {s?.desk && (
              <button
                type="button"
                data-desk
                aria-pressed={desk}
                title={desk ? 'What you send now is done in the apps on this computer, by a thread of its own, while you go on working. Click for a normal message to Kip.' : 'Do it in the apps on this computer'}
                onClick={() => setDesk(!desk)}
                className={cls('rounded-lg p-1.5 transition', desk ? 'bg-krypt-purple/70 text-white' : 'text-white/50 hover:bg-white/10 hover:text-white')}
              >
                <Monitor className="h-3.5 w-3.5" />
              </button>
            )}
                  {s && (
                    <button
                      type="button"
                      title={recording ? `${s.voicePress ? 'Press to stop and send.' : 'Sends when you stop talking. Press to send now.'} Esc throws it away.` : s.voiceKey ? 'Talk to Kip' : 'Talk to Kip: set up voice first'}
                      onClick={() => (recording ? voice.stop() : s.voiceKey ? void voice.start() : void window.krypt.voiceSetup())}
                      className={cls('rounded-lg p-1.5 transition', recording ? 'bg-krypt-pink/80 text-white' : 'text-white/50 hover:bg-white/10 hover:text-white')}
                    >
                      {voice.state === 'working' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : recording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                    </button>
                  )}
                  {kip?.tid && (
                    <button type="button" title="New conversation with Kip" onClick={() => void ask(text, true)} disabled={!text.trim() || sending} className="rounded-lg p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white disabled:opacity-30">
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button type="submit" disabled={!text.trim() || sending} title="Send" className="rounded-lg bg-gradient-to-r from-krypt-indigo via-krypt-purple to-krypt-pink p-1.5 text-white transition disabled:opacity-30">
                    {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  </button>
                </form>
                {err && <div className="text-[11px] text-rose-300">{err}</div>}
              </div>
            </div>

            <div className="flex items-center gap-3 px-1 text-[10.5px] text-white/40">
              {s && s.automations.on > 0 && (
                <span className="flex items-center gap-1">
                  <Zap className="h-3 w-3" /> {s.automations.on} automation{s.automations.on === 1 ? '' : 's'} on{s.automations.next ? ` · ${s.automations.next.name} at ${at(s.automations.next.at)}` : ''}
                </span>
              )}
              {kip?.tid && (
                <button onClick={() => void window.krypt.island.open(kip.tid)} className="ml-auto flex items-center gap-1 transition hover:text-white">
                  Kip's conversation
                </button>
              )}
              <span className={cls(!kip?.tid && 'ml-auto')}>{islandKey(window.krypt.platform === 'darwin')}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
