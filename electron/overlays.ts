import { app, type BrowserWindow } from 'electron';
import { overlaysWorkOn } from '../shared/overlays';

// What the island, floating Kip, the dock and the command center share.

/** The island, floating Kip and the dock. The command center is an ordinary focused window and does not ask. */
export const overlaysWork = (): boolean => overlaysWorkOn(process.platform, process.env, app.commandLine.getSwitchValue('ozone-platform'));

/**
 * On every desktop, over full-screen apps where the system allows it. Without skipTransformProcessType, macOS turns the
 * whole app into one with no Dock icon, no Cmd+Tab entry and no menu bar as soon as one overlay is made.
 */
export const onEveryDesktop = (win: BrowserWindow): void => win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
