import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppWindow, Loader2, Mic, Monitor, Plus, Send, Square, X } from 'lucide-react';
import type { FloatState } from '@shared/types';
import { FLOAT_PAD, FLOAT_SIZE } from '@shared/float';
import { unmark } from '@shared/unmark';
import { Markdown } from '../components/Markdown';
import { useDictation } from '../lib/voice';
import { AskCard } from './Island';

// Floating Kip (his own see-through window, electron/float.ts): the app's Kip head, anywhere on the screen. Drag it to
// move it, click it to text him. An answer that comes while the chat is closed shows for a moment beside the head.
// Nothing moves while nothing happens: this window is always up, so a loop here would cost battery all day.

const cls = (...c: Array<string | false | null | undefined>): string => c.filter(Boolean).join(' ');
const SAY_MS = 9000;

/** The picture of Kip's head, with eyelids over its two eyes now and then. */
function Head({ size, busy }: { size: number; busy: boolean }) {
  const [shut, setShut] = useState(false);
  useEffect(() => {
    let t = 0;
    const next = (): void => {
      t = window.setTimeout(() => {
        setShut(true);
        t = window.setTimeout(() => {
          setShut(false);
          next();
        }, 130);
      }, 3500 + Math.random() * 3500);
    };
    next();
    return () => window.clearTimeout(t);
  }, []);
  return (
    <span className={cls('relative block', busy && 'animate-kip-bob')} style={{ width: size, height: size }}>
      <img src="./kip.png" alt="" draggable={false} className="h-full w-full drop-shadow-[0_4px_10px_rgba(0,0,0,0.45)]" />
      {/* The eyes sit at 34-43% and 57-66% across, 48-63% down in the picture. */}
      {shut && [33.4, 56.4].map((x) => <span key={x} className="absolute bg-[#20183a]" style={{ left: `${x}%`, width: '10.2%', top: '47%', height: '17%' }} />)}
    </span>
  );
}

export function Float() {
  const [s, setS] = useState<FloatState | null>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  /** The next message is a job in the apps on this computer. */
  const [desk, setDesk] = useState(false);
  const [err, setErr] = useState('');
  /** The answer shown beside the head while the chat is closed. */
  const [say, setSay] = useState('');
  const headBox = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const seen = useRef<string | null>(null);
  const openRef = useRef(false);
  openRef.current = open;

  function show(on: boolean): void {
    setOpen(on);
    setSay('');
    // Closed, nothing here shows that the microphone is on: the recording goes, also one that is still opening.
    if (!on) return void voice.cancel();
    window.krypt.float.focus();
    window.setTimeout(() => input.current?.focus(), 40);
  }

  useEffect(() => {
    void window.krypt.float.get().then(setS);
    const offs = [window.krypt.float.onState(setS), window.krypt.float.onSummon(() => show(!openRef.current))];
    return () => offs.forEach((off) => off());
  }, []);

  const voice = useDictation(
    // With what was already in the box, as in the message box.
    (said) => void ask([text.trim(), said].filter(Boolean).join(' ')),
    (m) => setErr(m),
    !!s?.voicePress,
  );
  const recording = voice.state !== 'idle';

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

  const chat = s?.chat ?? [];
  const asks = s?.asks ?? [];
  const last = chat[chat.length - 1];
  const lastId = last ? `${last.id}:${last.text.length}` : '';

  // A finished answer nobody has looked at yet. What was there when the window opened is not news.
  useEffect(() => {
    if (!s || s.running) return;
    const was = seen.current;
    seen.current = lastId;
    if (was === null || was === lastId || !last || last.me || openRef.current) return;
    setSay(unmark(last.text));
    const t = window.setTimeout(() => setSay(''), SAY_MS);
    return () => window.clearTimeout(t);
  }, [lastId, !s, s?.running]);

  useEffect(() => {
    const el = list.current;
    if (open && el) el.scrollTop = el.scrollHeight;
  }, [open, lastId, s?.running, asks.length]);

  const size = FLOAT_SIZE[s?.size ?? 'medium'];
  const right = s?.at.right ?? true;
  const bottom = s?.at.bottom ?? true;

  // Main lets the window take the mouse only over these boxes.
  useLayoutEffect(() => {
    const send = (): void => window.krypt.float.boxes([headBox.current, panel.current].flatMap((el) => {
      if (!el) return [];
      const r = el.getBoundingClientRect();
      return [{ x: r.x, y: r.y, w: r.width, h: r.height }];
    }));
    const ro = new ResizeObserver(send);
    for (const el of [headBox.current, panel.current]) if (el) ro.observe(el);
    send();
    return () => ro.disconnect();
  }, [!s, open, !!say, right, bottom, size]);

  if (!s) return null;
  const status = asks.length ? `${asks.length === 1 ? 'Something needs' : `${asks.length} things need`} you` : s.running ? s.line || 'Working' : 'Kip';

  return (
    <div className={cls('flex h-full w-full select-none gap-2', bottom ? 'flex-col-reverse' : 'flex-col', right ? 'items-end' : 'items-start')} style={{ padding: FLOAT_PAD }}>
      <button
        ref={headBox}
        data-float-head
        aria-label={open ? 'Close the chat with Kip' : 'Text Kip'}
        title={open ? undefined : `${status}. Click to text him, drag to move him.`}
        style={{ width: size, height: size }}
        className="relative shrink-0 cursor-pointer touch-none outline-none transition-transform duration-150 hover:scale-105 focus-visible:scale-105 active:scale-95"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          window.krypt.float.grab();
        }}
        onPointerUp={(e) => {
          if (e.button === 0) void window.krypt.float.drop().then((moved) => !moved && show(!openRef.current));
        }}
        onPointerCancel={() => void window.krypt.float.drop()}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' && e.key !== ' ') return;
          e.preventDefault();
          show(!open);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          window.krypt.float.menu();
        }}
      >
        <Head size={size} busy={s.running} />
        {asks.length > 0 && <span data-float-badge className="absolute right-0 top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-bold text-black">{asks.length}</span>}
      </button>

      {!open && say && (
        <div ref={panel} data-float-say role="button" onClick={() => show(true)} className="line-clamp-4 max-w-[280px] cursor-pointer whitespace-pre-wrap rounded-2xl border border-white/10 bg-black px-3 py-2 text-[12.5px] leading-snug text-white/90 [overflow-wrap:anywhere]">
          {say}
        </div>
      )}

      {open && (
        <div ref={panel} data-float-chat className="flex w-[356px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-black text-white" style={{ maxHeight: s.at.room }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.nativeEvent.isComposing) return;
            // The microphone's button says so: also words still being turned into text.
            void voice.cancel(true);
            show(false);
          }}
        >
          <div className="flex shrink-0 items-center gap-1 border-b border-white/[0.07] py-1.5 pl-3 pr-1.5">
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-semibold">{s.running ? <span className="text-white/70">Kip: {s.line || 'working'}</span> : 'Kip'}</span>
            <button title="Open this in Kip" onClick={() => void window.krypt.island.open(s.tid)} className="rounded-md p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white">
              <AppWindow className="h-3.5 w-3.5" />
            </button>
            <button title="Close (Esc)" onClick={() => show(false)} className="rounded-md p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div ref={list} className="flex min-h-0 flex-col gap-2 overflow-y-auto px-3 py-2.5">
            {!chat.length && <div className="text-[12.5px] text-white/55">Tell me what to work on and where. I start the threads and keep an eye on them.</div>}
            {chat.map((m) =>
              m.me ? (
                <div key={m.id} className="max-w-[85%] select-text self-end whitespace-pre-wrap rounded-2xl rounded-br-md bg-krypt-purple/30 px-3 py-1.5 text-[12.5px] leading-snug [overflow-wrap:anywhere]">{m.text}</div>
              ) : (
                <div key={m.id} className="select-text text-[12.5px] leading-snug text-white/90 [overflow-wrap:anywhere] [&_li]:text-[12.5px] [&_p]:text-[12.5px] [&_p]:leading-snug">
                  <Markdown source={m.text} />
                </div>
              ),
            )}
            {s.running && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-white/50" />}
            {asks.map((a) => (
              <AskCard key={`${a.tid}:${a.itemId}`} ask={a} />
            ))}
          </div>
          {err && <div className="shrink-0 px-3 pb-1 text-[11px] text-rose-300">{err}</div>}
          <form
            className="m-2 mt-0 flex shrink-0 items-end gap-1 rounded-xl border border-white/10 bg-white/[0.05] pl-2.5 pr-1 focus-within:border-krypt-purple/60"
            onSubmit={(e) => {
              e.preventDefault();
              void ask(text);
            }}
          >
            <textarea
              ref={input}
              rows={1}
              aria-label="Message to Kip"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void ask(text);
                }
              }}
              placeholder={recording ? 'Listening…' : desk ? 'What should I do on this computer?' : 'Text Kip'}
              className="max-h-24 min-w-0 flex-1 resize-none bg-transparent py-2 text-[12.5px] text-white outline-none [field-sizing:content] placeholder:text-white/40"
            />
            {s.desk && (
              <button
                type="button"
                data-desk
                aria-pressed={desk}
                title={desk ? 'What you send now is done in the apps on this computer, by a thread of its own, while you go on working. Click for a normal message to Kip.' : 'Do it in the apps on this computer'}
                onClick={() => setDesk(!desk)}
                className={cls('mb-1 rounded-lg p-1.5 transition', desk ? 'bg-krypt-purple/70 text-white' : 'text-white/50 hover:bg-white/10 hover:text-white')}
              >
                <Monitor className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              title={recording ? `${s.voicePress ? 'Press to stop and send.' : 'Sends when you stop talking. Press to send now.'} Esc throws it away.` : s.voiceKey ? 'Talk to Kip' : 'Talk to Kip: set up voice first'}
              onClick={() => (recording ? voice.stop() : s.voiceKey ? void voice.start() : void window.krypt.voiceSetup())}
              className={cls('mb-1 rounded-lg p-1.5 transition', recording ? 'bg-krypt-pink/80 text-white' : 'text-white/50 hover:bg-white/10 hover:text-white')}
            >
              {voice.state === 'working' ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : recording ? <Square className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
            </button>
            {s.tid && (
              <button type="button" title="Send as a new conversation" onClick={() => void ask(text, true)} disabled={!text.trim() || sending} className="mb-1 rounded-lg p-1.5 text-white/50 transition hover:bg-white/10 hover:text-white disabled:opacity-30">
                <Plus className="h-3.5 w-3.5" />
              </button>
            )}
            <button type="submit" disabled={!text.trim() || sending} title="Send" className="mb-1 rounded-lg bg-gradient-to-r from-krypt-indigo via-krypt-purple to-krypt-pink p-1.5 text-white transition disabled:opacity-30">
              {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
