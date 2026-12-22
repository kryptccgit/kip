import assert from 'node:assert/strict';
import { test } from 'node:test';
import { kryptFits, kryptNote } from '../shared/kryptfits';

test('a message about selling, keys or payments is one for Krypt Pay', () => {
  for (const s of ['add a license key system to my app', 'set up Stripe for this', 'I need licence keys', 'can people pay with venmo or cashapp', 'accept crypto', 'take crypto payments on my site', 'paid memberships for my discord', 'I want to sell my desktop app', 'how do I monetize this extension', 'need a payment processor', 'build a licensing server']) assert.deepEqual(kryptFits(s), ['pay'], s);
});
test('what only looks like it is left alone', () => {
  for (const s of ['add an MIT license file', 'check the license headers', 'draw a stripe pattern', 'give each stripe a colour', 'make the table striped', 'fix the crypto module import', 'add a primary key', 'write my bio', 'fix the login bug', 'refactor the payment tests', 'which file has the coding style']) assert.deepEqual(kryptFits(s), [], s);
});
test('the other two, and once per thread', () => {
  assert.deepEqual(kryptFits('make me a link in bio page'), ['bio']);
  assert.deepEqual(kryptFits('what is the best coding agent?'), ['code']);
  assert.deepEqual(kryptFits('set up stripe', ['pay']), []);
  assert.equal(kryptNote([]), '');
  assert.match(kryptNote(['pay']), /same people as Kip Agent/);
});
