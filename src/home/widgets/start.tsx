import { HomeAsk } from '../../components/HomeAsk';
import { KipFace } from '../../kip/Kip';
import { cls } from '../../lib/format';
import { ACTIONS } from './goto';
import { Blank, CHIP, oneOf, str, useList, useNow, useOnce, type BodyProps } from './kit';
import { greeting } from './pure';

// Start: the greeting, the message box and the quick buttons.

export const TITLE_PX = { s: 22, m: 32, l: 44, xl: 68 };
export const ALIGNS = ['left', 'center', 'right'] as const;
export const ALIGN = { left: 'text-left', center: 'text-center', right: 'text-right' };

export function Title({ w }: BodyProps) {
  const now = useNow('minute');
  const text = str(w.opts.text).trim() || greeting(new Date(now).getHours());
  // As big as asked while it fits on one line; a long one gets smaller, then wraps.
  const fit = `max(16px, ${Math.round(170 / Math.max(4, text.length))}cqw)`;
  return (
    <div className="flex h-full items-center overflow-hidden px-1">
      <h1 className={cls('glass-title w-full break-words font-bold leading-[1.1] tracking-tight [text-shadow:0_1px_14px_rgb(0_0_0/calc(0.45*var(--k-lit,1)))]', ALIGN[oneOf(w.opts.align, ALIGNS)])} style={{ fontSize: `min(${TITLE_PX[oneOf(w.opts.size, ['l', 's', 'm', 'xl'] as const)]}px, 78cqh, ${fit})` }}>
        {text}
      </h1>
    </div>
  );
}

/** Home's own message box. On a card of the frame's its own border would be a second one. */
export function Ask({ w }: BodyProps) {
  return (
    <div
      className={cls(
        'h-full overflow-y-auto [&>[data-home-ask]]:mt-0 [&>[data-home-ask]]:flex [&>[data-home-ask]]:min-h-full [&>[data-home-ask]]:flex-col [&_textarea]:max-h-none [&_textarea]:min-h-[44px] [&_textarea]:flex-[1_1_0]',
        // At its least height the words give way, never the buttons under them.
        '[@container_(max-height:140px)]:[&_textarea]:min-h-[28px] [@container_(max-height:140px)]:[&_textarea]:py-0',
        w.card !== 'clear' && '[&>[data-home-ask]]:border-0 [&>[data-home-ask]]:bg-transparent [&>[data-home-ask]]:p-1',
      )}
    >
      <HomeAsk />
    </div>
  );
}

export function Actions({ w }: BodyProps) {
  const show = useList(w.opts.show);
  const [busy, go] = useOnce();
  const list = show.map((id) => ACTIONS.find((a) => a.id === id)).filter((a) => !!a);
  if (!list.length) return <Blank>Pick some buttons in this widget&apos;s options.</Blank>;
  return (
    <div className="h-full overflow-y-auto">
      <div className="flex min-h-full flex-wrap content-center items-center gap-2">
        {list.map((a) => (
          <button key={a.id} disabled={busy} title={a.note} onClick={() => go(async () => a.run())} className={cls(CHIP, 'h-[min(36px,100cqh)] max-w-full px-3.5 text-[13px]')}>
            {a.id === 'kip' ? <KipFace className="scale-75" /> : <a.icon className="h-4 w-4 shrink-0" />} <span className="truncate">{a.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
