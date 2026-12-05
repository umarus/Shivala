// Size budget of the back-office (J6-I1). Fails when the first load (index.html and every script
// and stylesheet it references) weighs more than 200 kB, or every file of the build together more
// than 300 kB (raw bytes; gzip shown for information). The back-office is read on office
// connections, but a light page stays fast on a tablet in the field and keeps dependencies honest.
// Run after `vite build` (the `build` script does).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const FIRST_LOAD_LIMIT = 200_000;
const TOTAL_LIMIT = 300_000;
const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');

let html;
try {
  html = readFileSync(path.join(dist, 'index.html'), 'utf8');
} catch {
  process.stderr.write('size: dist/index.html not found — run "npm run build -w @shivala/backoffice" first\n');
  process.exit(2);
}

const line = (bytes, zipped, name) => process.stdout.write(`${String(bytes).padStart(9)} B  (${String(zipped).padStart(7)} B gzip)  ${name}\n`);
const weigh = (file) => {
  const content = readFileSync(path.join(dist, file));
  return { bytes: statSync(path.join(dist, file)).size, zipped: gzipSync(content).length };
};

const firstLoad = ['index.html', ...new Set([...html.matchAll(/(?:src|href)="\/?(assets\/[^"]+)"/g)].map((match) => match[1]))];
let first = 0;
for (const file of firstLoad) {
  const { bytes, zipped } = weigh(file);
  first += bytes;
  line(bytes, zipped, file);
}
process.stdout.write(`${String(first).padStart(9)} B  first load, limit ${FIRST_LOAD_LIMIT} B\n`);

let total = 0;
const all = ['index.html', ...readdirSync(path.join(dist, 'assets')).map((name) => `assets/${name}`)];
for (const file of all) total += weigh(file).bytes;
process.stdout.write(`${String(total).padStart(9)} B  whole build (${all.length} files), limit ${TOTAL_LIMIT} B\n`);

let failed = false;
if (first > FIRST_LOAD_LIMIT) {
  process.stderr.write(`size: first load is ${first} B, over the ${FIRST_LOAD_LIMIT} B budget\n`);
  failed = true;
}
if (total > TOTAL_LIMIT) {
  process.stderr.write(`size: the build is ${total} B, over the ${TOTAL_LIMIT} B budget\n`);
  failed = true;
}
if (failed) process.exit(1);
