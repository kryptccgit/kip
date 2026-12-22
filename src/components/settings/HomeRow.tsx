import { useEffect, useState } from 'react';
import { BTN, Row } from './parts';

// Settings, General: the Kip Agent folder (store.homeDir), where threads without a project and Kip keep their files.

export function HomeRow() {
  const [home, setHome] = useState<{ path: string; kip: string } | null>(null);
  useEffect(() => void window.krypt.home().then(setHome), []);
  const apart = home && !home.kip.startsWith(home.path);
  return (
    <Row
      label="Kip folder"
      hint={`${home?.path ?? '…'}. Threads without a project keep their files here, each in a folder of its own, and so does Kip.${apart ? ` Kip has begun a conversation, so his stay in ${home.kip}.` : ''} A change is for new threads: nothing already made is moved.`}
    >
      <div className="flex items-center gap-2">
        <button className={BTN} onClick={() => void window.krypt.openHome()}>
          Open
        </button>
        <button className={BTN} onClick={() => void window.krypt.pickHome().then(setHome)}>
          Change
        </button>
      </div>
    </Row>
  );
}
