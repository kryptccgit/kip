import { useEffect, useState } from 'react';
import type { CenterStatus } from '@shared/types';
import { CENTER_KEYS, centerKey, centerKeyText } from '@shared/center';
import { floatSize } from '@shared/float';
import { useApp } from '../../state/store';
import { islandKey } from '../../lib/keys';
import { GlassSegmented } from '../glass/GlassSegmented';
import { Toggle } from '../ui';
import { BTN, Heading, Row } from './parts';

// The Overlays page: the four things the app draws over the rest of the screen, in one place. Kip's island along
// the top, floating Kip wherever he was dropped, the thread dock on an edge, and the command center in the middle. The picture at the top is the screen:
// each shape is where that overlay sits, lit while it is on, and a click turns it on or off.

const cls = (...c: Array<string | false | null | undefined>): string => c.filter(Boolean).join(' ');
const MAC = /Mac/i.test(navigator.platform);

function Shape({ on, label, className, onClick, disabled }: { on: boolean; label: string; className: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={disabled ? `${label}: does not work on this screen.` : `${label}: ${on ? 'on' : 'off'}. Click to turn it ${on ? 'off' : 'on'}.`}
      className={cls('absolute flex items-center justify-center rounded-lg border text-[10px] font-semibold uppercase tracking-[0.14em] transition', on ? 'border-krypt-purple/60 bg-krypt-purple/15 text-white' : 'border-dashed border-white/15 text-white/35 hover:border-white/30 hover:text-white/60', className)}
    >
      {label}
    </button>
  );
}

export function OverlaysTab() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const [st, setSt] = useState<CenterStatus | null>(null);
  const centerOn = settings.center !== false;
  const key = centerKey(settings.centerKey);
  // Main takes the shortcut when the setting is saved: ask what came of it a moment later.
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => void window.krypt.center.status().then((x) => live && setSt(x)), 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [centerOn, key]);
  const left = settings.dockSide === 'left';
  const [works, setWorks] = useState(true);
  useEffect(() => void window.krypt.overlaysWork().then(setWorks), []);
  // What was chosen stays saved: it counts again in a session that can show it.
  const islandOn = works && settings.island;
  const dockOn = works && !!settings.dock;
  const floatOn = works && !!settings.float;

  return (
    <>
      {!works && (
        <div data-overlays-wayland className="mx-auto mb-4 max-w-[720px] text-sm leading-relaxed text-amber-200/90">
          The island, floating Kip and the thread dock don&apos;t work here. This desktop runs on Wayland, which does not let an app place its own windows. They work if you pick an X11 (Xorg) session when you sign in, if your system has one. The command center below is its own window.
        </div>
      )}
      <div data-overlays-screen className="glass-card relative mx-auto aspect-[16/8] w-full max-w-[720px] overflow-hidden rounded-2xl">
        <div className="absolute inset-x-0 bottom-0 h-[7%] border-t border-white/[0.06] bg-white/[0.02]" />
        <Shape on={islandOn} disabled={!works} label="Island" className="left-1/2 top-0 h-[13%] w-[26%] -translate-x-1/2 rounded-t-none border-t-0" onClick={() => void save({ island: !settings.island })} />
        <Shape on={dockOn} disabled={!works} label="Dock" className={cls('top-[20%] h-[54%] w-[8%] [writing-mode:vertical-rl]', left ? 'left-0 rounded-l-none border-l-0' : 'right-0 rounded-r-none border-r-0')} onClick={() => void save({ dock: !settings.dock })} />
        <button
          data-float-shape
          onClick={() => void save({ float: !settings.float })}
          disabled={!works}
          aria-label="Floating Kip"
          title={works ? `Floating Kip: ${floatOn ? 'on' : 'off'}. Click to turn it ${floatOn ? 'off' : 'on'}.` : 'Floating Kip: does not work on this screen.'}
          className={cls('absolute bottom-[12%] h-[15%] transition', left ? 'right-[4%]' : 'left-[4%]', floatOn ? '' : 'opacity-35 grayscale hover:opacity-70')}
        >
          <img src="./kip.png" alt="" className="h-full" />
        </button>
        <Shape on={centerOn} label="Command center" className="left-1/2 top-[30%] h-[36%] w-[40%] -translate-x-1/2" onClick={() => void save({ center: !centerOn })} />
      </div>

      {works && (<>
      <Heading note={`Kip at the top of the screen: what your threads are doing, approvals you can answer there, and Kip to ask. ${islandKey(MAC)} opens it from anywhere.`}>Kip&apos;s island</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Show the island" hint="Its own arrow button tucks it away; the tray turns it off too.">
          <Toggle on={settings.island} onChange={(v) => void save({ island: v })} />
        </Row>
        {settings.island && (
          <Row label="Hide the island until needed" hint="Out of sight until you touch the top center of the screen with the mouse; click the notch to open it. It still shows when a thread needs you.">
            <Toggle on={settings.islandAutoHide} onChange={(v) => void save({ islandAutoHide: v })} />
          </Row>
        )}
      </div>

      <Heading note={`Kip's head on your desktop, on top of everything. Click him to text him and answer approvals, drag him anywhere, right-click to hide him. Use him with the island or in place of it: with the island off, ${islandKey(MAC)} opens his chat.`}>Floating Kip</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Show floating Kip" hint={settings.float && settings.island ? 'The island is on too. Turn it off above if you only want him.' : undefined}>
          <Toggle on={!!settings.float} onChange={(v) => void save({ float: v })} />
        </Row>
        {settings.float && (
          <Row label="Size">
            <GlassSegmented
              size="xs"
              value={floatSize(settings.floatSize)}
              onChange={(v) => void save({ floatSize: v })}
              options={[
                { value: 'small', label: 'Small' },
                { value: 'medium', label: 'Medium' },
                { value: 'large', label: 'Large' },
              ]}
            />
          </Row>
        )}
      </div>

      <Heading note="A slim strip on the edge of the screen with a tile per thread: pinned ones, and any that work, wait on you or just finished. The mouse on it shows what each is doing and lets you answer approvals; a click opens the thread.">Thread dock</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Show the dock">
          <Toggle on={!!settings.dock} onChange={(v) => void save({ dock: v })} />
        </Row>
        {settings.dock && (
          <>
            <Row label="Dock side" hint="Which edge of the main screen it sits on.">
              <GlassSegmented
                size="xs"
                value={left ? 'left' : 'right'}
                onChange={(v) => void save({ dockSide: v })}
                options={[
                  { value: 'left', label: 'Left' },
                  { value: 'right', label: 'Right' },
                ]}
              />
            </Row>
            <Row label="Hide the dock until needed" hint="Out of sight just off the edge until the mouse touches it (the dock's own arrow button tucks it away). It still comes out when a thread needs you.">
              <Toggle on={!!settings.dockAutoHide} onChange={(v) => void save({ dockAutoHide: v })} />
            </Row>
          </>
        )}
      </div>

      </>)}

      <Heading note="A box in the middle of whichever screen the mouse is on, from anywhere on the computer: what waits on you, the threads that are doing something, and one line to find a thread or ask Kip. The same shortcut, Esc, or a click anywhere else puts it away.">
        Command center
      </Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Command center shortcut" hint="While this is on, the app holds the shortcut below on the whole computer. Off, it holds nothing.">
          <Toggle on={centerOn} onChange={(v) => void save({ center: v })} />
        </Row>
        {centerOn && (
          <Row
            label="Shortcut"
            hint={st?.taken && st.key === key ? `Another program holds ${centerKeyText(key, MAC)}, so it does nothing here. Pick another.` : 'Pick one no other program of yours uses.'}
          >
            <div className="flex items-center gap-2">
              <select aria-label="The command center's shortcut" className="input py-1.5 text-xs" value={key} onChange={(e) => void save({ centerKey: e.target.value })}>
                {CENTER_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {centerKeyText(k, MAC)}
                  </option>
                ))}
              </select>
              <button className={`${BTN} shrink-0 whitespace-nowrap`} onClick={() => void window.krypt.center.show()}>
                Open it now
              </button>
            </div>
          </Row>
        )}
      </div>
    </>
  );
}
