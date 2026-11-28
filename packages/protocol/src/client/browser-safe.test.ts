import { readdirSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';

import { describe, expect, it } from 'vitest';

/**
 * `@shivala/protocol` is imported by the game client: its sources must run in a browser.
 * Test files are not shipped (`tsconfig.build.json` excludes them) and may use Node.
 */

const SRC = new URL('../', import.meta.url);

const sourceFiles = (readdirSync(SRC, { recursive: true, encoding: 'utf8' }) as string[])
  .map((file) => file.replaceAll('\\', '/'))
  .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.endsWith('test-helpers.ts'))
  .sort();

const IMPORT_PATTERN = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)['"]([^'"]+)['"]/g;

const importsOf = (file: string): string[] =>
  [...readFileSync(new URL(file, SRC), 'utf8').matchAll(IMPORT_PATTERN)].map((match) => match[1] ?? '');

const isNodeModule = (specifier: string): boolean =>
  specifier.startsWith('node:') || builtinModules.includes(specifier.split('/')[0] ?? '');

describe('@shivala/protocol runs in the browser', () => {
  it('scans the sources of the package, client messages included', () => {
    expect(sourceFiles).toContain('index.ts');
    expect(sourceFiles).toContain('client/parse.ts');
    expect(sourceFiles).toContain('client/server-messages.ts');
    expect(sourceFiles).toContain('shared/primitives.ts');
    expect(importsOf('client/parse.ts')).toContain('valibot');
    expect(importsOf('client/parse.ts')).toContain('../shared/validation.js');
  });

  it.each(sourceFiles)('%s imports no Node module', (file) => {
    expect(importsOf(file).filter(isNodeModule)).toEqual([]);
  });

  it.each(sourceFiles)('%s imports only valibot and relative modules', (file) => {
    const foreign = importsOf(file).filter((specifier) => specifier !== 'valibot' && !specifier.startsWith('.'));
    expect(foreign).toEqual([]);
  });

  it.each(sourceFiles.filter((file) => file.startsWith('client/')))('%s uses no Node global', (file) => {
    const text = readFileSync(new URL(file, SRC), 'utf8');
    expect(text).not.toMatch(/\b(process|Buffer|__dirname|__filename|setImmediate)\b\s*[.([]/);
  });
});
