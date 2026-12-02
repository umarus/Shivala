import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { chromium } from 'playwright-core';

/**
 * Contact sheet of the bull ALONE, large: the phases of one gallop stride side by side, then
 * the bull standing, scraping the ground and braking. It is how the animal is judged: weight,
 * legs, silhouette. Also times `drawBull` alone. Needs the client served by Vite
 * (`npm run dev -w @shivala/game-client`).
 *
 *   BULL_OUT=docs/taureau-galop.jpg BULL_QUALITY=full npm run bull-sheet -w @shivala/game-client
 */

const url = process.env['CLIENT_URL'] ?? 'http://127.0.0.1:5273/';
const out = path.resolve(process.env['BULL_OUT'] ?? path.join(import.meta.dirname, '..', 'docs', 'taureau-galop.jpg'));
const executablePath = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
const detail = process.env['BULL_QUALITY'] !== 'light';
/** Height of the withers on the sheet, in pixels; and the phases of the stride shown. */
const size = Number(process.env['BULL_SIZE'] ?? 190);
const phases = Number(process.env['BULL_PHASES'] ?? 8);
const dusk = Number(process.env['BULL_DUSK'] ?? 0);
const menace = Number(process.env['BULL_MENACE'] ?? 0.3);
mkdirSync(path.dirname(out), { recursive: true });

const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.goto(url);
// Written as text: the page imports the modules of the client itself, served by Vite.
const result = (await page.evaluate(`(async ({ size, phases, detail, dusk, menace }) => {
  const bull = await import('/src/scene/bull.ts');
  const columns = 4;
  const cellW = Math.round(size * 2.75);
  const cellH = Math.round(size * 1.75);
  const poses = [];
  for (let i = 0; i < phases; i += 1) poses.push({ label: 'galop ' + (i / phases).toFixed(3).replace('.', ','), pose: bull.gallopPose(i / phases, 0.6), time: i * 40 });
  poses.push({ label: 'arrêt', pose: bull.standPose(400), time: 400 });
  poses.push({ label: 'gratte le sol (levé)', pose: bull.pawPose(260), time: 260 });
  poses.push({ label: 'gratte le sol (traîne)', pose: bull.pawPose(620), time: 620 });
  poses.push({ label: 'freine', pose: bull.brakePose(), time: 0 });
  const rows = Math.ceil(poses.length / columns);
  const canvas = document.createElement('canvas');
  canvas.width = columns * cellW;
  canvas.height = rows * cellH;
  const ctx = canvas.getContext('2d', { alpha: false });
  const look = { detail, dusk, menace };
  poses.forEach((entry, index) => {
    const x0 = (index % columns) * cellW;
    const y0 = Math.floor(index / columns) * cellH;
    const ground = y0 + cellH * 0.86;
    // The colours the bull is seen against in the game: pale forest, then the trail.
    const sky = ctx.createLinearGradient(0, y0, 0, ground);
    sky.addColorStop(0, '#9fcfa4');
    sky.addColorStop(1, '#5fa06c');
    ctx.fillStyle = sky;
    ctx.fillRect(x0, y0, cellW, cellH);
    ctx.fillStyle = '#b08a5a';
    ctx.fillRect(x0, ground, cellW, y0 + cellH - ground);
    ctx.fillStyle = 'rgba(38,26,12,0.3)';
    ctx.beginPath();
    ctx.ellipse(x0 + cellW * 0.47, ground + 3, size * 0.9, size * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.save();
    ctx.beginPath();
    ctx.rect(x0, y0, cellW, cellH);
    ctx.clip();
    bull.drawBull(ctx, x0 + cellW * 0.45, ground, size, entry.pose, look, entry.time);
    ctx.restore();
    ctx.fillStyle = 'rgba(10,30,18,0.8)';
    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillText(entry.label, x0 + 10, y0 + 22);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, cellW - 1, cellH - 1);
  });
  // Cost of the bull alone, at the size it has in a 1280 x 720 scene, over a whole stride.
  const bench = document.createElement('canvas');
  bench.width = 640;
  bench.height = 360;
  const b = bench.getContext('2d', { alpha: false });
  const runs = 2000;
  for (let i = 0; i < 300; i += 1) bull.drawBull(b, 300, 300, 194, bull.gallopPose(i / 37, 0.6), look, i * 16);
  const started = performance.now();
  for (let i = 0; i < runs; i += 1) bull.drawBull(b, 300, 300, 194, bull.gallopPose(i / 37, 0.6), look, i * 16);
  b.getImageData(0, 0, 1, 1);
  const perBull = (performance.now() - started) / runs;
  return { jpeg: canvas.toDataURL('image/jpeg', 0.9), perBull, width: canvas.width, height: canvas.height };
})(${JSON.stringify({ size, phases, detail, dusk, menace })})`)) as { jpeg: string; perBull: number; width: number; height: number };
writeFileSync(out, Buffer.from(result.jpeg.slice('data:image/jpeg;base64,'.length), 'base64'));
process.stdout.write(`${out}  ${result.width} x ${result.height}  drawBull: ${result.perBull.toFixed(3)} ms\n`);
await browser.close();
if (errors.length > 0) throw new Error(`page errors: ${errors.join(' | ')}`);
process.exit(0);
