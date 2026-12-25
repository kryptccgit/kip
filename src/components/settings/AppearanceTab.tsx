import { useEffect, useLayoutEffect, useRef } from 'react';
import { safeLook, useSafeLook } from '../../lib/look';
import { useApp } from '../../state/store';
import { GlassSegmented } from '../glass/GlassSegmented';
import { BackdropTab } from './customize/BackdropTab';
import { ColoursTab } from './customize/ColoursTab';
import { CssTab } from './customize/CssTab';
import { tabWith } from './customize/find';
import { HomesTab } from './customize/HomesTab';
import { LayoutTab } from './customize/LayoutTab';
import { MotionTab } from './customize/MotionTab';
import { ProfilesTab } from './customize/ProfilesTab';
import { TABS, useCustomizeTab, type CustomizeTab } from './customize/tabs';
import { TextTab } from './customize/TextTab';
import { BTN } from './parts';

const PAGE: Record<CustomizeTab, () => JSX.Element> = { profiles: ProfilesTab, backdrop: BackdropTab, colours: ColoursTab, layout: LayoutTab, homes: HomesTab, text: TextTab, motion: MotionTab, css: CssTab };

/** Settings, Customize (the page id is still `appearance`): how the app looks and is laid out, applied as it is picked. */
export function AppearanceTab() {
  const tab = useCustomizeTab((s) => s.tab);
  const find = useApp((s) => s.settingsFind);
  const safe = useSafeLook();
  const top = useRef<HTMLDivElement>(null);
  // A search result names words on one of the tabs: that one opens, before HubPage looks for them to scroll to.
  useLayoutEffect(() => {
    const at = find && tabWith(find, useCustomizeTab.getState().tab);
    if (at) useCustomizeTab.setState({ tab: at });
  }, [find]);
  // Each tab starts at its top, however far down the last one was.
  useEffect(() => {
    const page = top.current?.closest('[data-hub-scroll]');
    if (page) page.scrollTop = 0;
  }, [tab]);
  const Page = PAGE[tab];
  return (
    <div ref={top}>
      {/* In reach however long the page is. Solid behind the track, which lets through what scrolls under it. */}
      <div className="sticky top-0 z-[5] mb-6 w-fit max-w-full rounded-xl bg-krypt-panel">
        <GlassSegmented wrap value={tab} onChange={(v) => useCustomizeTab.setState({ tab: v })} options={TABS} />
      </div>
      {safe && (
        <div role="status" data-guard className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100">
          <span className="min-w-[220px] flex-1">The standard look is on, so nothing you change here shows yet. It is saved all the same.</span>
          <button className={BTN} onClick={() => safeLook.getState().set(false)}>
            Bring mine back
          </button>
        </div>
      )}
      <Page />
    </div>
  );
}
