import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { chromium } from 'playwright-core';

/**
 * Contact sheet of the scene alone: draws chosen moments of a round (waiting, each tier of
 * menace, the fall, a voided round) straight from `drawFrame`, without waiting for a real
 * round to reach 100x. Needs the client served by Vite (`npm run dev -w @shivala/game-client`).
 *
 *   SHEET_OUT=/tmp/sheet SHEET_SIZE=1280x720 SHEET_QUALITY=full SHEET_RATIO=1 SHEET_ART=all npm run scene-sheet -w @shivala/game-client
 */

const url = process.env['CLIENT_URL'] ?? 'http://127.0.0.1:5273/';
const out = path.resolve(process.env['SHEET_OUT'] ?? path.join(import.meta.dirname, '..', 'docs'));
const executablePath = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
const [width, height] = (process.env['SHEET_SIZE'] ?? '960x540').split('x').map(Number);
const quality = process.env['SHEET_QUALITY'] === 'light' ? 'light' : 'full';
const only = process.env['SHEET_ONLY'];
const ratio = Number(process.env['SHEET_RATIO'] ?? '1');
const noArt = process.env['SHEET_ART'] === 'none';
if (width === undefined || height === undefined || !(width > 0) || !(height > 0)) throw new Error('SHEET_SIZE: expected <width>x<height>');
mkdirSync(out, { recursive: true });

interface Shot {
  readonly name: string;
  readonly phase: 'BETTING' | 'RUNNING' | 'CRASHED' | 'VOIDED';
  /** Multiplier reached, in hundredths (dates the frame on the curve of the round). */
  readonly cents: number;
  readonly extraMs?: number;
  readonly idleMs?: number;
  readonly stoppedForMs?: number;
}

const shots: readonly Shot[] = [
  { name: 'attente', phase: 'BETTING', cents: 100, idleMs: 1_300 },
  { name: 'depart', phase: 'RUNNING', cents: 100, extraMs: 90 },
  { name: 'depart-b', phase: 'RUNNING', cents: 100, extraMs: 170 },
  { name: 'depart-c', phase: 'RUNNING', cents: 100, extraMs: 420 },
  { name: 'course-1x', phase: 'RUNNING', cents: 135, extraMs: 0 },
  { name: 'course-1x-b', phase: 'RUNNING', cents: 135, extraMs: 180 },
  { name: 'course-2x', phase: 'RUNNING', cents: 420, extraMs: 60 },
  { name: 'course-10x', phase: 'RUNNING', cents: 2_300, extraMs: 110 },
  { name: 'course-100x', phase: 'RUNNING', cents: 14_000, extraMs: 40 },
  { name: 'fin-contact', phase: 'CRASHED', cents: 420, stoppedForMs: 300 },
  { name: 'fin-raccord', phase: 'CRASHED', cents: 420, stoppedForMs: 440 },
  { name: 'fin-nuage', phase: 'CRASHED', cents: 420, stoppedForMs: 520 },
  { name: 'fin-assis', phase: 'CRASHED', cents: 420, stoppedForMs: 2_600 },
  { name: 'annulee', phase: 'VOIDED', cents: 180, stoppedForMs: 2_000 },
];

const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
await page.goto(url);
for (const shot of shots) {
  if (only !== undefined && !shot.name.includes(only)) continue;
  // Written as text: the page imports the modules of the client itself, served by Vite.
  const dataUrl = (await page.evaluate(`(async ({ shot, width, height, quality, ratio, noArt }) => {
    const renderer = await import('/src/scene/renderer.ts');
    const artModule = await import('/src/scene/art.ts');
    const planesModule = await import('/src/scene/planes.ts');
    const model = await import('/src/scene/model.ts');
    const growth = 0.00006;
    const elapsedMs = Math.log(shot.cents / 100) / growth + (shot.extraMs ?? 0);
    const canvas = document.createElement('canvas');
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    // SHEET_ART=none: the scene as it is drawn when no picture could be loaded.
    window.__art ??= new artModule.ArtStore(noArt ? async () => null : artModule.browserFetcher(new URL('art/', document.baseURI).href));
    const store = window.__art;
    store.art(quality);
    for (let i = 0; i < 100 && !noArt && store.version < artModule.PICTURE_NAMES.length; i += 1) await new Promise((done) => setTimeout(done, 50));
    const art = store.art(quality);
    const planes = new planesModule.Planes(width, height, quality, ratio, art, store.version, (w, h) => {
      const layer = document.createElement('canvas');
      layer.width = w;
      layer.height = h;
      return layer;
    });
    const input = {
      phase: shot.phase,
      elapsedMs,
      tierProgress: shot.phase === 'BETTING' ? 0 : model.tierProgress(elapsedMs, growth),
      growthRatePerMs: growth,
      idleMs: shot.idleMs ?? 0,
      stoppedForMs: shot.stoppedForMs ?? null,
      quality,
    };
    const started = performance.now();
    for (let i = 0; i < 200; i += 1) renderer.drawFrame(ctx, width, height, input, art, planes);
    const perFrame = (performance.now() - started) / 200;
    return { png: canvas.toDataURL('image/png'), perFrame };
  })(${JSON.stringify({ shot, width, height, quality, ratio, noArt })})`)) as { png: string; perFrame: number };
  const file = path.join(out, `scene-${quality === 'light' ? 'allege-' : ''}${shot.name}-${width}x${height}.png`);
  writeFileSync(file, Buffer.from(dataUrl.png.slice('data:image/png;base64,'.length), 'base64'));
  process.stdout.write(`${file}  ${dataUrl.perFrame.toFixed(2)} ms per frame\n`);
}
await browser.close();
if (errors.length > 0) throw new Error(`page errors: ${errors.join(' | ')}`);
process.exit(0);
