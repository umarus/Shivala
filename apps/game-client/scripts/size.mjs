// Fails when the first load of the built client weighs more than 1 MB (SPEC §9).
// First load = index.html plus every script and stylesheet it references. Run after `npm run build`.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const LIMIT_BYTES = 1_000_000;
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

let html;
try {
  html = readFileSync(path.join(dist, 'index.html'), 'utf8');
} catch {
  process.stderr.write('size: dist/index.html not found — run "npm run build -w @shivala/game-client" first\n');
  process.exit(2);
}

const files = ['index.html', ...[...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+)"/g)].map((match) => match[1])];
let total = 0;
let gzipped = 0;
for (const file of files) {
  const full = path.join(dist, file);
  const bytes = statSync(full).size;
  const zipped = gzipSync(readFileSync(full)).length;
  total += bytes;
  gzipped += zipped;
  process.stdout.write(`${String(bytes).padStart(9)} B  (${String(zipped).padStart(7)} B gzip)  ${file}\n`);
}
process.stdout.write(`${String(total).padStart(9)} B  (${String(gzipped).padStart(7)} B gzip)  first load, limit ${LIMIT_BYTES} B\n`);
if (total > LIMIT_BYTES) {
  process.stderr.write(`size: first load is ${total} B, over the ${LIMIT_BYTES} B limit of SPEC §9\n`);
  process.exit(1);
}
