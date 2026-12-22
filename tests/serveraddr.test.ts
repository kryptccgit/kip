import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nearby, withScheme } from '../shared/serveraddr';

test('an address typed without http:// gets it', () => {
  assert.equal(withScheme(' localhost:1234/v1 '), 'http://localhost:1234/v1');
  assert.equal(withScheme('192.168.1.20:8000'), 'http://192.168.1.20:8000');
  assert.equal(withScheme('api.example.com/v1'), 'https://api.example.com/v1');
  assert.equal(withScheme('http://api.example.com'), 'http://api.example.com');
  assert.equal(withScheme(''), '');
  assert.equal(withScheme(undefined), '');
});

test('nearby: this computer and its network, nothing else', () => {
  for (const a of ['http://localhost:11434', 'http://127.0.0.1:1', 'http://[::1]:80', 'http://10.0.0.4', 'http://172.20.1.1', 'http://nas:8080', 'http://pc.local/v1']) assert.equal(nearby(a), true, a);
  for (const a of ['https://api.deepseek.com', 'http://172.40.1.1', 'http://8.8.8.8', '', undefined, 'http://']) assert.equal(nearby(a), false, String(a));
});
