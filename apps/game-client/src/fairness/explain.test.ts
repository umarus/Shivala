import { readFileSync } from 'node:fs';

import { parseChainVector } from '@shivala/fairness';
import { describe, expect, it } from 'vitest';

import { explainRound, verdictLabel } from './explain.js';

const chain = parseChainVector(
  JSON.parse(readFileSync(new URL('../../../../packages/fairness/vectors/chain.json', import.meta.url), 'utf8')) as unknown,
);

describe('fairness page: recomputes a round in the browser (J4-I5)', () => {
  it.each(chain.rounds)('gives back the crash point of frozen vector $index', (round) => {
    const result = explainRound(
      { seed: round.seed, seedHash: round.seedHash, crashPoint: round.crashPointCents, houseEdgeBps: chain.houseEdgeBps, maxMultiplierCents: chain.maxMultiplierCents },
      chain.publicSalt,
    );
    expect(result).toMatchObject({ ok: true, verdict: 'VERIFIED', computedCrashPoint: round.crashPointCents, chainValid: true });
  });

  const sample = chain.rounds[3];
  if (sample === undefined) throw new Error('vector too short');
  const base = { seed: sample.seed, seedHash: sample.seedHash, crashPoint: sample.crashPointCents, houseEdgeBps: chain.houseEdgeBps, maxMultiplierCents: chain.maxMultiplierCents };

  it('fails explicitly on an altered seed', () => {
    const altered = `${base.seed.slice(0, -1)}${base.seed.endsWith('0') ? '1' : '0'}`;
    const result = explainRound({ ...base, seed: altered }, chain.publicSalt);
    expect(result).toMatchObject({ ok: true, verdict: 'FAILED', chainValid: false });
    expect(verdictLabel('FAILED')).toBe('Échec de la vérification');
  });

  it('fails when the published crash point is not the recomputed one, even if the chain holds', () => {
    const result = explainRound({ ...base, crashPoint: base.crashPoint + 1 }, chain.publicSalt);
    expect(result).toMatchObject({ ok: true, verdict: 'FAILED', chainValid: true, crashPointMatches: false });
  });

  it('uses the parameters published with the round, not constants (D-039)', () => {
    const result = explainRound({ ...base, houseEdgeBps: 0 }, chain.publicSalt);
    expect(result).toMatchObject({ ok: true, verdict: 'FAILED' });
  });

  it('never says « vérifiée » without a crash point to compare (D-052)', () => {
    const result = explainRound({ ...base, crashPoint: null }, chain.publicSalt);
    expect(result).toMatchObject({ ok: true, verdict: 'CHAIN_ONLY' });
    expect(verdictLabel('CHAIN_ONLY')).not.toContain('Manche vérifiée');
    expect(verdictLabel('VERIFIED')).toBe('Manche vérifiée');
  });

  it('reports malformed values instead of throwing', () => {
    expect(explainRound({ ...base, seed: 'xyz' }, chain.publicSalt)).toMatchObject({ ok: false });
  });
});
