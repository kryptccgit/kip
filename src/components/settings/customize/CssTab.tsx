import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { MAX_CSS, type OwnCss } from '@shared/profile';
import { cleanCssText, cssProblems } from '../../../lib/ownCss';
import { useApp } from '../../../state/store';
import { hold } from '../../../lib/hold';
import { BTN, BTN_PRIMARY, Heading, Row } from '../parts';
import { setCss, useCss } from './live';
import { Switch } from './ui';

const VARS: Array<[string, string]> = [
  ['--k-a1, --k-a2, --k-a3', 'The accent, left to right, as r g b: rgb(var(--k-a2) / 0.5)'],
  ['--k-ink', 'Text and thin lines, as r g b'],
  ['--k-card-1, --k-card-2', 'Cards, top and bottom, as r g b'],
  ['--k-bg', 'The black behind everything'],
  ['--k-blur', 'How much glass blurs, in px'],
  ['--k-round', 'Corners: 1 is as shipped'],
  ['--k-font-app, --k-font-read, --k-font-mono', 'The fonts of the app, of replies and of code'],
  ['--k-read', 'How wide a conversation runs'],
];
const NAMES: Array<[string, string]> = [
  ['.glass-card, .glass-tile, .glass-chip', 'Cards, tiles and small buttons'],
  ['.krypt-btn-primary, .krypt-btn-ghost', 'The filled button and the plain one'],
  ['.input', 'Text fields'],
  ['.k-read', 'Replies and your own messages'],
  ['.md-code', 'Code in a reply'],
  ['[data-thread-row]', 'A thread in the sidebar'],
  ['[data-rail="board"]', 'An icon on the bar, by its page'],
  ['[data-home-ask]', "The home screen's message box"],
  ['[data-widget="clock"]', 'A widget on a home screen, by its kind'],
  ['[data-side-panel]', 'Changes, Preview and the other side panels'],
];
const START = '/* Wider letters on cards */\n.glass-card {\n  letter-spacing: 0.01em;\n}\n';

/** What was typed and not applied, kept while the person looks at another tab. Not over another profile's CSS. */
let kept: { over: string; profile?: string; text: string } | null = null;
hold(() => !!kept);

export function CssTab() {
  const css = useCss();
  const profile = useApp((s) => s.settings.profileId);
  return <Editor key={profile} css={css} profile={profile} />;
}

function Editor({ css, profile }: { css: OwnCss; profile: string | undefined }) {
  const [text, setText] = useState(() => (kept && kept.over === css.text && kept.profile === profile ? kept.text : css.text));
  const changed = text !== css.text;
  // Changed from elsewhere (a reset): shown, unless something not applied yet is in the box.
  useEffect(() => {
    if (!kept) setText(css.text);
  }, [css.text]);
  const problems = useMemo(() => cssProblems(text), [text]);
  const plain = text.replace(/\r\n?|\f/g, '\n');
  const cut = useMemo(() => cleanCssText(plain) !== plain, [plain]);
  const write = (t: string): void => {
    kept = { over: css.text, profile, text: t };
    setText(t);
  };
  const apply = (): void => {
    kept = null;
    setCss({ text, on: true });
  };
  // Tab indents once the person is at work in the box. For someone passing through with the keyboard it moves on.
  const working = useRef(false);
  const key = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      if (changed || !css.on) apply();
    } else if (e.key === 'Escape' && working.current) {
      e.preventDefault();
      working.current = false;
    } else if (e.key === 'Tab' && working.current && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      // As typing, so Ctrl+Z takes it back. Shift+Tab still leaves the box.
      document.execCommand('insertText', false, '  ');
    }
  };
  return (
    <>
      <Heading note="For what has no setting. It is part of this profile and changes this window only, never an agent, a page in the preview or the overlays. It cannot load anything from the internet.">Your own rules</Heading>
      <Row label="Use my CSS" hint="Off keeps it, unused.">
        <Switch name="Use my CSS" on={css.on} onChange={(on) => setCss({ text: css.text, on })} />
      </Row>
      <textarea value={text} maxLength={MAX_CSS} onChange={(e) => ((working.current = true), write(e.target.value))} onPointerDown={() => (working.current = true)} onBlur={() => (working.current = false)} onKeyDown={key} spellCheck={false} wrap="off" placeholder={START} aria-label="Your CSS" className="input h-[340px] resize-y whitespace-pre font-mono text-xs leading-relaxed" />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button className={BTN_PRIMARY} disabled={!changed} onClick={apply} title="Ctrl+Enter">
          Apply
        </button>
        {changed && (
          <button className={BTN} onClick={() => ((kept = null), setText(css.text))}>
            Undo changes
          </button>
        )}
        {!text && (
          <button className={BTN} onClick={() => write(START)}>
            Start with an example
          </button>
        )}
        <span role="status" className="text-xs text-white/50">
          {changed ? 'Not applied yet.' : !css.text.trim() ? '' : css.on ? 'In use.' : 'Saved, switched off.'}
        </span>
      </div>
      <div className="mt-2 text-xs text-white/70">
        <kbd>Ctrl+Alt+0</kbd> always brings back the standard look, whatever is written here. Press it again for yours. In the box <kbd>Tab</kbd> indents; <kbd>Esc</kbd>, then <kbd>Tab</kbd>, leaves it.
      </div>
      {(problems.length > 0 || cut) && (
        <div role="status" className="mt-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100">
          {cut && <div>@import and addresses are left out when it runs. A picture has to be written in as data:.</div>}
          {problems.map((p) => (
            <div key={p}>{p}</div>
          ))}
        </div>
      )}

      <Heading note="Change them on :root with !important, since the app sets them itself, or read them with var().">Useful variables</Heading>
      <Names list={VARS} />
      <Heading note="These stay. Other class names can change with any update.">Useful selectors</Heading>
      <Names list={NAMES} />
    </>
  );
}

const Names = ({ list }: { list: Array<[string, string]> }): JSX.Element => (
  <dl className="glass-card divide-y divide-white/[0.06] rounded-xl">
    {list.map(([name, what]) => (
      <div key={name} className="flex flex-wrap gap-x-4 gap-y-0.5 px-3.5 py-2">
        <dt className="w-[300px] max-w-full select-text font-mono text-xs text-white/85">{name}</dt>
        <dd className="min-w-[180px] flex-1 text-xs text-white/55">{what}</dd>
      </div>
    ))}
  </dl>
);
