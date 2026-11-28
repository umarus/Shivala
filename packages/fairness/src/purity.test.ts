import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * J1-K1 validation: "no service import; no file or network access".
 * Scans the library sources (tests and test helpers excluded).
 */
const SRC_DIR = fileURLToPath(new URL('.', import.meta.url));
const IMPORT_PATTERN = /(?:from\s+|import\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;

function librarySources(): { file: string; imports: string[]; text: string }[] {
  return readdirSync(SRC_DIR, { recursive: true, encoding: 'utf8' })
    .map((file) => file.replaceAll('\\', '/'))
    .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts') && !file.startsWith('test-support/'))
    .map((file) => {
      const text = readFileSync(`${SRC_DIR}/${file}`, 'utf8');
      return { file, text, imports: [...text.matchAll(IMPORT_PATTERN)].map((match) => match[1] ?? '') };
    });
}

describe('@shivala/fairness purity (J1-K1)', () => {
  const sources = librarySources();

  it('finds the library sources', () => {
    expect(sources.map((source) => source.file)).toEqual(
      expect.arrayContaining(['index.ts', 'crash-point.ts', 'verify-round.ts', 'sha256.ts', 'node.ts']),
    );
  });

  it('imports only its own relative modules, except node.ts which imports node:crypto alone', () => {
    for (const source of sources) {
      const external = source.imports.filter((specifier) => !specifier.startsWith('./') && !specifier.startsWith('../'));
      expect({ file: source.file, external }).toEqual({
        file: source.file,
        external: source.file === 'node.ts' ? ['node:crypto'] : [],
      });
    }
  });

  it('keeps the browser entry point free of node.ts', () => {
    const reachable = new Set<string>();
    const visit = (file: string): void => {
      if (reachable.has(file)) {
        return;
      }
      reachable.add(file);
      const source = sources.find((candidate) => candidate.file === file);
      for (const specifier of source?.imports ?? []) {
        visit(specifier.replace(/^\.\//, '').replace(/\.js$/, '.ts'));
      }
    };
    visit('index.ts');
    expect(reachable.has('node.ts')).toBe(false);
    expect(reachable.size).toBeGreaterThan(5);
  });

  it('uses no file, network, process or console API outside the command-line wrapper', () => {
    const forbidden = /\b(?:fetch|XMLHttpRequest|WebSocket|localStorage|require)\s*\(|\bprocess\.|\bconsole\./;
    for (const source of sources) {
      if (source.file === 'cli/verify-round-main.ts') {
        continue;
      }
      expect({ file: source.file, forbidden: forbidden.test(source.text) }).toEqual({
        file: source.file,
        forbidden: false,
      });
    }
  });
});
