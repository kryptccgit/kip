import { useMemo, useState } from 'react';
import { CODE_FONTS, DEFAULT_LOOK, SCALES, type CodeFont, type Look, type LookFont } from '@shared/look';
import { cls } from '../../../lib/format';
import { lookVars } from '../../../lib/look';
import { GlassSegmented } from '../../glass/GlassSegmented';
import { Markdown } from '../../Markdown';
import { Heading, Row } from '../parts';
import { setLook, useLook } from './live';
import { FOCUS, Slide } from './ui';

const SAMPLE = [
  'The failing test is in `cart.test.ts`: the discount is applied after tax, so the total comes out at 100 instead of 90.',
  '',
  '```ts',
  '// Apply the discount before tax.',
  'export function total(items: Item[], discount = 0.1): number {',
  '  const sum = items.reduce((n, i) => n + i.price * i.qty, 0);',
  "  return round(sum * (1 - discount) * TAX, 'cents');",
  '}',
  '```',
].join('\n');

const FONTS: Array<{ id: LookFont; name: string }> = [
  { id: 'chakra', name: 'Chakra Petch' },
  { id: 'inter', name: 'Inter' },
  { id: 'grotesk', name: 'Space Grotesk' },
  { id: 'outfit', name: 'Outfit' },
  { id: 'rounded', name: 'Rounded' },
  { id: 'oxanium', name: 'Oxanium' },
  { id: 'rajdhani', name: 'Rajdhani' },
  { id: 'marcellus', name: 'Marcellus' },
  { id: 'lora', name: 'Lora' },
  { id: 'serif', name: 'Book' },
  { id: 'pixel', name: 'Pixel' },
  { id: 'mono', name: 'One width' },
  { id: 'system', name: "This computer's" },
  { id: 'own', name: 'Your own' },
];
const CODE: Record<CodeFont, string> = { jetbrains: 'JetBrains Mono', fira: 'Fira Code', plex: 'IBM Plex Mono', spacemono: 'Space Mono', system: "This computer's" };
/** The font a choice sets, exactly as the app gets it. */
const cssOf = (id: LookFont, ownFont?: string): string => lookVars({ ...DEFAULT_LOOK, appFont: id, ownFont }).vars['--k-font-app'];

/**
 * Is a font of this name on the computer? document.fonts.check only knows fonts the page brings with it and says yes to
 * any other name, so text is measured instead: with the font missing it is as wide as the one behind it, for both.
 */
function installed(name: string): boolean {
  const c = document.createElement('canvas').getContext('2d');
  if (!c) return true;
  const wide = (font: string): number => {
    c.font = `72px ${font}`;
    return c.measureText('mmmwwwiiillQ@0159').width;
  };
  return ['monospace', 'serif'].some((f) => wide(`"${name}", ${f}`) !== wide(f));
}
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,59}$/u;

export function TextTab() {
  const look = useLook();
  const [name, setName] = useState(look.ownFont ?? '');
  const typed = name.trim();
  const found = useMemo(() => NAME.test(typed) && installed(typed), [typed]);
  const font = look.appFont ?? 'chakra';
  return (
    <>
      <Heading note="The app itself: menus, buttons, lists. The Krypt logo keeps its own.">App font</Heading>
      <div className="grid grid-cols-4 gap-2 min-[1180px]:grid-cols-6">
        {FONTS.map((f) => (
          <button key={f.id} aria-pressed={font === f.id} onClick={() => setLook({ appFont: f.id === 'chakra' ? undefined : f.id })} className={cls('glass-tile rounded-xl px-2.5 py-2 text-left transition', FOCUS, font === f.id ? 'ring-1 ring-white/50' : 'opacity-80 hover:opacity-100')}>
            <span className="block text-2xl leading-tight text-white" style={{ fontFamily: cssOf(f.id, look.ownFont) }}>
              Ag
            </span>
            <span className="mt-1 block text-[11px] font-semibold text-white/75">{f.name}</span>
          </button>
        ))}
      </div>
      <div className="divide-y divide-white/[0.06]">
        {font === 'own' && (
          <Row label="Its name" hint="A font installed on this computer, by the name other programs list it under.">
            <div className="w-64">
              <input
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  const v = e.target.value.trim();
                  if (!v || NAME.test(v)) setLook({ ownFont: v || undefined }, true);
                }}
                onBlur={() => (!typed || NAME.test(typed)) && setLook({ ownFont: typed || undefined })}
                maxLength={60}
                spellCheck={false}
                placeholder="Verdana"
                aria-label="Name of your own font"
                className="input py-1.5 text-sm"
              />
              {typed && (
                <div role="status" className={cls('mt-1 text-xs', found ? 'text-emerald-200/90' : 'text-amber-200/90')}>
                  {!NAME.test(typed) ? 'Letters, digits, spaces and dashes only.' : found ? 'Found on this computer.' : 'Not found on this computer. Another font stands in for it.'}
                </div>
              )}
            </div>
          </Row>
        )}
        <Row label="Size" hint="Everything in the window, text and spacing alike. Kip's island keeps its size.">
          <GlassSegmented size="xs" value={String(look.scale)} onChange={(v) => setLook({ scale: Number(v) })} options={SCALES.map((s) => ({ value: String(s), label: `${Math.round(s * 100)}%` }))} />
        </Row>
        <Row label="Reading font" hint="Replies and your own messages.">
          <Pick name="Reading font" value={look.readFont} onChange={(v) => setLook({ readFont: v as Look['readFont'] })} options={[['app', 'Same as the app'], ...FONTS.filter((f) => f.id !== 'own').map((f): [string, string] => [f.id, f.name])]} />
        </Row>
        <Slide label="Reading size" hint="Replies and your own messages alone. Size above changes everything." value={look.readSize ?? 1} min={0.8} max={1.5} step={0.05} show={`${Math.round((look.readSize ?? 1) * 100)}%`} onChange={(v, more) => setLook({ readSize: v === 1 ? undefined : v }, more)} />
        <Row label="Code font" hint="Code in replies, diffs and the terminal (a terminal already open keeps its font).">
          <Pick name="Code font" value={look.codeFont} onChange={(v) => setLook({ codeFont: v as CodeFont })} options={CODE_FONTS.map((f): [string, string] => [f, CODE[f]])} />
        </Row>
        <Row label="Code colours" hint="Muted is easy on the eyes; vivid tells parts apart at a glance; plain is one colour.">
          <GlassSegmented
            size="xs"
            value={look.codeColors}
            onChange={(v) => setLook({ codeColors: v })}
            options={[
              { value: 'muted', label: 'Muted' },
              { value: 'vivid', label: 'Vivid' },
              { value: 'plain', label: 'Plain' },
            ]}
          />
        </Row>
        <Row label="Conversation width" hint="How wide replies and the message box run.">
          <GlassSegmented
            size="xs"
            value={look.width}
            onChange={(v) => setLook({ width: v })}
            options={[
              { value: 'narrow', label: 'Narrow' },
              { value: 'normal', label: 'Normal' },
              { value: 'wide', label: 'Wide' },
            ]}
          />
        </Row>
      </div>
      <Heading>Messages</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Your messages" hint="The bubbles on the right of a thread.">
          <GlassSegmented
            size="xs"
            value={look.bubble ?? 'glass'}
            onChange={(v) => setLook({ bubble: v === 'glass' ? undefined : v })}
            options={[
              { value: 'glass', label: 'Glass' },
              { value: 'accent', label: 'Accent' },
              { value: 'outline', label: 'Outline' },
              { value: 'plain', label: 'No bubble' },
            ]}
          />
        </Row>
        <Row label="Replies" hint="Straight on the page, or each on a card. A card reads easier over a busy backdrop.">
          <GlassSegmented
            size="xs"
            value={look.replies ?? 'plain'}
            onChange={(v) => setLook({ replies: v === 'plain' ? undefined : v })}
            options={[
              { value: 'plain', label: 'On the page' },
              { value: 'card', label: 'On a card' },
            ]}
          />
        </Row>
      </div>
      <div className="mt-3 flex flex-col gap-3 text-sm text-white/85">
        <div className="k-mine k-read glass-tile max-w-[80%] self-end rounded-2xl rounded-br-md px-4 py-2.5 text-white/95">Why does the cart test fail?</div>
        <div className="k-reply k-read">
          <Markdown source={SAMPLE} />
        </div>
      </div>
    </>
  );
}

/** One of many, by name. */
function Pick({ name, value, options, onChange }: { name: string; value: string; options: Array<[string, string]>; onChange: (v: string) => void }) {
  return (
    <select aria-label={name} value={value} onChange={(e) => onChange(e.target.value)} className="input w-48 py-1.5 text-sm">
      {options.map(([id, label]) => (
        <option key={id} value={id}>
          {label}
        </option>
      ))}
    </select>
  );
}
