import assert from 'node:assert/strict';
import test from 'node:test';
import { PLUGINS, type PluginOs } from '../shared/plugins';
import { guideFor, PACKS, SHORT, TRY, USE } from '../shared/pluginsetup';

const OSES: PluginOs[] = ['win32', 'darwin', 'linux'];
test('every plugin that runs here has steps that end up with it on, in words that fit', () => {
  for (const p of PLUGINS)
    for (const os of OSES) {
      const r = p.routes[os];
      if (!r || r.elsewhere) continue;
      const g = guideFor(p.id, os);
      const at = `${p.id} on ${os}`;
      if (g.length) assert.equal(g.filter((s) => s.do.kind === 'switch').length, 1, at);
      for (const s of g) {
        assert.ok(s.title.length <= 32 && s.say.length <= 140, `${at}: ${s.title}`);
        if (s.do.kind === 'pack') assert.ok(PACKS[s.do.pack], at);
        if (s.do.kind === 'link' || s.do.kind === 'key') assert.match(s.do.url, /^https:\/\//, at);
        assert.ok(new Set(g.map((x) => x.title)).size === g.length, at);
      }
    }
});
test('each has a short line and says how it is used', () => {
  for (const p of PLUGINS) {
    assert.ok(SHORT[p.id].length <= 62, p.id);
    assert.ok(TRY[p.id] || USE[p.id], p.id);
  }
});
