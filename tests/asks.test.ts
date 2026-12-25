// What waits on the person (electron/overview.ts), found without reading the transcripts of threads that can't wait.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Item, ThreadMeta } from '../shared/types';
import * as overview from '../electron/overview';

const KINDS = ['user', 'text', 'tool', 'result', 'notice', 'approval', 'question', 'plan', 'signin', 'checkpoint', 'handover', 'secret'];
const ENDS: Record<string, string> = { approval: 'allowed', question: 'answered', plan: 'approved', signin: 'done', checkpoint: 'go', handover: 'declined', secret: 'saved', tool: 'done' };

test('only a thread that may work or wait is read, and none that does is missed', () => {
  let seed = 3;
  const n = (k: number): number => (seed = (seed * 1103515245 + 12345) % 2147483648) % k;
  const threads: ThreadMeta[] = [];
  const items = new Map<string, Item[]>();
  const running = new Set<string>();
  for (let i = 0; i < 400; i++) {
    const id = `t${i}`;
    threads.push({ id, projectId: 'p', title: id, model: 'm', provider: 'claude', updatedAt: Date.now(), ...(n(9) === 0 ? { wait: { until: Date.now() + 1e6, why: 'rate', n: 1, ...(n(2) ? { moved: true } : {}) } } : {}) } as unknown as ThreadMeta);
    if (n(6) === 0) running.add(id);
    const list: unknown[] = [];
    for (let k = n(12); k >= 0; k--) {
      const kind = KINDS[n(KINDS.length)];
      list.push({ kind, id: `${id}-${k}`, text: 'words', name: 'Bash', toolName: 'Bash', input: { command: 'npm test' }, questions: [{ question: 'Which?' }], agent: 'A', reason: 'r', ok: true, status: ENDS[kind] && n(12) === 0 ? 'pending' : ENDS[kind] });
    }
    items.set(id, list as Item[]);
  }
  const waiting = (id: string): boolean => items.get(id)!.some((it) => (it as { status?: string }).status === 'pending');
  const read = new Set<string>();
  (globalThis as unknown as { __fake: unknown }).__fake = {
    './store': {
      threads: () => threads,
      thread: (id: string) => threads.find((t) => t.id === id),
      project: () => ({ id: 'p', name: 'P', path: 'C:/p' }),
      provider: () => ({ id: 'claude', kind: 'claude', name: 'Claude' }),
      settings: () => ({}),
      automations: () => [],
      items: (id: string) => (read.add(id), items.get(id)),
      mayWait: waiting,
    },
  };
  let asked = 0;
  for (const t of threads) {
    const st = overview.stateOf(t.id, running.has(t.id)).status;
    if (st === 'working' || st === 'needs') assert.ok(overview.mayWork(t, running.has(t.id)), `${t.id} is ${st}`);
    const one = overview.asksOf(t);
    assert.deepEqual(one, overview.allAsks(() => true).filter((a) => a.tid === t.id));
    // Every kind that can wait still says so: a pending tool call alone is nothing to answer.
    assert.equal(one.length, items.get(t.id)!.filter((it) => it.kind !== 'tool' && (it as { status?: string }).status === 'pending').length);
    asked += one.length;
  }
  assert.ok(asked > 50);
  read.clear();
  overview.allAsks(() => true);
  assert.ok([...read].every(waiting));
});
