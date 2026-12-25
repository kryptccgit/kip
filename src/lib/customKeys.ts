import { useEffect } from 'react';
import { profilesOf } from '@shared/profile';
import { goHome, stepHome } from '../home/useEdit';
import { useApp } from '../state/store';
import { settle } from '../components/settings/customize/live';
import { closeLooks, modalInFront } from './front';
import { matchKey } from './keys';

// The shortcuts for customizing, and what they do: the palette's own lines call the same functions.

/** A page's fields save when they lose focus, and a page taken away by a key never gives them that. */
const leaveField = (): void => (document.activeElement as HTMLElement | null)?.blur();

/** Put a profile in use. What is still being dragged on the Customize page is saved into the one before first. */
export async function wearProfile(id: string): Promise<boolean> {
  await settle();
  return useApp.getState().doProfile({ op: 'use', id });
}

const said = new Map<string, number>();
/** A notice that takes the place of the last one on the same thing: a shortcut pressed again and again would fill the side. */
export function sayInstead(about: string, ...notice: Parameters<ReturnType<typeof useApp.getState>['toast']>): void {
  const s = useApp.getState();
  s.dismiss(said.get(about) ?? 0);
  s.toast(...notice);
  said.set(about, useApp.getState().toasts.at(-1)?.id ?? 0);
}

export async function nextProfile(): Promise<void> {
  const s = useApp.getState();
  const { list, at } = profilesOf(s.settings);
  if (list.length < 2) return sayInstead('profile', 'ok', 'You have one profile. Make another and this swaps between them.', { label: 'Customize', run: () => useApp.getState().openSettings('appearance') });
  const p = list[(list.findIndex((x) => x.id === at) + 1) % list.length];
  if (await wearProfile(p.id)) sayInstead('profile', 'ok', `Profile: ${p.name}`);
}

/** The home screen in the main pane, on this home or the one after the one in use. */
export async function showHome(to: string | 'next'): Promise<void> {
  leaveField();
  if (to === 'next') stepHome(1);
  else goHome(to);
  useApp.setState({ showSettings: false, showPlugins: false, showAutomations: false, showBrain: false });
  await useApp.getState().selectThread(null);
}

/** The next profile and arranging the home screen, wherever the focus is. The palette calls this: it is always there. */
export function useCustomKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.repeat || modalInFront()) return;
      const s = useApp.getState();
      const keys = s.settings.keys;
      if (matchKey(e, 'nextProfile', keys)) {
        e.preventDefault();
        void nextProfile();
      } else if (matchKey(e, 'editHome', keys)) {
        e.preventDefault();
        closeLooks();
        leaveField();
        s.setEditHome(!s.editHome);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
