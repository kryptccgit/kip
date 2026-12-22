// A workflow as a graph: the automation's prompt is the first turn (the Start node on the canvas), then the run
// walks these nodes in the same thread. Saved only from the window: nodes hold commands.

import type { PermissionMode, WorkflowStep } from './types';

export type FlowKind = 'prompt' | 'check' | 'approve' | 'branch' | 'wait' | 'end' | 'http' | 'message' | 'github' | 'split' | 'join';
/** next: the one way on. pass / fail: a check or a request. yes / no: an approval or a condition. p1 to p4: the paths of a split. */
export type FlowPort = 'next' | 'pass' | 'fail' | 'yes' | 'no' | 'p1' | 'p2' | 'p3' | 'p4';
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export const METHODS: HttpMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export interface FlowNode {
  id: string;
  kind: FlowKind;
  /** Where it sits on the canvas. */
  x: number;
  y: number;
  /** prompt: what to tell the agent. approve: what the person is asked. end: the run's closing note. */
  text?: string;
  /** prompt: run this turn on another Claude Code model (provider and model); unset keeps the thread's. */
  provider?: string;
  model?: string;
  /** prompt: this turn's permission mode; unset keeps the run's. */
  mode?: PermissionMode;
  /** check: the command. */
  command?: string;
  /** check with no Fail path: how many times the agent is shown the output and asked to fix it (0: fail at once). */
  tries?: number;
  /** branch: what to look for, how, and in what: the agent's last reply, or the last step's output (a request's answer). */
  match?: string;
  how?: 'contains' | 'regex';
  source?: 'reply' | 'last';
  /** http: the request. headers: one "Name: value" a line. {{secret.NAME}}, {{last}} and {{out.ID}} are filled in. */
  method?: HttpMethod;
  url?: string;
  headers?: string;
  body?: string;
  /** message: where it goes (me: a notification here, and Telegram and Discord when linked; slack and discord: a webhook kept as a secret). */
  to?: 'me' | 'slack' | 'discord';
  /** message: the secret that holds the webhook address. */
  secret?: string;
  /** github: comment on an issue or pull request, or open an issue. text is the comment or the issue's body. */
  action?: 'comment' | 'issue';
  repo?: string;
  number?: string;
  title?: string;
  /** split: how many paths run at once (2 to 4). */
  paths?: number;
  /** wait: minutes before going on. */
  minutes?: number;
  /** end: how the run ends. */
  outcome?: 'done' | 'failed';
}

export interface FlowEdge {
  from: string;
  port: FlowPort;
  to: string;
}

export interface Flow {
  /** The node after the first prompt; unset: the run ends there. */
  start?: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
  /** Where the Start node sits. */
  startAt?: { x: number; y: number };
}

/** The ports each kind has, in the order they are drawn. */
export const PORTS: Record<FlowKind, FlowPort[]> = {
  prompt: ['next'],
  check: ['pass', 'fail'],
  approve: ['yes', 'no'],
  branch: ['yes', 'no'],
  wait: ['next'],
  end: [],
  http: ['pass', 'fail'],
  message: ['next'],
  github: ['next'],
  split: ['p1', 'p2', 'p3', 'p4'],
  join: ['next'],
};
/** The ports one node has: a split has as many as its paths. */
export function portsOf(n: Pick<FlowNode, 'kind' | 'paths'>): FlowPort[] {
  return n.kind === 'split' ? PORTS.split.slice(0, Math.min(4, Math.max(2, n.paths ?? 2))) : PORTS[n.kind];
}
export const SECRET_NAME = /^[A-Za-z][\w-]{0,39}$/;

export const MAX_NODES = 40;
/** The longest each typed field may be. cleanFlow cuts at these; flowProblems names the field first, so a save from the window is refused, never cut. */
export const LIMITS = {
  prompt: { text: 8000 },
  check: { command: 1000 },
  approve: { text: 300 },
  branch: { match: 300 },
  http: { url: 2000, headers: 4000, body: 20_000 },
  message: { text: 4000 },
  github: { repo: 200, number: 60, title: 300, text: 20_000 },
  end: { text: 300 },
} as const;
const FIELD_NAMES: Record<string, string> = { text: 'text', command: 'command', match: 'text to look for', url: 'address', headers: 'headers', body: 'body', repo: 'repository', number: 'number', title: 'title' };
/** Moves one run may make: loops (a check's Fail path back to a fix) end here. */
export const MAX_MOVES = 60;
export const WAIT_MAX = 24 * 60;

/** Where a node's port leads. */
export const after = (f: Flow, from: string, port: FlowPort): string | undefined => f.edges.find((e) => e.from === from && e.port === port)?.to;

/** A list of steps (the older form) as the same chain on the canvas, with the same meaning. */
export function stepsToFlow(steps: WorkflowStep[] | undefined): Flow | undefined {
  if (!steps?.length) return undefined;
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  steps.forEach((s, i) => {
    const x = 340 + i * 300;
    if (s.kind === 'prompt') nodes.push({ id: s.id, kind: 'prompt', x, y: 0, text: s.text ?? '' });
    else if (s.kind === 'check') nodes.push({ id: s.id, kind: 'check', x, y: 0, command: s.command ?? '', tries: s.onFail === 'fix' ? s.tries ?? 3 : 0 });
    else nodes.push({ id: s.id, kind: 'approve', x, y: 0, text: s.text ?? '' });
    if (i > 0) {
      const prev = nodes[i - 1];
      edges.push({ from: prev.id, port: prev.kind === 'check' ? 'pass' : prev.kind === 'approve' ? 'yes' : 'next', to: s.id });
    }
  });
  return { start: nodes[0].id, nodes, edges, startAt: { x: 0, y: 0 } };
}

/** The flow an automation runs: its graph, else its steps as one. */
export function flowOf(a: { flow?: Flow; steps?: WorkflowStep[] }): Flow | undefined {
  return a.flow?.nodes.length ? a.flow : stepsToFlow(a.steps);
}

/** What is wrong with a flow, in words; empty when it can run. */
export function flowProblems(f: Flow | undefined): string[] {
  if (!f) return [];
  const out: string[] = [];
  if (f.nodes.length > MAX_NODES) out.push(`A workflow holds at most ${MAX_NODES} nodes after Start; this one has ${f.nodes.length}.`);
  const limits: Partial<Record<FlowKind, Record<string, number>>> = LIMITS;
  for (const n of f.nodes) {
    const name = NODE_NAMES[n.kind];
    for (const [k, max] of Object.entries(limits[n.kind] ?? {}))
      if (String(n[k as keyof FlowNode] ?? '').trim().length > max) out.push(`${/^[aeiou]/i.test(name) ? 'An' : 'A'} ${name}'s ${FIELD_NAMES[k] ?? k} is longer than ${max.toLocaleString('en-US')} characters.`);
    if (n.kind === 'prompt' && !n.text?.trim()) out.push(`An ${name} has nothing to tell the agent.`);
    if (n.kind === 'check' && !n.command?.trim()) out.push(`A ${name} has no command.`);
    if (n.kind === 'branch' && !n.match?.trim()) out.push(`A ${name} has nothing to look for.`);
    if (n.kind === 'branch' && n.how === 'regex' && n.match && !regexOk(n.match)) out.push(`A ${name}'s pattern is not a valid regular expression.`);
    if (n.kind === 'http' && !/^https?:\/\/\S/i.test(n.url?.trim() ?? '') && !/^\{\{\s*secret\./.test(n.url?.trim() ?? '')) out.push('A request needs an address that starts with http:// or https://.');
    if (n.kind === 'message' && !n.text?.trim()) out.push('A message has nothing to say.');
    if (n.kind === 'message' && n.to !== 'me' && !n.secret) out.push(`A ${n.to === 'slack' ? 'Slack' : 'Discord'} message needs the secret that holds its webhook address.`);
    if (n.kind === 'github' && !/^[\w.-]+\/[\w.-]+$/.test(n.repo?.trim() ?? '')) out.push('A GitHub step needs a repository like owner/name.');
    if (n.kind === 'github' && n.action !== 'issue' && !n.number?.trim()) out.push('A GitHub comment needs the issue or pull request number.');
    if (n.kind === 'github' && n.action === 'issue' && !n.title?.trim()) out.push('A new GitHub issue needs a title.');
  }
  const seen = reachable(f);
  const lost = f.nodes.filter((n) => !seen.has(n.id)).length;
  if (lost) out.push(`${lost === 1 ? 'One node is' : `${lost} nodes are`} not connected to Start, so ${lost === 1 ? 'it never runs' : 'they never run'}.`);
  return out;
}

/** Problems that block saving (an unconnected node only warns). */
export function flowBlocks(f: Flow | undefined): boolean {
  return flowProblems(f).some((p) => !p.includes('not connected to Start'));
}

export function reachable(f: Flow): Set<string> {
  const seen = new Set<string>();
  const todo = f.start ? [f.start] : [];
  while (todo.length) {
    const id = todo.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of f.edges) if (e.from === id) todo.push(e.to);
  }
  return seen;
}

export function regexOk(src: string): boolean {
  try {
    new RegExp(src, 'i');
    return true;
  } catch {
    return false;
  }
}

export const NODE_NAMES: Record<FlowKind, string> = {
  prompt: 'agent step',
  check: 'check',
  approve: 'approval',
  branch: 'condition',
  wait: 'wait',
  end: 'end',
  http: 'request',
  message: 'message',
  github: 'GitHub step',
  split: 'parallel split',
  join: 'join',
};

export const PORT_NAMES: Record<FlowPort, string> = { next: 'Next', pass: 'Pass', fail: 'Fail', yes: 'Yes', no: 'No', p1: 'Path 1', p2: 'Path 2', p3: 'Path 3', p4: 'Path 4' };
/** Nodes whose output later steps can use as {{out.ID}}. */
export const MAKES_OUTPUT = new Set<FlowKind>(['prompt', 'check', 'http', 'github']);
