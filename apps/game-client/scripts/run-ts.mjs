// Runs a TypeScript entry of this workspace in Node, through Vite's module runner, so that
// `@shivala/*` packages resolve to their sources (no prior build) and no extra tool is needed.
// Usage: node scripts/run-ts.mjs <file.ts> [args...]
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = process.argv[2];
if (entry === undefined) {
  process.stderr.write('usage: node scripts/run-ts.mjs <file.ts>\n');
  process.exit(2);
}

const SOURCE_CONDITION = '@shivala/source';
const vite = await createServer({
  root,
  configFile: false,
  logLevel: 'warn',
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
  resolve: { conditions: [SOURCE_CONDITION] },
  ssr: {
    resolve: { conditions: [SOURCE_CONDITION], externalConditions: [SOURCE_CONDITION] },
    noExternal: [/^@shivala\//],
  },
});

try {
  await vite.ssrLoadModule(path.resolve(root, entry));
} catch (error) {
  process.stderr.write(`${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`);
  await vite.close();
  process.exit(1);
}
