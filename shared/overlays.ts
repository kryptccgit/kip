// Where the island, floating Kip and the thread dock can work at all.

/**
 * Under Wayland an app may not place its own window, keep it on top or read where the mouse is (Electron's typings say
 * so for setBounds, setAlwaysOnTop and getCursorScreenPoint), and these three need all of it: they would sit anywhere
 * and never take a click. `ozone` is the --ozone-platform switch: started with x11, the app runs through XWayland and they work.
 */
export function overlaysWorkOn(platform: string, env: Record<string, string | undefined>, ozone = ''): boolean {
  if (platform !== 'linux' || ozone === 'x11') return true;
  if (ozone === 'wayland') return false;
  if (env.XDG_SESSION_TYPE) return env.XDG_SESSION_TYPE !== 'wayland';
  return !env.WAYLAND_DISPLAY;
}
