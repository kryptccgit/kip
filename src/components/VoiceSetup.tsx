import { useEffect, useState } from 'react';
import { Check, Download, Mic } from 'lucide-react';
import { megabytes, PARAKEET_LANGS, useSpeechModel } from '../lib/speechmodel';
import { useApp } from '../state/store';
import { TopDialog } from './Loops';

/** Asks the thread on screen to start listening (its message box owns the microphone). It answers with preventDefault. */
export const TALK = 'krypt:talk';
/** "Use an ElevenLabs key instead" was pressed: Voice input opens with that choice and its key box. */
export const eleven = { wanted: false };

/** Parakeet's download: one button that says its size, how far it is, and what to do when it failed. Nothing is fetched before the press. */
export function GetParakeet({ done }: { done?: React.ReactNode }) {
  const m = useSpeechModel();
  if (!m) return null;
  if (m.status === 'downloading') {
    const pct = m.percent ?? 0;
    return (
      <div data-parakeet={m.status}>
        <div className="flex items-center gap-3 text-sm text-white/85">
          <span className="flex-1">Downloading {megabytes((m.size * pct) / 100)} of {megabytes(m.size)}</span>
          <button onClick={() => void window.krypt.speech.cancel()} className="krypt-btn-ghost rounded-lg border px-3 py-1.5 text-xs font-semibold text-white/80">
            Cancel
          </button>
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-krypt-gradient transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
      </div>
    );
  }
  if (m.installed) return <div data-parakeet="ready">{done ?? <span className="flex items-center gap-1.5 text-xs text-emerald-300/90"><Check className="h-3.5 w-3.5" /> On this computer</span>}</div>;
  return (
    <div data-parakeet="none">
      {m.error && <div className="mb-3 text-xs leading-relaxed text-amber-200/90">{m.error}</div>}
      <button data-parakeet-get onClick={() => void window.krypt.speech.get()} className="krypt-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white">
        <Download className="h-4 w-4" /> {m.error ? 'Try again' : 'Download Parakeet'} ({megabytes(m.size)})
      </button>
    </div>
  );
}

/** What the microphone opens before it can hear: Parakeet on this computer, one press away. */
export function VoiceSetup() {
  const show = useApp((s) => s.showVoice);
  const m = useSpeechModel();
  const lang = useApp((s) => (s.settings.voiceLanguage ?? '').toLowerCase());
  const [voice, setVoice] = useState<{ key: boolean; runtime: boolean; local: boolean } | null>(null);
  const [fetching, setFetching] = useState(false);
  // Opened by the microphone on Kip's island or floating Kip: what is said next is for Kip, not for the thread on screen.
  const [forKip, setForKip] = useState(false);
  useEffect(
    () =>
      window.krypt.onVoiceSetup(() => {
        setForKip(true);
        useApp.setState({ showVoice: true });
      }),
    [],
  );
  useEffect(() => {
    if (show) void window.krypt.voiceState().then(setVoice);
    else setForKip(false);
  }, [show]);
  // Closed while it downloads: say when the microphone is ready, or that it is not going to be.
  useEffect(() => {
    if (!m) return;
    if (m.status === 'downloading') return setFetching(true);
    if (!fetching) return;
    setFetching(false);
    if (show) return;
    if (m.installed) useApp.getState().toast('ok', 'Voice is ready. Press the microphone and talk.');
    else if (m.error) useApp.getState().toast('warn', m.error);
  }, [m, fetching, show]);
  if (!show) return null;
  const close = (): void => useApp.setState({ showVoice: false });
  const settings = (): void => {
    close();
    // A key saved before is used from now on; the page would show ElevenLabs picked either way.
    if (voice?.key) void useApp.getState().saveSettings({ dictationLocal: false });
    eleven.wanted = true;
    useApp.getState().openSettings('general');
    // After: opening Settings clears it.
    useApp.setState({ settingsFind: 'Voice input' });
  };
  const off = !!m?.installed && !!voice && !voice.local;
  return (
    <TopDialog title="Talk instead of type" close={close} width={460}>
      {voice && !voice.runtime ? (
        <p className="text-sm leading-relaxed text-white/75">Parakeet does not run on this computer yet. Offline dictation under Plugins can use whisper.cpp, or add an ElevenLabs key in Settings.</p>
      ) : (
        <>
          <p className="text-sm leading-relaxed text-white/75">
            Parakeet turns your speech into text on this computer. Free, no key, and no sound leaves it. It is one download of {megabytes(m?.size ?? 672_000_000)}, and takes the same on disk.
          </p>
          <p className="mt-2 text-xs leading-relaxed text-white/50">It knows 25 European languages, English included, and works out which one you speak.</p>
          {lang && !PARAKEET_LANGS.includes(lang.slice(0, 2)) && <p className="mt-2 text-xs text-amber-200/90">Your voice language in Settings is &quot;{lang}&quot;, which Parakeet does not know.</p>}
          <div className="mt-5">
            <GetParakeet
              done={
                <button
                  data-voice-talk
                  onClick={() => {
                    const go = (): void => {
                      close();
                      // True when no message box took it: none is on screen here.
                      if (forKip || window.dispatchEvent(new Event(TALK, { cancelable: true }))) useApp.getState().toast('ok', 'Voice is ready. Press the microphone and talk.');
                    };
                    if (off) void useApp.getState().saveSettings({ dictationLocal: true, dictationEngine: 'parakeet' }).then(go);
                    else go();
                  }}
                  className="krypt-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white"
                >
                  {forKip ? <><Check className="h-4 w-4" /> Ready. Done</> : <><Mic className="h-4 w-4" /> Ready. Start talking</>}
                </button>
              }
            />
          </div>
        </>
      )}
      <button onClick={settings} className="mt-5 text-xs text-white/45 underline decoration-white/20 underline-offset-2 hover:text-white">
        Use an ElevenLabs key instead
      </button>
    </TopDialog>
  );
}
