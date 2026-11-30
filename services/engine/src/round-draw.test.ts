import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { computeCrashPoint, elapsedMsToReach, multiplierCentsAt, verifyRound } from '@shivala/fairness';
import { nodeHashProvider } from '@shivala/fairness/node';
import { TEST_GAME_CONFIG, toPublicGameConfig } from '@shivala/protocol';
import type { GameConfig } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { drawRound } from './round-draw.js';
import { fictitiousSeed, sha256Hex, TEST_PUBLIC_SALT } from './testing/fixtures.js';

const SRC = import.meta.dirname;

function roundSeed(label: string, chainIndex = 0): { chainIndex: number; seed: string; seedHash: string } {
  const seed = fictitiousSeed(label);
  return { chainIndex, seed, seedHash: sha256Hex(seed) };
}

describe('drawRound (SPEC §4, D-039, EC-34)', () => {
  it('draws the crash point with the house edge and the maximum of the round configuration, and publishes those same values', () => {
    const configs: GameConfig[] = [
      TEST_GAME_CONFIG,
      { ...TEST_GAME_CONFIG, houseEdgeBps: 0 },
      { ...TEST_GAME_CONFIG, houseEdgeBps: 500, maxMultiplierCents: 101 },
      { ...TEST_GAME_CONFIG, houseEdgeBps: 9_999, maxMultiplierCents: 5_000 },
      { ...TEST_GAME_CONFIG, houseEdgeBps: 150, maxMultiplierCents: 1_000_000, growthRatePerMs: 0.0001 },
    ];
    for (const config of configs) {
      for (let i = 0; i < 200; i += 1) {
        const seed = roundSeed(`draw-${String(i)}`);
        const draw = drawRound(config, seed, TEST_PUBLIC_SALT, nodeHashProvider);
        if (!draw.ok) throw new Error(draw.error);
        const { published, secret } = draw.value;
        expect(published).toEqual({
          seedHash: seed.seedHash,
          houseEdgeBps: config.houseEdgeBps,
          maxMultiplierCents: config.maxMultiplierCents,
          publicConfig: toPublicGameConfig(config),
        });
        const outcome = secret.reveal();
        // A player who knows only what was published verifies the round (D-052).
        const verification = verifyRound({
          seed: outcome.seed,
          previousSeed: published.seedHash,
          publicSalt: TEST_PUBLIC_SALT,
          houseEdgeBps: published.houseEdgeBps,
          maxMultiplierCents: published.maxMultiplierCents,
          claimedCrashPointCents: outcome.crashPointCents,
        });
        expect(verification.verdict).toBe('VERIFIED');
      }
    }
  });

  it('computes the crash instant with the inverse of the curve, consistent with the curve itself', () => {
    for (let i = 0; i < 500; i += 1) {
      const seed = roundSeed(`instant-${String(i)}`);
      const draw = drawRound(TEST_GAME_CONFIG, seed, TEST_PUBLIC_SALT, nodeHashProvider);
      if (!draw.ok) throw new Error(draw.error);
      const outcome = draw.value.secret.reveal();
      expect(outcome.crashPointCents).toBe(
        computeCrashPoint(seed.seed, TEST_PUBLIC_SALT, TEST_GAME_CONFIG.houseEdgeBps, TEST_GAME_CONFIG.maxMultiplierCents),
      );
      expect(outcome.crashElapsedMs).toBe(elapsedMsToReach(outcome.crashPointCents, TEST_GAME_CONFIG.growthRatePerMs));
      expect(multiplierCentsAt(outcome.crashElapsedMs, TEST_GAME_CONFIG.growthRatePerMs)).toBe(outcome.crashPointCents);
    }
  });

  it('refuses a seed whose announced fingerprint is not its SHA-256, without quoting the seed', () => {
    const seed = roundSeed('mismatch');
    const result = drawRound(TEST_GAME_CONFIG, { ...seed, seedHash: sha256Hex(seed.seedHash) }, TEST_PUBLIC_SALT, nodeHashProvider);
    expect(result).toEqual({ ok: false, error: 'SEED_FINGERPRINT_MISMATCH' });
  });

  it('turns a draw refused by the library into a code that carries nothing of the seed', () => {
    const seed = roundSeed('rejected');
    for (const bad of [
      { ...TEST_GAME_CONFIG, houseEdgeBps: 10_000 },
      { ...TEST_GAME_CONFIG, maxMultiplierCents: 99 },
      { ...TEST_GAME_CONFIG, growthRatePerMs: 0 },
    ]) {
      const result = drawRound(bad, seed, TEST_PUBLIC_SALT, nodeHashProvider);
      expect(result).toEqual({ ok: false, error: 'DRAW_REJECTED' });
      expect(JSON.stringify(result)).not.toContain(seed.seed);
    }
    expect(drawRound(TEST_GAME_CONFIG, { chainIndex: 0, seed: 'not-a-seed', seedHash: seed.seedHash }, TEST_PUBLIC_SALT, nodeHashProvider)).toEqual({
      ok: false,
      error: 'DRAW_REJECTED',
    });
  });

  it('is the only place of the engine that computes a crash point or reads the draw parameters of a configuration (EC-34)', () => {
    const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
      (name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('.suite.ts') && !name.startsWith('testing'),
    );
    const using = (pattern: RegExp): string[] => files.filter((name) => pattern.test(readFileSync(join(SRC, name), 'utf8'))).sort();
    expect(using(/\bcomputeCrashPoint\s*\(|\bcrashPointFromDraw\b|\bdrawFromSeed\b/)).toEqual(['round-draw.ts']);
    expect(using(/config\.(houseEdgeBps|maxMultiplierCents)\b/)).toEqual([]);
    expect(using(/\{\s*houseEdgeBps,\s*maxMultiplierCents,\s*growthRatePerMs\s*\}\s*=\s*config/)).toEqual(['round-draw.ts']);
  });
});
