import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, createContext, useContext } from 'react';
import { Check, Copy } from 'lucide-react';
import { fileRef } from '@shared/filelink';
import { FileName, useFileKnown } from '../lib/fileLinks';
import { cls } from '../lib/format';
import { flip } from '@shared/look';
import { useLookNow } from '../lib/look';
import { highlight } from '../lib/highlight';
import { read, sameBlock, spans, type Block, type Read } from '../lib/markdown';
import { useThreadId } from '../lib/threadCtx';
import { tidy } from '../lib/screen';
import { once, useOnce } from '../lib/once';

// Just enough Markdown for agent replies: headings, paragraphs, lists, task lists, tables,
// quotes, **bold**, *italic*, `code`, links, code fences with syntax colours, LaTeX and
// Mermaid diagrams. The reading itself is in lib/markdown.ts.
//
// The reply's own text is only ever put on the page as React text, never as HTML. The three
// places that set HTML set what a library made from that text, and each library escapes what
// it is given: highlight.js (code colours), KaTeX (math, trust off) and Mermaid (diagrams,
// securityLevel strict).
//
// Replies stream in a few characters at a time. Every block is memoized on its own text, so a
// new delta redraws the last block and leaves the finished ones alone.

// ── Math ────────────────────────────────────────────────────────────────────

// Loaded the first time a formula shows up, like the diagrams below.
const katexLib = once(() => import('katex').then((m) => m.default));
const HAD_MATH = 'kip.math';
/** For somebody whose threads have had formulas: ready before the next one, so it is not seen as written first. */
export const warmMath = (): void => {
  if (localStorage.getItem(HAD_MATH)) requestIdleCallback(() => void katexLib.load().catch(() => undefined));
};
const TEX_MAX = 8000;
const texCache = new Map<string, string>();

/** KaTeX markup for one formula, or '' when it is better shown as written. */
function tex(katex: (typeof import('katex'))['default'], src: string, display: boolean): string {
  const key = (display ? 'd' : 'i') + src;
  let html = texCache.get(key);
  if (html === undefined) {
    try {
      // throwOnError off: a formula KaTeX can't read comes back as its source, in errorColor.
      html = katex.renderToString(src, { displayMode: display, throwOnError: false, trust: false, strict: 'ignore', errorColor: '#fda4af', maxExpand: 500, maxSize: 40 });
    } catch {
      html = '';
    }
    if (texCache.size >= 600) texCache.delete(texCache.keys().next().value as string);
    texCache.set(key, html);
  }
  return html;
}

function Tex({ src, display }: { src: string; display: boolean }) {
  const fits = src.length <= TEX_MAX;
  // KaTeX was not here yet when this was first drawn.
  const [came] = useState(() => !katexLib.now());
  const katex = useOnce(katexLib, fits);
  const html = fits && katex ? tex(katex, src, display) : '';
  // It may be taller than what stood there: a transcript that is at its end stays there (Transcript.tsx).
  const box = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!came || !html) return;
    localStorage.setItem(HAD_MATH, '1');
    box.current?.dispatchEvent(new Event('krypt:grew', { bubbles: true }));
  }, [came, html]);
  if (!html) return <code className="font-mono text-[0.85em] text-white/70">{src}</code>;
  return <span ref={box} className={display ? 'md-math block overflow-x-auto overflow-y-hidden py-1' : undefined} dangerouslySetInnerHTML={{ __html: html }} />;
}

// ── Inline ──────────────────────────────────────────────────────────────────

const CODE = 'rounded bg-white/10 px-1 py-0.5 font-mono text-[0.85em] text-krypt-purple';

function inline(text: string): ReactNode[] {
  return spans(text).map((s, i) => {
    switch (s.t) {
      case 'text':
        return s.s;
      case 'bold':
        return <strong key={i} className="font-semibold text-white">{inline(s.s)}</strong>;
      case 'code':
        // Code that reads as a file name opens in the editor, once main has said it is a file of the
        // thread's (lib/fileLinks.tsx). Anything else is not even asked about.
        if (fileRef(s.s))
          return (
            <FileName key={i} file={s.s}>
              <code className={CODE}>{s.s}</code>
            </FileName>
          );
        return <code key={i} className={CODE}>{s.s}</code>;
      case 'link':
        return <Link key={i} href={s.href}>{s.s}</Link>;
      case 'math':
        return <Tex key={i} src={s.s} display={s.display} />;
      default:
        return <em key={i}>{s.s}</em>;
    }
  });
}

/** What the app opens in the browser (the same rule as main's open:external): https, and plain http only on this machine. */
export const OPENS = /^(https:\/\/|http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$))/i;

const LINK = 'text-krypt-purple underline decoration-krypt-purple/40 underline-offset-2 hover:decoration-krypt-purple';

/** A link's target as a file name: `%20` and the like read back. '' for a web address, which is never asked about. */
function fileTarget(url: string): string {
  if (OPENS.test(url)) return '';
  if (!url.includes('%')) return url;
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

/** Set by the Brain page alone: what a `brain:` link opens. Elsewhere such a link is plain text. */
export const BrainLinks = createContext<((target: string) => void) | null>(null);

/**
 * A link that works looks like one: a web address the app opens, or a file of the thread's
 * (`[main.ts](electron/main.ts#L10)`), which opens in the editor. Anything else is plain
 * text: another scheme (javascript:, a path that is no file here), or plain http to another
 * machine, which the app won't open; that one shows its address so the person can copy it.
 */
export function Link({ href, children }: { href: string; children: ReactNode }) {
  const url = href.trim();
  const follow = useContext(BrainLinks);
  const file = fileTarget(url);
  // Nothing is asked for a web address, for text that does not read as a file name, or outside a transcript.
  const tid = useThreadId();
  const known = useFileKnown(tid, file);
  if (follow && url.startsWith('brain:'))
    return (
      <button type="button" data-brain-link className={LINK} onClick={() => follow(fileTarget(url.slice(6)))}>
        {children}
      </button>
    );
  if (OPENS.test(url))
    return (
      <a
        href={url}
        title={url}
        onClick={(e) => {
          e.preventDefault();
          void window.krypt.openExternal(url);
        }}
        className={LINK}
      >
        {children}
      </a>
    );
  if (known)
    return (
      <FileName file={file} className={LINK}>
        {children}
      </FileName>
    );
  const shown = typeof children === 'string' && children === url;
  if (/^http:\/\//i.test(url))
    return (
      <span className="text-white/80" title="Plain http to another machine: not opened from here">
        {children}
        {!shown && <span className="select-text font-mono text-[0.85em] text-white/45"> ({url})</span>}
      </span>
    );
  return <span className="text-white/80">{children}</span>;
}

// ── Code ────────────────────────────────────────────────────────────────────

const BAR_BUTTON = 'flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold text-white/40 transition hover:bg-white/10 hover:text-white';

export function CopyButton({ text, className, bare }: { text: string; className?: string; /** The icon alone. */ bare?: boolean }) {
  const [done, setDone] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = (): void => {
    void navigator.clipboard
      .writeText(text)
      .then(() => {
        setDone(true);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => setDone(false), 1400);
      })
      .catch(() => undefined);
  };
  return (
    <button onClick={copy} title="Copy" aria-label="Copy" className={cls(BAR_BUTTON, className)}>
      {done ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
      {!bare && (done ? 'Copied' : 'Copy')}
    </button>
  );
}

/** True once `value` has stood still for a moment (while `on`): the stream ended, or paused. */
function useSettled(value: string, on: boolean, ms = 600): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!on) return;
    setSettled(false);
    const t = setTimeout(() => setSettled(true), ms);
    return () => clearTimeout(t);
  }, [value, on, ms]);
  return on && settled;
}

const FRAME = 'md-code group relative my-3 overflow-hidden rounded-xl border border-white/10 bg-black/40';
const PRE = 'overflow-auto p-3 font-mono text-xs leading-relaxed text-white/80';
/** A fence still being written is coloured only up to here; past it, it waits for the closing fence. */
const LIVE_MAX = 30_000;
/** Up to here, an open fence is coloured again at every line end (a few milliseconds). */
const LIVE_EACH_LINE = 3000;

/** The strip over a block: what it is, then its buttons. */
function Bar({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex h-7 items-center gap-1 border-b border-white/[0.06] pl-3 pr-1">
      <span className="mr-auto truncate font-mono text-[10px] uppercase tracking-[0.14em] text-white/35">{label}</span>
      {children}
    </div>
  );
}

function CodeBody({ code, lang, closed }: { code: string; lang: string; closed: boolean }) {
  // While the fence is open the block grows a few characters at a time, and colouring all of it on every delta
  // would be work thrown away. So only whole lines are coloured and the rest stays plain: each time a line ends while
  // the block is small, and after that only when it has grown by a third (so the work stays in step with the
  // block's size, however long it gets). When the fence closes, or the text stops moving, all of it is coloured, once.
  const settled = useSettled(code, !closed);
  const whole = closed || settled;
  const last = useRef('');
  let head = code;
  if (!whole) {
    const lines = code.lastIndexOf('\n') + 1;
    const prev = last.current;
    head = prev && lines > LIVE_EACH_LINE && lines < prev.length * 1.33 && code.startsWith(prev) ? prev : code.slice(0, lines);
  }
  last.current = head;
  const html = useMemo(() => (!whole && head.length > LIVE_MAX ? null : highlight(head, lang, closed)), [head, lang, whole, closed]);
  return (
    <pre className={PRE}>
      {html === null ? (
        code
      ) : (
        <>
          <code dangerouslySetInnerHTML={{ __html: html }} />
          {code.slice(head.length)}
        </>
      )}
    </pre>
  );
}

function CodeBlock({ code, lang, closed }: { code: string; lang: string; closed: boolean }) {
  return (
    <div className={FRAME}>
      {lang ? (
        <Bar label={lang}>
          <CopyButton text={code} />
        </Bar>
      ) : (
        <CopyButton text={code} bare className="absolute right-1.5 top-1.5 z-10 bg-[#111114] opacity-0 focus-visible:opacity-100 group-hover:opacity-100" />
      )}
      <CodeBody code={code} lang={lang} closed={closed} />
    </div>
  );
}

// ── Mermaid ─────────────────────────────────────────────────────────────────

type Drawn = { svg: string } | { error: string };
type MermaidApi = (typeof import('mermaid'))['default'];

// Loaded the first time a diagram shows up: it is big, and most replies have none.
let mermaidLib: Promise<MermaidApi> | null = null;
function loadMermaid(light: boolean): Promise<MermaidApi> {
  mermaidLib ??= import('mermaid').then((m) => m.default);
  return mermaidLib.then((mermaid) => {
    const grey = ['#8791a6', '#8fa391', '#b0a280', '#a98d8d', '#86a0a6', '#9c93ad', '#a6a6ae', '#6f7480'];
    const scale: Record<string, string> = {};
    grey.forEach((c, i) => {
      scale[`pie${i + 1}`] = c;
      scale[`cScale${i}`] = c;
      scale[`git${i}`] = c;
    });
    // On a light page every grey is turned over; the pie's own stay.
    const paper = <T,>(v: T): T | string => (light && typeof v === 'string' && /^#[0-9a-f]{6}$/.test(v) ? flip(v) : v);
    const vars = {
      darkMode: !light,
      fontFamily: '"Chakra Petch", Inter, system-ui, sans-serif',
      fontSize: '13px',
      background: '#0c0c0f',
      primaryColor: '#1c1c21',
      primaryTextColor: '#e4e4e7',
      primaryBorderColor: '#4b4b55',
      secondaryColor: '#232329',
      secondaryTextColor: '#d4d4d8',
      secondaryBorderColor: '#4b4b55',
      tertiaryColor: '#151519',
      tertiaryTextColor: '#d4d4d8',
      tertiaryBorderColor: '#3a3a42',
      lineColor: '#8a8a94',
      textColor: '#d4d4d8',
      mainBkg: '#1c1c21',
      nodeBorder: '#4b4b55',
      clusterBkg: '#121216',
      clusterBorder: '#34343c',
      titleColor: '#e4e4e7',
      edgeLabelBackground: '#0c0c0f',
      noteBkgColor: '#24242a',
      noteTextColor: '#e4e4e7',
      noteBorderColor: '#4b4b55',
      actorBkg: '#1c1c21',
      actorBorder: '#4b4b55',
      actorTextColor: '#e4e4e7',
      actorLineColor: '#5a5a64',
      signalColor: '#8a8a94',
      signalTextColor: '#d4d4d8',
      labelBoxBkgColor: '#1c1c21',
      labelBoxBorderColor: '#4b4b55',
      labelTextColor: '#e4e4e7',
      loopTextColor: '#d4d4d8',
      activationBkgColor: '#2a2a31',
      activationBorderColor: '#5a5a64',
      sequenceNumberColor: '#0c0c0f',
      pieStrokeColor: '#0c0c0f',
      pieOuterStrokeColor: '#34343c',
      pieTitleTextColor: '#e4e4e7',
      pieSectionTextColor: '#0c0c0f',
      pieLegendTextColor: '#d4d4d8',
    };
    mermaid.initialize({
      startOnLoad: false,
      // strict: no script, no click handlers, labels are sanitized.
      securityLevel: 'strict',
      suppressErrorRendering: true,
      logLevel: 'fatal',
      fontFamily: '"Chakra Petch", Inter, system-ui, sans-serif',
      theme: 'base',
      themeVariables: { ...Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, paper(v)])), ...scale },
    });
    return mermaid;
  });
}

// A finished diagram by its source: drawing it again (another thread and back) costs nothing.
const drawn = new Map<string, Promise<Drawn>>();
let drawSeq = 0;

function draw(code: string, light: boolean): Promise<Drawn> {
  const key = `${light}|${code}`;
  const had = drawn.get(key);
  if (had) return had;
  const job = (async (): Promise<Drawn> => {
    let mermaid: MermaidApi;
    try {
      mermaid = await loadMermaid(light);
    } catch (e) {
      // The renderer itself did not load: try again next time, for this diagram too.
      mermaidLib = null;
      drawn.delete(key);
      return { error: `The diagram renderer did not load. ${e instanceof Error ? e.message : String(e)}` };
    }
    const id = `krypt-mermaid-${++drawSeq}`;
    try {
      await mermaid.parse(code);
      return { svg: (await mermaid.render(id, code)).svg };
    } catch (e) {
      // Mermaid measures in a scratch element on the body; a failed draw can leave it behind.
      document.getElementById(id)?.remove();
      document.getElementById(`d${id}`)?.remove();
      return { error: e instanceof Error ? e.message : String(e) };
    }
  })();
  if (drawn.size >= 40) drawn.delete(drawn.keys().next().value as string);
  drawn.set(key, job);
  return job;
}

/** A closed ```mermaid fence, drawn. Its source stays one click away, and is what shows if it can't be drawn. */
function MermaidBlock({ code }: { code: string }) {
  const [state, setState] = useState<Drawn | null>(null);
  const [source, setSource] = useState(false);
  const light = useLookNow((s) => s.light);
  useEffect(() => {
    let live = true;
    setState(null);
    void draw(code, light).then((d) => live && setState(d));
    return () => {
      live = false;
    };
  }, [code, light]);
  const svg = state && 'svg' in state ? state.svg : null;
  // It came in after the words around it: a transcript that is at its end stays there (Transcript.tsx).
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (svg !== null) box.current?.dispatchEvent(new Event('krypt:grew', { bubbles: true }));
  }, [svg]);
  const error = state && 'error' in state ? state.error : null;
  return (
    <div ref={box} className={FRAME}>
      <Bar label={state === null ? 'mermaid · drawing' : 'mermaid'}>
        {svg !== null && (
          <button onClick={() => setSource(!source)} aria-pressed={source} title={source ? 'Back to the diagram' : 'Show what it was drawn from'} className={cls(BAR_BUTTON, source && 'bg-white/10 text-white')}>
            Source
          </button>
        )}
        <CopyButton text={code} />
      </Bar>
      {error !== null && (
        <div className="border-b border-white/[0.06] px-3 py-2 text-xs text-rose-200/90">
          <div className="font-semibold">This diagram can't be drawn.</div>
          <pre className="mt-1 max-h-32 overflow-auto whitespace-pre-wrap font-mono text-[11px] text-rose-200/70">{error}</pre>
        </div>
      )}
      {svg !== null && !source ? <div className="md-mermaid overflow-auto p-3" dangerouslySetInnerHTML={{ __html: svg }} /> : <pre className={PRE}>{code}</pre>}
    </div>
  );
}

// ── Blocks ──────────────────────────────────────────────────────────────────

const HEADING = ['', 'mb-3 text-2xl font-bold text-white', 'mb-2 mt-8 text-lg font-semibold text-white', 'mb-2 mt-5 text-sm font-semibold uppercase tracking-[0.14em] text-krypt-muted', 'mb-1 mt-4 font-semibold'];

const BlockView = memo(
  function BlockView({ block: b }: { block: Block }) {
    switch (b.kind) {
      case 'code':
        // A diagram is drawn only from a closed fence: while it streams in, it is code like any other.
        if (b.lang === 'mermaid' && b.closed && b.text.trim()) return <MermaidBlock code={b.text} />;
        return <CodeBlock code={b.text} lang={b.lang ?? ''} closed={!!b.closed} />;
      case 'math':
        // Still open: shown as written until the closing mark arrives.
        if (!b.closed) return <pre className="my-3 whitespace-pre-wrap font-mono text-xs leading-relaxed text-white/50">{b.text}</pre>;
        return (
          <div className="my-3">
            <Tex src={b.text} display />
          </div>
        );
      case 'heading':
        return <div className={HEADING[b.level ?? 4]}>{inline(b.text)}</div>;
      case 'quote':
        return <blockquote className="my-3 border-l-2 border-krypt-purple pl-4 text-white/85">{inline(b.text)}</blockquote>;
      case 'table': {
        const [head = [], ...body] = b.rows ?? [];
        return (
          <div className="my-3 overflow-auto rounded-xl border border-white/10">
            <table className="w-full text-left text-[13px]">
              <thead className="bg-white/[0.04] text-[11px] uppercase tracking-wider text-krypt-muted">
                <tr>{head.map((c, j) => <th key={j} className="px-3 py-2 font-semibold">{inline(c)}</th>)}</tr>
              </thead>
              <tbody>
                {body.map((r, ri) => (
                  <tr key={ri} className="border-t border-white/5 align-top">
                    {r.map((c, j) => <td key={j} className="px-3 py-2 text-white/80">{inline(c)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      }
      case 'list': {
        const Tag = b.ordered ? 'ol' : 'ul';
        return (
          <Tag start={b.start} className={`my-2 space-y-1.5 pl-5 text-white/80 ${b.ordered ? 'list-decimal' : 'list-disc'} marker:text-krypt-purple`}>
            {(b.items ?? []).map((it, j) => {
              const task = /^\[( |x)\]\s/i.exec(it.text);
              const done = task?.[1].toLowerCase() === 'x';
              return (
                <li key={j} value={it.n} className={it.depth ? 'ml-5' : ''} style={task ? { listStyle: 'none', marginLeft: '-1.25rem' } : { listStyleType: it.n === undefined ? 'disc' : 'decimal' }}>
                  {task ? (
                    <span className="flex gap-2">
                      <span role="img" aria-label={done ? 'Done' : 'Not done'} className={cls('mt-1 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border', done ? 'border-emerald-400/60 bg-emerald-500/30' : 'border-white/30')}>
                        {done && <Check className="h-2.5 w-2.5 text-emerald-100" />}
                      </span>
                      <span>{inline(it.text.slice(4))}</span>
                    </span>
                  ) : (
                    inline(it.text)
                  )}
                </li>
              );
            })}
          </Tag>
        );
      }
      default:
        return <p className="my-2 leading-relaxed text-white/80">{inline(b.text)}</p>;
    }
  },
  (a, b) => sameBlock(a.block, b.block),
);

export const Markdown = memo(function Markdown({ source }: { source: string }) {
  // streamer mode writes the home folder as ~ (tidy returns the text itself when the mode is off).
  const was = useRef<Read | null>(null);
  const { list } = useMemo(() => (was.current = read(tidy(source), was.current)), [source]);
  return (
    <div className="min-w-0 text-sm">
      {list.map((b, i) => (
        <BlockView key={i} block={b} />
      ))}
    </div>
  );
});
