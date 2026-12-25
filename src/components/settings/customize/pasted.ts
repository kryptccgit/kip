import { cleanLook, type Look } from '@shared/look';

/** A look someone pasted, or a sentence saying why it is not one. It is from scratch: what it leaves out is as it ships. */
export function readLook(text: string): Look | string {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    raw = null;
  }
  const no = 'That is not a look: paste what Copy this look gives.';
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return no;
  const r = raw as Record<string, unknown>;
  if ('kipProfile' in r) return 'That is a whole profile. Press Import a file and pick its file.';
  // cleanLook makes the app's own look out of anything, so one of the main choices has to have come through it.
  const l = cleanLook(raw);
  const kind = (r.bg as { kind?: unknown } | null | undefined)?.kind;
  const known = r.theme === l.theme || r.backdrop === l.backdrop || !!l.accent || !!l.ink || !!l.surface || (!!l.bg && kind === l.bg.kind);
  return known ? l : no;
}
