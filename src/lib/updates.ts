import type { UpdateState } from '@shared/types';

// What the window says about an update, for each system. Pure, so it can be tested.

const OPEN_ANYWAY = 'If macOS blocks the new copy, allow it once more in System Settings, Privacy & Security, Open Anyway.';

/** The line under the version in Settings. */
export function updateLine(s: UpdateState, platform: string): string {
  if (!s.feed) return 'A development build checks nothing. Installed copies look at Kip’s releases on GitHub and at krypt.cc/kip.';
  switch (s.status) {
    case 'checking':
      return 'Checking…';
    case 'current':
      return `You have the newest version${s.checkedAt ? ` (checked ${new Date(s.checkedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })})` : ''}.`;
    case 'available':
      if (s.canInstall !== false) return `Version ${s.version} is out.`;
      // The app does not replace an AppImage itself.
      if (platform === 'linux') return `Version ${s.version} is out. Download the new AppImage and use it in place of this one.`;
      return `Version ${s.version} is out. There is no installer for this computer at ${(s.page ?? 'krypt.cc/kip').replace(/^https:\/\//, '')} yet.`;
    case 'downloading':
      return `Downloading ${s.version ?? 'the update'}${s.percent ? `: ${s.percent}%` : '…'}`;
    case 'ready':
      if (platform === 'darwin') return `Version ${s.version} is downloaded. Install closes Kip and opens the disk image: drag Kip Agent onto Applications and choose Replace. ${OPEN_ANYWAY}`;
      return `Version ${s.version} is downloaded. Install closes Kip and runs the installer.`;
    case 'error':
      // A download or an install that failed says so itself.
      return /^(Download failed|Could not open|That download)/.test(s.error ?? '') ? s.error! : `Could not check: ${s.error ?? 'unknown error'}`;
    default:
      return 'Not checked yet.';
  }
}

/** What to tell the person without being asked, or null: only when there is something they can do about it. */
export function updateNews(s: UpdateState, platform: string): string | null {
  if (!s.version) return null;
  if (s.status === 'ready') return `Kip ${s.version} is ready to install.`;
  if (s.status === 'available' && s.canInstall === false && platform === 'linux') return `Kip ${s.version} is out.`;
  return null;
}
