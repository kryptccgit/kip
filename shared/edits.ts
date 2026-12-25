/** Files that more than one thread changed, and which threads. `fold`: names that differ only in case are one file (Windows, macOS). */
export function overlaps(edits: Array<{ who: string; files: string[] }>, fold = false): Array<{ file: string; who: string[] }> {
  const by = new Map<string, { file: string; who: string[] }>();
  for (const e of edits)
    for (const file of e.files) {
      const key = fold ? file.toLowerCase() : file;
      const o = by.get(key) ?? { file, who: [] };
      if (!o.who.includes(e.who)) o.who.push(e.who);
      by.set(key, o);
    }
  return [...by.values()].filter((o) => o.who.length > 1);
}
