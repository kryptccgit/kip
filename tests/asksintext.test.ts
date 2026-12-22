import assert from 'node:assert/strict';
import test from 'node:test';
import { asksInText } from '../shared/asksintext';

test('a prompt that asks for a yes in words is caught', () => {
  for (const p of [
    'Ask the user for explicit confirmation before making any edits.',
    'First, ask the user in a message in this thread for explicit confirmation to create phone2.txt.',
    'Create a.txt. Wait for their yes before taking any action.',
    "Don't change any file until the user approves it.",
    'Get my permission first, then delete it.',
  ])
    assert.equal(asksInText(p), true, p);
});
test('ordinary work is not', () => {
  for (const p of [
    'Create phone.txt with the line hello.',
    'Ask the user which colour they want, then build the page.',
    'Add a confirmation dialog to the delete button.',
    'Wait for the server to start, then run the tests.',
    'Fix the permission error in upload.ts.',
    'Build a signup form. Users get an email to confirm their address.',
  ])
    assert.equal(asksInText(p), false, p);
});
