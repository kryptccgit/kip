import { useEffect, useState } from 'react';
import { Check, RotateCcw } from 'lucide-react';
import { accentOf, darkestOnBlack, fitted, THEMES, type Look } from '@shared/look';
import { cls } from '../../../lib/format';
import { useLookNow } from '../../../lib/look';
import { useApp } from '../../../state/store';
import { GlassSegmented } from '../../glass/GlassSegmented';
import { glassQualityState, setGlassQuality, type GlassQuality } from '../../glass/glassQuality';
import { Heading, Row } from '../parts';
import { setLook, useLook } from './live';
import { Colour, FOCUS, Slide, Switch, TINY } from './ui';

const gradient = (a: string[]): string => `linear-gradient(90deg, ${a[0]} 0%, ${a[1]} 50%, ${a[2]} 100%)`;
/** What See-through means in the two sliders' own numbers (GLASS in src/lib/look.ts). */
const GLASS: Record<Look['glass'], { solid: number; blur: number }> = { clear: { solid: 0.6, blur: 22 }, normal: { solid: 0.84, blur: 16 }, solid: { solid: 0.97, blur: 10 } };

export function ColoursTab() {
  const flat = useApp((s) => s.settings.flatVisuals);
  const look = useLook();
  const [quality, setQuality] = useState<GlassQuality>(glassQualityState().quality);
  const light = useLookNow((s) => s.light);
  const { ink, surface } = fitted(look, light);
  const own = look.theme === 'custom' && look.accent;
  const start = look.accent ?? accentOf(look);
  const [draft, setDraft] = useState(start);
  useEffect(() => {
    if (look.accent) setDraft(look.accent);
  }, [look.accent]);
  const finer = look.solid !== undefined || look.blur !== undefined;

  return (
    <>
      <Heading>Light or dark</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Mode" hint="Light: dark text on pale panels, in the whole app. Your colours and backdrop turn over with it, and back.">
          <GlassSegmented size="xs" value={look.mode ?? 'dark'} onChange={(mode) => setLook({ mode })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: "This computer's" }]} />
        </Row>
      </div>

      <Heading note="One accent for buttons, highlights and progress. The Krypt logo and name keep their own colours.">Theme</Heading>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[...THEMES, { id: 'custom', name: 'Your own', accent: start }].map((t) => (
          <button
            key={t.id}
            aria-pressed={look.theme === t.id}
            // Colours saved before come back. The first time it starts from the theme in use, so that can be nudged
            // rather than built from nothing.
            onClick={() => setLook(t.id === 'custom' ? { theme: 'custom', accent: start } : { theme: t.id })}
            className={cls('glass-tile rounded-xl p-2.5 text-left transition', FOCUS, look.theme === t.id ? 'ring-1 ring-white/50' : 'opacity-80 hover:opacity-100')}
          >
            <div className="h-7 rounded-md" style={{ backgroundImage: gradient(t.accent) }} />
            <div className="mt-2 flex items-center justify-between text-xs font-semibold text-white/85">
              {t.name}
              {look.theme === t.id && <Check size={13} className="text-white/80" />}
            </div>
          </button>
        ))}
      </div>
      {own && (
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            {draft.map((c, i) => (
              <Colour
                key={i}
                name={`Accent colour ${i + 1}`}
                value={c}
                onChange={(v, more) => {
                  const next = draft.map((x, n) => (n === i ? v : x)) as [string, string, string];
                  setDraft(next);
                  setLook({ theme: 'custom', accent: next }, more);
                }}
              />
            ))}
          </div>
          <div className="text-xs text-white/45">Left, middle and right of the gradient, as #rrggbb.</div>
          {!light && darkestOnBlack(own) < 3 && <div className="text-xs text-amber-200/80">The darkest of these is hard to read as text on the black backdrop. Lighter colours read better.</div>}
        </div>
      )}

      <Heading>Text and panels</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Text colour" hint="Text, icons and thin lines. One that does not read on the panels is moved until it does.">
          <Picked name="Text colour" value={ink} unless={light ? '#16161D' : '#FFFFFF'} onChange={(ink, more) => setLook({ ink }, more)} />
        </Row>
        <Row label="Panel colour" hint="Cards and panels are tinted with it. They are kept dark enough for light text, or pale enough for dark.">
          <Picked name="Panel colour" value={surface} unless={light ? '#FFFFFF' : '#141418'} onChange={(surface, more) => setLook({ surface }, more)} />
        </Row>
      </div>

      <Heading>Glass</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="See-through" hint="How much of the backdrop shows through cards and panels. Solid is easiest to read.">
          <GlassSegmented
            size="xs"
            value={finer ? 'own' : look.glass}
            onChange={(v) => v !== 'own' && setLook({ glass: v, solid: undefined, blur: undefined })}
            options={[{ value: 'clear', label: 'Clear' }, { value: 'normal', label: 'Normal' }, { value: 'solid', label: 'Solid' }, ...(finer ? [{ value: 'own' as const, label: 'Your own' }] : [])]}
          />
        </Row>
        <Slide label="Solidness" hint="The same, by hand." value={look.solid ?? GLASS[look.glass].solid} min={0.2} max={1} step={0.01} show={`${Math.round((look.solid ?? GLASS[look.glass].solid) * 100)}%`} onChange={(solid, more) => setLook({ solid }, more)} reset={look.solid === undefined ? undefined : () => setLook({ solid: undefined })} />
        <Slide label="Glass blur" hint="How soft the backdrop is behind a card." value={look.blur ?? GLASS[look.glass].blur} min={0} max={40} step={1} show={`${look.blur ?? GLASS[look.glass].blur} px`} onChange={(blur, more) => setLook({ blur }, more)} reset={look.blur === undefined ? undefined : () => setLook({ blur: undefined })} />
        <Row label="Glass" hint="Auto drops to frost on a machine that can't hold its frame rate. This one is for this computer, whatever the profile.">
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
        <Row label="Flat visuals" hint="No blur and no backdrop texture. Lightest on weak machines. For every profile.">
          <Switch name="Flat visuals" on={flat} onChange={(v) => void useApp.getState().saveSettings({ flatVisuals: v })} />
        </Row>
        <Row label="Grid" hint="The faint lines behind the glass. They are what makes it look like it bends light.">
          <Switch name="Grid" on={look.grid} onChange={(v) => setLook({ grid: v })} />
        </Row>
        <Row label="Grain" hint="A film grain over the backdrop.">
          <Switch name="Grain" on={look.grain} onChange={(v) => setLook({ grain: v })} />
        </Row>
      </div>

      <Heading>Shape</Heading>
      <div className="divide-y divide-white/[0.06]">
        <Row label="Corners" hint="Tight squares off cards, buttons and fields. Switches and dots stay round.">
          <GlassSegmented
            size="xs"
            value={look.round !== undefined ? 'own' : look.tight ? 'tight' : 'round'}
            onChange={(v) => v !== 'own' && setLook({ tight: v === 'tight', round: undefined })}
            options={[{ value: 'round', label: 'Round' }, { value: 'tight', label: 'Tight' }, ...(look.round !== undefined ? [{ value: 'own' as const, label: 'Your own' }] : [])]}
          />
        </Row>
        <Slide label="Roundness" hint="From square to twice as round as it ships." value={look.round ?? (look.tight ? 0.5 : 1)} min={0} max={2} step={0.05} show={`${Math.round((look.round ?? (look.tight ? 0.5 : 1)) * 100)}%`} onChange={(round, more) => setLook({ round }, more)} reset={look.round === undefined ? undefined : () => setLook({ round: undefined })} />
      </div>
    </>
  );
}

function Picked({ name, value, unless, onChange }: { name: string; value: string | undefined; unless: string; onChange: (v: string | undefined, more: boolean) => void }) {
  return (
    <span className="flex items-center gap-1.5">
      {value && (
        <button className={TINY} onClick={() => onChange(undefined, false)} title="As it ships" aria-label={`${name}: as it ships`}>
          <RotateCcw className="h-3.5 w-3.5" />
        </button>
      )}
      <Colour name={name} value={value ?? unless} onChange={onChange} />
    </span>
  );
}
