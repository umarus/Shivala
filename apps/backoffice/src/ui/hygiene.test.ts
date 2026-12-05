import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

/**
 * Rules of the application checked on its source (J6-I1, BACKOFFICE.md §9):
 * - no secret kept in the browser beyond the session cookie: no storage API, no cookie access;
 * - no markup built from text (`innerHTML` and friends): what the API returns stays text;
 * - no network call but through the transports (`fetch` only in `api/http.ts`);
 * - no third-party script or font: nothing loaded from another origin.
 */
const SRC = path.resolve(import.meta.dirname, '..');

function sources(directory: string): string[] {
  return readdirSync(directory).flatMap((name) => {
    const full = path.join(directory, name);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.(ts|css)$/.test(name) && !name.endsWith('.test.ts') ? [full] : [];
  });
}

const FILES = sources(SRC).map((file) => ({ file: path.relative(SRC, file), text: readFileSync(file, 'utf8') }));
const HTML = readFileSync(path.resolve(SRC, '..', 'index.html'), 'utf8');

describe('hygiene of the source', () => {
  it('finds the sources', () => {
    expect(FILES.map((entry) => entry.file)).toEqual(expect.arrayContaining(['main.ts', 'app.ts', 'styles.css', path.join('api', 'client.ts')]));
  });

  it('keeps no secret in the browser: no storage, no cookie access', () => {
    for (const { file, text } of FILES) expect(text, file).not.toMatch(/localStorage|sessionStorage|indexedDB|document\.cookie|caches\.open/);
  });

  it('never turns text into markup', () => {
    for (const { file, text } of FILES) expect(text, file).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|new Function|\beval\(/);
  });

  it('calls the network only from the HTTP transport', () => {
    for (const { file, text } of FILES.filter((entry) => entry.file !== path.join('api', 'http.ts'))) expect(text, file).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/);
  });

  it('loads nothing from another origin', () => {
    for (const { file, text } of [...FILES, { file: 'index.html', text: HTML }]) expect(text, file).not.toMatch(/(?:src|href)=["']https?:|@import\s+url\(\s*["']?https?:|url\(\s*["']?https?:/);
  });

  it('writes no inline style attribute that a strict content security policy would block', () => {
    for (const { file, text } of FILES.filter((entry) => entry.file.endsWith('.ts'))) expect(text, file).not.toMatch(/\bstyle:\s*[`'"]/);
  });
});
