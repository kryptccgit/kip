// Lookups that must say what looking through the whole list says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { app } from 'electron';
import { holdsOne } from '../electron/sessions';
import * as store from '../electron/store';

// A folder of its own: store.test.ts runs beside this one.
const home = path.join(process.env.KRYPT_TEST_TMP ?? os.tmpdir(), 'lookup-data');
app.getPath = () => home;

test('a thread is found by its id after adding, removing and opening again', () => {
  const data = path.join(home, 'data');
  fs.rmSync(data, { recursive: true, force: true });
  fs.mkdirSync(path.join(data, 'threads'), { recursive: true });
  const meta = (id: string, title = id): unknown => ({ id, projectId: 'p', title, model: 'm', updatedAt: 1 });
  // Two of one id, which only a damaged file can hold: the first counts, as when looked through.
  fs.writeFileSync(path.join(data, 'index.json'), JSON.stringify({ projects: [{ id: 'p', name: 'p', path: home }], threads: [meta('a'), meta('b', 'first'), meta('b', 'second'), meta('c')], settings: { presetRev: 8 } }));
  store.load();
  const same = (): void => {
    for (const id of ['a', 'b', 'c', 'none', ...store.threads().map((t) => t.id)]) assert.equal(store.thread(id), store.threads().find((t) => t.id === id), id);
  };
  same();
  assert.equal(store.thread('b')?.title, 'first');
  const made = store.createThread('p');
  assert.equal(store.thread(made.id), made);
  same();
  // One gone and one more: as many as before.
  store.removeThread('a');
  const next = store.createThread('p');
  assert.equal(store.thread('a'), undefined);
  assert.equal(store.thread(next.id), next);
  same();
  store.updateThread(next.id, { title: 'renamed' });
  assert.equal(store.thread(next.id)?.title, 'renamed');
  store.load();
  assert.equal(store.thread(next.id)?.title, 'renamed');
  same();
});

test("an agent's file is known by the session id in its path, as when every id is looked for", () => {
  const uuid = (): string => crypto.randomUUID();
  const ids = [...Array.from({ length: 40 }, uuid), 'ses_4f0Abc99', '20261224-aa', uuid().toUpperCase()];
  const own = new Set(ids);
  const holds = holdsOne(own);
  const slow = (file: string): boolean => ids.some((id) => file.includes(id));
  const files = ids.flatMap((id) => [`C:\\h\\rollout-2026-12-24T10-00-00-${id}.jsonl`, `/h/${id}/chat.json`, `/h/abc${id}def.json`, `/h/${id.toLowerCase()}.json`, `/h/${uuid()}/${id}.json`, `/h/${id.slice(1)}.json`, `/h/${id.slice(0, -1)}.json`]);
  files.push(...Array.from({ length: 200 }, () => `/h/${uuid()}/${uuid()}.json`), '/h/ses_4f0Abc9.json', '');
  for (const f of files) assert.equal(holds(f), slow(f), f);
  assert.ok(files.some(slow) && !files.every(slow));
});
