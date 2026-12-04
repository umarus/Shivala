// Fails when the first load of the built client weighs more than 1 MB (SPEC §9), or when the
// pictures of the scene weigh more than their own budget (3,5 MB in full quality, 1,2 MB in
// the light one), or when the sound files weigh more than 1,2 MB. First load = index.html plus
// every script and stylesheet it references; the pictures are fetched afterwards, in the
// background, for ONE quality; the sounds only once the player has turned the sound on, after
// the first playable frame. Run after `npm run build`.
import { readFileSync, readdirSync, statSync } from 'node:fs';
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
let failed = false;
if (total > LIMIT_BYTES) {
  process.stderr.write(`size: first load is ${total} B, over the ${LIMIT_BYTES} B limit of SPEC §9\n`);
  failed = true;
}

const ART_LIMITS = { full: 3_500_000, light: 1_200_000 };
const artDir = path.join(dist, 'art');
let artFiles = [];
try {
  artFiles = readdirSync(artDir);
} catch {
  process.stderr.write('size: dist/art not found — the pictures of the scene are missing from the build\n');
  failed = true;
}
for (const [quality, limit] of Object.entries(ART_LIMITS)) {
  let weight = 0;
  for (const file of artFiles.filter((name) => name.endsWith(`-${quality}.webp`)).sort()) {
    const bytes = statSync(path.join(artDir, file)).size;
    weight += bytes;
    process.stdout.write(`${String(bytes).padStart(9)} B  art/${file}\n`);
  }
  process.stdout.write(`${String(weight).padStart(9)} B  pictures, ${quality} quality, limit ${limit} B\n`);
  if (weight === 0 || weight > limit) {
    process.stderr.write(`size: pictures of the ${quality} quality weigh ${weight} B (limit ${limit} B, and not zero)\n`);
    failed = true;
  }
}
const stray = artFiles.filter((name) => !/-(full|light)\.webp$/.test(name));
if (stray.length > 0) {
  process.stderr.write(`size: unexpected files in dist/art: ${stray.join(', ')}\n`);
  failed = true;
}

// Sounds: the files described by `src/audio/sounds.generated.ts`, all present, nothing else.
const SOUND_LIMIT = 1_200_000;
const soundDir = path.join(dist, 'sounds');
const generated = readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'audio', 'sounds.generated.ts'), 'utf8');
const expected = [...generated.matchAll(/^ {2}"([^"]+\.mp3)": \{/gm)].map((match) => match[1]).sort();
let soundFiles = [];
try {
  soundFiles = readdirSync(soundDir).sort();
} catch {
  process.stderr.write('size: dist/sounds not found — the sound files are missing from the build\n');
  failed = true;
}
let soundWeight = 0;
for (const file of soundFiles) {
  const bytes = statSync(path.join(soundDir, file)).size;
  soundWeight += bytes;
  process.stdout.write(`${String(bytes).padStart(9)} B  sounds/${file}\n`);
}
process.stdout.write(`${String(soundWeight).padStart(9)} B  sounds (loaded once the sound is on), limit ${SOUND_LIMIT} B\n`);
if (soundWeight > SOUND_LIMIT) {
  process.stderr.write(`size: the sounds weigh ${soundWeight} B, over the ${SOUND_LIMIT} B budget\n`);
  failed = true;
}
const missing = expected.filter((file) => !soundFiles.includes(file));
const extra = soundFiles.filter((file) => !expected.includes(file));
if (expected.length === 0 || missing.length > 0 || extra.length > 0) {
  process.stderr.write(`size: sound files missing (${missing.join(', ') || 'none'}) or unexpected (${extra.join(', ') || 'none'})\n`);
  failed = true;
}
if (failed) process.exit(1);
