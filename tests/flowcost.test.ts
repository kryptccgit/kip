// What a running workflow has spent, read from its agents' transcripts (electron/flowcost.ts).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { FlowMeter, lineUse } from '../electron/flowcost';

const line = (id: string, at: string, o: object = {}): string =>
  `${JSON.stringify({ type: 'assistant', timestamp: at, message: { id, model: 'm', usage: { input_tokens: 1_000_000, output_tokens: 0, ...o } } })}\n`;
const price = (m: string) => (m === 'm' ? { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 } : null);

test('counts each answer once, after the last count, also when a line is half written', () => {
  const home = fs.mkdtempSync(path.join(process.env.KRYPT_TEST_TMP!, 'flow-'));
  const m = new FlowMeter(home, 'sid');
  m.read();
  assert.equal(m.cost(0, price), 0, 'no folder yet');
  const dir = path.join(home, 'projects', 'some-folder', 'sid', 'subagents', 'workflows', 'wf_1');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'agent-a.jsonl');
  fs.writeFileSync(file, line('1', '2026-01-01T00:00:00Z') + line('1', '2026-01-01T00:00:00Z') + '{"type":"user","message":{"usage":1}}\nnot json "usage"\n');
  m.read();
  assert.equal(m.cost(0, price), 2);
  const next = line('2', '2026-01-01T00:01:00Z', { input_tokens: 0, output_tokens: 100_000, cache_creation_input_tokens: 3_000_000, cache_creation: { ephemeral_1h_input_tokens: 1_000_000 } });
  fs.appendFileSync(file, next.slice(0, 60));
  m.read();
  assert.equal(m.cost(0, price), 2);
  fs.appendFileSync(file, next.slice(60));
  fs.writeFileSync(path.join(dir, 'agent-b.jsonl'), line('3', '2026-01-01T00:02:00Z').replace('"m"', '"unpriced"'));
  m.read();
  // 0.1M out at 10, 2M written for five minutes at 2.5, 1M for an hour at twice the input price.
  assert.equal(m.cost(0, price), 2 + 1 + 5 + 4);
  assert.equal(m.cost(Date.parse('2026-01-01T00:00:30Z'), price), 10, 'only what no result has counted');
});

test('other lines are nothing', () => {
  assert.equal(lineUse('{"type":"assistant","message":{"usage":{}}}'), null);
  assert.equal(lineUse(''), null);
});
