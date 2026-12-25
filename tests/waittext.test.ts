// What the window and the terminal say about limits: when a thread carries on, where it could go, which AI is out.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { KipJob, LimitInfo, ProviderView, ThreadMeta } from '../shared/types';
// @ts-expect-error plain JavaScript, as it ships
import { waitWords } from '../resources/kip-tui.mjs';
import * as overview from '../electron/overview';
import { overWords } from '../shared/when';
import { choiceText, dayTime, headRows, jobSays, notesOf, outOf, outText, outTitle, taskNote, waitLine, waitsUntil, whenText } from '../src/lib/waitText';

// A Wednesday. Times are the computer's own, so the test holds in every time zone.
const at = (day: number, h: number, m = 0): number => new Date(2026, 11, day, h, m).getTime();
const now = at(23, 14);
const time = (t: number): string => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const wait = (until: number, o: Partial<NonNullable<ThreadMeta['wait']>> = {}): NonNullable<ThreadMeta['wait']> => ({ until, why: 'usage limit', n: 1, ...o });

test('the bar: today, tomorrow, another weekday, a week away, any moment', () => {
  const line = (t: number): string => waitLine(wait(t), 'Codex', 'Codex', now);
  assert.equal(line(at(23, 21)), `Waiting for Codex, carries on at ${time(at(23, 21))}.`);
  assert.equal(line(at(24, 0, 5)), `Waiting for Codex, carries on tomorrow at ${time(at(24, 0, 5))}.`);
  assert.equal(line(at(27, 17)), `Waiting for Codex, carries on Sunday at ${time(at(27, 17))}.`);
  assert.equal(line(at(30, 17)), `Waiting for Codex, carries on Dec 30 at ${time(at(30, 17))}.`, 'the same weekday next week is not "Wednesday"');
  assert.equal(line(now - 1000), 'Waiting for Codex, carries on in a moment.');
});
test('the bar: free models, and a model picked meanwhile', () => {
  assert.equal(waitLine(wait(at(23, 15), { free: true }), 'Free models', 'Free models', now), `Every free model is resting. This thread tries again at ${time(at(23, 15))}.`);
  const moved = wait(at(23, 21), { moved: true });
  assert.equal(waitLine(moved, 'Opus 5.5', 'Codex', now), 'Now on Codex. Carry on with the task?');
  assert.equal(waitsUntil(moved), undefined);
  assert.equal(waitsUntil(wait(5)), 5);
  assert.equal(waitsUntil(undefined), undefined);
});
test('free services that could not be reached are not called resting, anywhere', () => {
  const w = wait(at(23, 15), { free: true, why: 'no free service could be reached' });
  const t = time(at(23, 15));
  assert.equal(waitLine(w, 'Free models', 'Free models', now), `No free service could be reached. This thread tries again at ${t}.`);
  assert.equal(waitWords(w, 'Free', now), `No free service could be reached. It tries again at ${new Date(at(23, 15)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`);
});
test('the Board and the kip command: what a thread waits for, with its day', () => {
  const thread = { id: 't', projectId: 'p', model: 'x' } as ThreadMeta;
  (globalThis as { __fake?: unknown }).__fake = { './store': { thread: () => thread, items: () => [], provider: (id: string) => ({ id, kind: 'endpoint', name: 'Router' }) } };
  const soon = new Date(Date.now() + 3 * 86_400_000).setHours(17, 0, 0, 0);
  const day = new Date(soon).toLocaleDateString('en-US', { weekday: 'long' });
  thread.wait = wait(soon, { key: 'router::big' });
  assert.deepEqual(overview.stateOf('t', false), { status: 'working', line: `Waiting for Router big, carries on ${day} at ${time(soon)}` });
  thread.wait = wait(soon, { free: true });
  assert.equal(overview.stateOf('t', false).line, `Waiting for a free model, carries on ${day} at ${time(soon)}`);
  thread.wait = wait(soon, { free: true, why: 'no free service gave an answer' });
  assert.equal(overview.stateOf('t', false).line, `No free service gave an answer, tries again ${day} at ${time(soon)}`);
  thread.wait = wait(soon, { moved: true });
  assert.notEqual(overview.stateOf('t', false).status, 'working', 'another model was picked: no timer runs');
});
test('a wait that ends with nothing carrying on says why, in the words of whoever knows', () => {
  assert.equal(overWords('stopped'), 'its wait for the limit to reset was stopped');
  assert.match(overWords('capped', 'You have spent $5.'), /spending ceiling is reached$/);
  assert.equal(overWords('noWayBack', 'It could not go back to Opus. It is turned off.'), 'its limit has reset, but it did not carry on. It could not go back to Opus. It is turned off.');
  assert.match(overWords('moved'), /press Carry on in its thread$/);
  assert.equal(overWords('moved', 'Its own words.'), 'Its own words.');
});
test('a clock change in between moves no day', () => {
  const y = (m: number, d: number, h: number): number => new Date(2026, m, d, h).getTime();
  assert.match(dayTime(y(2, 8, 1), y(2, 7, 23)), /^tomorrow at /);
  assert.match(dayTime(y(2, 29, 23), y(2, 28, 1)), /^tomorrow at /);
  assert.match(dayTime(y(9, 25, 23), y(9, 24, 0)), /^tomorrow at /);
  assert.match(whenText(y(10, 7, 9), y(9, 31, 9)), /^Nov 7 at /);
});
test('a button says when its AI costs per use', () => {
  assert.equal(choiceText({ key: 'codex::', name: 'Codex', kind: 'plan' }), 'Carry on with Codex');
  assert.equal(choiceText({ key: 'openrouter::x', name: 'OpenRouter x', kind: 'paid' }), 'Carry on with OpenRouter x (costs per use)');
  assert.equal(choiceText({ key: 'ollama::q', name: 'Ollama q', kind: 'local' }), 'Carry on with Ollama q');
});

const row = (type: string, o: Partial<LimitInfo> = {}): LimitInfo => ({ status: 'rejected', type, at: now, ...o });
test('the model menu: a model, a whole account, a guess, an end that has passed', () => {
  const rows = [row('out:claude::claude-opus-5-5', { resetsAt: at(27, 17) }), row('out:codex', { resetsAt: at(23, 21), guess: true }), row('out:gemini', { resetsAt: now - 1 }), row('five_hour', { resetsAt: at(23, 18), utilization: 1 })];
  const say = (v: string): string | null => {
    const o = outOf(v, rows, now);
    return o && outText(o, now);
  };
  assert.equal(say('claude::claude-opus-5-5'), `out until Sunday at ${time(at(27, 17))}`);
  assert.equal(say('claude::claude-sonnet-5-5'), null, "one model's own limit leaves the others");
  assert.equal(say('codex::gpt-5'), `out until about ${time(at(23, 21))}`);
  assert.equal(say('codex::'), say('codex::gpt-5'));
  assert.equal(say('gemini::'), null);
  assert.equal(say('auto::'), null);
  assert.equal(outOf('codex::gpt-5', [...rows, row('out:codex::gpt-5', { resetsAt: at(24, 9) })], now)?.until, at(24, 9), 'the later of its own end and the account’s');
  assert.equal(outOf('codex::', [row('out:codex', { resetsAt: Math.round(at(23, 21) / 1000) })], now)?.until, at(23, 21), 'a time in seconds');
});

test('the Auto page: the plan’s own figure, never the ceiling’s or another AI’s', () => {
  const p = (id: string, name: string, enabled = true): ProviderView => ({ id, name, kind: id === 'claude' ? 'claude' : 'acp', enabled, hasKey: false }) as ProviderView;
  const rows = [row('five_hour', { status: 'allowed', utilization: 0.2, resetsAt: at(23, 18) }), row('cap:day', { utilization: 1 }), row('seven_day_opus', { status: 'allowed', utilization: 0.9 })];
  assert.deepEqual(headRows([p('zed', 'Zed'), p('claude', 'Claude')], rows, now), [{ id: 'claude', name: 'Claude', said: '20% used' }]);
  assert.deepEqual(headRows([p('claude', 'Claude', false)], rows, now), []);
  assert.deepEqual(headRows([p('claude', 'Claude')], [], now), []);
  const more = [...rows, row('agent:codex:week', { utilization: 1, resetsAt: at(27, 17) }), row('agent:deep:balance', { status: 'allowed', value: '$4.12 left' })];
  assert.deepEqual(headRows([p('free', 'A free one'), p('deep', 'Deep'), p('codex', 'Codex'), p('claude', 'Claude')], more, now).map((r) => `${r.name}: ${r.said}`), ['Claude: 20% used', `Codex: used up, resets Sunday at ${time(at(27, 17))}`, 'Deep: $4.12 left']);
});

test('the sidebar: no short rests, and "unattended work waits" only where it does', () => {
  const rows = [row('out:codex', { name: 'Codex', why: 'usage limit', held: true }), row('out:claude::x', { name: 'X', why: 'usage limit' }), row('out:claude::y', { name: 'Y', why: 'overloaded', brief: true }), row('cap:day'), row('free:a'), row('five_hour')];
  assert.deepEqual(notesOf(rows).map((r) => r.type), ['out:codex', 'out:claude::x', 'cap:day', 'free:a']);
  assert.equal(outTitle(rows[0]), 'Codex: usage limit. Unattended work waits; your own messages still go.');
  assert.equal(outTitle(rows[1]), 'X: usage limit.');
  assert.ok(outOf('claude::y', [row('out:claude::y', { brief: true, resetsAt: at(23, 15) })], now), 'the model menu still says it');
});

const task = (o: Partial<KipJob['tasks'][number]>): KipJob['tasks'][number] => ({ tid: 't', title: 'T', agent: 'A', status: 'working', ...o });
test('a job on Kip’s desk: how far, why one failed, until when one waits', () => {
  const done = task({ status: 'done' });
  assert.equal(jobSays({ status: 'working', tasks: [done, done, task({})] }), '2 of 3 done');
  assert.equal(jobSays({ status: 'done', tasks: [done, task({ status: 'failed' })] }), '1 of 2 done, 1 failed', 'over, and not "done"');
  assert.equal(jobSays({ status: 'done', tasks: [done, done] }), 'done');
  assert.equal(jobSays({ status: 'stopped', tasks: [done, task({ status: 'failed' })] }), 'stopped');
  assert.equal(taskNote(task({ status: 'failed', why: 'usage limit' }), at(23, 21), now), 'usage limit');
  assert.equal(taskNote(task({}), at(23, 21), now), `Waits until ${time(at(23, 21))}`);
  assert.equal(taskNote(task({}), undefined, now), '');
  assert.equal(taskNote(task({ status: 'done' }), at(23, 21), now), '');
});

test('the terminal names the day', () => {
  const clock = (t: number): string => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  assert.equal(waitWords(wait(at(23, 17)), 'Codex', now), `Out of quota (usage limit). It carries on by itself at ${clock(at(23, 17))}.`);
  assert.equal(waitWords(wait(at(24, 17)), 'Codex', now), `Out of quota (usage limit). It carries on by itself tomorrow at ${clock(at(24, 17))}.`);
  assert.equal(waitWords(wait(at(27, 17)), 'Codex', now), `Out of quota (usage limit). It carries on by itself Sunday at ${clock(at(27, 17))}.`);
  assert.equal(waitWords(wait(at(30, 17)), 'Codex', now), `Out of quota (usage limit). It carries on by itself Dec 30 at ${clock(at(30, 17))}.`);
  assert.equal(waitWords(wait(at(23, 17), { moved: true }), 'Codex', now), 'Now on Codex. Say carry on to go on with the task.');
  assert.match(waitWords(wait(at(23, 17), { free: true }), 'Free', now), /^Every free model is resting/);
});
