import { ROUND_SNAPSHOT_EXAMPLES, SERVER_MESSAGE_EXAMPLES, STATE_SYNC_EXAMPLES, TEST_OPERATOR_GAME_CONFIGS, parseServerMessage, protocolV8, toOperatorPublicConfig } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { readRoomEnvelope, toVersion7, upgradeLegacyEnvelope, upgradeLegacySnapshot } from './versions.js';

// J6-Y1 — the translations at the edges of the gateway: what the single-operator engine and
// bets service publish, as version 8; what a version 7 client reads of a version 8 message.
// Renaming and copying only.

const XOF_LIMITS = toOperatorPublicConfig(TEST_OPERATOR_GAME_CONFIGS['demo-xof']);
const V8 = protocolV8.SERVER_MESSAGE_EXAMPLES;

describe('from the single-operator neighbours to version 8', () => {
  it('the round snapshot of the single-operator engine becomes the room snapshot, its limits apart (they are the operator\'s)', () => {
    const upgraded = upgradeLegacySnapshot(ROUND_SNAPSHOT_EXAMPLES.RUNNING);
    expect(upgraded?.snapshot).toMatchObject({ roomId: 'main', state: 'RUNNING', publicConfig: { growthRatePerMs: ROUND_SNAPSHOT_EXAMPLES.RUNNING.publicConfig.growthRatePerMs } });
    expect(Object.keys(upgraded?.snapshot.publicConfig ?? {})).toEqual(['growthRatePerMs']);
    const { growthRatePerMs: _growth, ...limits } = ROUND_SNAPSHOT_EXAMPLES.RUNNING.publicConfig;
    expect(upgraded?.limits).toEqual({ currency: 'XOF', ...limits });
    expect(upgradeLegacySnapshot({ ...ROUND_SNAPSHOT_EXAMPLES.RUNNING, crashPointCents: 250 })).toBeNull();
  });

  it('an envelope of the single-operator broadcast: the player becomes a player of the default operator, the feed gets its currency (XOF), round.betting loses its limits', () => {
    const toPlayer = upgradeLegacyEnvelope({ audience: { kind: 'PLAYER', playerId: 'p-1' }, message: SERVER_MESSAGE_EXAMPLES['bet.cashed'] }, 'demo-xof');
    expect(toPlayer).toEqual({ envelope: { audience: { kind: 'PLAYER', operatorId: 'demo-xof', playerId: 'p-1' }, message: SERVER_MESSAGE_EXAMPLES['bet.cashed'] } });
    const feed = upgradeLegacyEnvelope({ audience: { kind: 'ALL' }, message: SERVER_MESSAGE_EXAMPLES['feed.cashout'] }, 'demo-xof');
    expect('envelope' in feed && feed.envelope.message).toEqual({ ...SERVER_MESSAGE_EXAMPLES['feed.cashout'], currency: 'XOF' });
    const betting = upgradeLegacyEnvelope({ audience: { kind: 'ALL' }, message: SERVER_MESSAGE_EXAMPLES['round.betting'] }, 'demo-xof');
    expect('envelope' in betting && betting.envelope.message).toMatchObject({ type: 'round.betting', publicConfig: { growthRatePerMs: SERVER_MESSAGE_EXAMPLES['round.betting'].publicConfig.growthRatePerMs } });
    expect('limits' in betting && betting.limits).toEqual({ currency: 'XOF', minBet: 100, maxBet: 100_000, maxPayoutPerBet: 5_000_000 });
    // A version 8 message on the single-operator channel, an envelope of the room on it: refused.
    expect('invalid' in upgradeLegacyEnvelope({ audience: { kind: 'ALL' }, message: V8['feed.bet'] }, 'demo-xof')).toBe(true);
    expect('invalid' in upgradeLegacyEnvelope({ audience: { kind: 'OPERATOR', operatorId: 'demo-xof' }, message: V8['game.state'] }, 'demo-xof')).toBe(true);
  });

  it('an envelope of the room is read as it is; a version 7 message or a single-operator audience there is refused', () => {
    expect(readRoomEnvelope({ audience: { kind: 'OPERATOR', operatorId: 'demo-eur' }, message: V8['game.state'] })).toEqual({ envelope: { audience: { kind: 'OPERATOR', operatorId: 'demo-eur' }, message: V8['game.state'] } });
    expect('invalid' in readRoomEnvelope({ audience: { kind: 'ALL' }, message: SERVER_MESSAGE_EXAMPLES['feed.bet'] })).toBe(true);
    expect('invalid' in readRoomEnvelope({ audience: { kind: 'PLAYER', playerId: 'p-1' }, message: V8['bet.cashed'] })).toBe(true);
  });
});

describe('from version 8 to a version 7 client (the default operator, in XOF)', () => {
  it('round.betting and state.sync get the limits of the operator back into publicConfig; state.sync announces version 7 and loses the fields of version 8', () => {
    const betting = toVersion7(V8['round.betting'], XOF_LIMITS);
    expect(betting).toEqual({ ...V8['round.betting'], publicConfig: { growthRatePerMs: V8['round.betting'].publicConfig.growthRatePerMs, minBet: 100, maxBet: 100_000, maxPayoutPerBet: 5_000_000 } });
    expect(parseServerMessage(betting).ok).toBe(true);
    expect(toVersion7(V8['round.betting'], null)).toBeNull();
    const sync = toVersion7(protocolV8.STATE_SYNC_XOF_SUSPENDED_EXAMPLE, XOF_LIMITS);
    expect(sync).toEqual({ ...STATE_SYNC_EXAMPLES.NO_ROUND, serverTime: protocolV8.STATE_SYNC_XOF_SUSPENDED_EXAMPLE.serverTime, balance: 5_000_000 });
    // A session in cents has no version 7 form.
    expect(toVersion7(V8['state.sync'], XOF_LIMITS)).toBeNull();
  });

  it('the feed in francs loses its currency, the feed in another currency is not sent, game.state is not sent, the two codes of the platform read SERVICE_UNAVAILABLE', () => {
    const { currency: _currency, ...francs } = V8['feed.bet'];
    expect(toVersion7(V8['feed.bet'], XOF_LIMITS)).toEqual(francs);
    expect(toVersion7(V8['feed.cashout'], XOF_LIMITS)).toBeNull();
    expect(toVersion7(V8['game.state'], XOF_LIMITS)).toBeNull();
    expect(toVersion7(V8['bet.rejected'], XOF_LIMITS)).toEqual({ ...V8['bet.rejected'], code: 'SERVICE_UNAVAILABLE' });
    expect(toVersion7(V8.error, XOF_LIMITS)).toEqual({ ...V8.error, code: 'SERVICE_UNAVAILABLE' });
    // Every message whose form did not change is the same.
    for (const type of ['round.started', 'round.crashed', 'bet.cashed', 'balance.updated', 'history.rounds', 'parameters.schedule'] as const) expect(toVersion7(V8[type], XOF_LIMITS), type).toEqual(V8[type]);
  });
});
