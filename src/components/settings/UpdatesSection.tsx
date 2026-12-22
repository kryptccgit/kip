import { useEffect, useState } from 'react';
import type { UpdateState } from '@shared/types';
import { updateLine } from '../../lib/updates';
import { useApp } from '../../state/store';
import { Toggle } from '../ui';
import { LogsSection } from './LogsSection';
import { BTN, BTN_PRIMARY, Row } from './parts';

// Settings, General: the version and updates, then the log. The two rows are on the Simple page as well.

/** The heading, for the note that says an update is waiting (App.tsx). */
export const UPDATES_HEADING = 'Version and updates';

export function UpdateRows() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const version = useApp((s) => s.version);
  const [u, setU] = useState<UpdateState | null>(null);
  useEffect(() => {
    void window.krypt.updates().then(setU);
    return window.krypt.onUpdates(setU);
  }, []);
  const running = useApp((s) => Object.values(s.views).some((v) => v.running));
  return (
    <>
      <Row label={`Kip Agent ${version}`} hint={u ? updateLine(u, window.krypt.platform) : undefined}>
        <div className="flex items-center gap-2">
          {u?.status === 'available' && u.canInstall !== false && (
            <button className={BTN_PRIMARY} onClick={() => void window.krypt.downloadUpdate().then(setU)}>
              Download
            </button>
          )}
          {u?.status === 'available' && u.canInstall === false && window.krypt.platform === 'linux' && (
            <button className={BTN_PRIMARY} onClick={() => void window.krypt.openExternal(u.page ?? 'https://krypt.cc/kip')}>
              Open the download page
            </button>
          )}
          {u?.status === 'ready' && (
            <button className={BTN_PRIMARY} title={running ? 'A thread is working: restarting stops it.' : undefined} onClick={() => void window.krypt.installUpdate()}>
              {running ? 'Install anyway' : 'Install'}
            </button>
          )}
          <button className={BTN} disabled={!u?.feed || u.status === 'checking' || u.status === 'downloading'} onClick={() => void window.krypt.checkUpdates().then(setU)}>
            Check now
          </button>
        </div>
      </Row>
      <Row label="Update automatically" hint="Looks at Kip’s releases on GitHub and at krypt.cc/kip a little after start and every six hours, and downloads a newer installer (on Linux it only tells you). It installs only when you press Install. Off: only when you press Check now.">
        <Toggle on={settings.autoUpdate !== false} onChange={(v) => void save({ autoUpdate: v })} />
      </Row>
    </>
  );
}

export function UpdatesSection() {
  return (
    <>
      <div className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-krypt-muted">{UPDATES_HEADING}</div>
      <div className="divide-y divide-white/[0.06]">
        <UpdateRows />
      </div>
      <LogsSection />
    </>
  );
}
