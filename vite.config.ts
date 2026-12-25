import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import rendererPlugin from 'vite-plugin-electron-renderer';
import path from 'node:path';
import { settingsLabels } from './scripts/settings-labels';

// One renderer window plus the Electron main and preload bundles (same shape as Krypt Marketo).
// The Agent SDK stays external: it is ESM-only, spawns its own Claude Code binary, and is
// loaded at runtime with a dynamic import.

/** `virtual:settings-labels`: the words the settings search looks through. */
function labels(): Plugin {
  const id = '\0virtual:settings-labels';
  return {
    name: 'krypt-settings-labels',
    resolveId: (name) => (name === id.slice(1) ? id : undefined),
    load(asked) {
      if (asked !== id) return;
      const found = settingsLabels(path.resolve(__dirname, 'src/components'), (f) => this.addWatchFile(f));
      return Object.entries(found).map(([k, v]) => `export const ${k} = ${JSON.stringify(v)};`).join('\n');
    },
  };
}

export default defineConfig({
  // The built window loads from file://, so asset paths are relative (vite-plugin-electron-renderer sets this too; say it here).
  base: './',
  plugins: [
    react(),
    labels(),
    electron([
      {
        entry: ['electron/start.ts', 'electron/main.ts', 'electron/searchworker.ts'],
        vite: {
          // Every `import { z } from 'zod'` in main gets the one that loads zod on first use.
          resolve: { alias: { zod: path.resolve(__dirname, 'electron/zodlater.ts') } },
          // One character outside Latin-1 makes V8 keep the whole source as two bytes a letter: escape them (esbuild leaves
          // the ones in regular expressions, done below).
          esbuild: { charset: 'ascii' },
          plugins: [
            {
              // The package.json says what main.js is. Without it node compiles the whole file once more just to find out if it is a module.
              name: 'krypt-commonjs',
              generateBundle(_options, bundle) {
                for (const f of Object.values(bundle)) if (f.type === 'chunk') f.code = f.code.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
                this.emitFile({ type: 'asset', fileName: 'package.json', source: '{"type":"commonjs"}\n' });
              },
            },
          ],
          build: {
            outDir: 'dist-electron',
            sourcemap: true,
            rollupOptions: { external: ['./main.js', '@anthropic-ai/claude-agent-sdk', '@agentclientprotocol/sdk', '@lydell/node-pty', /^@modelcontextprotocol\/sdk/, 'ws', 'pg', 'mysql2', 'mysql2/promise', 'node:sqlite'] },
          },
        },
      },
      {
        entry: 'electron/preload.ts',
        onstart(options) {
          options.reload();
        },
        vite: { build: { outDir: 'dist-electron', sourcemap: true } },
      },
    ]),
    rendererPlugin(),
    // The built window gets a strict CSP (dev keeps vite's inline preamble working without one):
    // agent and web text are shown in the page that holds window.krypt, so script can only come from the app.
    // Frames: only the pages of widgets the person or Kip wrote (electron/widgets.ts), each an origin of its own.
    {
      name: 'krypt-csp',
      apply: 'build',
      transformIndexHtml: (html: string) =>
        html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: krypt-att:; media-src 'self' data: blob: krypt-att:; font-src 'self' data:; connect-src 'self' data: blob: krypt-att:; worker-src 'self' blob:; frame-src krypt-widget:; object-src 'none'; base-uri 'none'; form-action 'none'" />`,
        ),
    },
  ],
  resolve: {
    alias: { '@shared': path.resolve(__dirname, 'shared') },
  },
  build: {
    rollupOptions: { input: { main: path.resolve(__dirname, 'index.html') } },
  },
  server: { port: 5193, strictPort: true },
  clearScreen: false,
});
