import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronDown, Loader2, MonitorUp, Plus, ShieldCheck } from 'lucide-react';
import { deskReach } from '@shared/desk';
import { startsOnAuto } from '@shared/agentTiers';
import { autoRunsOn } from '@shared/tune';
import { KIP, MODES, type PermissionMode } from '@shared/types';
import { useApp } from '../state/store';
import { hold } from '../lib/hold';
import { claudeAccountNow } from './SimpleStart';
import { anyAi } from '../lib/begin';
import { HOME_BOX as HOME, keepDraft, rememberSent, savedDrafts } from '../lib/drafts';
import { modelGroups, parsePick, threadPick } from '../lib/models';
import { lastScratch } from '../lib/newThread';
import { modelNotes, simpleGroups, simpleModes, useSimple } from '../lib/simple';
import { FolderPick } from './FolderPick';
import { AUTO, ModelMenu } from './ModelMenu';

// The message box on the home screen: type a task, pick
// where it runs, the model and how much it may do, and it starts a thread. Until something is picked they are the
// defaults new threads have; a pick here never changes those (Settings does).

/** What is typed here, kept while another page is open and over a restart. */
let kept = savedDrafts().find((d) => d.tid === HOME)?.text ?? '';

/** The model and access picked here, kept until the app closes. Unset: what new threads start with in Settings. */
let keptModel: string | null = null;
let keptMode: PermissionMode | null = null;
hold(() => !!(keptModel || keptMode));

/** Home's own model and access: Settings' defaults until something is picked, and only for threads started here. */
function useStart(): { menu: Parameters<typeof ModelMenu>[0]; mode: PermissionMode; setMode: (m: PermissionMode) => void; agent?: string; /** What the thread starts on. */ pid: string; /** The AIs that share new work, when that decides instead. */ among: string[]; apply: (tid: string) => Promise<string | null> } {
  const s = useApp((x) => x.settings);
  const providers = useApp((x) => x.providers);
  const simple = useSimple();
  const [pickedModel, setModel] = useState(keptModel);
  const [pickedMode, setPickedMode] = useState(keptMode);
  const on = !!s.routing.enabled;
  // Nothing picked here: the new thread starts on whichever of these has room (electron/spread.ts).
  const among = s.share?.on ? providers.filter((p) => p.enabled && s.share!.ais.includes(p.id)).map((p) => p.name).sort((a, b) => a.localeCompare(b)) : [];
  const def = providers.find((p) => p.id === s.defaultProvider && p.enabled) ?? providers.find((p) => p.id === 'claude');
  const defValue = threadPick({ provider: def?.id ?? 'claude', model: def?.id === s.defaultProvider ? s.defaultModel : '' }, providers);
  const defAuto = startsOnAuto(s, def);
  const all = modelGroups(providers, { current: parsePick(defValue) });
  // A pick whose service was switched off since goes back to the default.
  const picked = pickedModel === AUTO ? (on ? AUTO : null) : pickedModel && all.some((g) => g.options.some((o) => o.value === pickedModel)) ? pickedModel : null;
  const auto = picked ? picked === AUTO : defAuto;
  const value = picked && picked !== AUTO ? picked : defValue;
  const prov = providers.find((p) => p.id === parsePick(value).pid);
  // An agent starts on the default: what was picked here for another AI is not given to it (`apply`).
  const mode = (prov?.kind === 'acp' ? null : pickedMode) ?? s.defaultMode;
  return {
    menu: { value, groups: simple ? simpleGroups(all, value, modelNotes(s, providers)) : all, onChange: (v) => setModel((keptModel = v)), auto: { on: auto, label: autoRunsOn(s, providers, def?.id) || undefined } },
    mode,
    setMode: (m) => setPickedMode((keptMode = m)),
    // On Auto too: an agent keeps its own access modes, so a pick made here would be dropped without a word.
    agent: prov?.kind === 'acp' ? prov.name : undefined,
    pid: prov?.id ?? 'claude',
    among: !picked && among.length > 1 ? among : [],
    apply: async (tid) => {
      const K = window.krypt;
      if (picked === AUTO) await K.setAuto(tid, true);
      else if (picked) {
        await K.setAuto(tid, false);
        const { pid, model } = parsePick(picked);
        const err = await K.setProvider(tid, pid, model);
        if (err) return err;
      }
      const at = useApp.getState().threads.find((t) => t.id === tid)?.provider ?? prov?.id;
      if (pickedMode && providers.find((p) => p.id === at)?.kind !== 'acp') await K.setMode(tid, pickedMode);
      return null;
    },
  };
}

/** Nothing on this computer can answer yet. Read when asked: the sign-in may just have been. */
const noAi = (s: ReturnType<typeof useApp.getState>): boolean => !anyAi(s.providers, s.claudeFound || !!s.settings.claudePath);

export function HomeAsk() {
  // No model is named as if it were ready, and Send opens the setup with the words left in the box.
  const none = useApp(noAi);
  const setUp = (): void => useApp.getState().setShowOnboarding(true);
  const all = useApp((s) => s.projects);
  const threads = useApp((s) => s.threads);
  const projects = all.filter((p) => !p.scratch && !p.scan);
  const [text, setText] = useState(kept);
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Handed over with the message: one thread, taken back as always. With "pick a window" on, the thread's own button asks which.
  const canDesk = useApp((s) => deskReach(s.settings, window.krypt.platform) !== 'off' && !s.settings.desktopOneWindow);
  const [deskOn, setDesk] = useState(false);
  const desk = canDesk && deskOn;
  const box = useRef<HTMLTextAreaElement>(null);
  // The box opens focused with what was left in it: the cursor goes behind that, not in front.
  useEffect(() => box.current?.setSelectionRange(kept.length, kept.length), []);
  // The setup guide covers Home and takes the focus: give it back when the guide goes.
  const guide = useApp((s) => s.showOnboarding);
  useEffect(() => {
    if (!guide && !document.querySelector('[aria-modal="true"]')) box.current?.focus();
  }, [guide]);
  const start = useStart();
  const simple = useSimple();
  const modes = simple ? simpleModes(start.mode) : MODES;
  useEffect(() => {
    kept = text;
    keepDraft(HOME, text);
  }, [text]);
  // The project worked in last, unless the person picks one here.
  const lastUsed = threads.filter((t) => t.projectId !== KIP && !t.side).sort((a, b) => b.updatedAt - a.updatedAt).find((t) => projects.some((p) => p.id === t.projectId))?.projectId;
  const pid = picked ?? lastUsed ?? projects.at(-1)?.id ?? '';
  // No project: the message starts in a new empty folder, where nothing made in an earlier chat can be seen.
  const before = pid ? undefined : lastScratch(threads, all);
  const goOn = async (tid: string): Promise<void> => {
    const body = text.trim();
    const s = useApp.getState();
    await s.selectThread(tid);
    // Gone since: the words stay here.
    if (!body || useApp.getState().activeThreadId !== tid) return;
    kept = '';
    keepDraft(HOME, '');
    s.setDraft(tid, body, true);
  };

  const go = async (): Promise<void> => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    const s = useApp.getState();
    const before = s.activeThreadId;
    try {
      // The first look at Claude's sign-in takes a moment: here, while the words are still in sight. Kept after that.
      if (start.pid === 'claude' && !start.among.length) await claudeAccountNow();
      if (noAi(useApp.getState())) {
        setBusy(false);
        return setUp();
      }
      await (pid ? s.newThread(pid) : s.newScratch());
      const now = useApp.getState();
      const tid = now.activeThreadId;
      if (!tid || tid === before) throw new Error('The thread did not start.');
      const err = await start.apply(tid);
      if (err) now.toast('warn', err);
      kept = '';
      keepDraft(HOME, '');
      // A /command belongs to the thread's own box, and a thread on Claude with nobody signed in would only fail:
      // both get the words in their box instead, with the way to fix it above it.
      const meta = useApp.getState().threads.find((t) => t.id === tid);
      // `claudeOut` is only known once something has read the sign-in, so ask; a reading that failed doesn't hold the task up.
      const acct = (meta?.provider ?? 'claude') === 'claude' ? await claudeAccountNow() : null;
      if (err || body.startsWith('/') || (acct && !acct.signedIn && !acct.error)) return now.setDraft(tid, body);
      if (desk) {
        const no = await window.krypt.desktop.arm(tid);
        if (no) now.toast('warn', no);
      }
      rememberSent(tid, body);
      await window.krypt.send(tid, body);
    } catch (e) {
      setBusy(false);
      useApp.getState().toast('error', (e as Error).message);
    }
  };

  return (
    <div data-home-ask className="no-drag mt-6 rounded-2xl border border-white/[0.12] bg-black/30 p-3 transition focus-within:border-krypt-purple/50">
      <textarea
        ref={box}
        value={text}
        rows={3}
        autoFocus
        aria-label="What should it do?"
        placeholder="Describe a task: build a page, fix a bug, explain this code…"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void go();
          }
        }}
        className="block max-h-[220px] w-full resize-none bg-transparent px-2 py-1.5 text-[15px] leading-relaxed text-white outline-none placeholder:text-white/45"
      />
      <div className="mt-2 flex items-end gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <FolderPick value={pid} onPick={setPicked} />
          {none ? (
            <button data-home-no-ai onClick={setUp} className="flex h-8 items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 px-2.5 text-xs font-semibold text-amber-100 hover:bg-amber-500/20" title="Kip needs an AI to answer you. Free ones need no account.">
              <Plus className="h-3.5 w-3.5 shrink-0" /> No AI yet. Set one up first
            </button>
          ) : (
            <ModelMenu {...start.menu} title="Model for this thread" />
          )}
          {none ? null : start.agent && simple ? (
            <span data-home-access className="flex h-8 items-center gap-1.5 px-1 text-xs text-white/60" title={`From Settings, "How careful it is". ${start.agent} starts in the closest mode of its own, and you can change it in the thread once it starts.`}>
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-krypt-muted" />
              {modes.find((m) => m.id === start.mode)?.label}
            </span>
          ) : start.agent ? (
            <span className="px-1 text-xs text-white/50" title={`${start.agent} has its own access modes. They show in the thread once it starts.`}>
              {start.agent}&apos;s own access
            </span>
          ) : (
            <label className="glass-chip relative flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-white/85 focus-within:border-krypt-purple/60 hover:text-white" title={modes.find((m) => m.id === start.mode)?.note}>
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-krypt-muted" />
              {modes.find((m) => m.id === start.mode)?.label}
              <ChevronDown className="h-3 w-3 shrink-0 text-krypt-muted" />
              <select aria-label="How much it may do" value={start.mode} onChange={(e) => start.setMode(e.target.value as PermissionMode)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0">
                {modes.map((m) => (
                  <option key={m.id} value={m.id} className="bg-krypt-panel">
                    {m.label}
                  </option>
                ))}
              </select>
            </label>
          )}
          {canDesk && !none && (
            <button
              data-home-desk
              aria-pressed={desk}
              onClick={() => setDesk(!deskOn)}
              title="Hands this thread your computer: it works in your open apps in the background while you go on. Ctrl+Alt+End takes it back."
              className={`glass-chip flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold ${desk ? 'border-krypt-purple/60 bg-krypt-purple/25 text-white' : 'text-white/60 hover:text-white'}`}
            >
              <MonitorUp className="h-3.5 w-3.5 shrink-0" /> Use my computer
            </button>
          )}
        </div>
        <button onClick={() => void go()} disabled={!text.trim() || busy} title={none ? 'Set up an AI first (your text stays here)' : 'Start (Enter)'} aria-label="Start" className="krypt-btn-primary flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white disabled:opacity-35">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
        </button>
      </div>
      {!none && start.among.length > 0 && (
        <div data-home-share className="mt-2 px-2 text-xs text-white/50">
          Starts on whichever has room: {start.among.slice(0, -1).join(', ')} or {start.among.at(-1)}. Pick a model above to choose yourself.
        </div>
      )}
      {before && (
        <div data-home-new className="mt-2 flex flex-wrap items-center gap-x-1.5 px-2 text-xs text-white/50">
          <span>This starts a new chat in an empty folder.</span>
          <button onClick={() => void goOn(before.id)} disabled={busy} title="Opens that chat, with the files it made. What you typed goes in its message box." className="min-w-0 max-w-full truncate font-semibold text-white/80 underline decoration-white/25 underline-offset-2 hover:text-white disabled:opacity-50">
            Go on in &quot;{before.title || 'New thread'}&quot; instead
          </button>
        </div>
      )}
    </div>
  );
}
