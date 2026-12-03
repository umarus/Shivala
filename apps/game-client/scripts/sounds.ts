import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { chromium } from 'playwright-core';

/**
 * Renders every sound of the table (`src/audio/catalogue.ts`) offline, in a headless Chromium,
 * through the very backend the game uses (`WebAudioBackend` on an `OfflineAudioContext`), and
 * writes each one as a WAV file in `docs/sons/`: the sound cannot be heard in a headless
 * browser, these files can. Needs the client served by Vite (`npm run dev` or `npm run demo`).
 *
 *   npm run sounds -w @shivala/game-client
 *
 * 16 000 samples per second, 16-bit mono: a few tens of kilobytes per file. The loops are
 * rendered as they play: the night for two seconds; the gallop for one second at the start
 * of a race, then one second at full menace (louder, faster), as the game drives it.
 */

const url = process.env['CLIENT_URL'] ?? 'http://127.0.0.1:5273/';
const out = path.resolve(process.env['SOUNDS_OUT'] ?? path.join(import.meta.dirname, '..', 'docs', 'sons'));
const executablePath = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
const RATE = 16_000;
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
const page = await browser.newPage();
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
// A blank page of the same origin: the modules come from Vite, the game itself is not started.
await page.goto(new URL('/src/audio/catalogue.ts', url).href);
const files = (await page.evaluate(`(async (rate) => {
  const catalogue = await import('/src/audio/catalogue.ts');
  const backendModule = await import('/src/audio/web-backend.ts');
  const cues = await import('/src/audio/cues.ts');
  const wav = await import('/src/audio/wav.ts');
  const toBase64 = (bytes) => {
    let text = '';
    const view = new Uint8Array(bytes);
    for (let i = 0; i < view.length; i += 0x8000) text += String.fromCharCode(...view.subarray(i, i + 0x8000));
    return btoa(text);
  };
  const results = [];
  for (const name of catalogue.SOUND_NAMES) {
    const entry = catalogue.SOUNDS[name];
    const seconds = name === 'night' ? 2 : name === 'gallop' ? 2 : entry.seconds + 0.02;
    const context = new OfflineAudioContext(1, Math.round(seconds * rate), rate);
    const backend = new backendModule.WebAudioBackend(() => context, async () => null);
    backend.setMasterVolume(1);
    const running = await backend.unlock();
    if (!running) throw new Error('offline context refused');
    if (name === 'night') backend.loop('night', { gain: 1, rate: 1, phase: 0 });
    else if (name === 'gallop') {
      const growth = 0.00006;
      const at = (elapsedMs, tierProgress) => cues.loopsOf({ phase: 'RUNNING', roundId: 'r', countdownMs: 0, multiplierCents: 150, elapsedMs, tierProgress, growthRatePerMs: growth, gallopPhase: 0.2, slots: [{ betId: null, status: null, error: null }, { betId: null, status: null, error: null }] }).gallop;
      backend.loop('gallop', at(2_000, 0));
      context.suspend(1).then(() => {
        backend.loop('gallop', at(90_000, 3));
        return context.resume();
      });
    } else backend.play(name);
    const buffer = await context.startRendering();
    const samples = buffer.getChannelData(0);
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    results.push({ name, seconds, peak, base64: toBase64(wav.encodeWav(samples, rate)) });
  }
  return results;
})(${RATE})`)) as { name: string; seconds: number; peak: number; base64: string }[];
await browser.close();

if (errors.length > 0) throw new Error(`page errors: ${errors.join(' | ')}`);
for (const file of files) {
  const bytes = Buffer.from(file.base64, 'base64');
  writeFileSync(path.join(out, `${file.name}.wav`), bytes);
  process.stdout.write(`${file.name.padEnd(12)} ${file.seconds.toFixed(2)} s  peak ${file.peak.toFixed(2)}  ${(bytes.length / 1024).toFixed(1)} KiB\n`);
  if (file.peak < 0.05 || file.peak > 1) throw new Error(`${file.name}: peak ${file.peak} out of range`);
}
