import { JON_DO_DEMO_ACCOUNT } from '@shivala/protocol/simulated';
import { parseServerMessage } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { createFeedNameMasker, maskDisplayName } from './feed.js';
import { feedBetMessage } from './publications.js';

describe('masked nickname of the public feed (R-8, PROVISIONAL: three first characters then ***)', () => {
  it('shows the first three characters of the nickname, then ***', () => {
    expect(maskDisplayName('Jon Do', 3)).toBe('Jon***');
    expect(maskDisplayName('Aminata', 3)).toBe('Ami***');
  });

  it('shows what a shorter nickname has, and never an empty name', () => {
    expect(maskDisplayName('Al', 3)).toBe('Al***');
    expect(maskDisplayName('   ', 3)).toBeNull();
    expect(maskDisplayName('', 3)).toBeNull();
  });

  it('is tunable, counts by code point, and refuses to show nothing', () => {
    expect(maskDisplayName('Jon Do', 1)).toBe('J***');
    expect(maskDisplayName('𝒥on Do', 2)).toBe('𝒥o***');
    expect(() => maskDisplayName('Jon Do', 0)).toThrow(RangeError);
  });

  it('a player without a nickname has no public name: the playerId is never a fallback', () => {
    const mask = createFeedNameMasker({ [JON_DO_DEMO_ACCOUNT.playerId]: JON_DO_DEMO_ACCOUNT.displayName }, 3);
    expect(mask('sim-jon-do')).toBe('Jon***');
    expect(mask('player-unknown')).toBeNull();
  });

  it('feed.bet built with the masked name is a valid message of the client protocol and carries no playerId', () => {
    const message = feedBetMessage({ roundId: 'round-000001', amount: 10_000 }, 'Jon***');
    expect(parseServerMessage(message)).toMatchObject({ ok: true });
    expect(message).toEqual({ type: 'feed.bet', roundId: 'round-000001', player: 'Jon***', amount: 10_000 });
    expect(JSON.stringify(message)).not.toContain('sim-jon-do');
  });
});
