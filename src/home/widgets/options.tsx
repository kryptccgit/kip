import { useMemo } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import type { Widget } from '@shared/profile';
import { UnitToggle, useUnit } from '../../components/UnitToggle';
import { backdropUrl, isVideo } from '../../lib/backdrop';
import { cls } from '../../lib/format';
import { projectPicks } from '../../lib/newThread';
import { useApp, type SettingsTab } from '../../state/store';
import { KINDS, usePicture } from './decor';
import { ACTIONS, PAGES } from './goto';
import { CHIP, Choice, Color, Field, FOCUS, NumBox, num, oneOf, PickList, str, Switch, TextBox, useList, type BodyProps, type SetOpts } from './kit';
import { MadeOptions } from './made';
import { AddLink } from './personal';
import { moved, readLink, WHICH } from './pure';
import { ALIGNS, TITLE_PX } from './start';
import { lengths } from './time';
import { CHART_DAYS, spanOf, USAGE_DAYS } from './usage';
import { WHICH_NAME } from './work';

// Each widget's own settings, for the panel beside the home screen while it is arranged.

const ALIGN_OF: Array<[(typeof ALIGNS)[number], string]> = [['left', 'Left'], ['center', 'Middle'], ['right', 'Right']];

function Span({ w, set, of }: BodyProps & { of: Array<[string, string]> }) {
  const unit = useUnit();
  return (
    <>
      <Choice label="Shows" value={String(spanOf(w.opts.days, of))} of={of} onPick={(v) => set({ days: Number(v) })} />
      <Field label="Counts in" note="The same choice everywhere in the app."><UnitToggle unit={unit} /></Field>
    </>
  );
}
function Threads({ w, set }: BodyProps) {
  const projects = useApp((s) => s.projects);
  const threads = useApp((s) => s.threads);
  const picks = useMemo(() => projectPicks(projects, threads), [projects, threads]);
  const which = oneOf(w.opts.which, WHICH);
  const project = str(w.opts.project);
  return (
    <>
      <Choice label="Which threads" value={which} of={WHICH.map((x) => [x, WHICH_NAME[x]])} onPick={(v) => set({ which: v, ...(v === 'project' && !picks.some((p) => p.id === project) ? { project: picks[0]?.id ?? '' } : {}) })} />
      {which === 'project' && (
        <Field label="Project">
          <select aria-label="Project" value={picks.some((p) => p.id === project) ? project : ''} onChange={(e) => set({ project: e.target.value })} className="input">
            <option value="" disabled className="bg-krypt-panel">Pick one</option>
            {picks.map((p) => <option key={p.id} value={p.id} className="bg-krypt-panel">{p.name}</option>)}
          </select>
        </Field>
      )}
      <NumBox label="How many" value={num(w.opts.count, 8, 1, 50)} lo={1} hi={50} onSave={(count) => set({ count })} />
    </>
  );
}
function Links({ w, set }: BodyProps) {
  const items = useList(w.opts.items).filter(readLink);
  const btn = cls('rounded-md p-1 text-white/45 hover:bg-white/10 hover:text-white disabled:opacity-25', FOCUS);
  return (
    <Field label="Links" note="They open in your browser.">
      <div className="mb-2 space-y-0.5">
        {items.map((item, i) => {
          const l = readLink(item)!;
          return (
            <div key={i} className="flex items-center gap-1 rounded-lg bg-white/[0.05] px-2 py-1 text-xs">
              <span className="min-w-0 flex-1 truncate text-white/90" title={l.url}>{l.name}</span>
              <button disabled={!i} onClick={() => set({ items: moved(items, i, i - 1) })} aria-label={`Move ${l.name} up`} title="Up" className={btn}><ArrowUp className="h-3.5 w-3.5" /></button>
              <button disabled={i === items.length - 1} onClick={() => set({ items: moved(items, i, i + 1) })} aria-label={`Move ${l.name} down`} title="Down" className={btn}><ArrowDown className="h-3.5 w-3.5" /></button>
              <button onClick={() => set({ items: items.filter((_, k) => k !== i) })} aria-label={`Delete ${l.name}`} title="Delete" className={btn}><X className="h-3.5 w-3.5" /></button>
            </div>
          );
        })}
      </div>
      {items.length < 100 && <AddLink onAdd={(item) => set({ items: [...items, item] })} />}
    </Field>
  );
}
function Picture({ w, set }: BodyProps) {
  const p = usePicture(set);
  const file = str(w.opts.file);
  return (
    <>
      <Field label="Picture" note="A copy is kept in the app. The widget's heading is read out as its description.">
        <div {...p.drop} className={cls('flex items-center gap-2 rounded-xl', p.over && 'ring-2 ring-krypt-purple')}>
          {file && !isVideo(file) && <img src={backdropUrl(file)} alt="" className="h-12 w-12 rounded-lg object-cover" />}
          <button onClick={p.pick} disabled={p.busy} className={cls(CHIP, 'h-8 px-3 text-xs disabled:opacity-50')}>{file ? 'Pick another' : 'Pick a picture'}</button>
          {file && <button onClick={() => set({ file: '' })} className={cls(CHIP, 'h-8 px-3 text-xs')}>Take it out</button>}
        </div>
      </Field>
      <Choice label="Fit" value={oneOf(w.opts.fit, ['cover', 'contain'] as const)} of={[['cover', 'Fill the box'], ['contain', 'Show all of it']]} onPick={(fit) => set({ fit })} />
      <Switch label="Round corners" on={w.opts.round !== false} onChange={(round) => set({ round })} />
    </>
  );
}
/** No options of its own: where what it shows is set. */
function Elsewhere({ children, tab, label }: { children: string; tab?: SettingsTab; label?: string }) {
  return (
    <div className="text-xs leading-relaxed text-white/55">
      {children}
      {tab && <button onClick={() => useApp.getState().openSettings(tab)} className={cls(CHIP, 'mt-2 h-8 px-3 text-xs')}>{label}</button>}
    </div>
  );
}

export function Form({ w, set }: { w: Widget; set: SetOpts }) {
  const o = w.opts;
  const show = useList(o.show);
  switch (w.type) {
    case 'title':
      return (
        <>
          <TextBox label="Words" note="Empty: a greeting that follows the time of day." placeholder="Good morning" value={str(o.text)} max={200} onSave={(text) => set({ text })} />
          <Choice label="Size" value={oneOf(o.size, ['l', 's', 'm', 'xl'] as const)} of={(Object.keys(TITLE_PX) as Array<keyof typeof TITLE_PX>).map((k) => [k, { s: 'Small', m: 'Medium', l: 'Large', xl: 'Huge' }[k]])} onPick={(size) => set({ size })} />
          <Choice label="Side" value={oneOf(o.align, ALIGNS)} of={ALIGN_OF} onPick={(align) => set({ align })} />
        </>
      );
    case 'actions':
      return <PickList label="Buttons" all={ACTIONS} picked={show} onPick={(ids) => set({ show: ids })} />;
    case 'pages':
      return <PickList label="Pages" all={PAGES} picked={show} onPick={(ids) => set({ show: ids })} />;
    case 'threads':
      return <Threads w={w} set={set} />;
    case 'projects':
      return <NumBox label="How many" note="The ones you worked in last come first." value={num(o.count, 8, 1, 50)} lo={1} hi={50} onSave={(count) => set({ count })} />;
    case 'automations':
      return <NumBox label="How many" value={num(o.count, 5, 1, 50)} lo={1} hi={50} onSave={(count) => set({ count })} />;
    case 'usage':
      return <Span w={w} set={set} of={USAGE_DAYS} />;
    case 'chart':
      return <Span w={w} set={set} of={CHART_DAYS} />;
    case 'clock':
      return (
        <>
          <Choice label="Face" value={oneOf(o.face, ['digital', 'analog'] as const)} of={[['digital', 'Digital'], ['analog', 'With hands']]} onPick={(face) => set({ face })} />
          {o.face !== 'analog' && <Choice label="Hours" value={oneOf(o.h24, ['system', '12', '24'] as const)} of={[['system', "Your language's"], ['12', '12'], ['24', '24']]} onPick={(h24) => set({ h24 })} />}
          <div className="flex flex-col items-start gap-2.5">
            <Switch label="Seconds" on={o.seconds === true} onChange={(seconds) => set({ seconds })} />
            <Switch label="Date" on={o.date !== false} onChange={(date) => set({ date })} />
          </div>
        </>
      );
    case 'note':
      return <Color label="Colour" value={str(o.tint)} none="No colour" onPick={(tint) => set({ tint })} />;
    case 'timer': {
      const l = lengths(o);
      return (
        <>
          <NumBox label="Focus" value={l.work} lo={1} hi={600} unit="minutes" onSave={(work) => set({ work })} />
          <NumBox label="Break" note="0: no break. The break starts by itself, the next focus time waits for you." value={l.rest} lo={0} hi={600} unit="minutes" onSave={(rest) => set({ rest })} />
        </>
      );
    }
    case 'links':
      return <Links w={w} set={set} />;
    case 'kip':
      return <Choice label="Shows" value={oneOf(o.kind, KINDS)} of={[['head', 'His head'], ['body', 'All of him'], ['face', 'His face']]} onPick={(kind) => set({ kind })} />;
    case 'made':
      return <MadeOptions w={w} set={set} />;
    case 'image':
      return <Picture w={w} set={set} />;
    case 'text':
      return (
        <>
          <TextBox label="Words" rows={3} value={str(o.text)} max={2000} onSave={(text) => set({ text })} />
          <NumBox label="Size" value={Math.round(num(o.size, 24, 8, 200))} lo={8} hi={200} unit="px" onSave={(size) => set({ size })} />
          <Color label="Colour" value={str(o.color)} none="The app's own" onPick={(color) => set({ color })} />
          <Choice label="Side" value={oneOf(o.align, ALIGNS)} of={ALIGN_OF} onPick={(align) => set({ align })} />
          <Switch label="Bold" on={o.bold !== false} onChange={(bold) => set({ bold })} />
        </>
      );
    case 'divider':
      return <Choice label="Direction" value={oneOf(o.dir, ['across', 'down'] as const)} of={[['across', 'Across'], ['down', 'Down']]} onPick={(dir) => set({ dir })} />;
    case 'ask':
      return <Elsewhere tab="general" label="Defaults for new threads">Folder, model and access are picked in the box itself. It starts on what new threads start on.</Elsewhere>;
    case 'limits':
      return <Elsewhere tab="agents" label="Open Agent programs">Shows every AI that tells its limits, the same as the sidebar. Which are asked is set beside each one.</Elsewhere>;
    case 'todo':
      return <Elsewhere>Edit the list in the widget. Drag a line to move it, or press Alt with the up and down arrows.</Elsewhere>;
    case 'pickup':
    case 'status':
    case 'brain':
    case 'calendar':
    case 'profiles':
      return <Elsewhere>Nothing to set here. Its size, heading and card are yours to change.</Elsewhere>;
  }
}
