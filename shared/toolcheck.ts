/**
 * What is wrong with a tool call a free model wrote, or null. `args` is the JSON as it came, `tools` the names it was
 * given, `needs` those of them that can't run without input.
 */
export function badCall(name: string, args: string, tools: string[], needs: string[] = []): string | null {
  if (!name) return 'it named no tool';
  if (!tools.includes(name)) return `there is no tool called ${name.slice(0, 60)}`;
  let input: unknown = null;
  // Nothing at all is how some services write "no input".
  if (args.trim()) {
    try {
      input = JSON.parse(args);
    } catch {
      return `the input for ${name} was not valid JSON`;
    }
  }
  if (input !== null && (typeof input !== 'object' || Array.isArray(input))) return `the input for ${name} was not an object`;
  if (needs.includes(name) && !Object.keys(input ?? {}).length) return `${name} came without its input`;
  return null;
}

/** The first broken call of a finished answer, or null. Calls cut off by the reply cap are unfinished, not broken. */
export function badAnswer(calls: Array<{ name: string; args: string }>, finish: string | null | undefined, tools: string[], needs: string[] = []): string | null {
  if (finish === 'length') return null;
  for (const c of calls) {
    const bad = badCall(c.name, c.args, tools, needs);
    if (bad) return bad;
  }
  return null;
}
