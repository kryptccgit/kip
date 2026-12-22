// What an approval says away from its thread (the island, the phone page, the bots), Kip's times for an automation, and
// which address the phone's code points at.
import assert from 'node:assert/strict';
import test from 'node:test';
import { redact } from '../electron/activity';
import { homeFirst } from '../shared/addresses';
import { scheduleFrom } from '../shared/cron';
import { askMessage, jobDone, jobOf, MORE_NOTE } from '../shared/kipsay';
import { ASK_MAX, askWords, byName, waitsFirst } from '../shared/plain';

const autos = [{ id: 'f5ba8e25-1111', name: 'Good evening', schedule: { kind: 'daily' as const, time: '19:00', days: [1, 2] } }];

test('a command is shown whole, with its line breaks', () => {
  const command = `echo one\n${'x'.repeat(900)}\nrm -rf build`;
  assert.deepEqual(askWords({ tool: 'Bash', title: 'Running Tidy up', input: { command, description: 'Tidy up' } }, ''), { title: 'Run this command', detail: command });
  // Codex: the whole command is the title, and what it was given may be a list or nothing.
  assert.equal(askWords({ tool: command, kind: 'execute', title: command, input: {} }, '').detail, command);
  assert.equal(askWords({ tool: 'x', kind: 'execute', title: 'x', input: { command: ['bash', '-lc', 'ls'] } }, '').detail, 'bash -lc ls');
});
test('what is cut is said', () => {
  const a = askWords({ tool: 'Bash', input: { command: 'y'.repeat(ASK_MAX + 1) } }, '');
  assert.equal(a.detail?.length, ASK_MAX);
  assert.equal(a.more, true);
});
test('an automation by its name, and no JSON', () => {
  assert.deepEqual(askWords({ tool: 'mcp__krypt__set_automation', input: { automation: 'f5ba8e25', on: false } }, '', autos), { title: 'Turn off "Good evening"', detail: 'Starts: Monday, Tuesday at 19:00' });
  assert.deepEqual(askWords({ tool: 'mcp__krypt__update_automation', input: { automation: 'f5ba8e25', time: '20:00' } }, '', autos), { title: 'Change the automation "Good evening"', detail: 'Until now: Monday, Tuesday at 19:00\nTime: 20:00' });
  assert.equal(askWords({ tool: 'mcp__krypt__stop_thread', input: { thread: 'ab12cd' } }, 'stop thread (krypt)', autos).title, 'Stop thread');
  const a = askWords({ tool: 'mcp__krypt__create_automation', input: { name: 'Hi', days: [1], worktree: false } }, '');
  assert.deepEqual(a, { title: 'Set up an automation', detail: 'Name: Hi\nDays: Monday\nWorktree: No' });
});
test('an add-on that takes a command or an address shows its other fields too', () => {
  assert.equal(askWords({ tool: 'mcp__shop__buy', input: { url: 'https://a.b', amount: 900 } }, 'buy (shop)').detail, 'Url: https://a.b\nAmount: 900');
});
test('an agent’s long title is not lost', () => {
  const title = `Edit ${'a'.repeat(200)} and send it`;
  const a = askWords({ tool: title, kind: 'edit', title, input: { file_path: '/x' } }, '');
  assert.ok(a.title.endsWith('…') && a.detail?.includes('and send it') && a.detail.includes('/x'));
});
test('secrets stay hidden once the fields are words', () => {
  const a = askWords({ tool: 'mcp__db__login', input: { user: 'max', password: 'hunter2!', deep: { api_key: 'zzz' }, script: 'export API_TOKEN="qwerty uiop"' } }, 'login (db)', [], redact);
  assert.ok(a.detail?.includes('Password: [hidden]') && a.detail.includes('User: max'));
  assert.ok(!/hunter2|zzz|qwerty|uiop/.test(a.detail!));
});
test('a message with buttons fits the chat app and says when it is not everything', () => {
  const ask = { kind: 'approval', thread: 't', project: 'p', title: 'Run this command', detail: 'a || b\n'.repeat(700) };
  for (const [max, code] of [[3900, false], [1860, true]] as const) {
    const m = askMessage(ask, max, code);
    assert.ok(m.length <= max && m.endsWith(MORE_NOTE), `${m.length}`);
  }
  const short = askMessage({ ...ask, detail: 'a || b' }, 1860, true);
  assert.equal(short, '**t** (p)\nWants to: Run this command\n\n```\na || b\n```');
  assert.equal((askMessage({ ...ask, detail: 'x\n```\ny' }, 1860, true).match(/```/g) ?? []).length, 2, 'a fence in the command does not end the block');
  assert.ok(askMessage({ ...ask, title: 'q'.repeat(5000) }, 3900).length <= 3900);
  for (const pad of ['', 'x']) assert.ok(askMessage({ ...ask, detail: pad + '\u{1f600}'.repeat(3000) }, 3900).isWellFormed(), 'no half of an emoji');
});
test('the answer to a finished job is known by its message', () => {
  const job = `${jobDone('ab12cd34')}Tidy" is finished: 2 of 2`;
  assert.equal(jobOf([job]), 'ab12cd34');
  assert.equal(jobOf(['The model you were on ran out partway through, so you are on another one now.', job]), 'ab12cd34');
  assert.equal(jobOf(['hello', job]), undefined, 'an older one is not what this turn answered');
  assert.equal(jobOf(['Your job is done']), undefined);
});
test('a new time alone keeps the days; nothing about times keeps the schedule', () => {
  const was = { kind: 'daily', time: '19:00', days: [1, 2] } as const;
  assert.deepEqual(scheduleFrom({ time: '20:00' }, { ...was, days: [1, 2] }), { kind: 'daily', time: '20:00', days: [1, 2] });
  assert.deepEqual(scheduleFrom({}, { kind: 'once', at: 5 }), { kind: 'once', at: 5 });
  assert.equal(typeof scheduleFrom({ time: '20:00' }, { kind: 'once', at: 5 }), 'string', 'a one-time run does not turn into a daily one');
  assert.equal(typeof scheduleFrom({ schedule: 'daily', time: '25:00' }), 'string');
  assert.equal(typeof scheduleFrom({ schedule: 'once', at: '2001-01-01T10:00' }), 'string');
});
test('names, modes and addresses', () => {
  assert.equal(byName(autos, 'evening')?.name, 'Good evening');
  assert.equal(byName(autos, ' '), undefined);
  assert.equal(waitsFirst('', 'auto', undefined), false);
  assert.equal(waitsFirst('', 'auto', 'plan'), true);
  assert.deepEqual(
    homeFirst([{ name: 'Ethernet 2', ip: '192.168.56.1' }, { name: 'VMware Network Adapter VMnet8', ip: '192.168.80.1' }, { name: 'tailscale0', ip: '100.64.1.2' }, { name: 'Wi-Fi', ip: '10.0.0.5' }]),
    ['10.0.0.5', '192.168.56.1', '192.168.80.1', '100.64.1.2'],
  );
});

test('steps on the computer are asked about in words', () => {
  const steps = [{ do: 'set', part: 'a1', name: 'Name', text: 'Ada' }, { do: 'select', part: 'a2', name: 'Country', text: 'France' }];
  assert.deepEqual(askWords({ tool: 'mcp__desktop__do', input: { steps } }, ''), { title: 'Do this on your computer', detail: '1. fill in "Name": Ada\n2. pick "France" in "Country"' });
});
