import { BETS_INTERNAL_API } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { BetsService, DEFAULT_BETS_SETTINGS, OutcomeUnknownError, STREAM_PAYLOAD_FIELD, VERSION, createBetsHttpServer } from './index.js';

describe('@shivala/bets', () => {
  it('exposes a version string', () => {
    expect(VERSION).toBe('0.0.0');
  });

  it('exports the service, its HTTP server and the error that means "outcome unknown"', () => {
    expect(typeof BetsService).toBe('function');
    expect(typeof createBetsHttpServer).toBe('function');
    expect(new OutcomeUnknownError('x')).toMatchObject({ name: 'OutcomeUnknownError' });
  });

  it('fixes the two thresholds D-064 leaves to J2-M3: re-emission every 2 s (S-4), alert after 30 s (S-7)', () => {
    expect(DEFAULT_BETS_SETTINGS.resubmitAfterMs).toBe(2_000);
    expect(DEFAULT_BETS_SETTINGS.submissionUnansweredAlertMs).toBe(30_000);
    // W-2: a rollback never leaves before the longest debit attempt of another replica is over.
    expect(DEFAULT_BETS_SETTINGS.debitAttemptBoundMs).toBeGreaterThan(1_500);
  });

  it('fixes the thresholds left to J2-M4: ENGINE_EVENT_GAP after 5 s (O-9), bets.round_closed written again every second (D-025)', () => {
    expect(DEFAULT_BETS_SETTINGS.engineEventGapAlertMs).toBe(5_000);
    expect(DEFAULT_BETS_SETTINGS.roundClosedResendAfterMs).toBe(1_000);
    // `null`: the creditAlertAfterMs of the configuration the round ran with (game_config).
    expect(DEFAULT_BETS_SETTINGS.creditAlertAfterMs).toBeNull();
    expect(STREAM_PAYLOAD_FIELD).toBe('payload');
  });

  it('registers the routes of J2-M3 and J2-M4 and leaves drawParameterSchedule to J2-M5', async () => {
    const app = createBetsHttpServer({} as BetsService);
    await app.ready();
    const routes = app.printRoutes({ commonPrefix: false });
    for (const route of [BETS_INTERNAL_API.placeBet, BETS_INTERNAL_API.cancelBet, BETS_INTERNAL_API.playerState, BETS_INTERNAL_API.recentRounds, BETS_INTERNAL_API.voidedRounds]) {
      expect(routes).toContain(route.path);
    }
    expect(routes).not.toContain(BETS_INTERNAL_API.drawParameterSchedule.path);
    await app.close();
  });
});
