import { useMemo } from 'react';
import { cleanLook, PLAIN, type Backdrop } from '@shared/look';
import { cleanHomes } from '@shared/profile';
import { useSafeLook } from '../../lib/look';
import { useApp } from '../../state/store';

/** The backdrop on screen and whose it is: the look's, or the home screen's or the threads' own while one is showing. */
export function useBackdropFrom(): { bg: Backdrop; from: string; home: boolean } {
  const look = useApp((s) => s.settings.look);
  const homes = useApp((s) => s.settings.homes);
  const profile = useApp((s) => s.settings.profileId);
  // The same test App.tsx uses to show the home screen.
  const home = useApp((s) => !s.activeThreadId && !s.showSettings && !s.showPlugins && !s.showAutomations && !s.showBrain);
  const thread = useApp((s) => !!s.activeThreadId && !s.showSettings && !s.showPlugins && !s.showAutomations && !s.showBrain);
  const safe = useSafeLook();
  return useMemo(() => {
    if (safe) return { bg: PLAIN, from: 'safe', home };
    if (home) {
      const { list, at } = cleanHomes(homes);
      const screen = list.find((h) => h.id === at);
      if (screen?.bg) return { bg: screen.bg, from: `${profile}:${at}`, home };
    }
    const l = cleanLook(look);
    if (thread && l.threadBg) return { bg: l.threadBg, from: `${profile}:threads`, home };
    return { bg: l.bg ?? PLAIN, from: `${profile}`, home };
  }, [look, homes, profile, home, thread, safe]);
}

/** The backdrop on screen: the home screen's own when that screen is showing and has one, else the look's. */
export const useBackdrop = (): Backdrop => useBackdropFrom().bg;
