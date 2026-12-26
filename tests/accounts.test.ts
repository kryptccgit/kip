// More than one Codex account (shared/accounts.ts, electron/accounts.ts): whose limits each draws on, that nothing moves
// between them by itself, the folder each gets, and what may be deleted with one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, test } from 'node:test';
import { app } from 'electron';
import * as accounts from '../electron/accounts';
import * as breaker from '../electron/breaker';
import * as freerotate from '../electron/freerotate';
import { accountLabel, byAgentName, follow, onePerService, otherAccount, othersOf, serviceOf } from '../shared/accounts';
import { pickBackup } from '../shared/backups';
import { insteadOf } from '../shared/startson';
import type { ProviderConfig, ThreadMeta } from '../shared/types';

const P = (p: Partial<ProviderConfig> & { id: string }): ProviderConfig => ({ kind: 'acp', name: p.id, enabled: true, ...p }) as ProviderConfig;
const codex = P({ id: 'codex', name: 'Codex', command: 'npx', args: ['-y', '@agentclientprotocol/codex-acp'], keyEnv: 'OPENAI_API_KEY', preset: true });
const claude = P({ id: 'claude', kind: 'claude', name: 'Claude' });
let list: ProviderConfig[] = [];
let settings: Record<string, unknown> = {};
(globalThis as { __fake?: unknown }).__fake = {
  './store': {
    settings: () => settings,
    providers: () => list,
    provider: (id: string) => list.find((p) => p.id === id),
    saveProvider: (p: ProviderConfig) => void (list = [...list.filter((x) => x.id !== p.id), p]),
  },
};
const root = path.join(app.getPath('userData'), 'accounts');
beforeEach(() => {
  list = [claude, codex];
  settings = { failover: [] };
  fs.rmSync(root, { recursive: true, force: true });
});
const made = (label: string): ProviderConfig => {
  const r = accounts.add('codex', label);
  assert.ok('id' in r, JSON.stringify(r));
  return list.find((p) => p.id === r.id)!;
};

test('the service of a provider: its account’s, the same program added by hand, else itself', () => {
  const byHand = P({ id: 'acp-1', command: 'npx', args: ['codex-acp@2'] });
  const work = P({ id: 'codex-aaaaaaaa', accountOf: 'codex' });
  assert.deepEqual([codex, work, byHand, claude].map(serviceOf), ['codex', 'codex', 'codex', 'claude']);
  const all = [codex, work, byHand, claude];
  assert.ok(otherAccount(all, 'codex', work.id) && otherAccount(all, work.id, 'acp-1'));
  assert.ok(!otherAccount(all, 'codex', 'codex') && !otherAccount(all, 'codex', 'claude') && !otherAccount(all, 'codex', 'gone'));
  assert.deepEqual(othersOf(all, 'codex').map((p) => p.id), [work.id, 'acp-1']);
  assert.deepEqual(onePerService(all, all).map((p) => p.id), ['codex', 'claude']);
  assert.deepEqual(onePerService(all, all, work.id).map((p) => p.id), [work.id, 'claude']);
});

test('adding one: a folder of its own whose sign-in stays in it, and a name nobody has', () => {
  const work = made('  Work (main)\n');
  assert.equal(work.name, 'Codex (Work main)');
  assert.equal(accountLabel(work.name), 'Work main');
  assert.deepEqual([work.accountOf, work.command, work.keyEnv, work.preset], ['codex', 'npx', 'OPENAI_API_KEY', undefined]);
  assert.match(fs.readFileSync(path.join(root, work.id, 'config.toml'), 'utf8'), /^cli_auth_credentials_store = "file"$/m);
  assert.deepEqual(accounts.add('codex', 'work MAIN'), { error: 'There is already an account called Codex (work MAIN).' });
  assert.ok('error' in accounts.add('codex', ' () ') && 'error' in accounts.add('claude', 'Two'));
  const home = made('Home');
  assert.ok(accounts.rename(home.id, 'Work main'));
  assert.equal(accounts.rename(home.id, 'Flat'), null);
  assert.equal(list.find((p) => p.id === home.id)!.name, 'Codex (Flat)');
  assert.ok(accounts.rename('codex', 'Mine'), 'the first account keeps its name');
  assert.deepEqual(follow(work, [{ ...codex, args: ['new'] }]).args, ['new']);
});

test('its folder wins over the person’s CODEX_HOME, and the first account keeps theirs', () => {
  const work = made('Work');
  const home = path.join(root, work.id);
  const theirs = () => ({ CODEX_HOME: '/mine', CODEX_SQLITE_HOME: '/mine', CODEX_API_KEY: 'k', PATH: 'p' });
  assert.deepEqual(accounts.pin(work, theirs()), { CODEX_HOME: home, CODEX_API_KEY: 'k', PATH: 'p' });
  assert.deepEqual(accounts.pin(work, theirs(), true), { CODEX_HOME: home, PATH: 'p' }, 'a key of its own is the one used');
  assert.deepEqual(accounts.pin(codex, theirs()), theirs());
  if (process.platform === 'win32') assert.deepEqual(accounts.pin(work, { Codex_Home: '/mine' }), { CODEX_HOME: home });
});

test('removing deletes the folder the app made, and nothing else', async () => {
  const work = made('Work');
  const other = made('Other');
  fs.writeFileSync(path.join(root, work.id, 'auth.json'), '{}');
  assert.equal(await accounts.clear(work), null);
  assert.deepEqual(fs.readdirSync(root), [other.id]);
  assert.equal(await accounts.clear(work), null, 'gone already');
  // Not an account, a service with one account, and ids that lead elsewhere.
  for (const p of [codex, { id: 'codex-../../..', accountOf: 'codex' }, { id: '..', accountOf: 'codex' }, { id: 'codex-aaaaaaaa', accountOf: 'claude' }, { id: 'codex-aaaaaaaa' }]) assert.ok('error' in accounts.removable(p), p.id);
  // A link in its place leads to a folder that is somebody's.
  const away = path.join(app.getPath('userData'), 'somebody');
  fs.mkdirSync(away, { recursive: true });
  fs.writeFileSync(path.join(away, 'keep'), '1');
  fs.symlinkSync(away, path.join(root, 'codex-bbbbbbbb'), 'junction');
  assert.ok('error' in accounts.removable({ id: 'codex-bbbbbbbb', accountOf: 'codex' }));
  fs.rmSync(path.join(root, 'codex-bbbbbbbb'));
  // The whole accounts folder moved behind a link.
  fs.renameSync(root, `${root}-real`);
  fs.symlinkSync(`${root}-real`, root, 'junction');
  assert.ok('error' in accounts.removable(other));
  fs.rmSync(root);
  fs.rmSync(`${root}-real`, { recursive: true });
  assert.ok(fs.existsSync(path.join(away, 'keep')));
  fs.rmSync(away, { recursive: true });
});

test('while one is out: the other is no backup, unattended work stays held, and it has a mark of its own', () => {
  const work = made('Work');
  settings = { failover: [`${work.id}::`] };
  breaker.mark('codex', 'limit', Date.now() + 3600_000);
  assert.ok(breaker.blocked('codex', '', { agents: true }), 'the other account does not free it');
  assert.equal(breaker.outOf(work.id, ''), null);
  assert.equal(breaker.accountHeld(work.id)?.id, 'codex');
  assert.equal(breaker.accountHeld('claude'), undefined);
  breaker.mark('claude', 'limit', Date.now() + 3600_000);
  assert.ok(breaker.blocked('claude', 'opus', { agents: true }), 'nor another service, while an account of it is out');
  breaker.clear('codex');
  assert.equal(breaker.blocked('claude', 'opus', { agents: true }), null);
  breaker.clear('claude');
});

test('Kip or a lead puts no work on the other account: not between two, nor on one while the other is out', () => {
  const work = made('Work');
  assert.equal(breaker.handOnly(work.id), null);
  assert.match(breaker.handOnly(work.id, 'codex')!, /^Codex and Codex \(Work\) are two accounts/);
  assert.equal(breaker.handOnly(work.id, work.id), null);
  assert.equal(breaker.handOnly('claude', 'codex'), null);
  breaker.mark('codex', 'limit', Date.now() + 3600_000);
  assert.match(breaker.handOnly(work.id, 'claude')!, /^Codex is out, and Codex \(Work\)/);
  assert.equal(breaker.handOnly('claude'), null);
  settings = { failover: [], defaultProvider: work.id };
  assert.equal(breaker.handOnly(work.id), null, 'the default is the person’s own pick');
  assert.ok(breaker.handOnly(work.id, 'codex'), 'which does not move work that is on the other one');
  breaker.clear('codex');
});

test('with the switch on, the other account takes over: at a limit, for held work, and for Kip', () => {
  const work = made('Work');
  settings = { failover: [], accountSwitch: true };
  assert.deepEqual(breaker.spares('codex'), [], 'nobody signed in to it yet: work would only meet a sign-in card');
  assert.equal(work.env?.CODEX_HOME, path.join(root, work.id), 'Kip 1.0.0 runs it on its own sign-in too');
  fs.writeFileSync(path.join(root, work.id, 'auth.json'), '{}');
  assert.equal(breaker.apart('codex', work.id), false);
  assert.deepEqual(breaker.spares('codex').map((p) => p.id), [work.id]);
  breaker.mark('codex', 'limit', Date.now() + 3600_000);
  assert.equal(breaker.blocked('codex', ''), null, 'work nobody watches goes on, there');
  assert.equal(breaker.accountHeld(work.id), undefined);
  assert.equal(breaker.handOnly(work.id, 'codex'), null);
  const go = (tried: string[]): string | null =>
    pickBackup(breaker.spares('codex').map((p) => `${p.id}::`), { from: 'codex::', tried: new Set(['codex::', ...tried]), accountWide: true, other: breaker.apart, ok: () => true, out: (k) => (breaker.outOf(k.split('::')[0], '') ? 'known' : null) });
  assert.equal(go([]), `${work.id}::`);
  assert.equal(go([`${work.id}::`]), null, 'each once: no going round');
  breaker.mark(work.id, 'limit', Date.now() + 3600_000);
  assert.equal(go([]), null, 'both out: it waits');
  assert.ok(breaker.blocked('codex', ''));
  settings = { failover: [] };
  assert.deepEqual(breaker.spares('codex'), [], 'off unless turned on');
  breaker.clear('codex');
  breaker.clear(work.id);
});

test('an added account answers to its full name, its id and its label, never to a part of its name', () => {
  const work = made('Work');
  const find = (n: string): string | undefined => byAgentName(list, n)?.id;
  assert.deepEqual(['codex', 'CODEX (work)', work.id, 'work', 'claud', '', 'wor'].map(find), ['codex', work.id, work.id, work.id, 'claude', undefined, undefined]);
  list = list.map((p) => (p.id === 'codex' ? { ...p, enabled: false } : p));
  list.push(P({ id: 'acp-1', name: 'My codex', command: 'npx', args: ['codex-acp'] }));
  assert.deepEqual(['codex', 'Codex (Work)', 'my'].map(find), [undefined, work.id, 'acp-1']);
  // A label that is another AI's name does not stand in for that AI when it is off.
  list = [{ ...claude, enabled: false }, { ...work, name: 'Codex (Claude)' }];
  assert.equal(find('claude'), undefined);
});

test('free rotation never goes from one account to another', () => {
  const work = made('Work');
  const models = [{ value: 'x-free', name: 'x', free: true }];
  settings = { failover: [], agentModels: { codex: { models }, [work.id]: { models } } };
  const on = { id: 't', provider: 'codex', model: 'x-free' } as ThreadMeta;
  assert.equal(freerotate.next(on, new Set(['codex::x-free']), true), null);
  list.push(P({ id: 'opencode', command: 'opencode' }));
  settings = { failover: [], agentModels: { opencode: { models }, [work.id]: { models } } };
  assert.equal(freerotate.next({ ...on, provider: work.id }, new Set(), true), 'opencode::x-free');
});

test('the default turned off or removed does not land on another account of it', () => {
  const work = P({ id: 'codex-aaaaaaaa', name: 'Codex (Work)', accountOf: 'codex' });
  assert.equal(insteadOf([claude, { ...codex, enabled: false }, work], true, [work.id], ['codex']), null);
  // The account that was the default is gone and Claude is off; or its stand-in was turned off later.
  assert.equal(insteadOf([{ ...claude, enabled: false }, codex, work], true, [], ['claude', 'codex']), null);
  assert.equal(insteadOf([claude, { ...codex, enabled: false }, work], false, [work.id], ['codex'])?.id, 'claude');
  assert.equal(insteadOf([claude, codex, work], true, [work.id])?.id, work.id, 'from another service: the one used last');
});
