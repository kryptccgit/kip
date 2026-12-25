// Reading a reply aloud with the computer's own voices (the Web Speech API), or with Piper when Local voices is set
// up (Plugins): main runs it and hands back WAV bytes, played here. Nothing leaves the machine and nothing is billed.
// One reply at a time.
import { hold } from './hold';

let now: string | null = null;
hold(() => now !== null);
let token = 0;
/** Kept until they finish: Chromium drops the end event of an utterance that was garbage collected. */
let keep: SpeechSynthesisUtterance[] = [];
const subs = new Set<() => void>();
const tell = (): void => subs.forEach((f) => f());

export const subscribe = (f: () => void): (() => void) => {
  subs.add(f);
  return () => void subs.delete(f);
};
/** The id of the item being read, or null. */
export const current = (): string | null => now;
export const available = (): boolean => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

/** Markdown as someone would read it out: no code blocks, no link addresses, no markup. */
export function plain(md: string): string {
  return md
    .replace(/```[\s\S]*?(?:```|$)/g, '\nCode block.\n')
    .replace(/\$\$[\s\S]*?\$\$/g, '\nFormula.\n')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'link')
    .replace(/^\s*\|?[\s:|-]+\|[\s:|-]*$/gm, '')
    .replace(/^\s{0,3}(?:#{1,6}|>+|[-*+]|\d+[.)])\s+/gm, '')
    .replace(/(\*\*|\*|~~)(?=\S)([^*~\n]+?)\1/g, '$2')
    .replace(/\|/g, ', ')
    // Piper reads an emoji as two seconds of noise.
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\u200D\uFE0F\u20E3]/gu, (c) => (/[©®™]/.test(c) ? c : ''))
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

/** Sentences gathered into short pieces: some voices stop partway through a long one. */
function pieces(text: string): string[] {
  const out: string[] = [];
  let buf = '';
  for (const s of text.split(/(?<=[.!?:;])\s+|\n+/)) {
    const t = s.trim();
    if (!t) continue;
    if (buf && buf.length + t.length > 240) {
      out.push(buf);
      buf = t;
    } else buf = buf ? `${buf} ${t}` : t;
  }
  if (buf) out.push(buf);
  return out;
}

/** The Piper piece playing now, and the address of its sound. */
let playing: { audio: HTMLAudioElement; url: string } | null = null;

export function stop(): void {
  token++;
  keep = [];
  if (playing) {
    playing.audio.pause();
    URL.revokeObjectURL(playing.url);
    playing = null;
  }
  if (available()) window.speechSynthesis.cancel();
  if (now !== null) {
    now = null;
    tell();
  }
}

/** The system's voices. Chromium loads them after the first ask, so the first answer can be empty: wait for the real one, briefly. */
function voices(): Promise<SpeechSynthesisVoice[]> {
  const have = window.speechSynthesis.getVoices();
  if (have.length) return Promise.resolve(have);
  return new Promise((resolve) => {
    let settled = false;
    const done = (): void => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener('voiceschanged', done);
      resolve(window.speechSynthesis.getVoices());
    };
    window.speechSynthesis.addEventListener('voiceschanged', done);
    setTimeout(done, 1500);
  });
}
/** Piper: each piece made in main while the one before plays, then played in order. */
async function piperRead(parts: string[], run: number, rate: number, onError?: (message: string) => void): Promise<void> {
  const finish = (): void => {
    if (run !== token) return;
    now = null;
    tell();
  };
  try {
    let next = window.krypt.piper.say(parts[0]);
    for (let i = 0; i < parts.length; i++) {
      const wav = await next;
      if (run !== token) return;
      if (i + 1 < parts.length) {
        next = window.krypt.piper.say(parts[i + 1]);
        // Asked for ahead: after Stop nobody waits for it, and a failure must not go unhandled.
        next.catch(() => undefined);
      }
      if (!wav.length) continue;
      const url = URL.createObjectURL(new Blob([wav as BlobPart], { type: 'audio/wav' }));
      const audio = new Audio(url);
      // Loading resets playbackRate to defaultPlaybackRate, so set both.
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;
      playing = { audio, url };
      await new Promise<void>((done) => {
        audio.onended = () => done();
        audio.onerror = () => done();
        audio.onpause = () => done();
        void audio.play().catch(() => done());
      });
      URL.revokeObjectURL(url);
      if (run !== token) return;
      playing = null;
    }
  } catch (e) {
    // Nothing more to read. Without a word the button would just flip back.
    if (run === token) onError?.(((e as Error)?.message ?? String(e)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
  finish();
}

// Ask once at load, so the list is there by the time anyone presses the button.
if (available()) window.speechSynthesis.getVoices();

/** Read this item's text. Starting another, or the same one again, stops the one being read. `onError` hears why Piper could not. */
export function speak(id: string, md: string, o: { voice?: string; rate?: number; piper?: boolean; onError?: (message: string) => void } = {}): void {
  if (!o.piper && !available()) return;
  stop();
  const parts = pieces(plain(md).slice(0, 20_000));
  if (!parts.length) return;
  const run = ++token;
  now = id;
  tell();
  if (o.piper) return void piperRead(parts, run, Math.min(2, Math.max(0.5, o.rate || 1)), o.onError);
  const say = (voice?: SpeechSynthesisVoice): void => {
    if (run !== token) return;
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang;
      }
      u.rate = Math.min(2, Math.max(0.5, o.rate || 1));
      const end = (): void => {
        if (run !== token || i !== parts.length - 1) return;
        keep = [];
        now = null;
        tell();
      };
      u.onend = end;
      u.onerror = end;
      keep.push(u);
      window.speechSynthesis.speak(u);
    });
  };
  if (!o.voice) return say();
  void voices().then((list) => say(list.find((v) => v.voiceURI === o.voice)));
}
