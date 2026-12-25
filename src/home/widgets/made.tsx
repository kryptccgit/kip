import { useEffect, useReducer, useRef, useState } from 'react';
import { AppWindow, Globe, RotateCcw } from 'lucide-react';
import { cleanHosts, MAX_CODE, MAX_DATA } from '@shared/widgetcode';
import { cls } from '../../lib/format';
import { useLookNow } from '../../lib/look';
import { useApp } from '../../state/store';
import { Blank, CHIP, Field, str, Switch, TextBox, useKept, useList, type BodyProps } from './kit';

// A widget the person or Kip wrote (shared/widgetcode.ts), in a frame that reaches nothing of the app. The frame may say
// four things: that it is ready, that something is to be kept, that a link is to be opened, and what went wrong. All of
// it is somebody else's words here, so each is checked, and a link opens only on a press of the person's.

/** Asked this often whether it still answers, and stopped after this many times without. */
const BEAT = 4000;
const MISSED = 3;

/** The look in the names a widget knows. */
function lookVars(): Record<string, string> {
  const s = getComputedStyle(document.documentElement);
  const v = (n: string): string => s.getPropertyValue(n).trim();
  const rgb = (n: string): string => `rgb(${v(n)})`;
  return { '--ink': rgb('--k-ink'), '--muted': rgb('--k-muted'), '--accent': rgb('--k-a2'), '--accent2': rgb('--k-a1'), '--accent3': rgb('--k-a3'), '--panel': rgb('--k-card-1'), '--font': v('--k-font-app'), '--scheme': s.colorScheme.includes('light') ? 'light' : 'dark' };
}

export function Made({ w, set }: BodyProps) {
  const code = str(w.opts.code);
  const hosts = cleanHosts(useList(w.opts.hosts));
  const online = w.opts.online === true;
  const [run, again] = useReducer((n: number) => n + 1, 0);
  if (!code.trim())
    return (
      <Blank icon={AppWindow} note="Say what it should show or do. You can also write it yourself in its settings." action={{ label: 'Ask Kip to make one', run: () => void useApp.getState().openKip() }}>
        A widget of your own
      </Blank>
    );
  return (
    <div className="flex h-full flex-col">
      <Frame key={`${run}|${online}|${hosts.join()}|${code}`} w={w} code={code} hosts={online ? hosts : []} set={set} again={again} />
      {hosts.length > 0 && !online && (
        <div data-guard className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-white/10 px-1.5 pt-1.5 text-[11px] text-white/70">
          <Globe className="h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate" title={hosts.join(', ')}>Wants to load from {hosts.join(', ')}</span>
          <button onClick={() => set({ online: true })} className={cls(CHIP, 'h-6 px-2 text-[11px]')}>Allow</button>
          <button onClick={() => set({ hosts: [] })} className={cls(CHIP, 'h-6 px-2 text-[11px]')}>No</button>
        </div>
      )}
    </div>
  );
}

function Frame({ w, code, hosts, set, again }: BodyProps & { code: string; hosts: string[]; again: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState('');
  const [stuck, setStuck] = useState(false);
  const kept = useKept(str(w.opts.data), (data) => set({ data }), 2500);
  const live = useRef(kept);
  live.current = kept;
  const missed = useRef(0);
  const asked = useRef('');

  useEffect(() => {
    let gone = false;
    // Its first look and what it kept go in the address, so both are there before its first line runs.
    void window.krypt.serveWidget(code, hosts).then((at) => !gone && setSrc(`${at}#${encodeURIComponent(JSON.stringify({ look: lookVars(), data: live.current.value }))}`));
    return () => void (gone = true);
    // A new frame is made for new code or hosts (the key above).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const tell = (m: object): void => frame.current?.contentWindow?.postMessage({ kipApp: 1, ...m }, '*');
    const hear = (e: MessageEvent): void => {
      const m = e.data as Record<string, unknown> | null;
      if (!frame.current || e.source !== frame.current.contentWindow || m?.kipWidget !== 1) return;
      missed.current = 0;
      if (typeof m.save === 'string' && m.save.length <= MAX_DATA) live.current.change(m.save);
      if (m.leave) frame.current.blur();
      if (typeof m.open === 'string' && /^https?:\/\/[^\s]+$/i.test(m.open) && asked.current !== m.open) {
        // Once for each address until it is answered: a widget cannot fill the corner with questions.
        const url = m.open;
        asked.current = url;
        setTimeout(() => (asked.current = ''), 15_000);
        useApp.getState().toast('ok', `${w.title || 'A widget'} wants to open ${url.length > 120 ? `${url.slice(0, 119)}…` : url}`, { label: 'Open', run: () => void window.open(url) });
      }
    };
    window.addEventListener('message', hear);
    const beat = setInterval(() => {
      if (document.hidden) return void (missed.current = 0);
      if (missed.current >= MISSED) return setStuck(true);
      missed.current++;
      tell({ ping: 1 });
    }, BEAT);
    const off = useLookNow.subscribe(() => requestAnimationFrame(() => tell({ look: lookVars() })));
    return () => {
      window.removeEventListener('message', hear);
      clearInterval(beat);
      off();
    };
  }, [w.title]);

  if (stuck)
    return (
      <div className="min-h-0 flex-1">
        <Blank icon={RotateCcw} note="It was stopped. Ask Kip to fix it, or start it again." action={{ label: 'Start again', run: again }}>
          This widget stopped answering
        </Blank>
      </div>
    );
  return <iframe ref={frame} data-private title={w.title || 'Widget'} src={src || undefined} sandbox="allow-scripts" allow="" referrerPolicy="no-referrer" className="min-h-0 w-full flex-1 border-0 bg-transparent" />;
}

/** Its settings: the code, for whoever writes their own, and whether it may go online. */
export function MadeOptions({ w, set }: BodyProps) {
  const hosts = cleanHosts(useList(w.opts.hosts));
  return (
    <>
      <TextBox label="Code" note="HTML with its style and script inside. Kip writes it for you when you ask him." rows={12} value={str(w.opts.code)} placeholder="<h2>Hello</h2>" max={MAX_CODE} onSave={(code) => set({ code })} />
      <TextBox label="Loads from" note="Web hosts, with commas between. Nothing else can be reached." value={hosts.join(', ')} placeholder="api.example.com" max={400} onSave={(t) => set({ hosts: cleanHosts(t.split(',')), online: false })} />
      {hosts.length > 0 && <Switch label="May go online" on={w.opts.online === true} onChange={(online) => set({ online })} />}
      {!!str(w.opts.data) && (
        <Field label="What it kept" note="Clears what you entered in it.">
          <button onClick={() => set({ data: '' })} className={cls(CHIP, 'h-8 px-3 text-xs')}>Clear</button>
        </Field>
      )}
    </>
  );
}
