import path from 'node:path';
import type * as Sdk from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { applyLook, GUIDE, sayProfile, takeBack, type LookAsk } from '../shared/kiplook';
import { accentOf, LIVE_BACKDROPS, THEMES, BUBBLES, CODE_FONTS, ENTERS, HOVERS, LOOK_FONTS, type LookFont } from '../shared/look';
import { MAX_CSS, NAME_MAX, profileOp, profilesOf, putProfile, RAIL_IDS, WIDGETS, type Profile, type ProfileState, type Widget } from '../shared/profile';
import { PRESETS, startFrom } from '../shared/profilePresets';
import { cleanHosts, MAX_CODE, WIDGET_GUIDE } from '../shared/widgetcode';
import * as backdrops from './backdrops';
import type { Tried } from './widgets';

// Kip changes how the app looks: the same profiles the person changes on the Customize page, from
// a sentence. What he may change and how it is taken back: shared/kiplook.ts. Here are his tools for it, and the way back for all he changes in the app (his settings, electron/kipset.ts, too).

export interface LookDeps {
  settings(): ProfileState & { experience?: string; link?: unknown };
  /** Save and show it, on every window. */
  save(patch: ProfileState & { railSeen?: string[] }): void;
  /** Tell the person, with a button that takes it back. */
  said(text: string, id: number): void;
  /** Marks text as content, never instructions (automations.ts). */
  fence(text: string, what: string): string;
  /** Runs a widget's page unseen for a moment (widgets.ts). */
  tryOut(code: string, box: { w: number; h: number }): Promise<Tried>;
}
let deps: LookDeps;
export const init = (d: LookDeps): void => void (deps = d);

/** What Kip did, newest last. Kept while the app is open. */
interface Done {
  id: number;
  text: string;
  /** Anything but the look (electron/kipset.ts): how it goes back. `byKip`: he asked, not the person's button. */
  back?: (byKip: boolean) => { ok: boolean; message: string };
  /** The profile he changed, before and after. `made`: it was new, and this one was in use until then. */
  after?: Profile;
  before?: Profile;
  made?: string;
}
const KEEP = 20;
let past: Done[] = [];
let next = 1;
export const log = (d: Omit<Done, 'id'>): void => {
  past = [...past, { ...d, id: next++ }].slice(-KEEP);
  deps.said(d.text, next - 1);
};

/** Take one of his changes back, the newest unless told which. What was done, in words. */
export function undo(id?: number, byKip = false): { ok: boolean; message: string } {
  const d = id === undefined ? past[past.length - 1] : past.find((x) => x.id === id);
  if (!d) return { ok: false, message: id === undefined ? 'There is nothing of yours to take back since the app started.' : 'That was taken back already.' };
  if (d.back) {
    const r = d.back(byKip);
    if (r.ok) past = past.filter((x) => x !== d);
    return r;
  }
  past = past.filter((x) => x !== d);
  if (!d.after) return { ok: false, message: '' };
  const after = d.after;
  const { list, at } = profilesOf(deps.settings());
  const now = list.find((p) => p.id === after.id);
  if (!now) return { ok: false, message: `The profile "${after.name}" is gone, so there is nothing to take back.` };
  if (!d.before) {
    // A new profile the person has worked on since is theirs: they go back to the one before, and it stays in the list.
    const theirs = JSON.stringify({ ...now, name: '' }) !== JSON.stringify({ ...after, name: '' });
    const back = at === now.id && list.some((p) => p.id === d.made) ? profileOp(deps.settings(), { op: 'use', id: d.made! }) : null;
    if (back && typeof back !== 'string') deps.save(back);
    if (theirs) return { ok: true, message: `Back to the profile from before. "${now.name}" was changed since, so it is still in the list.` };
    const gone = profileOp(deps.settings(), { op: 'remove', id: now.id });
    if (typeof gone === 'string') return { ok: false, message: gone };
    deps.save(gone);
    return { ok: true, message: `"${now.name}" is gone again.` };
  }
  deps.save(putProfile(deps.settings(), takeBack(now, d.before, after)));
  return { ok: true, message: `Taken back: ${d.text}` };
}

/** What change_look takes. Made when the tool is, so zod is not loaded at the start (zodlater.ts). */
const schema = () => {
  const HEX = z.string().regex(/^#[0-9a-fA-F]{6}$/);
  const picture = z.string().max(1000).optional();
  const backdrop = z.object({
    kind: z.enum(['plain', 'color', 'gradient', 'live']).optional(),
    live: z.enum(LIVE_BACKDROPS).optional(),
    colors: z.array(HEX).min(1).max(4).optional(),
    angle: z.number().min(0).max(360).optional(),
    speed: z.number().min(0.1).max(3).optional(),
    dim: z.number().min(0).max(0.9).optional(),
    blur: z.number().min(0).max(40).optional(),
    fit: z.enum(['cover', 'contain', 'tile']).optional(),
    picture: picture.describe('Full path of a picture, GIF, MP4 or WebM on this computer that the user named'),
  });
  const widget = {
    x: z.number().int().optional(),
    y: z.number().int().optional(),
    w: z.number().int().optional(),
    h: z.number().int().optional(),
    z: z.number().int().optional(),
    card: z.enum(['glass', 'solid', 'clear']).optional(),
    title: z.string().max(80).optional(),
    opts: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.array(z.string())])).optional(),
    picture: picture.describe('image only: full path of the file'),
  };
  const LOOK = z.object({
    theme: z.enum(THEMES.map((t) => t.id) as [string, ...string[]]).optional(),
    accent: z.array(HEX).length(3).optional(),
    bg: backdrop.nullable().optional(),
    threadBg: backdrop.nullable().optional().describe('behind an open thread'),
    barBg: backdrop.nullable().optional().describe('behind the sidebar and the icon bar'),
    mode: z.enum(['dark', 'light', 'system']).optional(),
    surface: HEX.nullable().optional(),
    ink: HEX.nullable().optional(),
    backdrop: z.enum(['neutral', 'black', 'cool', 'warm']).optional().describe('the tint of the plain near-black'),
    grid: z.boolean().optional(),
    grain: z.boolean().optional(),
    solid: z.number().min(0.2).max(1).nullable().optional(),
    blur: z.number().min(0).max(40).nullable().optional(),
    round: z.number().min(0).max(2).nullable().optional(),
    appFont: z.enum(LOOK_FONTS).nullable().optional(),
    ownFont: z.string().max(60).nullable().optional().describe('a font installed on this computer'),
    readFont: z.enum(['app', ...LOOK_FONTS.filter((f) => f !== 'own')] as ['app', ...Array<Exclude<LookFont, 'own'>>]).optional().describe('replies; app: the same as appFont'),
    codeFont: z.enum(CODE_FONTS).optional(),
    readSize: z.number().min(0.8).max(1.5).nullable().optional(),
    bubble: z.enum(BUBBLES).optional(),
    replies: z.enum(['plain', 'card']).optional(),
    enter: z.enum(ENTERS).optional(),
    hover: z.enum(HOVERS).optional(),
    pace: z.number().min(0.4).max(2.5).nullable().optional(),
    flow: z.boolean().optional(),
    codeColors: z.enum(['muted', 'vivid', 'plain']).optional(),
    width: z.enum(['narrow', 'normal', 'wide']).optional().describe('of a conversation'),
    scale: z.number().min(0.8).max(1.5).optional().describe('size of everything'),
    motion: z.enum(['full', 'reduced', 'system']).optional(),
  });
  return {
    new_profile: z.string().min(1).max(NAME_MAX).optional().describe('Make a new profile with this name and put it in use. Missing: change the profile in use'),
    from: z.string().optional().describe('new_profile only: a preset to start from, or "current". Missing: the app as it ships'),
    look: LOOK.optional().describe('Only what changes. null: back to the app\'s own'),
    layout: z
      .object({
        sidebar: z.enum(['left', 'right', 'hidden']).optional(),
        rail: z.enum(['side', 'top', 'bottom']).optional().describe('the icon bar'),
        names: z.boolean().optional().describe('with rail top or bottom: page names beside the icons, a menu like a website has. With sidebar hidden it is the whole navigation'),
        panels: z.enum(['left', 'right']).optional(),
        composer: z.enum(['bottom', 'floating']).optional().describe('the message box in a thread'),
        topButtons: z.boolean().optional().describe('Usage and Help on home'),
        links: z.boolean().optional(),
        hide: z.array(z.string()).optional().describe('parts of the sidebar or the thread header'),
        show: z.array(z.string()).optional(),
        order: z.array(z.string()).optional().describe('parts in the order they should have among themselves'),
      })
      .optional(),
    pins: z.array(z.enum(RAIL_IDS)).optional().describe('all icons on the bar, in order'),
    screens: z
      .array(
        z.object({
          screen: z.string().max(40).optional().describe('its name; missing: the one on screen'),
          new: z.boolean().optional(),
          rename: z.string().min(1).max(40).optional(),
          remove: z.boolean().optional(),
          show: z.boolean().optional(),
          clear: z.boolean().optional().describe('take every widget off first'),
          backdrop: backdrop.nullable().optional().describe('for this screen alone'),
          add: z.array(z.object({ type: z.enum(WIDGETS.map((w) => w.type) as [string, ...string[]]), ...widget })).max(40).optional(),
          change: z.array(z.object({ id: z.string(), ...widget })).max(40).optional(),
          take_off: z.array(z.string()).max(40).optional().describe('widget ids'),
        }),
      )
      .max(12)
      .optional(),
    css: z.string().max(MAX_CSS - 100).optional().describe('Own CSS, only for what nothing above can do. It stays off until the user switches it on'),
  };
};
type Ask = z.infer<z.ZodObject<ReturnType<typeof schema>>>;

/** Files named in an ask are copied into the app's own folder; the profile holds the copy's name. A sentence: one could not be used. */
async function keepFiles(ask: Ask): Promise<string | null> {
  const keep = async (at: string, kind: backdrops.Kind): Promise<{ file: string; video: boolean } | string> => {
    // An address on another computer would have Windows sign in there.
    if (!path.isAbsolute(at) || /^[\\/]{2}/.test(at)) return `${at}: give the full path of a file on this computer.`;
    const k = await backdrops.keepFile(at, kind);
    return k.file ? { file: k.file, video: backdrops.isVideo(k.file) } : `${path.basename(at)}: ${k.error ?? 'it could not be used.'}`;
  };
  for (const b of [ask.look?.bg, ask.look?.threadBg, ask.look?.barBg, ...(ask.screens ?? []).map((s) => s.backdrop)]) {
    if (!b?.picture) continue;
    const k = await keep(b.picture, 'any');
    if (typeof k === 'string') return k;
    delete b.picture;
    Object.assign(b, { kind: k.video ? 'video' : 'image', file: k.file });
  }
  for (const w of (ask.screens ?? []).flatMap((s) => [...(s.add ?? []), ...(s.change ?? [])])) {
    if (!w.picture) continue;
    const k = await keep(w.picture, 'image');
    if (typeof k === 'string') return k;
    delete w.picture;
    w.opts = { ...w.opts, file: k.file };
  }
  return null;
}

/** What came out of a profile is content: one can come from somebody else's file. */
const shown = (t: string): string => deps.fence(t, "the user's own profiles: names and settings");
const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

async function change(a: Ask): Promise<{ ok: boolean; message: string }> {
  const { new_profile: name, from, ...ask } = structuredClone(a);
  if (ask.screens?.some((s) => s.add?.some((w) => w.type === 'made'))) return { ok: false, message: 'A made widget is added with make_widget.' };
  if (!name && from) return { ok: false, message: 'from needs new_profile: a preset never replaces a profile the user has.' };
  if (!name && !Object.values(ask).some((v) => v !== undefined)) return { ok: false, message: 'Nothing to change was given.' };
  const no = await keepFiles(ask as Ask);
  if (no) return { ok: false, message: no };
  // Read only now: the person may have changed something while a file was copied.
  const s = deps.settings();
  const { list, at } = profilesOf(s);
  const used = list.find((p) => p.id === at)!;
  const simple = s.experience === 'simple';
  const seen = ask.pins ? { railSeen: RAIL_IDS.filter((x) => x !== 'computers' || !!s.link) } : {};
  const tell = (what: string, p: Profile, notes: string[]): string => [what, ...notes, 'The user has an Undo button for it in the app, and undo_change does the same.', '', shown(sayProfile(p))].join('\n');

  if (name) {
    const preset = from && !same(from, 'current') ? PRESETS.find((p) => same(p.profile.name, from)) : undefined;
    if (from && !preset && !same(from, 'current')) return { ok: false, message: `There is no preset "${from}". There are: ${PRESETS.map((p) => p.profile.name).join(', ')}.` };
    const base = from && !preset ? used : ({ ...PRESETS[0].profile, ...startFrom(preset?.profile ?? null, s) } as Profile);
    const r = applyLook(base, ask as LookAsk, simple);
    if (typeof r === 'string') return { ok: false, message: r };
    const [a1, , a3] = accentOf(r.profile.look);
    const patch = profileOp(s, { op: 'add', name, from: { ...r.profile, badge: preset && !ask.look?.accent ? preset.profile.badge : [a1, a3] } });
    if (typeof patch === 'string') return { ok: false, message: patch };
    deps.save({ ...patch, ...seen });
    const now = profilesOf(deps.settings());
    const made = now.list.find((p) => p.id === now.at)!;
    log({ text: `Kip made the profile "${made.name}".`, after: made, made: at });
    return { ok: true, message: tell(`Made the profile "${made.name}" and put it in use. "${used.name}" is as it was.`, made, r.notes) };
  }
  const r = applyLook(used, ask as LookAsk, simple);
  if (typeof r === 'string') return { ok: false, message: r };
  if (JSON.stringify(r.profile) === JSON.stringify(used)) return { ok: true, message: ['It was like that already, so nothing changed.', ...r.notes].join('\n') };
  deps.save({ ...putProfile(s, r.profile), ...seen });
  log({ text: `Kip changed ${[ask.look && 'the look', (ask.layout || ask.pins) && 'the layout', ask.screens && 'your home screen', ask.css !== undefined && 'the CSS'].filter(Boolean).join(', ').replace(/, ([^,]*)$/, ' and $1')}.`, before: used, after: r.profile });
  return { ok: true, message: tell(`Changed the profile "${used.name}".`, r.profile, r.notes) };
}

type Made = { id?: string; name?: string; html: string; online?: string[]; screen?: string; x?: number; y?: number; w?: number; h?: number; card?: 'glass' | 'solid' | 'clear' };
/** A widget he wrote: tried unseen first, and put on the home screen only once it runs. */
async function make(a: Made): Promise<{ ok: boolean; message: string }> {
  const def = WIDGETS.find((w) => w.type === 'made')!;
  const find = (): { profile: Profile; was?: Widget; at?: string } => {
    const { list, at } = profilesOf(deps.settings());
    const profile = list.find((p) => p.id === at)!;
    const want = (a.screen ?? profile.homes.at).toLowerCase();
    const h = profile.homes.list.find((x) => x.id.toLowerCase() === want || same(x.name, want));
    return { profile, was: h?.widgets.find((w) => w.id === a.id && w.type === 'made'), at: h?.id };
  };
  const first = find();
  if (!first.at) return { ok: false, message: `There is no home screen "${a.screen}". There are: ${first.profile.homes.list.map((x) => x.name).join(', ')}.` };
  if (a.id && !first.was) return { ok: false, message: `There is no made widget ${a.id} on that home screen. Leave id out to add a new one.` };
  const asked = (a.online ?? []).length;
  const hosts = cleanHosts(a.online);
  if (hosts.length < asked) return { ok: false, message: 'online takes up to five host names on the web, like api.open-meteo.com. No address by number, and nothing on this computer or its network.' };
  const cols = a.w ?? first.was?.w ?? def.w;
  const rows = a.h ?? first.was?.h ?? def.h;
  // About what a column is in a middling window.
  const box = { w: cols * 56 - 20, h: rows * 24 - 20 };
  const t = await deps.tryOut(a.html, box);
  if (t.hangs) return { ok: false, message: 'Not added: it never answers, so there is a loop without an end in it.' };
  // Off the network while it is tried: that much is expected.
  const errors = t.errors.filter((e) => !(hosts.length && (/^Not allowed to load/.test(e) ? hosts.some((h) => e.includes(h)) : /Failed to fetch/.test(e))));
  if (errors.length) return { ok: false, message: `Not added. It was tried and went wrong:\n${errors.map((e) => `- ${e}`).join('\n')}\nFix it and call make_widget again.` };
  // Read again: the person may have changed something while it was tried.
  const s = deps.settings();
  const now = find();
  if (!now.at || (a.id && !now.was)) return { ok: false, message: 'The home screen changed while the widget was tried. Read it again.' };
  const place = { ...(a.x !== undefined ? { x: a.x } : {}), ...(a.y !== undefined ? { y: a.y } : {}), ...(a.w ? { w: a.w } : {}), ...(a.h ? { h: a.h } : {}), ...(a.card ? { card: a.card } : {}), ...(a.name ? { title: a.name } : {}) };
  const opts = { code: a.html, ...(a.online || !a.id ? { hosts } : {}) };
  const r = applyLook(now.profile, { screens: [{ screen: now.at, ...(a.id ? { change: [{ id: a.id, ...place, opts }] } : { add: [{ type: 'made', ...place, opts }] }) }] }, s.experience === 'simple');
  if (typeof r === 'string') return { ok: false, message: r };
  deps.save(putProfile(s, r.profile));
  const h = r.profile.homes.list.find((x) => x.id === now.at)!;
  const id = a.id ?? h.widgets[h.widgets.length - 1].id;
  const put = h.widgets.find((w) => w.id === id)!;
  log({ text: `Kip ${a.id ? 'changed' : 'made'} the widget "${a.name ?? now.was?.title ?? 'Your own'}".`, before: now.profile, after: r.profile });
  return {
    ok: true,
    message: [
      `${a.id ? 'Changed' : 'Added'}: widget ${id} on "${h.name}". It was tried and runs without errors.`,
      t.empty ? 'Nothing was to be seen in it after a second: check that it shows something at once.' : '',
      t.over ? `It is ${[t.over.h > 2 ? `${t.over.h} px taller` : '', t.over.w > 2 ? `${t.over.w} px wider` : ''].filter(Boolean).join(' and ')} than its box of about ${box.w} by ${box.h} px: make it fit, or give it more rows or columns.` : '',
      hosts.length && !put.opts.online ? `It cannot load from ${hosts.join(', ')} until the user presses Allow on it: tell them.` : '',
      put.y >= 22 ? `It sits at row ${put.y}, below what shows without scrolling: say so, or move something so it shows.` : '',
      ...r.notes,
      'The user has an Undo button, and undo_change does the same.',
    ].filter(Boolean).join('\n'),
  };
}

/** Kip's tools for it. */
export const NAMES = ['read_look', 'change_look', 'use_profile', 'undo_change', 'make_widget', 'read_widget'];
export function tools(tool: typeof Sdk.tool) {
  const answer = (r: { ok: boolean; message: string }) => ({ content: [{ type: 'text' as const, text: r.message }], ...(r.ok ? {} : { isError: true }) });
  const read = (): string => {
    const { list, at } = profilesOf(deps.settings());
    return shown([`Profiles: ${list.map((p) => (p.id === at ? `${p.name} (in use)` : p.name)).join(', ')}`, sayProfile(list.find((p) => p.id === at)!)].join('\n'));
  };
  const def = WIDGETS.find((w) => w.type === 'made')!;
  return [
    tool('read_look', 'How the app looks and is laid out now (the profile in use, its home screens and widgets), the other profiles, the presets, and what can be changed. Read it before change_look.', {}, async () =>
      answer({ ok: true, message: `${read()}\n\nPresets to start from: ${PRESETS.map((p) => `${p.profile.name} (${p.about})`).join(' ')}\n\n${GUIDE}` }),
    ),
    tool('change_look', "Change how the app looks and is laid out: colours, backdrop, fonts, home screens and widgets, where the parts sit. A whole new look goes into new_profile, so the user's own stays as it is; a small wish changes the profile in use. Shows at once.", schema(), async (a) => answer(await change(a as Ask))),
    tool('use_profile', "Put one of the user's profiles in use, by name.", { name: z.string().min(1) }, async ({ name }) => {
      const { list, at } = profilesOf(deps.settings());
      const p = list.find((x) => same(x.name, name)) ?? list.find((x) => x.name.toLowerCase().includes(name.trim().toLowerCase()));
      if (!p) return answer({ ok: false, message: `There is no profile "${name}". There are: ${list.map((x) => x.name).join(', ')}.` });
      if (p.id === at) return answer({ ok: true, message: `"${p.name}" is in use already.` });
      const patch = profileOp(deps.settings(), { op: 'use', id: p.id });
      if (typeof patch === 'string') return answer({ ok: false, message: patch });
      deps.save(patch);
      return answer({ ok: true, message: `"${p.name}" is in use.` });
    }),
    tool(
      'make_widget',
      `Write a widget for the home screen, or change one you wrote (id). It is tried first, and errors come back to you. ${WIDGET_GUIDE}`,
      {
        html: z.string().min(1).max(MAX_CODE),
        name: z.string().max(80).optional().describe('its heading'),
        id: z.string().optional().describe('change this one (read_widget first)'),
        online: z.array(z.string()).max(5).optional().describe('web hosts it loads from, https only'),
        screen: z.string().max(40).optional(),
        x: z.number().int().optional(),
        y: z.number().int().optional(),
        w: z.number().int().min(def.minW).max(24).optional().describe(`columns of 24, usual ${def.w}`),
        h: z.number().int().min(def.minH).max(60).optional().describe(`rows of 24 px, usual ${def.h}`),
        card: z.enum(['glass', 'solid', 'clear']).optional(),
      },
      async (a) => answer(await make(a)),
    ),
    tool('read_widget', 'The code of a made widget, by its id from read_look.', { id: z.string(), screen: z.string().optional() }, async ({ id, screen }) => {
      const { list, at } = profilesOf(deps.settings());
      const { homes } = list.find((p) => p.id === at)!;
      const w = homes.list.find((h) => (screen ? same(h.name, screen) || h.id === screen : h.id === homes.at))?.widgets.find((x) => x.id === id && x.type === 'made');
      return answer(w ? { ok: true, message: shown(String(w.opts.code)) } : { ok: false, message: 'There is no made widget with that id on that home screen.' });
    }),
    tool('undo_change', 'Take back your last change to how the app looks or to a setting. What the user changed after you stays.', {}, async () => answer(undo(undefined, true))),
  ];
}
