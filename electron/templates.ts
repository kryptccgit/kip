// Agent templates: the person's named starting points for threads (Settings, Templates), and handing one
// to someone else as a file or as text.
//
// A template is words and names only. Saving, removing and importing happen from the window: an imported
// template's instructions become part of a thread's prompt, so the person reads them first. A thread takes a
// template before its first message, and keeps its own copy from then on.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { KIP, type AgentTemplate, type ThreadMeta } from '../shared/types';
import { cleanTemplate, exportTemplate, parseTemplate, TEMPLATE_LIMITS, type ParsedTemplate } from '../shared/templates';
import * as activity from './activity';
import * as bus from './bus';
import * as runner from './runner';
import * as store from './store';

export function list(): AgentTemplate[] {
  return store.settings().templates ?? [];
}

export function find(idOrName: string): AgentTemplate | undefined {
  const all = list();
  return all.find((t) => t.id === idOrName) ?? all.find((t) => t.name.toLowerCase() === idOrName.trim().toLowerCase());
}

/** Add or change one. The window only. */
export function save(raw: unknown): AgentTemplate[] {
  const t = cleanTemplate(raw);
  if (!t) throw new Error('A template needs a name.');
  const all = [...list()];
  if (!t.id) t.id = randomUUID().slice(0, 12);
  const i = all.findIndex((x) => x.id === t.id);
  if (i < 0 && all.length >= TEMPLATE_LIMITS.many) throw new Error(`That is ${TEMPLATE_LIMITS.many} templates. Remove one first.`);
  if (i < 0) all.push(t);
  else all[i] = t;
  return store.saveSettings({ templates: all }).templates ?? [];
}

export function remove(id: string): AgentTemplate[] {
  return store.saveSettings({ templates: list().filter((t) => t.id !== id) }).templates ?? [];
}

/** The text to share. Anything in it that looks like a key is masked: a template is meant to leave this computer. */
export function text(id: string): string | null {
  const t = find(id);
  if (!t) return null;
  return exportTemplate({ ...t, instructions: activity.redact(t.instructions), ...(t.starter ? { starter: activity.redact(t.starter) } : {}) });
}

export const fileName = (t: AgentTemplate): string => `${t.name.replace(/[^\w .-]+/g, ' ').trim().slice(0, 50) || 'template'}.kryptagent.json`;

/** Read someone else's template. Nothing is saved: the window shows it, and the person adds it or not. */
export function read(input: string): ParsedTemplate {
  const r = parseTemplate(input);
  const t = r.template;
  if (!t) return r;
  if (t.model && t.model !== 'auto') {
    const i = t.model.indexOf('::');
    const prov = store.provider(t.model.slice(0, i));
    const model = t.model.slice(i + 2);
    const has = prov && prov.enabled && (prov.kind === 'acp' || prov.kind === 'claude' || (prov.models ?? []).includes(model));
    if (!has) {
      r.notes.push(`It was made for the model ${t.model.replace('::', ' · ')}, which is not set up here. It will use your default model.`);
      delete t.model;
    }
  }
  const have = new Set(store.connectors().map((c) => c.name.toLowerCase()));
  const missing = (t.needs ?? []).filter((n) => !have.has(n.toLowerCase()));
  if (missing.length) r.notes.push(`It expects these connectors, which you don't have: ${missing.join(', ')}. Add them in Settings, Connectors, if you want what it describes.`);
  return r;
}

export function readFile(file: string): ParsedTemplate {
  try {
    if (fs.statSync(file).size > TEMPLATE_LIMITS.file) return { notes: [], error: 'That file is too large to be a template.' };
    const r = read(fs.readFileSync(file, 'utf8'));
    if (r.template) r.template.from = `Imported from ${path.basename(file).slice(0, 80)}`;
    return r;
  } catch (e) {
    return { notes: [], error: `Could not read it: ${(e as Error).message}` };
  }
}

const started = (tid: string): boolean => store.items(tid).some((i) => i.kind === 'user');

/** Whether a thread can still take (or drop) a template: an ordinary thread nobody has written in yet. */
export function open(meta: ThreadMeta | undefined): string | null {
  if (!meta) return 'That thread is gone.';
  if (meta.projectId === KIP) return 'Kip keeps his own instructions.';
  if (meta.side || meta.crew || meta.reviewOf) return 'A side chat, a teammate and a review keep the instructions they started with.';
  if (started(meta.id) || runner.isRunning(meta.id)) return "A template is picked before a thread's first message. Start a new thread to use one.";
  return null;
}

/**
 * Start a thread from a template (or take the template off again): its model, effort and mode, and a copy of
 * its instructions and skills in the thread. Returns why not, or null.
 */
export async function apply(tid: string, id: string | null): Promise<string | null> {
  const meta = store.thread(tid);
  const no = open(meta);
  if (no || !meta) return no;
  const t = id ? find(id) : undefined;
  if (id && !t) return 'That template is gone.';
  const m = store.updateThread(tid, { template: t ? { id: t.id, name: t.name, instructions: t.instructions, ...(t.skills ? { skills: t.skills } : {}) } : undefined });
  if (m) bus.meta(m);
  const notes: string[] = [];
  if (t?.model === 'auto') {
    if (store.settings().routing?.enabled) runner.setAuto(tid, true);
    else notes.push('Auto model is off, so the thread keeps its model.');
  } else if (t?.model) {
    const i = t.model.indexOf('::');
    const pid = t.model.slice(0, i);
    const prov = store.provider(pid);
    if (!prov?.enabled) notes.push(`${t.model.replace('::', ' · ')} is not set up, so the thread keeps its model.`);
    else {
      try {
        runner.setAuto(tid, false);
        runner.setProvider(tid, pid, t.model.slice(i + 2));
      } catch (e) {
        notes.push((e as Error).message);
      }
    }
  }
  if (t?.effort) runner.setEffort(tid, t.effort);
  if (t?.mode && store.provider(store.thread(tid)?.provider ?? 'claude')?.kind !== 'acp') await runner.setMode(tid, t.mode);
  // Whatever was opened ahead of the first message began with the old instructions.
  runner.resetEmpty(tid);
  return notes.length ? notes.join(' ') : null;
}
