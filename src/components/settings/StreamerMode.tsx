import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../state/store';
import { keyLabel } from '../../lib/keys';
import { Toggle } from '../ui';

// A change here draws the whole window again (main.tsx): the page goes back to where the person was.
let here = false;

/** Streamer mode: the switch, whether money is hidden too, and words of the person's own. In Simple and in General. */
export function StreamerMode() {
  const settings = useApp((s) => s.settings);
  const saveSettings = useApp((s) => s.saveSettings);
  const save = (patch: Parameters<typeof saveSettings>[0]): Promise<void> => {
    here = true;
    return saveSettings(patch);
  };
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!here) return;
    here = false;
    const back = (): void => box.current?.scrollIntoView({ block: 'center' });
    back();
    // Once more when the cards above have loaded and pushed it down.
    const t = [setTimeout(back, 250), setTimeout(back, 800)];
    return () => t.forEach(clearTimeout);
  }, []);
  const [words, setWords] = useState(settings.shareWords ?? '');
  const key = keyLabel('streamer', settings.keys, window.krypt.platform === 'darwin');
  return (
    <div ref={box} id="streamer-mode" className="py-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-sm font-semibold text-white">Streamer mode</div>
          <div className="mt-0.5 text-xs leading-relaxed text-white/50">
            For streaming or recording. Hides your computer&apos;s user name, your name, mail, network addresses and keys everywhere in Kip, the terminal too. Your agents still get the real text.{key ? ` ${key} turns it on or off.` : ''}
          </div>
        </div>
        <Toggle on={!!settings.screenShare} onChange={(v) => void save({ screenShare: v })} />
      </div>
      {settings.screenShare && (
        <div className="mt-3 space-y-3 border-l border-white/10 pl-4">
          <div className="flex items-center justify-between gap-4">
            <div className="text-xs text-white/70">Hide dollar figures too</div>
            <Toggle on={!settings.shareMoney} onChange={(v) => void save({ shareMoney: !v })} />
          </div>
          <label className="block text-xs text-white/70">
            Also hide these words
            <input
              data-private={words ? '' : undefined}
              value={words}
              onChange={(e) => setWords(e.target.value)}
              onBlur={() => words !== (settings.shareWords ?? '') && void save({ shareWords: words })}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              placeholder="Your last name, a client, a street. Put commas between."
              className="mt-1.5 w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-xs text-white outline-none focus:border-white/25"
            />
          </label>
          <div className="text-xs leading-relaxed text-white/50">
            Not hidden: websites in the preview, a picture you click open, windows of your computer such as the one that picks a folder, and any other app. Share only the Kip window to keep those out.
          </div>
        </div>
      )}
    </div>
  );
}
