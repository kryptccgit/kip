import hljs from 'highlight.js/lib/core';
import type { LanguageFn } from 'highlight.js';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import dos from 'highlight.js/lib/languages/dos';
import go from 'highlight.js/lib/languages/go';
import graphql from 'highlight.js/lib/languages/graphql';
import ini from 'highlight.js/lib/languages/ini';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import lua from 'highlight.js/lib/languages/lua';
import makefile from 'highlight.js/lib/languages/makefile';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import powershell from 'highlight.js/lib/languages/powershell';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import scss from 'highlight.js/lib/languages/scss';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';

// Syntax colours for code fences. Only the languages agents write most are bundled; a fence with
// another language, or none, is shown as plain text. Nothing is guessed: guessing runs every
// grammar over the block and still colours prose and command output wrongly.
// The colours themselves are in index.css (.hljs-*).

const LANGS: Record<string, LanguageFn> = {
  bash, c, cpp, csharp, css, diff, dockerfile, dos, go, graphql, ini, java, javascript, json, kotlin, lua,
  makefile, markdown, php, powershell, python, ruby, rust, scss, shell, sql, swift, typescript, xml, yaml,
};
for (const [name, fn] of Object.entries(LANGS)) hljs.registerLanguage(name, fn);

/** Names agents use that the grammars don't list themselves. */
const ALIASES: Record<string, string[]> = {
  bash: ['sh', 'zsh', 'fish', 'ksh'],
  shell: ['console', 'shellsession', 'sh-session', 'terminal'],
  javascript: ['js', 'jsx', 'mjs', 'cjs', 'node'],
  typescript: ['ts', 'tsx', 'mts', 'cts'],
  json: ['jsonc', 'json5', 'jsonl', 'ndjson'],
  xml: ['html', 'xhtml', 'htm', 'svg', 'rss', 'plist', 'vue', 'svelte', 'astro'],
  yaml: ['yml'],
  ini: ['toml', 'conf', 'cfg', 'env', 'dotenv', 'properties', 'editorconfig'],
  markdown: ['md', 'mdx', 'mkd'],
  python: ['py', 'py3', 'python3', 'gyp'],
  ruby: ['rb', 'gemspec', 'podspec'],
  rust: ['rs'],
  go: ['golang'],
  csharp: ['cs', 'c#', 'dotnet'],
  cpp: ['c++', 'cc', 'cxx', 'hpp', 'h++', 'hxx'],
  c: ['h'],
  kotlin: ['kt', 'kts'],
  powershell: ['pwsh', 'ps', 'ps1'],
  dos: ['bat', 'cmd', 'batch'],
  dockerfile: ['docker', 'containerfile'],
  makefile: ['make', 'mk', 'mak'],
  diff: ['patch'],
  graphql: ['gql'],
  sql: ['mysql', 'postgres', 'postgresql', 'pgsql', 'sqlite', 'psql'],
  scss: ['sass'],
  php: ['php8'],
};
for (const [languageName, names] of Object.entries(ALIASES)) hljs.registerAliases(names, { languageName });

/** Blocks past this are shown plain: colouring a huge paste costs more than it helps. */
export const HIGHLIGHT_MAX = 80_000;

// Finished blocks are kept by language and code, so a transcript drawn again (another thread and back,
// a new message below) colours nothing twice.
const cache = new Map<string, string>();
const CACHE_ENTRIES = 400;
const CACHE_CHARS = 4_000_000;
let cached = 0;

/** Whether a fence's language is one the app colours. */
export const knows = (lang: string): boolean => !!lang && !!hljs.getLanguage(lang);

/**
 * The code as highlight.js markup (it escapes the code itself), or null for plain text:
 * an unknown or missing language, or a block too big to be worth it.
 * `keep` false leaves the result out of the cache: a block that is still streaming changes on every line.
 */
export function highlight(code: string, lang: string, keep = true): string | null {
  if (!code || code.length > HIGHLIGHT_MAX || !knows(lang)) return null;
  const key = `${lang}\n${code}`;
  const hit = cache.get(key);
  if (hit !== undefined) {
    // Used again: move it to the young end.
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  let html: string;
  try {
    html = hljs.highlight(code, { language: lang, ignoreIllegals: true }).value;
  } catch {
    return null;
  }
  if (keep) {
    cache.set(key, html);
    cached += key.length + html.length;
    for (const [k, v] of cache) {
      if (cache.size <= CACHE_ENTRIES && cached <= CACHE_CHARS) break;
      cache.delete(k);
      cached -= k.length + v.length;
    }
  }
  return html;
}
