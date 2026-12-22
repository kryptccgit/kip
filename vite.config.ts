import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron';
import rendererPlugin from 'vite-plugin-electron-renderer';
import path from 'node:path';

// One renderer window plus the Electron main and preload bundles (same shape as Krypt Marketo).
// The Agent SDK stays external: it is ESM-only, spawns its own Claude Code binary, and is
// loaded at runtime with a dynamic import.

export default defineConfig({
  // The built window loads from file://, so asset paths are relative (vite-plugin-electron-renderer sets this too; say it here).
  base: './',
  plugins: [
    react(),
    electron([
      {
        entry: 'electron/main.ts',
        vite: {
          build: {
            outDir: 'dist-electron',
            sourcemap: true,
            rollupOptions: { external: ['@anthropic-ai/claude-agent-sdk', '@agentclientprotocol/sdk', '@lydell/node-pty', /^@modelcontextprotocol\/sdk/, 'zod', 'ws', 'pg', 'mysql2', 'mysql2/promise', 'node:sqlite'] },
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
    {
      name: 'krypt-csp',
      apply: 'build',
      transformIndexHtml: (html: string) =>
        html.replace(
          '<meta charset="UTF-8" />',
          `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: krypt-att:; media-src 'self' data: blob: krypt-att:; font-src 'self' data:; connect-src 'self' data: blob: krypt-att:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'" />`,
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
