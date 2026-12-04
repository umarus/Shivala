import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { chromium } from 'playwright-core';

/**
 * Renders offline, in a headless Chromium, through the very code the game uses (`GameAudio`
 * driving `WebAudioBackend` on an `OfflineAudioContext`, the files of `public/sounds/` fetched
 * and decoded by the browser), and writes WAV files in `docs/sons/`: the sound cannot be heard
 * in a headless browser, these files can. Needs the client served by Vite (`npm run dev` or
 * `npm run demo`).
 *
 *   npm run sounds -w @shivala/game-client
 *
 * - `manche-complete.wav`: a whole typical round, mixed as the player hears it (general,
 *   music and effects at their default levels): waiting with the countdown, two bets and
 *   their clicks, the start, the race up to 12x through two tiers (2x and 10x; the round runs
 *   2,5 times faster than a real one so that the file stays short), a big cashout at 12x on the
 *   first bet, the blow on the second, then « lost ». 22 050 samples per second, 16-bit mono.
 * - one WAV per sound that is still synthesized (no recording for it), 16 000 samples per second.
 *
 * The run fails if a file of the table did not decode (it would have fallen back on the
 * synthesizer) or if the mix clips.
 */

const url = process.env['CLIENT_URL'] ?? 'http://127.0.0.1:5273/';
const out = path.resolve(process.env['SOUNDS_OUT'] ?? path.join(import.meta.dirname, '..', 'docs', 'sons'));
const executablePath = process.env['CHROME_PATH'] ?? '/usr/bin/google-chrome';
const RATE = 16_000;
const ROUND_RATE = 22_050;
mkdirSync(out, { recursive: true });

interface Rendered {
  name: string;
  seconds: number;
  peak: number;
  base64: string;
}

interface Round extends Rendered {
  fromFile: Record<string, boolean | null>;
  timeline: string[];
  sections: { label: string; rms: number; peak: number }[];
}

const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
const errors: string[] = [];
page.on('pageerror', (error) => errors.push(error.message));
// A blank page of the same origin: the modules come from Vite, the game itself is not started.
await page.goto(new URL('/src/audio/catalogue.ts', url).href);

const helpers = `
  const toBase64 = (bytes) => {
    let text = '';
    const view = new Uint8Array(bytes);
    for (let i = 0; i < view.length; i += 0x8000) text += String.fromCharCode(...view.subarray(i, i + 0x8000));
    return btoa(text);
  };
  const fetchFile = async (file) => {
    const response = await fetch('/sounds/' + file);
    return response.ok ? response.arrayBuffer() : null;
  };
`;

const synthesized = (await page.evaluate(`(async (rate) => {
  ${helpers}
  const catalogue = await import('/src/audio/catalogue.ts');
  const backendModule = await import('/src/audio/web-backend.ts');
  const wav = await import('/src/audio/wav.ts');
  const results = [];
  for (const name of catalogue.SOUND_NAMES) {
    const entry = catalogue.SOUNDS[name];
    if (entry.file !== null || entry.loop) continue;
    const seconds = entry.seconds + 0.02;
    const after = entry.after ?? 0;
    const context = new OfflineAudioContext(1, Math.round((seconds + after) * rate), rate);
    const backend = new backendModule.WebAudioBackend(() => context, async () => null);
    backend.setMasterVolume(1);
    backend.setBusVolume('effects', 1);
    if (!(await backend.unlock())) throw new Error('offline context refused');
    backend.play(name);
    const buffer = await context.startRendering();
    // Written from its start, whatever its place after another sound in the game.
    const samples = buffer.getChannelData(0).subarray(Math.round(after * rate));
    let peak = 0;
    for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
    results.push({ name, seconds, peak, base64: toBase64(wav.encodeWav(samples, rate)) });
  }
  return results;
})(${RATE})`)) as Rendered[];

const round = (await page.evaluate(`(async (rate) => {
  ${helpers}
  const catalogue = await import('/src/audio/catalogue.ts');
  const backendModule = await import('/src/audio/web-backend.ts');
  const engine = await import('/src/audio/engine.ts');
  const model = await import('/src/scene/model.ts');
  const wav = await import('/src/audio/wav.ts');

  const GROWTH = 0.00015;            // 2,5 times the game's: 12x in 16,6 s
  const OPEN_S = 0;                  // betting opens
  const START_S = 6;                 // the race starts (6 s countdown)
  const msTo = (cents) => Math.log(cents / 100) / GROWTH;
  const CASH_MS = msTo(1200);        // first bet cashed at 12x: a big cashout
  const CRASH_MS = msTo(1340);       // the round stops at 13,40x
  const BLOW_S = 0.45;               // the take shows the blow this long after the stop
  const END_S = START_S + CRASH_MS / 1000 + 4.6;
  const length = Math.round(END_S * rate);
  const context = new OfflineAudioContext(1, length, rate);
  const backend = new backendModule.WebAudioBackend(() => context, fetchFile);
  const memory = { value: null, get() { return this.value; }, set(value) { this.value = value; } };
  const audio = new engine.GameAudio(backend, memory, 'full');

  const empty = { betId: null, roundId: null, status: null, error: null, multiplier: null, payout: null };
  const bet = (id, status, extra = {}) => ({ betId: id, roundId: 'r-1', status, error: null, multiplier: null, payout: null, ...extra });
  const timeline = [];
  const snapshotAt = (t) => {
    const slots = [empty, empty];
    if (t >= 0.6) slots[0] = bet('b-1', 'ACTIVE');
    if (t >= 1.6) slots[1] = bet('b-2', 'ACTIVE');
    const base = { roundId: 'r-1', growthRatePerMs: GROWTH, slots, countdownMs: 0, multiplierCents: null, elapsedMs: 0, tierProgress: 0, gallopPhase: 0 };
    if (t < START_S) return { ...base, phase: 'BETTING', countdownMs: Math.max(1, (START_S - t) * 1000) };
    const elapsed = (t - START_S) * 1000;
    if (elapsed >= CASH_MS) slots[0] = bet('b-1', 'CASHED', { multiplier: 1200, payout: 60000 });
    if (elapsed < CRASH_MS) {
      const cents = Math.floor(100 * Math.exp(GROWTH * elapsed));
      return { ...base, phase: 'RUNNING', elapsedMs: elapsed, multiplierCents: cents, tierProgress: model.tierProgress(elapsed, GROWTH), gallopPhase: elapsed / 480 };
    }
    slots[1] = bet('b-2', 'LOST');
    return { ...base, phase: 'CRASHED', elapsedMs: CRASH_MS, multiplierCents: 1340, caughtShown: elapsed >= CRASH_MS + BLOW_S * 1000 };
  };

  // The player turns the sound on (a click: a gesture); the files load.
  audio.toggle();
  if (!(await backend.unlock())) throw new Error('offline context refused');
  const fromFile = Object.fromEntries(catalogue.SOUND_NAMES.map((name) => [name, backend.source(name)]));
  const spy = (name) => timeline.push(context.currentTime.toFixed(2) + ' s ' + name + (catalogue.SOUNDS[name].after ? ' (+' + catalogue.SOUNDS[name].after + ' s)' : ''));
  const play = backend.play.bind(backend);
  backend.play = (name) => { spy(name); play(name); };

  const clicks = [0.4, 1.4, START_S + CASH_MS / 1000 - 0.05];
  const step = 512 / rate;           // whole render quanta: one « frame » every 23 ms
  for (let k = 1; k * step < END_S - 0.05; k += 1) {
    const at = k * step;
    context.suspend(at).then(() => {
      for (const click of clicks) if (click > at - step && click <= at) audio.click();
      audio.frame(snapshotAt(at));
      return context.resume();
    });
  }
  audio.frame(snapshotAt(0));
  const buffer = await context.startRendering();
  const samples = buffer.getChannelData(0);
  let peak = 0;
  for (const sample of samples) peak = Math.max(peak, Math.abs(sample));
  const section = (label, from, to) => {
    let sum = 0, top = 0;
    const a = Math.round(from * rate), b = Math.min(samples.length, Math.round(to * rate));
    for (let i = a; i < b; i += 1) { sum += samples[i] * samples[i]; top = Math.max(top, Math.abs(samples[i])); }
    return { label, rms: Math.sqrt(sum / Math.max(1, b - a)), peak: top };
  };
  const crashS = START_S + CRASH_MS / 1000;
  const sections = [
    section('attente (musique, vent)', 2.5, 4.5),
    section('course sous 2x', START_S + 2.5, START_S + 4.4),
    section('course entre 2x et 10x', START_S + 8, START_S + 12),
    section('course au-delà de 10x', START_S + 15.5, START_S + CASH_MS / 1000 - 0.1),
    section('gros gain', START_S + CASH_MS / 1000, START_S + CASH_MS / 1000 + 0.6),
    section('choc', crashS + BLOW_S, crashS + BLOW_S + 0.5),
    section('perdu', crashS + BLOW_S + 1.3, crashS + BLOW_S + 2.3),
  ];
  return { name: 'manche-complete', seconds: END_S, peak, base64: toBase64(wav.encodeWav(samples, rate)), fromFile, timeline, sections };
})(${ROUND_RATE})`)) as Round;
await browser.close();

if (errors.length > 0) throw new Error(`page errors: ${errors.join(' | ')}`);

// The WAV files of sounds now played from a recording are gone from docs/sons/.
const keep = new Set([...synthesized.map((file) => `${file.name}.wav`), `${round.name}.wav`]);
for (const stale of readdirSync(out)) if (stale.endsWith('.wav') && !keep.has(stale)) rmSync(path.join(out, stale));

for (const file of synthesized) {
  const bytes = Buffer.from(file.base64, 'base64');
  writeFileSync(path.join(out, `${file.name}.wav`), bytes);
  process.stdout.write(`${file.name.padEnd(12)} ${file.seconds.toFixed(2)} s  peak ${file.peak.toFixed(2)}  ${(bytes.length / 1024).toFixed(1)} KiB  (synthesized)\n`);
  if (file.peak < 0.05 || file.peak > 1) throw new Error(`${file.name}: peak ${file.peak} out of range`);
}
const bytes = Buffer.from(round.base64, 'base64');
writeFileSync(path.join(out, `${round.name}.wav`), bytes);
process.stdout.write(`\n${round.name}.wav  ${round.seconds.toFixed(1)} s  peak ${round.peak.toFixed(2)}  ${(bytes.length / 1024).toFixed(0)} KiB\n`);
for (const line of round.timeline) process.stdout.write(`  ${line}\n`);
for (const section of round.sections) process.stdout.write(`  ${section.label.padEnd(26)} rms ${(20 * Math.log10(section.rms + 1e-9)).toFixed(1)} dBFS  peak ${(20 * Math.log10(section.peak + 1e-9)).toFixed(1)} dBFS\n`);
const failed = Object.entries(round.fromFile).filter(([, fromFile]) => fromFile === false || fromFile === null);
process.stdout.write(`  synthesized or silent: ${failed.map(([name]) => name).join(', ') || 'none'}\n`);
if (bytes.length > 2_000_000) throw new Error(`${round.name}.wav weighs ${bytes.length} B, over 2 MB`);
if (round.peak >= 1) throw new Error(`${round.name}: the mix clips (peak ${round.peak})`);
const unexpected = failed.filter(([name]) => !['breath', 'betRefused', 'voided'].includes(name));
if (unexpected.length > 0) throw new Error(`files not decoded: ${unexpected.map(([name]) => name).join(', ')}`);
