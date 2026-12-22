import { useState } from 'react';
import { Check, Copy, RotateCcw } from 'lucide-react';
import { DEFAULT_LOOK, SCALES, THEMES, accentOf, cleanLook, darkestOnBlack, type Look } from '@shared/look';
import { useApp } from '../../state/store';
import { cls } from '../../lib/format';
import { GlassSegmented } from '../glass/GlassSegmented';
import { glassQualityState, setGlassQuality, type GlassQuality } from '../glass/glassQuality';
import { Toggle } from '../ui';
import { Markdown } from '../Markdown';
import { BTN, BTN_PRIMARY, Heading, Row } from './parts';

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

const gradient = (a: [string, string, string]): string => `linear-gradient(90deg, ${a[0]} 0%, ${a[1]} 50%, ${a[2]} 100%)`;

/** Settings, Appearance: everything about how the app looks, applied as it is picked. */
export function AppearanceTab() {
  const settings = useApp((s) => s.settings);
  const save = useApp((s) => s.saveSettings);
  const toast = useApp((s) => s.toast);
  const look = cleanLook(settings.look);
  const set = (patch: Partial<Look>): void => void save({ look: { ...look, ...patch } });
  const [quality, setQuality] = useState<GlassQuality>(glassQualityState().quality);
  const [own, setOwn] = useState<[string, string, string]>(look.accent ?? accentOf(look));
  const [pasted, setPasted] = useState('');
  const [copied, setCopied] = useState(false);
  const hex = /^#[0-9a-f]{6}$/i;
  const ownOk = own.every((c) => hex.test(c));
  const ownDim = ownOk && darkestOnBlack(own) < 3;

  const setOwnAt = (i: number, value: string): void => {
    const next = [...own] as [string, string, string];
    next[i] = value.startsWith('#') ? value : `#${value}`;
    setOwn(next);
    if (next.every((c) => hex.test(c))) set({ theme: 'custom', accent: next });
  };

  return (
    <>
      <Heading note="One accent for buttons, highlights and progress. The Krypt logo and name keep their own colours.">Theme</Heading>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {THEMES.map((t) => (
          <button
            key={t.id}
            onClick={() => set({ theme: t.id })}
            className={cls('glass-tile rounded-xl p-2.5 text-left transition', look.theme === t.id ? 'ring-1 ring-white/50' : 'opacity-80 hover:opacity-100')}
          >
            <div className="h-7 rounded-md" style={{ backgroundImage: gradient(t.accent) }} />
            <div className="mt-2 flex items-center justify-between text-xs font-semibold text-white/85">
              {t.name}
              {look.theme === t.id && <Check size={13} className="text-white/80" />}
            </div>
          </button>
        ))}
        <button
          onClick={() => {
            // Colours saved before come back. The first time it starts from the theme in use, so that can be nudged
            // rather than built from nothing.
            const start = look.accent ?? accentOf(look);
            setOwn(start);
            set({ theme: 'custom', accent: start });
          }}
          className={cls('glass-tile rounded-xl p-2.5 text-left transition', look.theme === 'custom' ? 'ring-1 ring-white/50' : 'opacity-80 hover:opacity-100')}
        >
          <div className="h-7 rounded-md" style={{ backgroundImage: gradient(look.theme === 'custom' && ownOk ? own : (look.accent ?? accentOf(look))) }} />
          <div className="mt-2 flex items-center justify-between text-xs font-semibold text-white/85">
            Your own
            {look.theme === 'custom' && <Check size={13} className="text-white/80" />}
          </div>
        </button>
      </div>
      {look.theme === 'custom' && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            {own.map((c, i) => (
              <label key={i} className="flex items-center gap-1.5 text-xs text-white/60">
                <input type="color" value={hex.test(c) ? c : '#000000'} onChange={(e) => setOwnAt(i, e.target.value)} className="h-7 w-9 cursor-pointer rounded border border-white/15 bg-transparent p-0.5" aria-label={`Colour ${i + 1}`} />
                <input value={c} onChange={(e) => setOwnAt(i, e.target.value.trim())} spellCheck={false} className="input w-[92px] py-1 font-mono text-xs" aria-label={`Colour ${i + 1} as hex`} />
              </label>
            ))}
          </div>
          <div className="text-xs text-white/45">Left, middle and right of the gradient, as #rrggbb.</div>
          {ownDim && <div className="text-xs text-amber-200/80">The darkest of these is hard to read as text on the black backdrop. Lighter colours read better.</div>}
        </div>
      )}

      <Heading>Backdrop and glass</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Backdrop" hint="The black behind everything. Black is true black, kind to OLED screens.">
          <GlassSegmented
            size="xs"
            value={look.backdrop}
            onChange={(v) => set({ backdrop: v })}
            options={[
              { value: 'neutral', label: 'Neutral' },
              { value: 'black', label: 'Black' },
              { value: 'cool', label: 'Cool' },
              { value: 'warm', label: 'Warm' },
            ]}
          />
        </Row>
        <Row label="Grid" hint="The faint lines behind the glass. They are what makes it look like it bends light.">
          <Toggle on={look.grid} onChange={(v) => set({ grid: v })} />
        </Row>
        <Row label="Grain" hint="A film grain over the backdrop.">
          <Toggle on={look.grain} onChange={(v) => set({ grain: v })} />
        </Row>
        <Row label="See-through" hint="How much of the backdrop shows through cards and panels. Solid is easiest to read.">
          <GlassSegmented
            size="xs"
            value={look.glass}
            onChange={(v) => set({ glass: v })}
            options={[
              { value: 'clear', label: 'Clear' },
              { value: 'normal', label: 'Normal' },
              { value: 'solid', label: 'Solid' },
            ]}
          />
        </Row>
        <Row label="Glass" hint="Auto drops to frost on a machine that can't hold its frame rate.">
          <GlassSegmented
            size="xs"
            value={quality}
            onChange={(q) => {
              setGlassQuality(q);
              setQuality(q);
            }}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'live', label: 'Live' },
              { value: 'frost', label: 'Frost' },
            ]}
          />
        </Row>
        <Row label="Flat visuals" hint="No blur and no backdrop texture. Lightest on weak machines.">
          <Toggle on={settings.flatVisuals} onChange={(v) => void save({ flatVisuals: v })} />
        </Row>
        <Row label="Corners" hint="Tight squares off cards, buttons and fields. Switches and dots stay round.">
          <GlassSegmented
            size="xs"
            value={look.tight ? 'tight' : 'round'}
            onChange={(v) => set({ tight: v === 'tight' })}
            options={[
              { value: 'round', label: 'Round' },
              { value: 'tight', label: 'Tight' },
            ]}
          />
        </Row>
      </div>

      <Heading>Text</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Size" hint="Everything in the window, text and spacing alike. Kip's island keeps its size.">
          <GlassSegmented
            size="xs"
            value={String(look.scale)}
            onChange={(v) => set({ scale: Number(v) })}
            options={SCALES.map((s) => ({ value: String(s), label: `${Math.round(s * 100)}%` }))}
          />
        </Row>
        <Row label="Reading font" hint="Replies and your own messages. The rest of the app stays in Chakra Petch.">
          <GlassSegmented
            size="xs"
            value={look.readFont}
            onChange={(v) => set({ readFont: v })}
            options={[
              { value: 'chakra', label: 'Chakra Petch' },
              { value: 'system', label: "This computer's" },
            ]}
          />
        </Row>
        <Row label="Code font" hint="Code in replies, diffs and the terminal (a terminal already open keeps its font).">
          <GlassSegmented
            size="xs"
            value={look.codeFont}
            onChange={(v) => set({ codeFont: v })}
            options={[
              { value: 'jetbrains', label: 'JetBrains Mono' },
              { value: 'system', label: "This computer's" },
            ]}
          />
        </Row>
        <Row label="Code colours" hint="Muted is easy on the eyes; vivid tells parts apart at a glance; plain is one colour.">
          <GlassSegmented
            size="xs"
            value={look.codeColors}
            onChange={(v) => set({ codeColors: v })}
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
            onChange={(v) => set({ width: v })}
            options={[
              { value: 'narrow', label: 'Narrow' },
              { value: 'normal', label: 'Normal' },
              { value: 'wide', label: 'Wide' },
            ]}
          />
        </Row>
      </div>
      <div className="glass-card k-read mt-3 rounded-xl px-4 py-3 text-sm text-white/85">
        <Markdown source={SAMPLE} />
      </div>

      <Heading>Motion</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Animations" hint="Reduced stops transitions and moving parts. Follow the computer uses its own reduce-motion setting.">
          <GlassSegmented
            size="xs"
            value={look.motion}
            onChange={(v) => set({ motion: v })}
            options={[
              { value: 'system', label: 'Follow the computer' },
              { value: 'full', label: 'Full' },
              { value: 'reduced', label: 'Reduced' },
            ]}
          />
        </Row>
      </div>

      <Heading note="A look is plain text: colours and choices, nothing else. Pass it to someone, or keep a few.">Share a look</Heading>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className={BTN}
          onClick={() =>
            void navigator.clipboard.writeText(JSON.stringify(look)).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              },
              () => toast('warn', 'Could not copy.'),
            )
          }
        >
          <span className="flex items-center gap-1.5">
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? 'Copied' : 'Copy this look'}
          </span>
        </button>
        <button className={BTN} onClick={() => set({ ...DEFAULT_LOOK, accent: undefined })}>
          <span className="flex items-center gap-1.5">
            <RotateCcw size={13} />
            Back to Krypt's look
          </span>
        </button>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <input value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste a look here" spellCheck={false} className="input flex-1 py-1.5 font-mono text-xs" />
        <button
          className={BTN_PRIMARY}
          disabled={!pasted.trim()}
          onClick={() => {
            let raw: unknown;
            try {
              raw = JSON.parse(pasted);
            } catch {
              return toast('warn', 'That is not a look: paste what Copy this look gives.');
            }
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return toast('warn', 'That is not a look: paste what Copy this look gives.');
            const next = cleanLook(raw);
            if (next.accent) setOwn(next.accent);
            void save({ look: next });
            setPasted('');
            toast('ok', 'Look applied.');
          }}
        >
          Apply
        </button>
      </div>
    </>
  );
}
