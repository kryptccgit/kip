import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fill, fromJson, fromToml, looseJson } from '../shared/mcpconfig';

test('each app writes its servers its own way', () => {
  assert.deepEqual(fromJson({ mcpServers: { a: { command: 'npx', args: ['-y', 'x'], env: { K: 'v' } }, b: { url: 'https://b.test/mcp', headers: { Authorization: 'Bearer z' } } } }), [
    { name: 'a', type: 'stdio', command: 'npx', args: ['-y', 'x'], env: { K: 'v' } },
    { name: 'b', type: 'http', url: 'https://b.test/mcp', headers: { Authorization: 'Bearer z' } },
  ]);
  assert.deepEqual(fromJson({ mcpServers: { s: { url: 'https://s' }, h: { httpUrl: 'https://h' } } }, true).map((x) => x.type), ['sse', 'http']);
  assert.deepEqual(fromJson({ mcp: { o: { type: 'local', command: ['bunx', 'thing', '--x'], environment: { A: '1' }, enabled: false }, r: { type: 'remote', url: 'https://r' } } }), [
    { name: 'o', type: 'stdio', command: 'bunx', args: ['thing', '--x'], env: { A: '1' }, off: true },
    { name: 'r', type: 'http', url: 'https://r' },
  ]);
  assert.equal(fromJson({ mcpServers: { w: { serverUrl: 'https://w' } } })[0].url, 'https://w');
  assert.equal(fromJson({ servers: { v: { command: 'v' } } })[0].name, 'v');
  assert.deepEqual(fromJson({ mcpServers: { bad: {}, worse: 3 } }), []);
  assert.deepEqual(fromJson(null), []);
});

test('Codex keeps them in TOML', () => {
  const got = fromToml(`# mine
model = "gpt-6"
notify = ["a", 'b'] # x
[projects.'C:\\work']
trust_level = "trusted"
[mcp_servers.docs]
command = "npx"
args = [
  "-y", # yes
  'docs-mcp',
]
startup_timeout_sec = 20
[mcp_servers.docs.env]
KEY = "a#b"
[mcp_servers."my web"]
url = "https://m.test/mcp"
bearer_token_env_var = "TOK"
enabled = false
[mcp_servers.inline]
command = 'C:\\bin\\x.exe'
env = { A = "1", "B" = "2" }
[tui]
theme = "dark"
`);
  assert.deepEqual(got, [
    { name: 'docs', type: 'stdio', command: 'npx', args: ['-y', 'docs-mcp'], env: { KEY: 'a#b' } },
    { name: 'my web', type: 'http', url: 'https://m.test/mcp', headers: { Authorization: 'Bearer ${env:TOK}' }, off: true },
    { name: 'inline', type: 'stdio', command: 'C:\\bin\\x.exe', args: [], env: { A: '1', B: '2' } },
  ]);
  assert.deepEqual(fromToml('mcp_servers = oops ]['), []);
});

test('comments and commas in JSON', () => {
  assert.deepEqual(looseJson('{ // hi\n "a": "http://x/*no*/", /* b */ "c": [1, 2, ], }'), { a: 'http://x/*no*/', c: [1, 2] });
});

test('variables are filled in, and the ones with no value are named', () => {
  const r = fill({ name: 'x', type: 'http', url: 'https://x/${HOST}', headers: { A: 'Bearer ${env:TOK}', B: '{env:NOPE}', C: '${input:pw}', D: 'costs $5', E: '${Z:-dflt}' } }, { HOST: 'h', TOK: 't' });
  assert.equal(r.s.url, 'https://x/h');
  assert.deepEqual(r.s.headers, { A: 'Bearer t', B: '{env:NOPE}', C: '${input:pw}', D: 'costs $5', E: 'dflt' });
  assert.deepEqual(r.missing, ['NOPE', 'pw']);
});
