import { useState } from 'react';
import { Check, Copy, CopyPlus, Download, Pencil, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { DEFAULT_LOOK, type Look } from '@shared/look';
import { MAX_PROFILES, NAME_MAX, profilesOf, type HomeScreen, type Homes, type Profile } from '@shared/profile';
import { useHomes } from '../../../home/useEdit';
import { cls } from '../../../lib/format';
import { applyLook } from '../../../lib/look';
import { PRESETS, startFrom, type Preset } from '@shared/profilePresets';
import { sayInstead, wearProfile } from '../../../lib/customKeys';
import { useApp } from '../../../state/store';
import { ConfirmDelete } from '../../ui';
import { BTN, BTN_PRIMARY, Heading } from '../parts';
import { change, lookNow, sameProfile, settle, useLook, useShell } from './live';
import { readLook } from './pasted';
import { useCustomizeTab } from './tabs';
import { Arrows, Colour, FOCUS, TINY, useSort } from './ui';
import { WindowThumb } from './WindowThumb';

const homeOf = (h: Homes): HomeScreen => h.list.find((x) => x.id === h.at) ?? h.list[0];
const say = (e: unknown): string => (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
type Op = Parameters<ReturnType<typeof useApp.getState>['doProfile']>[0];
/** What is still being dragged goes into the profile in use before the list changes. */
async function act(op: Op): Promise<boolean> {
  await settle();
  return useApp.getState().doProfile(op);
}
/** Deleted, with a way back: the window still has all of it. */
async function remove(id: string): Promise<void> {
  await settle();
  const s = useApp.getState();
  const { list, at } = profilesOf(s.settings);
  const i = list.findIndex((p) => p.id === id);
  if (!(await s.doProfile({ op: 'remove', id }))) return;
  s.toast('ok', `${list[i].name} is deleted.`, { label: 'Undo', run: () => void putBack(list[i], i, id === at) });
}
async function putBack(p: Profile, to: number, wear: boolean): Promise<void> {
  await settle();
  const s = useApp.getState();
  const now = profilesOf(s.settings).at;
  if (!(await s.doProfile({ op: 'add', name: p.name, from: p }))) return;
  // Adding puts it in use, and gives it an id of its own.
  const id = useApp.getState().settings.profileId!;
  if (!wear) await s.doProfile({ op: 'use', id: now });
  await s.doProfile({ op: 'move', id, to });
}
/** The profile in use as the app ships, with a way back. */
async function reset(): Promise<boolean> {
  await settle();
  const s = useApp.getState();
  const { list, at } = profilesOf(s.settings);
  const { name, look, homes, shell, css, railPins } = list.find((p) => p.id === at)!;
  if (!(await s.doProfile({ op: 'reset' }))) return false;
  const here = sameProfile();
  s.toast('ok', `${name} is back to how Kip ships.`, { label: 'Undo', run: () => void settle().then(() => here('nothing was put back') && change({ look, homes, shell, css, railPins })) });
  return true;
}
/** Another look in place of the whole one, with a way back. */
function replaceLook(look: Look, told: string): void {
  const was = lookNow();
  const here = sameProfile();
  change({ look });
  sayInstead('look', 'ok', told, { label: 'Undo', run: () => here('nothing was put back') && change({ look: was }) });
}
/** A copy of a preset, in use at once. `again`: a second copy even when there is one of that name already. */
export async function startPreset(p: Preset, again = false): Promise<void> {
  await settle();
  const s = useApp.getState();
  const had = !again && profilesOf(s.settings).list.find((x) => x.name === p.profile.name);
  if (had) await wearProfile(had.id);
  else await s.doProfile({ op: 'add', name: p.profile.name, from: startFrom(p.profile, s.settings) });
}

export function PresetGrid({ again = false, className }: { again?: boolean; className?: string }) {
  // Where a press goes back to the one there is, the one in use is marked.
  const using = useApp((s) => (again ? '' : (s.settings.profiles?.find((p) => p.id === s.settings.profileId)?.name ?? '')));
  return (
    <div className={cls('grid gap-2', className ?? 'grid-cols-2 min-[1180px]:grid-cols-4')}>
      {PRESETS.map((p) => (
        <button key={p.profile.id} onClick={() => using !== p.profile.name && void startPreset(p, again)} {...(!again && { 'aria-pressed': using === p.profile.name })} title={again ? `Start from ${p.profile.name}` : `Use ${p.profile.name}`} className={cls('glass-tile rounded-xl p-2 text-left transition', FOCUS, using === p.profile.name ? 'ring-1 ring-white/50' : 'opacity-85 hover:opacity-100')}>
          <WindowThumb look={p.profile.look} shell={p.profile.shell} home={homeOf(p.profile.homes)} />
          <span className="mt-1.5 block text-xs font-semibold text-white/90">{p.profile.name}</span>
          <span className="block text-[11px] leading-snug text-white/50">{p.about}</span>
        </button>
      ))}
    </div>
  );
}

export function ProfilesTab() {
  const settings = useApp((s) => s.settings);
  const toast = useApp((s) => s.toast);
  const { list, at } = profilesOf(settings);
  const look = useLook();
  const [editing, setEditing] = useState<string | null>(null);
  const [cssOff, setCssOff] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pasted, setPasted] = useState('');
  const [copied, setCopied] = useState(false);
  const move = (from: number, to: number): void => void act({ op: 'move', id: list[from].id, to });
  const { order, held, item } = useSort(list, move);

  /** The system's file dialogs, one at a time. */
  const file = async (run: () => Promise<void>): Promise<void> => {
    setBusy(true);
    try {
      await settle();
      await run();
    } catch (e) {
      toast('warn', say(e));
    } finally {
      setBusy(false);
    }
  };
  const importOne = (): Promise<void> =>
    file(async () => {
      const r = await window.krypt.myProfiles.import();
      if (r.settings) {
        applyLook(r.settings.look);
        useApp.setState({ settings: r.settings });
        setCssOff(!!r.css);
      }
      if (r.error) toast('warn', r.error);
      else if (r.note) toast('ok', r.note);
    });
  const exportOne = (p: Profile): Promise<void> =>
    file(async () => {
      const r = await window.krypt.myProfiles.export(p.id);
      if (r.error) toast('warn', r.error);
      else if (r.ok) toast('ok', r.note ?? `${p.name} is saved as a file.`);
    });
  const paste = (): void => {
    const got = readLook(pasted);
    if (typeof got === 'string') return toast('warn', got);
    replaceLook(got, 'Look applied.');
    setPasted('');
  };

  return (
    <>
      {/* Above the cards: with many profiles, below them is far away. */}
      <div className="mb-2 flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="min-w-[260px] flex-1">
          <Heading note="A profile is everything about how your Kip looks: backdrop, colours, layout, home screens, text and CSS. What you change is saved by itself, into the profile in use.">Your profiles</Heading>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button className={BTN} disabled={list.length >= MAX_PROFILES} onClick={() => void act({ op: 'add', name: 'New profile', from: startFrom(null, settings) })}>
            <span className="flex items-center gap-1.5">
              <Plus size={13} /> New profile
            </span>
          </button>
          <button className={BTN} disabled={busy || list.length >= MAX_PROFILES} onClick={() => void importOne()}>
            <span className="flex items-center gap-1.5">
              <Upload size={13} /> Import a file
            </span>
          </button>
        </div>
      </div>
      {cssOff && (
        <div role="status" className="mb-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-amber-100">
          This profile came with CSS of its own. It is off until you have looked at it.{' '}
          <button className="font-semibold underline hover:text-white" onClick={() => useCustomizeTab.setState({ tab: 'css' })}>
            See its CSS
          </button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2.5 min-[1180px]:grid-cols-3">
        {order.map((p, i) => {
          const on = p.id === at;
          const edit = editing === p.id;
          return (
            // Not to be dragged while its name is being typed: selecting text would carry the card away.
            <div key={p.id} {...(edit ? {} : item(i))} className={cls('glass-tile rounded-xl p-2', on && 'ring-1 ring-white/50', held === p && 'opacity-50')}>
              <button onClick={() => !on && void wearProfile(p.id)} aria-pressed={on} aria-label={on ? `${p.name}, in use` : `Use ${p.name}`} title={on ? 'In use' : 'Use this profile'} className={cls('block w-full rounded-lg', FOCUS)}>
                <Thumb p={p} on={on} />
              </button>
              {edit ? (
                <Edit p={p} done={() => setEditing(null)} />
              ) : (
                <>
                  <div className="mt-2 flex items-center gap-2 px-1">
                    <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: `linear-gradient(135deg, ${p.badge[0]}, ${p.badge[1]})` }} />
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold text-white">{p.name}</span>
                    {on && <span className="shrink-0 text-[11px] font-semibold text-white/60">In use</span>}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center">
                    <button className={TINY} onClick={() => setEditing(p.id)} title="Name and badge" aria-label={`Name and badge of ${p.name}`}>
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button className={TINY} onClick={() => void act({ op: 'copy', id: p.id })} title="Duplicate" aria-label={`Duplicate ${p.name}`}>
                      <CopyPlus className="h-3.5 w-3.5" />
                    </button>
                    <button className={TINY} disabled={busy} onClick={() => void exportOne(p)} title="Save as a file" aria-label={`Save ${p.name} as a file`}>
                      <Download className="h-3.5 w-3.5" />
                    </button>
                    {list.length > 1 && <Arrows at={i} of={list.length} name={p.name} onMove={move} />}
                    <span className="flex-1" />
                    {list.length > 1 && (
                      <ConfirmDelete question="Delete it?" title={`Delete ${p.name}`} className={cls(TINY, 'hover:bg-rose-500/15 hover:text-rose-200')} onConfirm={() => void remove(p.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </ConfirmDelete>
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <ConfirmDelete className={BTN} question="Back to how Kip ships? Its home screens and CSS go too." onConfirm={() => void reset().then((ok) => ok && setCssOff(false))}>
          <span className="flex items-center gap-1.5">
            <RotateCcw size={13} /> Reset this one
          </span>
        </ConfirmDelete>
      </div>

      <Heading note="Each makes a new profile and puts it in use. The ones you have stay as they are.">Start from</Heading>
      <PresetGrid again />

      <Heading note="A look is plain text: colours, fonts and choices, nothing else. No pictures, no layout, no home screens. Pass it to someone, or paste theirs.">Share just the colours</Heading>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className={BTN}
          onClick={() => {
            // A picture is a file on this computer: its name says nothing on another one.
            const { bg, ...rest } = look;
            void navigator.clipboard.writeText(JSON.stringify(bg && bg.kind !== 'image' && bg.kind !== 'video' ? { ...rest, bg: { ...bg, file: undefined } } : rest)).then(
              () => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              },
              () => toast('warn', 'Could not copy.'),
            );
          }}
        >
          <span className="flex items-center gap-1.5">
            {copied ? <Check size={13} /> : <Copy size={13} />}
            {copied ? 'Copied' : 'Copy this look'}
          </span>
        </button>
        <button className={BTN} onClick={() => replaceLook(DEFAULT_LOOK, "Back to Krypt's look.")}>
          <span className="flex items-center gap-1.5">
            <RotateCcw size={13} />
            Back to Krypt&apos;s look
          </span>
        </button>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <input value={pasted} onChange={(e) => setPasted(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && pasted.trim() && paste()} placeholder="Paste a look here" aria-label="Paste a look here" spellCheck={false} className="input flex-1 py-1.5 font-mono text-xs" />
        <button className={BTN_PRIMARY} disabled={!pasted.trim()} onClick={paste}>
          Apply
        </button>
      </div>
    </>
  );
}

/** The one in use is drawn from what is on screen now, the others as they were left. */
function Thumb({ p, on }: { p: Profile; on: boolean }) {
  return on ? <LiveThumb /> : <WindowThumb look={p.look} shell={p.shell} home={homeOf(p.homes)} />;
}
function LiveThumb() {
  return <WindowThumb look={useLook()} shell={useShell()} home={homeOf(useHomes())} />;
}

function Edit({ p, done }: { p: Profile; done: () => void }) {
  const [name, setName] = useState(p.name);
  const [badge, setBadge] = useState(p.badge);
  const save = (): void => {
    void act({ op: 'name', id: p.id, name, badge });
    done();
  };
  return (
    <div
      className="mt-2 space-y-2 px-1 pb-1"
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) save();
        if (e.key === 'Escape') {
          e.preventDefault();
          done();
        }
      }}
    >
      <input autoFocus onFocus={(e) => e.target.select()} value={name} maxLength={NAME_MAX} onChange={(e) => setName(e.target.value)} className="input py-1 text-sm" aria-label="Name of the profile" />
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-xs text-white/55">Badge</span>
        <Colour hex={false} name="Badge, first colour" value={badge[0]} onChange={(c) => setBadge([c, badge[1]])} />
        <Colour hex={false} name="Badge, second colour" value={badge[1]} onChange={(c) => setBadge([badge[0], c])} />
        <span className="ml-auto flex items-center gap-1.5">
          <button className="rounded-lg px-2 py-1.5 text-xs font-semibold text-white/60 hover:text-white" onClick={done}>
            Cancel
          </button>
          <button className={BTN_PRIMARY} onClick={save}>
            Save
          </button>
        </span>
      </div>
    </div>
  );
}
