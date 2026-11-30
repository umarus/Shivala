import { BETS_INTERNAL_API } from '@shivala/protocol';
import { describe, expect, it } from 'vitest';

import { BetsService, DEFAULT_BETS_SETTINGS, OutcomeUnknownError, VERSION, createBetsHttpServer } from './index.js';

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

  it('registers the three routes of J2-M3 and leaves the three others to later tasks', async () => {
    const app = createBetsHttpServer({} as BetsService);
    await app.ready();
    const routes = app.printRoutes({ commonPrefix: false });
    for (const route of [BETS_INTERNAL_API.placeBet, BETS_INTERNAL_API.cancelBet, BETS_INTERNAL_API.playerState]) expect(routes).toContain(route.path);
    for (const route of [BETS_INTERNAL_API.recentRounds, BETS_INTERNAL_API.voidedRounds, BETS_INTERNAL_API.drawParameterSchedule]) expect(routes).not.toContain(route.path);
    await app.close();
  });
});
