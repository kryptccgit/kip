// Model ids read as a family and a version (shared/types.ts), for the new-model check (electron/newmodels.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claudeLabel, claudeNewer, claudeVersion, modelNewer, modelVersion } from '../shared/types';

test('a Claude id reads as family and version, with or without a date', () => {
  assert.deepEqual(claudeVersion('claude-opus-5-6'), { family: 'opus', v: [5, 6] });
  assert.deepEqual(claudeVersion('claude-haiku-4-5-20251001'), { family: 'haiku', v: [4, 5] });
  assert.deepEqual(claudeVersion('claude-sonnet-5'), { family: 'sonnet', v: [5, 0] });
  // The public list writes the version with a dot.
  assert.deepEqual(claudeVersion('claude-opus-5.7'), { family: 'opus', v: [5, 7] });
  assert.equal(claudeVersion('claude-3-5-sonnet'), null);
  assert.equal(claudeVersion('gpt-5'), null);
});

test('later versions are newer only within a family', () => {
  assert.ok(claudeNewer('claude-opus-5-7', 'claude-opus-5-6') > 0);
  assert.ok(claudeNewer('claude-opus-6', 'claude-opus-5-6') > 0);
  assert.ok(claudeNewer('claude-opus-5-5', 'claude-opus-5-6') < 0);
  assert.equal(claudeNewer('claude-opus-5-6', 'claude-opus-5-6'), 0);
  assert.equal(claudeNewer('claude-opus-5-7', 'claude-sonnet-5-6'), 0);
  assert.equal(claudeNewer('claude-opus-5-7', 'llama3'), 0);
});

test('a model the app has no label for is named from its id', () => {
  assert.equal(claudeLabel('claude-opus-5-6'), 'Opus 5.6');
  assert.equal(claudeLabel('claude-opus-5-7'), 'Opus 5.7');
  assert.equal(claudeLabel('claude-sonnet-6'), 'Sonnet 6');
  assert.equal(claudeLabel('claude-haiku-4-5-20251001'), 'Haiku 4.5');
  assert.equal(claudeLabel('my-model'), 'my-model');
});

test('any agent\'s or server\'s model reads as a family and a version', () => {
  assert.deepEqual(modelVersion('gpt-5.5-codex'), { family: 'gpt-#-codex', v: [5, 5] });
  assert.deepEqual(modelVersion('qwen3:4b'), { family: 'qwen#:4b', v: [3] });
  assert.deepEqual(modelVersion('qwen3:latest'), { family: 'qwen#', v: [3] });
  assert.deepEqual(modelVersion('openai/gpt-5.5'), { family: 'openai/gpt-#', v: [5, 5] });
  // A maker's name with a number in it is not the version.
  assert.deepEqual(modelVersion('302ai/glm-4.6'), { family: '302ai/glm-#', v: [4, 6] });
  assert.deepEqual(modelVersion('claude-sonnet-4-5-20250929'), { family: 'claude-sonnet-#', v: [4, 5] });
  assert.deepEqual(modelVersion('mistral-large-2411'), { family: 'mistral-large-#', v: [2411] });
  assert.equal(modelVersion('big-pickle'), null);
});

test('newer means a later version of the same family, on any source', () => {
  assert.ok(modelNewer('gpt-5.6-codex', 'gpt-5.5-codex') > 0);
  assert.ok(modelNewer('gpt-6', 'gpt-5.5') > 0);
  assert.ok(modelNewer('gemini-3.5-pro', 'gemini-3-pro') > 0);
  assert.ok(modelNewer('qwen3.5:4b', 'qwen3:4b') > 0);
  assert.ok(modelNewer('claude-opus-5-7', 'claude-opus-5-6') > 0);
  // Another size, another variant or another maker is not a newer version.
  assert.equal(modelNewer('qwen3.5:8b', 'qwen3:4b'), 0);
  assert.equal(modelNewer('gpt-5.6-mini', 'gpt-5.5'), 0);
  assert.equal(modelNewer('anthropic/claude-opus-5.7', 'openai/gpt-5.5'), 0);
  assert.ok(modelNewer('gpt-5.5', 'gpt-5.6') < 0);
});
