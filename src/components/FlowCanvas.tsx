import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { Background, BackgroundVariant, Controls, Handle, MarkerType, Panel, Position, ReactFlow, ReactFlowProvider, useReactFlow, type Connection, type Edge, type EdgeChangeset, type Node, type NodeChangeset, type NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { Bot, Flag, GitBranch, Github, Globe, Hand, Hourglass, KeyRound, Merge, Send, Split, Terminal, Trash2, TriangleAlert, Zap, type LucideIcon } from 'lucide-react';
import { MODES, type Automation, type PermissionMode } from '@shared/types';
import { MAKES_OUTPUT, METHODS, NODE_NAMES, PORTS, PORT_NAMES, SECRET_NAME, flowProblems, portsOf, regexOk, WAIT_MAX, type Flow, type FlowKind, type FlowNode, type FlowPort, type HttpMethod } from '@shared/flow';
import { useApp } from '../state/store';
import { cls } from '../lib/format';
import { kept } from '../lib/kept';
import { modelGroups, parsePick, pickValue } from '../lib/models';
import { ModelMenu } from './Composer';
import { BTN } from './settings/parts';

// The workflow canvas: the automation's prompt is the Start node, and the run walks the nodes wired after it.
// It edits a.flow only; what a node means at run time is in electron/automations.ts (walk).

type Setter = (patch: Partial<Automation>) => void;
const START = 'start';
const EMPTY: Flow = { nodes: [], edges: [], startAt: { x: 0, y: 0 } };

const KINDS: Array<{ kind: FlowKind; label: string; line: string; icon: LucideIcon; tile: string; group: string }> = [
  { kind: 'prompt', label: 'Agent step', line: 'Tell the agent the next thing', icon: Bot, tile: 'bg-krypt-purple/25 text-krypt-purple', group: 'Agent' },
  { kind: 'approve', label: 'Ask me', line: 'Wait for your yes or no', icon: Hand, tile: 'bg-amber-500/20 text-amber-300', group: 'Agent' },
  { kind: 'check', label: 'Check', line: 'A command that must pass', icon: Terminal, tile: 'bg-sky-500/20 text-sky-300', group: 'Logic' },
  { kind: 'branch', label: 'Condition', line: 'Go one way on what it said', icon: GitBranch, tile: 'bg-indigo-500/20 text-indigo-300', group: 'Logic' },
  { kind: 'split', label: 'Parallel', line: 'Run paths at the same time', icon: Split, tile: 'bg-fuchsia-500/20 text-fuchsia-300', group: 'Logic' },
  { kind: 'join', label: 'Join', line: 'Wait for every path', icon: Merge, tile: 'bg-fuchsia-500/20 text-fuchsia-300', group: 'Logic' },
  { kind: 'wait', label: 'Wait', line: 'Pause for some minutes', icon: Hourglass, tile: 'bg-white/10 text-white/70', group: 'Logic' },
  { kind: 'end', label: 'End', line: 'Finish the run here', icon: Flag, tile: 'bg-emerald-500/20 text-emerald-300', group: 'Logic' },
  { kind: 'http', label: 'Request', line: 'Call a web address', icon: Globe, tile: 'bg-teal-500/20 text-teal-300', group: 'Outside' },
  { kind: 'message', label: 'Message', line: 'You, Slack or Discord', icon: Send, tile: 'bg-teal-500/20 text-teal-300', group: 'Outside' },
  { kind: 'github', label: 'GitHub', line: 'Comment or open an issue', icon: Github, tile: 'bg-teal-500/20 text-teal-300', group: 'Outside' },
];
const KIND = Object.fromEntries(KINDS.map((k) => [k.kind, k])) as Record<FlowKind, (typeof KINDS)[number]>;
const PORT_COLOUR: Record<FlowPort, string> = { next: 'rgba(255,255,255,0.45)', pass: '#34d399', yes: '#34d399', fail: '#fb7185', no: '#fb7185', p1: '#e879f9', p2: '#e879f9', p3: '#e879f9', p4: '#e879f9' };

const newId = (): string => crypto.randomUUID().slice(0, 8);
function fresh(kind: FlowKind, x: number, y: number): FlowNode {
  const n: FlowNode = { id: newId(), kind, x: Math.round(x), y: Math.round(y) };
  if (kind === 'prompt') n.text = '';
  if (kind === 'check') Object.assign(n, { command: '', tries: 3 });
  if (kind === 'branch') Object.assign(n, { match: '', how: 'contains' });
  if (kind === 'wait') n.minutes = 10;
  if (kind === 'end') n.outcome = 'done';
  if (kind === 'http') Object.assign(n, { method: 'GET', url: '' });
  if (kind === 'message') Object.assign(n, { to: 'me', text: '' });
  if (kind === 'github') Object.assign(n, { action: 'comment', repo: '', number: '', text: '' });
  if (kind === 'split') n.paths = 2;
  return n;
}

/** What a card says under its name. */
function summary(n: FlowNode): string {
  if (n.kind === 'prompt') return n.text?.trim() || 'Nothing to say yet';
  if (n.kind === 'check') return n.command?.trim() || 'No command yet';
  if (n.kind === 'approve') return n.text?.trim() || 'Go on to the next step?';
  if (n.kind === 'branch') return n.match?.trim() ? `${n.source === 'last' ? 'Last output' : 'Last reply'} ${n.how === 'regex' ? 'matches' : 'says'} ${n.how === 'regex' ? `/${n.match}/` : `"${n.match}"`}` : 'Nothing to look for yet';
  if (n.kind === 'wait') return `${n.minutes ?? 10} min`;
  if (n.kind === 'http') return n.url?.trim() ? `${n.method ?? 'GET'} ${n.url.replace(/^https?:\/\//, '')}` : 'No address yet';
  if (n.kind === 'message') return `${n.to === 'slack' ? 'Slack' : n.to === 'discord' ? 'Discord' : 'To you'}: ${n.text?.trim() || 'nothing yet'}`;
  if (n.kind === 'github') return n.repo?.trim() ? `${n.action === 'issue' ? 'New issue on' : 'Comment on'} ${n.repo}${n.action !== 'issue' && n.number ? ` #${n.number}` : ''}` : 'No repository yet';
  if (n.kind === 'split') return `${n.paths ?? 2} paths at once`;
  if (n.kind === 'join') return 'Goes on when every path is done';
  return n.outcome === 'failed' ? 'Ends as failed' : 'Ends as done';
}

type CardData = { node?: FlowNode; startLine?: string; startPrompt?: string; live?: boolean; bad?: boolean; extra?: string };

function Card({ data, selected }: NodeProps<Node<CardData>>) {
  const n = data.node;
  const k = n ? KIND[n.kind] : null;
  const Icon = k?.icon ?? Zap;
  const ports: FlowPort[] = n ? portsOf(n) : ['next'];
  return (
    <div
      className={cls(
        'w-[232px] rounded-xl border bg-krypt-panel/90 px-3 py-2.5 backdrop-blur-md transition-colors',
        selected ? 'border-krypt-purple/70' : data.bad ? 'border-amber-400/45' : 'border-white/10 hover:border-white/25',
        data.live && 'ring-1 ring-krypt-purple ring-offset-2 ring-offset-krypt-void',
      )}
    >
      {n && <Handle type="target" position={Position.Left} id="in" className="!h-3 !w-3 !border-2 !border-krypt-void !bg-white/60" />}
      <div className="flex items-center gap-2">
        <span className={cls('flex h-6 w-6 shrink-0 items-center justify-center rounded-md', k?.tile ?? 'bg-krypt-gradient text-white')}>
          <Icon className="h-3.5 w-3.5" />
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/55">{k ? k.label : 'Start'}</span>
        {data.live && <span className="ml-auto text-[10px] font-semibold uppercase tracking-wider text-krypt-purple">Now</span>}
        {!data.live && data.bad && <TriangleAlert className="ml-auto h-3.5 w-3.5 text-amber-300/90" />}
      </div>
      <div className="mt-1.5 line-clamp-2 break-words text-[12px] leading-snug text-white/85">{n ? summary(n) : data.startPrompt || 'The first prompt'}</div>
      {!n && data.startLine && <div className="mt-1 truncate text-[10.5px] text-white/40">{data.startLine}</div>}
      {data.extra && <div className="mt-1 truncate text-[10.5px] text-white/40">{data.extra}</div>}
      {ports.length > 0 && (
        <div className={cls('mt-2 flex flex-col items-end gap-1', ports.length === 1 && ports[0] === 'next' && 'hidden')}>
          {ports.map((p) => (
            <span key={p} className="pr-1 text-[10px] font-semibold uppercase tracking-wider" style={{ color: PORT_COLOUR[p] }}>
              {PORT_NAMES[p]}
            </span>
          ))}
        </div>
      )}
      {ports.map((p, i) => (
        <Handle
          key={p}
          type="source"
          position={Position.Right}
          id={p}
          style={ports.length > 1 ? { top: 'auto', bottom: 10 + (ports.length - 1 - i) * 17, background: PORT_COLOUR[p] } : { background: PORT_COLOUR[p] }}
          className="!h-3 !w-3 !border-2 !border-krypt-void"
        />
      ))}
    </div>
  );
}
const NODE_TYPES = { card: Card };

/** Fit the drawing into what the list of steps and the hint leave free of the canvas. */
const fit = (): { padding: { left: `${number}px`; right: `${number}px`; top: `${number}px`; bottom: `${number}px` }; maxZoom: number } => ({
  padding: { left: `${window.innerWidth <= 1280 ? 76 : window.innerWidth <= 1500 ? 186 : 214}px`, right: '28px', top: '28px', bottom: '72px' },
  maxZoom: 1,
});

export function FlowEditor(props: { a: Automation; set: Setter; startPanel: ReactNode; startLine: string; actions: ReactNode }) {
  return (
    <ReactFlowProvider>
      <Inner {...props} />
    </ReactFlowProvider>
  );
}

function Inner({ a, set, startPanel, startLine, actions }: { a: Automation; set: Setter; startPanel: ReactNode; startLine: string; actions: ReactNode }) {
  const flow = a.flow ?? EMPTY;
  const put = useCallback((f: Flow) => set({ flow: f }), [set]);
  const [sel, setSel] = useState<string>(START);
  const [selEdge, setSelEdge] = useState<string | null>(null);
  const rf = useReactFlow();
  // The list of steps changes its width with the window (max-[1500px], max-[1280px] below) and would lie over the first
  // steps: fit again when it does, once the canvas has its new size.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    const refit = (): void => {
      clearTimeout(t);
      t = setTimeout(() => void rf.fitView(fit()), 200);
    };
    const widths = ['(max-width: 1280px)', '(max-width: 1500px)'].map((q) => window.matchMedia(q));
    for (const w of widths) w.addEventListener('change', refit);
    return () => {
      clearTimeout(t);
      for (const w of widths) w.removeEventListener('change', refit);
    };
  }, [rf]);
  // The run going on now, to show where it is.
  const liveNode = useApp((s) => {
    const r = s.automations.find((x) => x.id === a.id)?.runs[0];
    return r && (r.status === 'running' || r.status === 'waiting') ? r.node : undefined;
  });
  const problems = flowProblems(flow);
  const badIds = useMemo(() => {
    const out = new Set<string>();
    for (const n of flow.nodes)
      if (flowProblems({ nodes: [n], edges: [], start: n.id }).length) out.add(n.id);
    return out;
  }, [flow.nodes]);

  const nodes: Array<Node<CardData>> = useMemo(
    () => [
      { id: START, type: 'card', position: flow.startAt ?? { x: 0, y: 0 }, deletable: false, selected: sel === START, data: { startLine, startPrompt: a.prompt.trim(), bad: !a.prompt.trim() } },
      ...flow.nodes.map((n) => ({
        id: n.id,
        type: 'card',
        position: { x: n.x, y: n.y },
        selected: sel === n.id,
        data: { node: n, live: liveNode === n.id, bad: badIds.has(n.id), extra: n.kind === 'prompt' && (n.provider || n.mode) ? [n.provider ? n.model || n.provider : '', n.mode ? MODES.find((m) => m.id === n.mode)?.label : ''].filter(Boolean).join(' · ') : undefined },
      })),
    ],
    [flow, sel, liveNode, badIds, a.prompt, startLine],
  );
  const edges: Edge[] = useMemo(() => {
    const out: Edge[] = [];
    const x = (id: string): number => (id === START ? flow.startAt?.x ?? 0 : flow.nodes.find((n) => n.id === id)?.x ?? 0);
    if (flow.start) out.push(edgeOf(START, 'next', flow.start, selEdge, x(flow.start) <= x(START)));
    for (const e of flow.edges) out.push(edgeOf(e.from, e.port, e.to, selEdge, x(e.to) <= x(e.from)));
    return out;
  }, [flow, selEdge]);

  const onNodesChange = useCallback(
    (changes: NodeChangeset<Node<CardData>>) => {
      const pos = new Map<string, { x: number; y: number }>();
      for (const c of changes.getByType('position')) if (c.position) pos.set(c.id, { x: Math.round(c.position.x), y: Math.round(c.position.y) });
      const gone = new Set(changes.getByType('remove').map((c) => c.id));
      gone.delete(START);
      if (!pos.size && !gone.size) return;
      const moved = (n: FlowNode): FlowNode => {
        const p = pos.get(n.id);
        return p && (p.x !== n.x || p.y !== n.y) ? { ...n, ...p } : n;
      };
      const startAt = pos.get(START) ?? flow.startAt;
      const next: Flow = {
        ...flow,
        startAt,
        nodes: flow.nodes.filter((n) => !gone.has(n.id)).map(moved),
        edges: gone.size ? flow.edges.filter((e) => !gone.has(e.from) && !gone.has(e.to)) : flow.edges,
        start: flow.start && !gone.has(flow.start) ? flow.start : undefined,
      };
      if (gone.has(sel)) setSel(START);
      const same = !gone.size && startAt?.x === flow.startAt?.x && startAt?.y === flow.startAt?.y && next.nodes.every((n, i) => n === flow.nodes[i]);
      if (!same) put(next);
    },
    [flow, put, sel],
  );
  const onEdgesChange = useCallback(
    (changes: EdgeChangeset<Edge>) => {
      const gone = new Set(changes.getByType('remove').map((c) => c.id));
      if (!gone.size) return;
      put({ ...flow, start: gone.has(`${START}:next`) ? undefined : flow.start, edges: flow.edges.filter((e) => !gone.has(`${e.from}:${e.port}`)) });
      setSelEdge(null);
    },
    [flow, put],
  );
  const onConnect = useCallback(
    (c: Connection) => {
      if (!c.source || !c.target || c.target === START || c.source === c.target) return;
      if (c.source === START) return put({ ...flow, start: c.target });
      const port = (c.sourceHandle ?? 'next') as FlowPort;
      put({ ...flow, edges: [...flow.edges.filter((e) => !(e.from === c.source && e.port === port)), { from: c.source, port, to: c.target }] });
    },
    [flow, put],
  );

  /** Add a node: where it was dropped, else right of the selected node and wired to its first free way out. */
  const add = (kind: FlowKind, at?: { x: number; y: number }): void => {
    const from = sel === START ? null : flow.nodes.find((n) => n.id === sel);
    const fromPos = from ? { x: from.x, y: from.y } : flow.startAt ?? { x: 0, y: 0 };
    const freePort: FlowPort | undefined = !at ? (from ? portsOf(from).find((p) => !flow.edges.some((e) => e.from === from.id && e.port === p)) : flow.start ? undefined : 'next') : undefined;
    const taken = (x: number, y: number): boolean => flow.nodes.some((n) => Math.abs(n.x - x) < 120 && Math.abs(n.y - y) < 70);
    let pos = at ?? { x: fromPos.x + 300, y: fromPos.y + (from && freePort && portsOf(from).indexOf(freePort) > 0 ? 130 * portsOf(from).indexOf(freePort) : 0) };
    while (!at && taken(pos.x, pos.y)) pos = { x: pos.x, y: pos.y + 110 };
    const n = fresh(kind, pos.x, pos.y);
    const next: Flow = { ...flow, nodes: [...flow.nodes, n] };
    if (freePort && (from || sel === START)) {
      if (!from) next.start = n.id;
      else next.edges = [...flow.edges, { from: from.id, port: freePort, to: n.id }];
    }
    put(next);
    setSel(n.id);
    if (!at) void rf.fitView({ nodes: [{ id: n.id }], maxZoom: rf.getZoom(), duration: 250, padding: 2.5 });
  };
  const onDrop = (e: DragEvent): void => {
    const kind = e.dataTransfer.getData('application/krypt-flow') as FlowKind;
    if (!kind || !(kind in PORTS)) return;
    e.preventDefault();
    const p = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    add(kind, { x: p.x - 116, y: p.y - 30 });
  };
  const change = (id: string, patch: Partial<FlowNode>): void => {
    const nodes = flow.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n));
    // A split with fewer paths: the lines on the ports it lost go with them, as a save drops them.
    const split = patch.paths !== undefined ? nodes.find((n) => n.id === id) : undefined;
    put({ ...flow, nodes, edges: split ? flow.edges.filter((e) => e.from !== id || portsOf(split).includes(e.port)) : flow.edges });
  };
  const remove = (id: string): void => {
    put({ ...flow, nodes: flow.nodes.filter((n) => n.id !== id), edges: flow.edges.filter((e) => e.from !== id && e.to !== id), start: flow.start === id ? undefined : flow.start });
    setSel(START);
  };
  const picked = flow.nodes.find((n) => n.id === sel);
  /** Steps below the edge of the list, which has no scrollbar. */
  const [more, setMore] = useState(false);
  const strip = useRef<HTMLDivElement>(null);
  const lookMore = useCallback((): void => {
    const el = strip.current;
    if (el) setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 4);
  }, []);
  useEffect(() => {
    if (!strip.current) return;
    const seen = new ResizeObserver(lookMore);
    seen.observe(strip.current);
    return () => seen.disconnect();
  }, [lookMore]);

  return (
    <div className="flex h-full min-h-0 gap-4 max-[900px]:flex-col max-[900px]:overflow-y-auto">
      <div className="relative min-w-0 flex-1 max-[900px]:h-[360px] max-[900px]:flex-none overflow-hidden rounded-2xl border border-white/[0.07] bg-krypt-void" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={(_, n) => {
            setSel(n.id);
            setSelEdge(null);
          }}
          // One thing selected at a time: Delete removes every selected node and line, so a line picked with a node still selected took the node with it.
          onEdgeClick={(_, e) => {
            setSelEdge(e.id);
            setSel(START);
          }}
          onPaneClick={() => {
            setSel(START);
            setSelEdge(null);
          }}
          isValidConnection={(c) => !!c.target && c.target !== START && c.source !== c.target}
          deleteKeyCode={['Backspace', 'Delete']}
          forceColorMode="dark"
          fitView
          fitViewOptions={fit()}
          // The page is still sizing when the canvas mounts: fit again once it has.
          onInit={(inst) => [120, 450].forEach((ms) => setTimeout(() => void inst.fitView(fit()), ms))}
          minZoom={0.3}
          maxZoom={1.6}
          proOptions={{ hideAttribution: true }}
          className="krypt-flow"
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} color="rgba(255,255,255,0.09)" />
          {/* The steps to add sit over the canvas, not beside it: the builder is a page next to the sidebar now, and
              the canvas needs the width. Narrower windows: shorter lines, then icons only. nowheel: scrolling the
              list must not zoom the canvas. */}
          <Panel position="top-left" className="nowheel nodrag nopan !bottom-[124px] !m-2 flex">
            {/* Short windows: closer together, so all eleven fit; when they still don't, the list fades at the bottom until its end is reached. */}
            <div ref={strip} onScroll={lookMore} className={cls('flex max-h-full w-[184px] shrink-0 flex-col gap-1 self-start overflow-y-auto overflow-x-hidden rounded-xl border border-white/[0.08] bg-krypt-panel/90 p-1.5 backdrop-blur-md [scrollbar-width:none] max-[1500px]:w-[156px] max-[1280px]:w-[46px] [@media(max-height:700px)]:gap-0', more && '[mask-image:linear-gradient(to_bottom,black_85%,transparent)]')}>
              {KINDS.map((k, i) => (
                <div key={k.kind}>
                {(i === 0 || KINDS[i - 1].group !== k.group) && <div className="px-1.5 pb-0.5 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-white/35 max-[1280px]:hidden">{k.group}</div>}
                <button
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('application/krypt-flow', k.kind);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onClick={() => add(k.kind)}
                  title={`${k.line}. Click to add after the selected node, or drag it onto the canvas.`}
                  className="flex w-full min-w-0 cursor-grab items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-white/[0.06] active:cursor-grabbing [@media(max-height:700px)]:py-0.5"
                >
                  <span className={cls('flex h-6 w-6 shrink-0 items-center justify-center rounded-md', k.tile)}>
                    <k.icon className="h-3.5 w-3.5" />
                  </span>
                  <span className="min-w-0 max-[1280px]:hidden">
                    <span className="block text-[12px] font-semibold text-white/90">{k.label}</span>
                    <span className="block truncate text-[10.5px] text-white/40">{k.line}</span>
                  </span>
                </button>
                </div>
              ))}
            </div>
          </Panel>
          <Controls showInteractive={false} position="bottom-left" />
          <Panel position="bottom-right" className="!m-3 max-w-[min(420px,calc(100%-76px))]">
            {problems.length > 0 ? (
              <div className="space-y-0.5 rounded-lg border border-amber-400/25 bg-krypt-panel/90 px-3 py-2 text-[11px] text-amber-200/90 backdrop-blur-md">
                {problems.map((p) => (
                  <div key={p}>{p}</div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg bg-krypt-panel/80 px-3 py-1.5 text-[11px] text-white/40 backdrop-blur-md">Drag from a dot to wire nodes. Select a node or a line and press Delete to remove it.</div>
            )}
          </Panel>
        </ReactFlow>
      </div>
      <div className="flex w-[400px] shrink-0 flex-col max-[1280px]:w-[340px] max-[900px]:w-full">
        <div className="min-h-0 flex-1 overflow-y-auto pr-1">
          {picked ? (
            <NodeForm key={picked.id} n={picked} a={a} flow={flow} change={(p) => change(picked.id, p)} remove={() => remove(picked.id)} />
          ) : (
            <>
              <div className="mb-3">
                <div className="text-[10px] font-semibold uppercase tracking-[0.14em] text-white/40">Start</div>
                <div className="text-sm text-krypt-muted">When it runs and the first thing the agent is told. Everything wired after it runs next, in the run's thread (parallel paths get their own).</div>
              </div>
              {startPanel}
            </>
          )}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-white/[0.06] pt-3">{actions}</div>
      </div>
    </div>
  );
}

function edgeOf(from: string, port: FlowPort, to: string, sel: string | null, back: boolean): Edge {
  const id = `${from}:${port}`;
  const colour = PORT_COLOUR[port];
  return {
    id,
    ...(back ? { type: 'smoothstep', pathOptions: { offset: 28, borderRadius: 14 } } : {}),
    source: from,
    sourceHandle: from === START ? 'next' : port,
    target: to,
    targetHandle: 'in',
    selected: sel === id,
    style: { stroke: colour, strokeWidth: sel === id ? 2.5 : 1.6 },
    markerEnd: { type: MarkerType.ArrowClosed, color: colour, width: 16, height: 16 },
  };
}

function NodeForm({ n, a, flow, change, remove }: { n: FlowNode; a: Automation; flow: Flow; change: (p: Partial<FlowNode>) => void; remove: () => void }) {
  const providers = useApp((s) => s.providers);
  const k = KIND[n.kind];
  const failWired = flow.edges.some((e) => e.from === n.id && e.port === 'fail');
  const noWired = flow.edges.some((e) => e.from === n.id && e.port === 'no');
  const label = 'mb-1 text-xs font-semibold text-white/80';
  const hint = 'mt-1 text-[11px] text-white/40';
  /** The text field that {{…}} chips go into: the one last focused, else the main one. */
  const [field, setField] = useState<'text' | 'url' | 'headers' | 'body' | 'number' | 'title'>(n.kind === 'http' ? 'url' : 'text');
  const insert = (token: string): void => change({ [field]: `${(n[field] as string | undefined) ?? ''}${token}` });
  const focus = (f: typeof field) => ({ onFocus: () => setField(f) });
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2.5">
        <span className={cls('flex h-8 w-8 items-center justify-center rounded-lg', k.tile)}>
          <k.icon className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-white">{k.label}</div>
          <div className="text-xs text-krypt-muted">{k.line}</div>
        </div>
        <button onClick={remove} title={`Remove this ${NODE_NAMES[n.kind]}`} className="rounded-lg p-1.5 text-white/40 hover:bg-white/10 hover:text-rose-300">
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      {n.kind === 'prompt' && (
        <>
          <div>
            <div className={label}>Tell the agent</div>
            <textarea autoFocus rows={6} className="input resize-y py-2 text-sm" placeholder="Now write the release notes from what changed." value={n.text ?? ''} onChange={(e) => change({ text: e.target.value })} {...focus('text')} />
            <div className={hint}>
              A new turn in the run&apos;s thread, so the agent sees everything before it. <span className="font-mono">{'{{date}}'}</span> and <span className="font-mono">{'{{time}}'}</span> are filled in.
            </div>
          </div>
            <>
              <div>
                <div className={label}>Agent and model for this step</div>
                {n.provider ? (
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <ModelMenu
                        value={pickValue(n.provider, n.model ?? '')}
                        groups={modelGroups(
                          providers,
                          { current: { pid: n.provider, model: n.model ?? '' } },
                        )}
                        onChange={(v) => {
                          const { pid, model } = parsePick(v);
                          change({ provider: pid, model });
                        }}
                      />
                    </div>
                    <button className={cls(BTN, '!px-2.5 !py-1.5 text-xs')} onClick={() => change({ provider: undefined, model: undefined })}>
                      Same as the run
                    </button>
                  </div>
                ) : (
                  <button className={cls(BTN, 'w-full justify-start !py-1.5 text-xs')} onClick={() => change({ provider: a.provider, model: a.model })}>
                    Same as the run. Pick another for this step
                  </button>
                )}
                <div className={hint}>A cheaper model for a write-up, a stronger one for the hard part. The next step without its own goes back to the run&apos;s.</div>
              </div>
              <div>
                <div className={label}>Permissions for this step</div>
                <select className="input py-1.5 text-sm" value={n.mode ?? ''} onChange={(e) => change({ mode: (e.target.value || undefined) as PermissionMode | undefined })}>
                  <option value="" className="bg-krypt-panel">
                    Same as the run ({MODES.find((m) => m.id === a.mode)?.label})
                  </option>
                  {MODES.map((m) => (
                    <option key={m.id} value={m.id} className="bg-krypt-panel">
                      {m.label}: {m.note}
                    </option>
                  ))}
                </select>
              </div>
            </>
        </>
      )}

      {n.kind === 'check' && (
        <>
          <div>
            <div className={label}>Command</div>
            <input autoFocus className="input py-1.5 font-mono text-sm" placeholder="npm test" spellCheck={false} value={n.command ?? ''} onChange={(e) => change({ command: e.target.value })} />
            <div className={hint}>Runs in the run&apos;s folder. Exit code 0 takes the Pass path.</div>
          </div>
          <div>
            <div className={label}>When it fails</div>
            {failWired ? (
              <div className="text-xs text-white/60">The run takes the Fail path. Wire that path to an agent step and back here to make a fix loop.</div>
            ) : (
              <>
                <select className="input py-1.5 text-sm" value={(n.tries ?? 0) > 0 ? 'fix' : 'stop'} onChange={(e) => change({ tries: e.target.value === 'fix' ? 3 : 0 })}>
                  <option value="fix" className="bg-krypt-panel">
                    Show the agent the output and check again
                  </option>
                  <option value="stop" className="bg-krypt-panel">
                    End the run as failed
                  </option>
                </select>
                {(n.tries ?? 0) > 0 && (
                  <div className="mt-2 flex items-center gap-2 text-xs text-white/50">
                    At most
                    <input type="number" min={1} max={10} className="input w-[70px] py-1 text-sm" value={n.tries} onChange={(e) => change({ tries: Math.min(10, Math.max(1, parseInt(e.target.value, 10) || 1)) })} />
                    tries, then the run fails.
                  </div>
                )}
                <div className={hint}>Or wire its Fail path to another node.</div>
              </>
            )}
          </div>
        </>
      )}

      {n.kind === 'approve' && (
        <div>
          <div className={label}>What you are asked</div>
          <input autoFocus className="input py-1.5 text-sm" placeholder="Publish it?" value={n.text ?? ''} onChange={(e) => change({ text: e.target.value })} />
          <div className={hint}>The card shows in the thread and reaches your phone, Telegram and Discord. Yes takes the Yes path; No {noWired ? 'takes the No path' : 'ends the run (wire No to do something else)'}.</div>
        </div>
      )}

      {n.kind === 'branch' && (
        <>
          <div>
            <div className={label}>Look at</div>
            <select className="input mb-2 py-1.5 text-sm" value={n.source ?? 'reply'} onChange={(e) => change({ source: e.target.value as 'reply' | 'last' })}>
              <option value="reply" className="bg-krypt-panel">
                The agent&apos;s last reply
              </option>
              <option value="last" className="bg-krypt-panel">
                The last step&apos;s output (a request&apos;s answer, a check&apos;s output)
              </option>
            </select>
            <select className="input py-1.5 text-sm" value={n.how ?? 'contains'} onChange={(e) => change({ how: e.target.value as 'contains' | 'regex' })}>
              <option value="contains" className="bg-krypt-panel">
                It says these words
              </option>
              <option value="regex" className="bg-krypt-panel">
                It matches a pattern (regular expression)
              </option>
            </select>
          </div>
          <div>
            <input autoFocus className={cls('input py-1.5 text-sm', n.how === 'regex' && 'font-mono')} placeholder={n.how === 'regex' ? '\\bSHIP\\b' : 'SHIP'} spellCheck={false} value={n.match ?? ''} onChange={(e) => change({ match: e.target.value })} />
            {n.how === 'regex' && n.match && !regexOk(n.match) && <div className="mt-1 text-[11px] text-amber-200/90">That pattern is not valid.</div>}
            <div className={hint}>Case does not matter. Found takes Yes, else No. Tip: in the step before, ask the agent to end its reply with one word you can test, like SHIP or HOLD.</div>
          </div>
        </>
      )}

      {n.kind === 'wait' && (
        <div>
          <div className={label}>Wait</div>
          <div className="flex items-center gap-2 text-sm text-white/60">
            <input autoFocus type="number" min={1} max={WAIT_MAX} className="input w-[90px] py-1.5 text-sm" value={n.minutes ?? 10} onChange={(e) => change({ minutes: Math.min(WAIT_MAX, Math.max(1, parseInt(e.target.value, 10) || 1)) })} />
            minutes, then go on
          </div>
          <div className={hint}>For a deploy to settle or a build to finish. A day at most. The wait ends if the app quits, and so does the run.</div>
        </div>
      )}

      {n.kind === 'end' && (
        <>
          <div>
            <div className={label}>The run ends</div>
            <select className="input py-1.5 text-sm" value={n.outcome ?? 'done'} onChange={(e) => change({ outcome: e.target.value as 'done' | 'failed' })}>
              <option value="done" className="bg-krypt-panel">
                As done
              </option>
              <option value="failed" className="bg-krypt-panel">
                As failed (counts toward turning it off after five)
              </option>
            </select>
          </div>
          <div>
            <div className={label}>Note on the run (optional)</div>
            <input className="input py-1.5 text-sm" placeholder="Nothing urgent today." value={n.text ?? ''} onChange={(e) => change({ text: e.target.value })} />
          </div>
        </>
      )}
      {n.kind === 'http' && (
        <>
          <div>
            <div className={label}>Request</div>
            <div className="flex gap-2">
              <select className="input w-[100px] shrink-0 py-1.5 text-sm" value={n.method ?? 'GET'} onChange={(e) => change({ method: e.target.value as HttpMethod })}>
                {METHODS.map((m) => (
                  <option key={m} value={m} className="bg-krypt-panel">
                    {m}
                  </option>
                ))}
              </select>
              <input autoFocus className="input min-w-0 flex-1 py-1.5 font-mono text-xs" placeholder="https://api.example.com/deploys" spellCheck={false} value={n.url ?? ''} onChange={(e) => change({ url: e.target.value })} {...focus('url')} />
            </div>
          </div>
          <div>
            <div className={label}>Headers (optional)</div>
            <textarea rows={2} className="input resize-y py-1.5 font-mono text-xs" placeholder={'Authorization: Bearer {{secret.DEPLOY_TOKEN}}'} spellCheck={false} value={n.headers ?? ''} onChange={(e) => change({ headers: e.target.value })} {...focus('headers')} />
            <div className={hint}>One &quot;Name: value&quot; a line.</div>
          </div>
          {(n.method ?? 'GET') !== 'GET' && (
            <div>
              <div className={label}>Body</div>
              <textarea rows={4} className="input resize-y py-1.5 font-mono text-xs" placeholder={'{ "text": "{{last}}" }'} spellCheck={false} value={n.body ?? ''} onChange={(e) => change({ body: e.target.value })} {...focus('body')} />
              <div className={hint}>A body that starts with {'{'} or [ is sent as JSON, and values put into it are escaped for JSON.</div>
            </div>
          )}
          <div className="text-[11px] text-white/40">A 2xx answer takes Pass, anything else (or no answer in 30 seconds) takes Fail; with no Fail path the run fails. The answer becomes this step&apos;s output. Keys and secrets in it are hidden.</div>
          <Secrets onPick={(name) => insert(`{{secret.${name}}}`)} pickLabel="Put in" />
        </>
      )}

      {n.kind === 'message' && (
        <>
          <div>
            <div className={label}>Send to</div>
            <select className="input py-1.5 text-sm" value={n.to ?? 'me'} onChange={(e) => change({ to: e.target.value as 'me' | 'slack' | 'discord' })}>
              <option value="me" className="bg-krypt-panel">
                Me: a notification here, and Telegram and Discord when linked
              </option>
              <option value="slack" className="bg-krypt-panel">
                A Slack channel (incoming webhook)
              </option>
              <option value="discord" className="bg-krypt-panel">
                A Discord channel (webhook)
              </option>
            </select>
          </div>
          <div>
            <div className={label}>Message</div>
            <textarea autoFocus rows={4} className="input resize-y py-2 text-sm" placeholder="Deploy finished: {{last}}" value={n.text ?? ''} onChange={(e) => change({ text: e.target.value })} {...focus('text')} />
          </div>
          {n.to && n.to !== 'me' && (
            <div>
              <div className={label}>Webhook address</div>
              <Secrets picked={n.secret} onPick={(name) => change({ secret: name })} pickLabel="Use" />
              <div className={hint}>Keep the webhook address as a secret: anyone who has it can post to that channel.</div>
            </div>
          )}
        </>
      )}

      {n.kind === 'github' && (
        <>
          <div>
            <div className={label}>Do</div>
            <select className="input py-1.5 text-sm" value={n.action ?? 'comment'} onChange={(e) => change({ action: e.target.value as 'comment' | 'issue' })}>
              <option value="comment" className="bg-krypt-panel">
                Comment on an issue or pull request
              </option>
              <option value="issue" className="bg-krypt-panel">
                Open a new issue
              </option>
            </select>
          </div>
          <div className="flex gap-2">
            <div className="min-w-0 flex-1">
              <div className={label}>Repository</div>
              <input autoFocus className="input py-1.5 font-mono text-xs" placeholder="owner/name" spellCheck={false} value={n.repo ?? ''} onChange={(e) => change({ repo: e.target.value })} />
            </div>
            {n.action !== 'issue' && (
              <div className="w-[110px]">
                <div className={label}>Number</div>
                <input className="input py-1.5 font-mono text-xs" placeholder="42" spellCheck={false} value={n.number ?? ''} onChange={(e) => change({ number: e.target.value })} {...focus('number')} />
              </div>
            )}
          </div>
          {n.action === 'issue' && (
            <div>
              <div className={label}>Title</div>
              <input className="input py-1.5 text-sm" placeholder="Nightly tests failed on {{date}}" value={n.title ?? ''} onChange={(e) => change({ title: e.target.value })} {...focus('title')} />
            </div>
          )}
          <div>
            <div className={label}>{n.action === 'issue' ? 'Body' : 'Comment'}</div>
            <textarea rows={5} className="input resize-y py-2 text-sm" placeholder="{{out.…}} puts in what an earlier step found." value={n.text ?? ''} onChange={(e) => change({ text: e.target.value })} {...focus('text')} />
            <div className={hint}>Uses the GitHub token saved for automation events, else the one the GitHub CLI is signed in with. Its output is the new comment&apos;s or issue&apos;s address.</div>
          </div>
        </>
      )}

      {n.kind === 'split' && (
        <div>
          <div className={label}>Paths</div>
          <select className="input py-1.5 text-sm" value={n.paths ?? 2} onChange={(e) => change({ paths: Number(e.target.value) })}>
            {[2, 3, 4].map((k) => (
              <option key={k} value={k} className="bg-krypt-panel">
                {k} paths at the same time
              </option>
            ))}
          </select>
          <div className={hint}>
            Path 1 goes on in the run&apos;s thread. Every other path gets a thread of its own the first time it needs the agent (its own worktree when this automation uses worktrees), and is told what the run is about. Wire the paths into one Join to go on when all are
            done; a path that leads nowhere just ends. Paths can&apos;t split again.
          </div>
        </div>
      )}

      {n.kind === 'join' && <div className="text-xs text-white/60">Waits until every path of the Parallel step before it has arrived here or ended, then goes on in the run&apos;s own thread. Outside parallel paths it just passes on.</div>}

      {(n.kind === 'prompt' || n.kind === 'http' || n.kind === 'message' || n.kind === 'github') && <Outputs flow={flow} self={n.id} onPick={insert} />}

      <div className="text-[11px] text-white/30">A path that leads nowhere ends the run as done{a.goal ? ', after the goal is checked' : ''}.</div>
    </div>
  );
}

/** Earlier steps' outputs as chips that put {{out.ID}} into the field last used. */
function Outputs({ flow, self, onPick }: { flow: Flow; self: string; onPick: (token: string) => void }) {
  const list = [{ id: 'start', name: 'Start: the first reply' }, ...flow.nodes.filter((x) => x.id !== self && MAKES_OUTPUT.has(x.kind)).map((x) => ({ id: x.id, name: `${KIND[x.kind].label}: ${summary(x)}` }))];
  return (
    <div>
      <div className="mb-1 text-xs font-semibold text-white/80">Put in an earlier output</div>
      <div className="flex flex-wrap gap-1.5">
        <button className="rounded-md border border-white/10 px-2 py-0.5 font-mono text-[11px] text-white/70 hover:border-white/25 hover:text-white" onClick={() => onPick('{{last}}')} title="Whatever the step just before put out">
          {'{{last}}'}
        </button>
        {list.map((o) => (
          <button key={o.id} className="max-w-full truncate rounded-md border border-white/10 px-2 py-0.5 text-[11px] text-white/60 hover:border-white/25 hover:text-white" onClick={() => onPick(`{{out.${o.id}}}`)} title={`{{out.${o.id}}}`}>
            {o.name.length > 40 ? `${o.name.slice(0, 39)}…` : o.name}
          </button>
        ))}
      </div>
      <div className="mt-1 text-[11px] text-white/40">An agent step gets these inside a fence, as information. {'{{date}}'} and {'{{time}}'} work too.</div>
    </div>
  );
}

/** Secrets for workflow steps: kept encrypted in the main process; this window only ever sees their names. */
function Secrets({ picked, onPick, pickLabel }: { picked?: string; onPick: (name: string) => void; pickLabel: string }) {
  const toast = useApp((s) => s.toast);
  const [names, setNames] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [value, setValue] = useState('');
  useEffect(() => void window.krypt.flowSecrets.list().then(setNames), []);
  const save = async (): Promise<void> => {
    try {
      setNames(await window.krypt.flowSecrets.set(name.trim(), value));
      onPick(name.trim());
      setName('');
      setValue('');
      setAdding(false);
    } catch (e) {
      toast('warn', (e as Error).message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    }
  };
  return (
    <div className="rounded-xl border border-white/[0.07] px-3 py-2.5">
      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-white/80">
        <KeyRound className="h-3.5 w-3.5 text-white/50" /> Secrets
      </div>
      {names.length === 0 && !adding && <div className="text-[11px] text-white/40">None yet. A secret holds a token or a webhook address; steps use it as {'{{secret.NAME}}'}.</div>}
      <div className="space-y-1">
        {names.map((x) => (
          <div key={x} className={cls('flex items-center gap-2 rounded-lg px-2 py-1 text-xs', picked === x ? 'bg-white/[0.06] text-white' : 'text-white/70')}>
            <span className="min-w-0 flex-1 truncate font-mono">{x}</span>
            <button className="text-[11px] text-white/50 hover:text-white" onClick={() => onPick(x)}>
              {picked === x ? 'In use' : pickLabel}
            </button>
            <button
              className="text-white/30 hover:text-rose-300"
              title={`Remove ${x}`}
              onClick={() => void window.krypt.flowSecrets.remove(x).then(setNames)}
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </div>
        ))}
      </div>
      {adding ? (
        <div className="mt-2 space-y-1.5">
          <input className="input py-1 font-mono text-xs" placeholder="NAME" spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} />
          <input className="input py-1 font-mono text-xs" type="password" placeholder="The value: shown here never again" autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
          <div className="flex gap-2">
            <button className={cls(BTN, '!py-1 text-xs')} disabled={!SECRET_NAME.test(name.trim()) || !value.trim()} onClick={() => void save()}>
              Save secret
            </button>
            <button className="text-xs text-white/50 hover:text-white" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <button className="mt-1.5 text-[11px] text-white/50 hover:text-white" onClick={() => setAdding(true)}>
          + Add a secret
        </button>
      )}
      <div className="mt-1.5 text-[10.5px] text-white/35">{kept()}. The agent never sees them; only these steps fill them in.</div>
    </div>
  );
}
