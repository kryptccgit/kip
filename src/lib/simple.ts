// Simple and Advanced (settings.experience). Simple is a different way of using the app, not only fewer buttons: a
// short list of models with what each is for, modes in plain words, a guided settings page of choices instead of
// knobs, starter tasks in an empty thread, a getting-started list, and approval cards that say what saying yes does.
// Nothing is switched off underneath: a thread started in Advanced keeps what it has, and every page is still
// reachable from the guided one. Missing: Advanced (an install from before this existed keeps its app as it was);
// a new install picks in the first-run guide.

import { modeRank, twoModes } from '../../shared/agentmodes';
import { builtinTiers } from '../../shared/agentTiers';
import { byName, plainFields, startsWhen, words } from '../../shared/plain';
import { useApp } from '../state/store';
import { DEFAULT_CLAUDE, MODES, type Automation, type PermissionMode, type ProviderView, type Settings } from '../../shared/types';
import { OFF, parsePick, type PickGroup, type PickOption } from './models';

export const useSimple = (): boolean => useApp((s) => s.settings.experience === 'simple');

/** The Claude models Simple offers, with what each is for. */
export const SIMPLE_CLAUDE: Array<{ id: string; label: string; note: string }> = [
  { id: DEFAULT_CLAUDE, label: 'Opus 5.6 · best for most work', note: 'Strong at long coding work. The default.' },
  { id: 'claude-sonnet-5-6', label: 'Sonnet 5.6 · faster', note: 'Quick everyday coding, costs less.' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5 · quick and cheap', note: 'Small jobs and questions.' },
];

/** A heading in Simple's menu shows this many models; the rest are one press away (`PickGroup.more`). */
const SHORT = 8;

/** What an agent's models are for, in the menu's order: Auto's Hard, Everyday and Quick in plain words. */
const NOTES = ['for hard work', 'good for most work', 'quick and cheap'];
/**
 * What the app knows about the agents' models, by menu value, from their list prices or family names (the sorting Auto
 * starts with). Nothing is said about an agent it can only guess at.
 */
export function modelNotes(s: Pick<Settings, 'pricedModels'>, providers: ProviderView[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const p of providers) {
    if (p.kind !== 'acp' || !p.agentModels?.length) continue;
    const t = builtinTiers(p, p.agentModels, s.pricedModels?.[p.id]);
    // One model in two tiers is an everyday one.
    for (const [m, note] of [[t.hard, NOTES[0]], [t.small, NOTES[2]], [t.normal, NOTES[1]]] as const) if (m) out[`${p.id}::${m}`] = note;
  }
  return out;
}

/**
 * The model menu as Simple shows it: everything the person has set up, in the menu's own order, with a short list under
 * each heading. Nothing is left out: the rest of a long list is in `more`, and search covers it.
 */
export function simpleGroups(groups: PickGroup[], current: string, notes: Record<string, string> = {}): PickGroup[] {
  const out = groups
    .filter((g) => g.options.length)
    .map((g): PickGroup => {
      const { hint, ...rest } = g;
      // Kept by modelGroups for a model that is gone from every list: the thread is still on it.
      if (g.label === 'Current') return { ...rest, label: 'Now' };
      const { pid } = parsePick(g.options[0].value);
      let label = g.label;
      let note: string | undefined;
      let options: PickOption[];
      if (g.agent) {
        const named = g.options.filter((o) => parsePick(o.value).model);
        const said = (o: PickOption): PickOption => (notes[o.value] && !o.free ? { ...o, label: `${o.label} · ${notes[o.value]}`, short: `${g.label} / ${o.label}` } : o);
        // A long list shows the ones the app knows something about, the strongest first, as Claude's does.
        const best = NOTES.flatMap((n) => named.filter((o) => !o.free && notes[o.value] === n));
        options = (named.filter((o) => !o.free).length <= SHORT ? g.options : [...g.options.filter((o) => !parsePick(o.value).model), ...best, ...named.filter((o) => o.free)]).map(said);
        if (hint === OFF) note = hint;
        else if (!named.length) note = 'Its models show here once it has started.';
      } else if (pid === 'claude') {
        options = SIMPLE_CLAUDE.flatMap((m) => g.options.filter((o) => o.value === `claude::${m.id}`).map((o) => ({ ...o, label: m.label })));
        // Simple's Settings has no General page: the sign-in is on its first one.
        if (hint) note = 'Nobody is signed in to Claude here. Open Settings to sign in.';
      } else if (pid === 'free') {
        label = 'Free';
        options = g.options.filter((o) => o.value === 'free::auto').map((o) => ({ ...o, label: g.options.length > 1 ? 'Free models · rotates between free services' : 'Free models · not set up yet (Settings)' }));
      } else options = g.options.slice(0, SHORT);
      const more = g.options.filter((o) => !options.some((x) => x.value === o.value));
      // The one in use is always in sight.
      const at = more.findIndex((o) => o.value === current);
      if (at >= 0) options = [...options, ...more.splice(at, 1)];
      return { ...rest, label, options, ...(note ? { hint: note } : {}), ...(more.length ? { more } : {}) };
    });
  if (current && !out.some((g) => g.options.some((o) => o.value === current))) out.push({ label: 'Now', options: [{ value: current, label: parsePick(current).model || parsePick(current).pid }] });
  return out;
}

/**
 * The modes Simple offers. "Just do it" is Auto, which still asks about what looks risky. Full access asks nothing and says
 * so: it was left out until somebody whose default it is could not find it (2026-12-22).
 */
export const SIMPLE_MODES: Array<{ id: PermissionMode; label: string; note: string }> = [
  { id: 'default', label: 'Ask me first', note: 'It asks before it changes a file or runs a command. The safest start.' },
  { id: 'auto', label: 'Just do it', note: 'It works on its own and stops to ask when something looks risky. Some models ask more often.' },
  { id: 'bypassPermissions', label: 'Full access', note: 'It never asks. Every command and edit just runs, so nothing stops a bad one. Best in a project you can restore, like one in git.' },
];
export function simpleModes(current: PermissionMode): Array<{ id: PermissionMode; label: string; note: string }> {
  if (SIMPLE_MODES.some((m) => m.id === current)) return SIMPLE_MODES;
  const m = MODES.find((x) => x.id === current);
  return m ? [...SIMPLE_MODES, m] : SIMPLE_MODES;
}

/** The same choices for an agent with modes of its own; the one it is in now stays on the list when it is neither. */
export function simpleAgentModes(modes: Array<{ id: string; name: string; description?: string }>, current?: string): Array<{ id: string; name: string; description?: string }> {
  const two = twoModes(modes);
  if (!two) return modes;
  const out = [{ ...two.ask, name: SIMPLE_MODES[0].label }, { ...two.go, name: SIMPLE_MODES[1].label }];
  const full = modes.find((m) => modeRank(m) === 4);
  if (full) out.push({ ...full, name: SIMPLE_MODES[2].label });
  const now = modes.find((m) => m.id === current);
  return !now || out.some((m) => m.id === now.id) ? out : [...out, now];
}

export { plainFields, words };

/** What saying yes to an approval does, in a sentence anyone can follow. */
export function plainAsk(tool: string, kind?: string): string {
  if (tool === 'mcp__desktop__do') return 'It wants to do these steps in an app on your computer, in the background. Your mouse and keyboard stay yours.';
  if (tool === 'mcp__desktop__handover') return 'It wants to see your screen and use your apps for you.';
  if (tool.startsWith('mcp__desktop__')) return 'It wants to use your computer: this one step, with your mouse or keyboard.';
  // An agent's own tools have names of their own (often the whole command): what kind of step it is says it.
  if (kind && !tool.startsWith('mcp__')) {
    if (kind === 'execute') return plainAsk('Bash');
    if (/^(edit|delete|move)$/.test(kind)) return kind === 'edit' ? plainAsk('Edit') : `It wants to ${kind} a file.`;
    if (kind === 'fetch') return plainAsk('WebSearch');
    if (kind === 'read' || kind === 'search') return 'It wants to read files.';
    return 'It wants to take the step shown here.';
  }
  if (/^(Bash|PowerShell)$/.test(tool)) return 'It wants to run a command on your computer. Read the command first: a command can change or delete files, and can reach the internet.';
  // Nothing about Changes here: it needs a git repository, and a chat with no project has none.
  // Nor that the file is in the folder it works in: nobody checked that here. The card shows the whole path.
  if (tool === 'Write') return 'It wants to save this file. Check its name and folder first.';
  if (tool === 'Read') return 'It wants to read this file. Reading changes nothing, but what is in it goes to the model.';
  if (/^(Glob|Grep)$/.test(tool)) return 'It wants to search in this folder. Searching changes nothing, but what it finds goes to the model.';
  if (/^(Edit|MultiEdit|NotebookEdit)$/.test(tool)) return 'It wants to change this file. Check its name and folder first.';
  if (/^(WebFetch|WebSearch)$/.test(tool)) return 'It wants to look something up on the web.';
  if (tool === 'ExitPlanMode') return 'It has a plan and wants to start on it. Read the plan above first; you can change it in your own words before you approve.';
  if (/^(Agent|Task)$/.test(tool)) return 'It wants to hand part of the job to a helper agent, which works the same way it does.';
  if (tool.startsWith('mcp__chrome__')) return 'It wants to use your Chrome browser.';
  if (tool === 'mcp__krypt__create_automation') return 'It wants to set up a job that starts by itself at the times below, with nobody asking for it.';
  if (tool === 'mcp__krypt__set_automation') return 'It wants to turn an automation on or off. One that is off never starts by itself.';
  if (tool === 'mcp__krypt__update_automation') return 'It wants to change an automation you already have. The fields below are what changes; the rest stays.';
  if (tool === 'mcp__krypt__remove_automation') return 'It wants to delete this automation. It stops running and cannot be brought back.';
  if (tool === 'mcp__krypt__change_look') return 'It wants to change how the app looks. You can undo it.';
  if (tool === 'mcp__krypt__use_profile') return 'It wants to switch to another of your profiles. You can switch back at any time.';
  if (tool === 'mcp__krypt__make_widget') return 'It wants to put a widget it wrote on your home screen. It cannot reach your files or the app, and you can undo it.';
  if (tool === 'mcp__krypt__change_settings') return 'It wants to change settings of this app. You can undo it.';
  if (tool.startsWith('mcp__krypt__')) return `It wants to use Kip itself: ${words(tool.slice(12)).toLowerCase()}.`;
  if (tool.startsWith('mcp__')) return `It wants to use a tool from an add-on (${tool.split('__')[1] ?? 'a connector'}).`;
  return `It wants to use the ${tool} tool.`;
}
export const ALLOW_DENY = 'Yes lets this one step run. No stops it.';
/** The card's headline: the question itself, not the command. */
export function askTitle(tool: string, kind?: string): string {
  if (tool === 'mcp__desktop__handover') return 'Let it use your computer?';
  if (tool.startsWith('mcp__desktop__')) return 'Can it do this on your computer?';
  if (kind === 'execute' || /^(Bash|PowerShell)$/.test(tool)) return 'Can it run this command?';
  if (tool === 'Write' && !kind) return 'Can it save this file?';
  if (kind === 'edit' || /^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) return 'Can it change this file?';
  if (kind === 'delete') return 'Can it delete this?';
  if (kind === 'fetch' || /^(WebFetch|WebSearch)$/.test(tool)) return 'Can it look this up on the web?';
  if (tool === 'mcp__krypt__create_automation') return 'Can it set up this automation?';
  if (tool === 'mcp__krypt__update_automation') return 'Can it change this automation?';
  if (tool === 'mcp__krypt__remove_automation') return 'Can it delete this automation?';
  if (tool === 'mcp__krypt__change_look') return 'Can it change how the app looks?';
  if (tool === 'mcp__krypt__make_widget') return 'Can it add this widget?';
  if (tool === 'mcp__krypt__change_settings') return 'Can it change these settings?';
  if (tool === 'Read') return 'Can it read this file?';
  if (/^(Glob|Grep)$/.test(tool)) return 'Can it look through these files?';
  return 'Can it do this?';
}
/**
 * An approval about an automation the person has: Kip names it by a piece of its id, which tells them nothing. The
 * card's question with its name in it, and the fields with its name and when it starts, so two with one name differ.
 */
export function automationAsk(tool: string, input: Record<string, unknown>, list: Array<Pick<Automation, 'id' | 'name' | 'schedule' | 'event' | 'hook'>>): { title: string; fields: Record<string, unknown> } | null {
  const what = /^mcp__krypt__(set|update|remove)_automation$/.exec(tool)?.[1];
  const a = what && typeof input.automation === 'string' ? byName(list, input.automation) : undefined;
  if (!a) return null;
  const { automation: _id, on, ...rest } = input;
  const title = what === 'set' ? `Can it turn ${on ? 'on' : 'off'} "${a.name}"?` : what === 'remove' ? `Can it delete "${a.name}"?` : `Can it change "${a.name}"?`;
  return { title, fields: { automation: a.name, [what === 'update' ? 'until_now' : 'starts']: startsWhen(a), ...(what !== 'set' && on !== undefined ? { on } : {}), ...rest } };
}

/** An agent's own answers, short. A lasting yes keeps the agent's words, cut: what it covers differs by agent. */
export const answerName = (kind: string, name: string): string => (kind === 'allow_once' ? 'Yes' : kind === 'reject_once' ? 'No' : name.length > 64 ? `${name.slice(0, 63).trimEnd()}…` : name);

/** Starter tasks for an empty thread: a click puts the words in the message box, to send or change. */
export const STARTERS: Array<{ label: string; text: string }> = [
  { label: 'Explain this project', text: 'Read this project and explain what it does, how it is laid out, and how to run it. Change nothing.' },
  { label: 'Find and fix a bug', text: 'There is a bug: ' },
  { label: 'Add a feature', text: 'Add this feature: ' },
  { label: 'Write tests', text: 'Find the parts of this project with no tests and write tests for the most important one. Run them.' },
  { label: 'Review my changes', text: 'Look at my uncommitted changes and tell me what could break. Change nothing.' },
  { label: 'Tidy up the code', text: 'Find the messiest part of this project and clean it up without changing what it does. Run the tests after.' },
];
