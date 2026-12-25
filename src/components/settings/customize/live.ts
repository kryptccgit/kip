import { useMemo } from 'react';
import { create } from 'zustand';
import { cleanLook, type Look } from '@shared/look';
import { cleanCss, cleanShell, type Live, type OwnCss, type Shell } from '@shared/profile';
import { flushHomes } from '../../../home/useEdit';
import { useApp } from '../../../state/store';
import { applyLook } from '../../../lib/look';

// What the Customize page changes, between the press and the disk. A change shows at once, and a slider or a colour
// picker being dragged is saved at most every PACE ms, always ending on the last value. Changes build on the newest
// one, not on what is saved: two quick ones would each start from the same old copy and the second undo the first.
// Home screens are not in here: src/home/useEdit.ts does the same for them, editor and widgets included.

const PACE = 150;
const useDraft = create<{ live: Live }>(() => ({ live: {} }));
let timer: ReturnType<typeof setTimeout> | null = null;
let saving: Promise<void> | null = null;
/** The profile the draft belongs to. Swapped meanwhile: it is not the new one's. */
let owner: string | undefined;

const has = (l: Live): boolean => Object.keys(l).length > 0;
const inUse = (): string | undefined => useApp.getState().settings.profileId;

function push(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null;
  if (saving) return saving.then(() => (has(useDraft.getState().live) ? push() : undefined));
  const sent = useDraft.getState().live;
  if (!has(sent)) return Promise.resolve();
  if (owner !== inUse()) {
    useDraft.setState({ live: {} });
    return Promise.resolve();
  }
  const s = useApp.getState();
  saving = s
    .saveSettings(sent)
    .catch(() => {
      s.toast('warn', 'That could not be saved.');
      applyLook(useApp.getState().settings.look);
    })
    .then(() => {
      saving = null;
      // What moved on while this was being saved stays, and is saved next.
      const left = Object.fromEntries(Object.entries(useDraft.getState().live).filter(([k, v]) => sent[k as keyof Live] !== v)) as Live;
      useDraft.setState({ live: left });
      if (left.look) applyLook(left.look);
      if (has(left)) timer ??= setTimeout(() => void push(), PACE);
    });
  return saving;
}

/** Change live values. `more`: another one is likely in a moment (a drag), so it need not be saved yet. */
export function change(patch: Live, more = false): void {
  if (!has(useDraft.getState().live)) owner = inUse();
  useDraft.setState((d) => ({ live: { ...d.live, ...patch } }));
  if (patch.look) applyLook(patch.look);
  if (more) timer ??= setTimeout(() => void push(), PACE);
  else void push();
}
/** Save what is waiting, now. Before anything that swaps or copies a profile. */
export function settle(): Promise<void> {
  flushHomes();
  return push();
}

const now = <K extends keyof Live>(k: K): Live[K] => {
  const l = useDraft.getState().live;
  return k in l ? l[k] : useApp.getState().settings[k];
};
export const setLook = (patch: Partial<Look>, more = false): void => change({ look: cleanLook({ ...cleanLook(now('look')), ...patch }) }, more);
export const setShell = (patch: Partial<Shell>): void => change({ shell: cleanShell({ ...cleanShell(now('shell')), ...('sidebar' in patch ? { closed: undefined } : {}), ...patch }) });
export const setCss = (css: OwnCss): void => change({ css: cleanCss(css) });

/**
 * Taken before something slow (a file picked and copied, a notice with Undo) and asked after it: is the profile it was for
 * still in use? When not, the person is told `so` and nothing may be changed.
 */
export function sameProfile(): (so: string) => boolean {
  const at = (): string => inUse() ?? 'main';
  const was = at();
  return (so) => {
    if (at() === was) return true;
    useApp.getState().toast('warn', `You switched profile, so ${so}.`);
    return false;
  };
}

/** The look as it is this moment, what is not saved yet included. */
export const lookNow = (): Look => cleanLook(now('look'));

function useLive<K extends keyof Live, T>(k: K, clean: (raw: unknown) => T): T {
  const draft = useDraft((d) => d.live[k]);
  const saved = useApp((s) => s.settings[k]);
  const raw = draft ?? saved;
  return useMemo(() => clean(raw), [raw, clean]);
}
export const useLook = (): Look => useLive('look', cleanLook);
export const useShell = (): Shell => useLive('shell', cleanShell);
export const useCss = (): OwnCss => useLive('css', cleanCss);
