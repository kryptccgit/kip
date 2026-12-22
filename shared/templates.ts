import type { AgentTemplate, Effort, PermissionMode } from './types';

// Agent templates: a named set of standing instructions, a model, a mode and skills that a new thread starts
// from, and that can be handed to someone else as a file or as text. A template holds no key, no connector
// address, no command and no history: only words and names.

export const TEMPLATE_KIND = 'krypt-agent-template';
export const TEMPLATE_LIMITS = { name: 60, about: 200, instructions: 20_000, starter: 4000, skills: 100, needs: 30, many: 60, file: 200_000 };

const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max'];
const MODES: PermissionMode[] = ['default', 'acceptEdits', 'auto', 'plan', 'bypassPermissions'];
/** What someone else's template may ask for: it never makes a thread freer than asking first. */
const IMPORT_MODES: PermissionMode[] = ['default', 'plan'];

const line = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');
const prose = (v: unknown, max: number): string =>
  typeof v === 'string'
    ? v
        .replace(/\r\n?/g, '\n')
        .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
        .trim()
        .slice(0, max)
    : '';
const names = (v: unknown, max: number): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out = [...new Set(v.map((x) => line(x, 120)).filter(Boolean))].slice(0, max);
  return out;
};

/**
 * A template as the app keeps it. `imported`: the text came from outside, so it gets no id of its own, a mode
 * no freer than asking, and nothing but the known fields.
 */
export function cleanTemplate(raw: unknown, opts: { imported?: boolean } = {}): AgentTemplate | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const name = line(r.name, TEMPLATE_LIMITS.name);
  if (!name) return null;
  const id = !opts.imported && typeof r.id === 'string' && /^[a-z0-9-]{4,40}$/.test(r.id) ? r.id : '';
  const model = line(r.model, 200);
  const effort = EFFORTS.includes(r.effort as Effort) ? (r.effort as Effort) : undefined;
  const mode = (opts.imported ? IMPORT_MODES : MODES).includes(r.mode as PermissionMode) ? (r.mode as PermissionMode) : undefined;
  const skills = names(r.skills, TEMPLATE_LIMITS.skills);
  const needs = names(r.needs, TEMPLATE_LIMITS.needs);
  const about = line(r.about, TEMPLATE_LIMITS.about);
  const starter = prose(r.starter, TEMPLATE_LIMITS.starter);
  const from = line(r.from, 120);
  return {
    id,
    name,
    instructions: prose(r.instructions, TEMPLATE_LIMITS.instructions),
    ...(about ? { about } : {}),
    ...(model === 'auto' || /^[^:\s]+::\S*$/.test(model) ? { model } : {}),
    ...(effort ? { effort } : {}),
    ...(mode ? { mode } : {}),
    ...(skills ? { skills } : {}),
    ...(starter ? { starter } : {}),
    ...(needs?.length ? { needs } : {}),
    ...(from && !opts.imported ? { from } : {}),
  };
}

/** The text to hand to someone: no id, nothing about where it came from. */
export function exportTemplate(t: AgentTemplate): string {
  const { id: _id, from: _from, ...rest } = t;
  void _id;
  void _from;
  return JSON.stringify({ kind: TEMPLATE_KIND, version: 1, ...rest }, null, 2) + '\n';
}

export interface ParsedTemplate {
  template?: AgentTemplate;
  /** What was changed or left out on the way in, for the person to read before adding it. */
  notes: string[];
  error?: string;
}

/** Someone else's template, from a file or pasted text (a ```json fence around it is fine). */
export function parseTemplate(input: string): ParsedTemplate {
  const notes: string[] = [];
  if (typeof input !== 'string' || !input.trim()) return { notes, error: 'Nothing to read.' };
  if (input.length > TEMPLATE_LIMITS.file) return { notes, error: 'That is too large to be a template.' };
  let text = input.trim();
  const fenced = /^```[a-z]*\s*\n([\s\S]*?)\n```$/i.exec(text);
  if (fenced) text = fenced[1].trim();
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { notes, error: 'That is not a template: it does not read as JSON.' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || (raw as { kind?: unknown }).kind !== TEMPLATE_KIND) return { notes, error: 'That is not a Kip Agent template.' };
  const r = raw as Record<string, unknown>;
  const template = cleanTemplate(r, { imported: true });
  if (!template) return { notes, error: 'The template has no name.' };
  if (typeof r.mode === 'string' && r.mode !== template.mode) notes.push(`It asked for the mode "${line(r.mode, 30)}". That was left out: a template from someone else starts in your own default mode.`);
  if (typeof r.instructions === 'string' && r.instructions.length > TEMPLATE_LIMITS.instructions) notes.push('Its instructions were cut to fit.');
  const known = new Set(['kind', 'version', 'name', 'about', 'instructions', 'model', 'effort', 'mode', 'skills', 'starter', 'needs']);
  const extra = Object.keys(r).filter((k) => !known.has(k));
  if (extra.length) notes.push(`Left out, because a template holds only words and names: ${extra.slice(0, 8).map((k) => line(k, 30)).join(', ')}.`);
  return { template, notes };
}

/** The lines a thread's prompt carries for its template. Fixed for the conversation: it is read from the thread's own copy. */
export function templateBlock(t: { name: string; instructions: string } | undefined): string {
  if (!t?.instructions) return '';
  return `# This thread's role: ${t.name}\nThe person started this thread from their "${t.name}" template. Its standing instructions:\n\n${t.instructions}`;
}
