import { describe, expect, it } from 'vitest';

import { ART_SPEC, PICTURE_NAMES, fileOf } from './art.js';
import { TIER_FADE_MS, tierProgress, tierSeconds } from './model.js';
import { NIGHT_GRADE, NIGHT_GRADES, nightGradeOf } from './grade.js';
import { PATCH_PERIOD_RATIO, PATCH_STRENGTH, TRACK_ON_GROUND, groundBands, groundPatches } from './planes.js';

describe('ground in perspective', () => {
  it.each([2, 8])('cuts the ground in bands that run faster towards the camera (%i bands above the track)', (above) => {
    const bands = groundBands(above, TRACK_ON_GROUND);
    expect(bands[0]?.top).toBe(0);
    expect(bands.at(-1)?.bottom).toBe(1);
    for (let i = 1; i < bands.length; i += 1) {
      const band = bands[i];
      const behind = bands[i - 1];
      if (band === undefined || behind === undefined) throw new Error('missing band');
      // Faster than the band behind it, by the same step each time: a plain seen from a camera that runs along it.
      expect(band.parallax).toBeGreaterThan(behind.parallax);
      expect(band.parallax - behind.parallax).toBeCloseTo(1 / (above + 0.5), 9);
      // It fades in over the band behind it, which goes on under the whole fade: no gap, no seam.
      expect(band.top).toBeLessThan(band.solid);
      expect(behind.bottom).toBeGreaterThanOrEqual(Math.min(1, band.solid) - 1e-9);
    }
  });

  it.each([2, 8])('runs exactly with the ground where the feet land (%i bands above the track)', (above) => {
    const bands = groundBands(above, TRACK_ON_GROUND);
    const underFeet = bands.filter((band) => band.solid <= TRACK_ON_GROUND && TRACK_ON_GROUND < band.bottom && band.parallax === 1);
    expect(underFeet).toHaveLength(1);
    const band = underFeet[0];
    if (band === undefined) throw new Error('missing band');
    // The row of the feet is the middle of that band, clear of the fades above and below it.
    expect((band.top + band.bottom) / 2).toBeCloseTo(TRACK_ON_GROUND, 9);
    const next = bands[bands.indexOf(band) + 1];
    expect(next === undefined || next.top > TRACK_ON_GROUND).toBe(true);
  });
});

describe('wind of the tiers', () => {
  const growth = 0.00006;

  it('pushes the clouds harder after each tier without ever jumping', () => {
    let before = tierSeconds(0, growth);
    expect(before).toBe(0);
    for (let t = 20; t <= 90_000; t += 20) {
      const now = tierSeconds(t, growth);
      // It grows at the rate of the tiers passed: 0 before 2x, never more than 3.
      const rate = (now - before) / 0.02;
      expect(rate).toBeGreaterThanOrEqual(-1e-9);
      expect(rate).toBeLessThanOrEqual(tierProgress(t, growth) + 1e-6);
      before = now;
    }
    expect(tierSeconds(11_000, growth)).toBe(0);
    const late = 85_000;
    expect((tierSeconds(late + 1_000, growth) - tierSeconds(late, growth)) / 1).toBeCloseTo(3, 6);
    expect(TIER_FADE_MS).toBeGreaterThan(0);
  });
});

describe('planes of the backdrop', () => {
  it('gives the full scene every plane, and the light one fewer', () => {
    const files = (quality: 'full' | 'light'): string[] => PICTURE_NAMES.map((name) => fileOf(ART_SPEC[quality], name)).filter((file): file is string => file !== null);
    expect(files('full')).toHaveLength(PICTURE_NAMES.length);
    expect(files('light').length).toBeLessThan(files('full').length);
    expect(files('light').every((file) => file.endsWith('-light.webp'))).toBe(true);
    // The planes of the sky lie where the pipeline cut them: above the horizon, the near bank over the far one.
    const { sky, horizon, cloudsFar, cloudsNear } = ART_SPEC.full;
    if (horizon === undefined || cloudsFar === undefined || cloudsNear === undefined) throw new Error('missing plane');
    expect(sky.top).toBe(0);
    expect(sky.bottom).toBeGreaterThanOrEqual(1);
    expect(horizon.bottom).toBeGreaterThanOrEqual(1);
    expect(cloudsNear.top).toBeLessThan(cloudsFar.top);
    expect(cloudsFar.bottom).toBeLessThan(1);
  });
});

describe('patches of the plain (variation from one period to the next)', () => {
  const width = 1_400;
  const height = 120;
  const track = 80;
  const period = 300 * PATCH_PERIOD_RATIO;
  const pixels = groundPatches(width, height, track, period);
  const alphaAt = (x: number, j: number): number => pixels[(j * width + x) * 4 + 3] ?? 0;

  it('each row repeats exactly as the shear moves it: after its own period', () => {
    for (const j of [50, 79, 110]) {
      const rowPeriod = (period * (j + 0.5)) / track;
      let worst = 0;
      for (let x = 0; x + rowPeriod + 1 < width; x += 7) worst = Math.max(worst, Math.abs(alphaAt(x, j) - alphaAt(Math.round(x + rowPeriod), j)));
      expect(worst).toBeLessThanOrEqual(6);
    }
  });

  it('shows dark and pale patches on the near ground, nothing near the horizon', () => {
    let near = 0;
    let far = 0;
    for (let x = 0; x < width; x += 1) {
      near += alphaAt(x, 100);
      far += alphaAt(x, 8);
    }
    expect(far).toBe(0);
    expect(near / width).toBeGreaterThan(4);
    expect(Math.max(...Array.from({ length: width }, (_, x) => alphaAt(x, 100)))).toBeLessThanOrEqual(Math.round(PATCH_STRENGTH * 255));
  });

  it('is not the period of the stones: 1.618 shares no small multiple with 1', () => {
    for (let n = 1; n <= 12; n += 1) expect(Math.abs(PATCH_PERIOD_RATIO * n - Math.round(PATCH_PERIOD_RATIO * n))).toBeGreaterThan(0.05);
  });
});

describe('night grade', () => {
  it('keeps the approved scene by default; two presets reachable from the address', () => {
    expect(NIGHT_GRADE).toBe('actuel');
    expect(nightGradeOf('')).toEqual({ veil: 0, lift: 0 });
    expect(nightGradeOf('?nuit=sombre').veil).toBeGreaterThan(0);
    expect(nightGradeOf('?nuit=lisible').lift).toBeGreaterThan(0);
    expect(nightGradeOf('?nuit=toString')).toEqual(NIGHT_GRADES.actuel);
  });
});
