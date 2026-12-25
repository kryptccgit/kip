import fs from 'node:fs';
import path from 'node:path';

// The words the settings search looks through (src/lib/settingsIndex.ts and settings/customize/find.ts), read from the
// settings pages' own source when the app is built, so a new row is found without anyone listing it. The window gets the
// words alone (`virtual:settings-labels`, vite.config.ts), not a second copy of the source. Only labels written as plain
// text are seen (label="..."), which is nearly all of them; a label built in code is not. Run by the build and the tests.

/** A row or a heading: its words, and the row's hint or the section's note (or nothing). As written in the source. */
export type Label = [label: string, more: string];

/** Rows first, then headings, each in the order they stand in the file. */
function labelsIn(source: string, tags: string): Label[] {
  const rows = [...source.matchAll(new RegExp(`<(?:${tags})\\s+label="([^"]+)"(?:\\s+hint="([^"]*)")?`, 'g'))];
  const heads = [...source.matchAll(/<Heading(?:\s+note="([^"]*)")?\s*>\s*([^<{]+?)\s*<\/Heading>/g)];
  return [...rows.map((m): Label => [m[1], m[2] ?? '']), ...heads.map((m): Label => [m[2], m[1] ?? ''])];
}

/** Each file's labels by the file's name, for the settings pages and for the tabs of Customize. */
export function settingsLabels(components: string, seen?: (file: string) => void): { pages: Record<string, Label[]>; customize: Record<string, Label[]> } {
  const list = (dir: string, end: string): string[] => fs.readdirSync(path.join(components, dir)).filter((f) => f.endsWith(end)).sort().map((f) => path.join(components, dir, f));
  const read = (files: string[], tags: string): Record<string, Label[]> => {
    if (seen) files.forEach(seen);
    return Object.fromEntries(files.map((f) => [path.basename(f, '.tsx'), labelsIn(fs.readFileSync(f, 'utf8'), tags)]));
  };
  return {
    pages: read([path.join(components, 'SettingsModal.tsx'), ...list('settings', '.tsx')], 'Row'),
    customize: read(list('settings/customize', 'Tab.tsx'), 'Row|Slide'),
  };
}
