/** How free an agent's own mode is, by its ids, names and words: 0 plans, 1 asks first, 2 edits, 3 works on its own, 4 asks nothing. */
export function modeRank(m: { id: string; name: string; description?: string }): number {
  // Codex's "Read-only" still edits once the person approves: it is ask-first, not a plan mode. Its words say so.
  // One that asks only for what is outside the folder ("ask before writing outside the workspace") edits inside it freely.
  if (/((requires|needs|asks? for) approval to (edit|change|write)|asks? before (it )?(edit|chang|writ))\w*\b(?![^.;,]*\boutside\b)/i.test(m.description ?? '')) return 1;
  for (const s of [m.id, m.name]) {
    if (/bypass|full|yolo|danger|unrestricted|dont.?ask|never.?ask|no.?approv/i.test(s)) return 4;
    if (/plan|read.?only|\bask\b|chat|review|architect/i.test(s)) return 0;
    if (/accept|auto.?edit|\bedits?\b|workspace/i.test(s)) return 2;
    if (/default|normal|manual|suggest|on.?request|untrusted/i.test(s)) return 1;
    if (/auto|agent|build|code|write/i.test(s)) return 3;
  }
  return 3;
}

/** What an agent's mode is called here. Codex calls the one that asks before every change "Read-only", while it edits after each yes. */
export const modeName = (m: { id: string; name: string; description?: string | null }): string =>
  /read.?only/i.test(m.name) && modeRank({ id: m.id, name: m.name, description: m.description ?? undefined }) === 1 ? 'Ask first' : m.name;

/**
 * For an agent whose ask-first mode is a read-only sandbox (Codex): some of its models take that for a no and stop
 * without asking. Said once, with the first message. Null for every other mode.
 */
export const asksLine = (m: { id: string; name: string; description?: string } | undefined): string | null =>
  m && modeRank(m) === 1 && /read.?only/i.test(`${m.id} ${m.name}`)
    ? 'While this thread is in "Ask first", files and commands that change something are read-only for you until the person says yes. That is not a no: to change a file or run what the sandbox refuses, ask for approval to run it outside the sandbox. They get a card with Yes and No. Do not stop at "read-only" without asking.'
    : null;

type AgentMode = { id: string; name: string; description?: string };
type ModeState = { modes: AgentMode[]; mode?: string; options: Array<{ id: string; category?: string; value: string; choices: Array<{ value: string }> }> };

/**
 * Codex reports its access level twice: as its mode, and as an option of category 'mode'. The two are one setting, so a
 * change to either is written to both. `was`: the state before; `mode`: the mode, when that is what was changed.
 * A change to some other option moves neither.
 */
export function pairMode<T extends ModeState>(was: ModeState | undefined, state: T, mode?: string): T {
  const opt = state.options.find((o) => o.category === 'mode');
  if (!opt || opt.value === state.mode) return state;
  if (mode) {
    if (!opt.choices.some((c) => c.value === mode)) return state;
    return { ...state, options: state.options.map((o) => (o === opt ? { ...o, value: mode } : o)) };
  }
  if (was?.options.find((o) => o.id === opt.id)?.value === opt.value) return state;
  return state.modes.some((m) => m.id === opt.value) ? { ...state, mode: opt.value } : state;
}

/** The mode to put back on a reopened session. Threads saved before the two were kept together may disagree: the stricter one is meant. */
export function savedMode(state: ModeState | undefined): string | undefined {
  const opt = state?.options.find((o) => o.category === 'mode');
  const a = state?.modes.find((m) => m.id === state.mode);
  const b = state?.modes.find((m) => m.id === opt?.value);
  if (!a || !b) return state?.mode ?? b?.id;
  return modeRank(b) < modeRank(a) ? b.id : a.id;
}

/**
 * Whether an update of a tool call ends the command behind it. One the agent gave a terminal (`terminal_info`) can go on
 * after its call is done, so only `terminal_exit` ends it. Codex shows some commands as file reads, with output but no
 * terminal, and sends no exit for those: they are over when the call is.
 */
export function commandOver(terminal: boolean, status: string | null | undefined, meta?: Record<string, unknown> | null): boolean {
  return !!meta?.terminal_exit || (!terminal && (status === 'completed' || status === 'failed'));
}

/**
 * An agent's modes as Simple's two choices: the one that asks before it acts, and the freest one that still stops for
 * what looks risky. Null when the agent has no such pair: its own modes are shown then. Never one that asks nothing.
 */
export function twoModes(modes: AgentMode[]): { ask: AgentMode; go: AgentMode } | null {
  const at = (r: number): AgentMode | undefined => modes.find((m) => modeRank(m) === r);
  const ask = at(1);
  const go = at(3) ?? at(2);
  return ask && go ? { ask, go } : null;
}
