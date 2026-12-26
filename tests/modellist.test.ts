import assert from 'node:assert/strict';
import test from 'node:test';
import { readModels, saysNoKey } from '../shared/modellist';
import { PRESET_OWNED, PROVIDER_PRESETS } from '../shared/presets';

test('Google: the models/ prefix goes, and so do models that do not talk', () => {
  const data = ['models/gemini-3-pro', 'models/gemini-embedding-001', 'models/imagen-4', 'models/veo-3', 'models/gemini-3-flash-image', 'models/gemini-3-flash-tts'].map((id) => ({ id, object: 'model' }));
  assert.deepEqual(readModels({ data }, 'generativelanguage.googleapis.com'), { listed: 6, models: ['gemini-3-pro'] });
});
test('Together sends a bare list with a type; Mistral says whether a model chats', () => {
  assert.deepEqual(readModels([{ id: 'b/chat', type: 'chat' }, { id: 'a/pic', type: 'image' }, { id: 'a/lang', type: 'language' }], 'api.together.ai').models, ['a/lang', 'b/chat']);
  assert.deepEqual(readModels({ data: [{ id: 'devstral', capabilities: { completion_chat: true } }, { id: 'mistral-ocr', capabilities: { completion_chat: false } }] }, 'api.mistral.ai').models, ['devstral']);
});
test('the plain shape, doubles, and answers that are no list', () => {
  assert.deepEqual(readModels({ data: [{ id: 'glm-5', type: 'model' }, { id: 'glm-5' }, {}, null] }, 'api.z.ai').models, ['glm-5']);
  for (const b of [null, {}, [], { data: null }, { data: 'x' }, 'x']) assert.deepEqual(readModels(b, 'h').models, []);
});
test('a type the app has not met is no reason to hide a model', () => {
  const rows = [{ id: 'mine', type: 'fine-tuned', capabilities: { completion_chat: true } }, { id: 'coder', type: 'code' }, { id: 'odd', type: 'llm' }, { id: 'v', type: 'embeddings' }];
  assert.deepEqual(readModels({ data: rows }, 'h').models, ['coder', 'mine', 'odd']);
});
test('a refused key said inside the answer', () => {
  assert.ok(saysNoKey(200, '{"code":401,"msg":"token expired or incorrect","success":false}'));
  assert.ok(saysNoKey(400, '{"error":{"code":400,"message":"Please pass a valid API key"}}'));
  assert.ok(!saysNoKey(200, '{"data":[]}') && !saysNoKey(200, 'x') && !saysNoKey(400, '{"error":"bad page"}') && !saysNoKey(500, 'invalid api key'));
});
test('presets: no id twice, and every paid server has an https address and a model list', () => {
  assert.equal(new Set(PROVIDER_PRESETS.map((p) => p.id)).size, PROVIDER_PRESETS.length);
  for (const p of PROVIDER_PRESETS.filter((x) => x.kind === 'endpoint' && x.needsKey)) assert.ok(/^https:\/\//.test(p.baseUrl!) && p.modelsUrl && p.setup, p.id);
  assert.ok(!PRESET_OWNED.includes('baseUrl'));
});
