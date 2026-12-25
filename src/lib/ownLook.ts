import { cleanCss } from '@shared/profile';
import { useApp } from '../state/store';
import { sayInstead } from './customKeys';
import { applyLook, safeLook } from './look';
import { applyOwnCss, cssFailed, watchGuards } from './ownCss';

/**
 * The main window's look and the person's CSS, put on after every change of settings whichever way it came, and the way out
 * of both: the safe look, on Ctrl+Alt+0. The app also starts in it when asked to (#?safe), and after a start that the
 * person's CSS may have broken.
 */
export function ownLook(): void {
  const keys = window.krypt.platform === 'darwin' ? 'Cmd+Option+0' : 'Ctrl+Alt+0';
  const say = (why: string): void => {
    sayInstead('safe-look', 'warn', `${why} Nothing you saved has changed. ${keys} brings yours back.`, { label: 'Bring mine back', run: () => safeLook.getState().set(false) });
  };
  const put = (): void => {
    const { ready, settings } = useApp.getState();
    if (!ready) return;
    applyLook(settings.look);
    applyOwnCss(cleanCss(settings.css), safeLook.getState().on);
  };
  const asked = (): boolean => /[#?&]safe\b/.test(location.hash);
  const failed = cssFailed();
  const why = asked() ? 'Started with the app\u2019s own look.' : failed ? 'The app closed right after your CSS went on, so it started with its own look.' : '';
  if (why) safeLook.getState().set(true);
  // Asked for once, not at every load after it.
  const answered = (): void => {
    if (asked()) history.replaceState(null, '', location.pathname + location.search);
  };
  answered();
  // From the tray, with the page already here.
  window.addEventListener('hashchange', () => {
    if (!asked()) return;
    answered();
    safeLook.getState().set(true);
    say('The app\u2019s own look is on.');
  });

  let last = useApp.getState();
  useApp.subscribe((s) => {
    const was = last;
    last = s;
    if (s.settings.look !== was.settings.look || s.settings.css !== was.settings.css || s.ready !== was.ready) put();
    if (why && s.ready && !was.ready) say(why);
  });
  safeLook.subscribe(put);
  watchGuards((page) => {
    safeLook.getState().set(true);
    say(`Your CSS hid ${page ? 'the page' : 'something that waits on you'}, so the app\u2019s own look is on.`);
  });

  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.altKey || !(e.ctrlKey || e.metaKey) || e.shiftKey || (e.code !== 'Digit0' && e.code !== 'Numpad0')) return;
      // AltGr counts as Ctrl+Alt, and AltGr+0 types a bracket on some keyboards. A Mac says so of either Option key.
      if (window.krypt.platform !== 'darwin' && e.getModifierState('AltGraph')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      const on = !safeLook.getState().on;
      safeLook.getState().set(on);
      if (on) say('The app\u2019s own look is on.');
      else sayInstead('safe-look', 'ok', 'Your look is back.');
    },
    true,
  );
}
