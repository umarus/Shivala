import { createHash } from 'node:crypto';

import { deriveTxId } from '@shivala/protocol';
import { SET_BACKOFFICE_SCOPE_SQL } from '@shivala/db';
import { afterEach, describe, expect, it } from 'vitest';

import { recordOperatorRefusedCreditPayout } from '../ops-v2.js';
import { walletTxSettles } from '../testing/harness.js';
import type { TwoOperatorBench } from '../testing/two-operators.js';
import { EUR, JANE, JON, XOF, startTwoOperatorBench } from '../testing/two-operators.js';
import {
  ReportScopeError,
  buildExport,
  closeDueDays,
  createExport,
  issueMonthlyStatements,
  readExportFile,
  recordDayAdjustment,
  reportConsolidated,
  reportDays,
  reportMonthly,
  reportSummary,
  startReportsCloser,
  verifyClosedDays,
} from './index.js';

// J6-M4 — VALIDATION OF THE REPORTS ON A SET OF BETS WRITTEN BY HAND (PLAN §8 bis): every figure
// below is computed by hand in the comments, from BACKOFFICE.md §6, and compared to what the
// functions answer. Two operators: demo-xof (XOF, Africa/Abidjan, UTC+0) and demo-eur (EUR in
// cents, Europe/Paris, UTC+1 in winter). The rounds are dated by the engine's wall clock
// (engine double), the bets placed and settled by the real bets service on a real PostgreSQL,
// through the simulated wallets of the two operators.
//
// The set (house edge 300 bps unless said):
//  Round A — 2026-01-31 10:00Z -> crashes 10:01Z at 3.00x
//    Jon  10 000 F cashed 1.50x -> 15 000 | Jon 2 000 F lost
//    Jane 12,34 € cashed 1.37x -> 16,90 € (1 690) | Jane 0,05 € lost
//  Round B — 12:00Z -> VOIDED 12:01Z while running, with a cashout acquired before
//    Jon 4 000 F cashed 1.20x -> 4 800 (counted) | Ali 1 000 F refunded | Jane 2,50 € refunded
//  Round C — 22:58Z -> crashes 2026-01-31 23:02Z at 2.50x (Abidjan: Jan 31; Paris: Feb 1 00:02,
//    across midnight)
//    Jon 3 000 F lost | Jane 10,00 € cashed 2.00x -> 20,00 €, credit REFUSED, paid by hand later
//  Round D — 23:59Z (Jan 31) -> crashes 2026-02-01 00:01Z at 5.00x (across midnight in Abidjan),
//    house edge 200 bps
//    Jon 5 000 F cashed 1.10x -> 5 500 | Ali 700 F cashed 3.00x -> 2 100 | Jane 3,33 € lost

const T = (iso: string): number => Date.parse(iso);
const ALI = 'sim-ali';
const REFUSED = (code: string): string => JSON.stringify({ outcome: 'REFUSED', code });
const FAR = 400 * 86_400_000;

describe('J6-M4 — reports, closed days, statements, consolidation and exports on a set written by hand', () => {
  let bench: TwoOperatorBench;
  let clock = T('2026-01-31T10:00:00Z');
  afterEach(async () => {
    await bench.close();
  });

  /** Plays the four rounds of the set. Returns the bet of Jane whose credit is refused. */
  const playTheSet = async (): Promise<string> => {
    bench = await startTwoOperatorBench({ engineNowMs: () => clock, limitsValidFrom: '2025-01-01T00:00:00Z' });
    const { h, request, accepted } = bench;
    bench.simulated.operators.get(XOF)?.wallet.ledger.setBalance(ALI, 100_000);
    const at = (iso: string): void => {
      clock = T(iso);
    };
    const settle = async (): Promise<void> => {
      for (;;) {
        if ((await h.pool.query(`SELECT 1 FROM wallet_tx WHERE status = 'PENDING'`)).rowCount === 0) break;
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      await h.engine.settleRound();
    };

    // Round A
    at('2026-01-31T10:00:00Z');
    const a = await h.engine.openRound({ closesInMs: FAR });
    const a1 = accepted(await h.service.placeBetV2(request(XOF, JON, a, 10_000)));
    accepted(await h.service.placeBetV2(request(XOF, JON, a, 2_000, { slot: 2 })));
    const a3 = accepted(await h.service.placeBetV2(request(EUR, JANE, a, 1_234)));
    accepted(await h.service.placeBetV2(request(EUR, JANE, a, 5, { slot: 2 })));
    at('2026-01-31T10:00:30Z');
    await h.engine.startRound();
    await h.engine.decideCashout(a1, { multiplierCents: 150 });
    await h.engine.decideCashout(a3, { multiplierCents: 137 });
    at('2026-01-31T10:01:00Z');
    await h.engine.crashRound(300);
    await settle();

    // Round B: voided with a cashout acquired before the voiding (SPEC §8)
    at('2026-01-31T12:00:00Z');
    const b = await h.engine.openRound({ closesInMs: FAR });
    const b1 = accepted(await h.service.placeBetV2(request(XOF, JON, b, 4_000)));
    accepted(await h.service.placeBetV2(request(XOF, ALI, b, 1_000)));
    accepted(await h.service.placeBetV2(request(EUR, JANE, b, 250)));
    at('2026-01-31T12:00:30Z');
    await h.engine.startRound();
    await h.engine.decideCashout(b1, { multiplierCents: 120 });
    at('2026-01-31T12:01:00Z');
    await h.engine.voidRound('ENGINE_ABORT');
    await settle();

    // Round C: across midnight in Paris; the credit of Jane's gain is refused for good
    at('2026-01-31T22:58:00Z');
    const c = await h.engine.openRound({ closesInMs: FAR });
    accepted(await h.service.placeBetV2(request(XOF, JON, c, 3_000)));
    const c2 = accepted(await h.service.placeBetV2(request(EUR, JANE, c, 1_000)));
    bench.simulated.operators.get(EUR)?.wallet.injectFault({ call: 'credit', txId: deriveTxId(c2, 'CREDIT'), times: 50, fault: { kind: 'HTTP_ERROR', status: 200, effect: 'NOT_APPLIED', body: REFUSED('DEBIT_NOT_FOUND') } });
    at('2026-01-31T22:59:00Z');
    await h.engine.startRound();
    await h.engine.decideCashout(c2, { multiplierCents: 200 });
    await walletTxSettles(h, deriveTxId(c2, 'CREDIT'), 'REFUSED');
    at('2026-01-31T23:02:00Z');
    await h.engine.crashRound(250);
    await settle();

    // Round D: across midnight in Abidjan, house edge 200 bps
    at('2026-01-31T23:59:00Z');
    const d = await h.engine.openRound({ closesInMs: FAR, config: { houseEdgeBps: 200 } });
    const d1 = accepted(await h.service.placeBetV2(request(XOF, JON, d, 5_000)));
    const d2 = accepted(await h.service.placeBetV2(request(XOF, ALI, d, 700)));
    accepted(await h.service.placeBetV2(request(EUR, JANE, d, 333)));
    at('2026-01-31T23:59:30Z');
    await h.engine.startRound();
    await h.engine.decideCashout(d1, { multiplierCents: 110 });
    await h.engine.decideCashout(d2, { multiplierCents: 300 });
    at('2026-02-01T00:01:00Z');
    await h.engine.crashRound(500);
    await settle();
    return c2;
  };

  /** Closes the days through 2026-02-01 only: the database clock as on 2026-02-02 03:00Z. */
  const closeThroughFebruaryFirst = () => closeDueDays(bench.h.newServicePool(), { operatorIds: [XOF, EUR], clockAdvanceMs: T('2026-02-02T03:00:00Z') - Date.now() });

  it('days and summary per currency, closed days, recomputation, a payment after the close, an adjustment, consolidation, exports', async () => {
    const janeRefused = await playTheSet();
    const db = bench.h.newServicePool();
    const period = { operatorIds: [XOF, EUR], from: '2026-01-31', to: '2026-02-01' };

    // ------------------------------------------------------------ C2, open days (§6.2, §6.5)
    // XOF Jan 31 (A, B, C): turnover 10 000 + 2 000 + 4 000 + 3 000 = 19 000; payouts 15 000 + 4 800 = 19 800;
    //   GGR -800; refunds 1 000 (Ali); 4 counted bets; Jon only active; rounds A, B, C (B voided).
    // EUR Jan 31 (A, B): turnover 1 234 + 5 = 1 239; payouts 1 690; GGR -451; refunds 250; 2 bets; 2 rounds.
    // XOF Feb 1 (D): turnover 5 700; payouts 7 600; GGR -1 900; 2 bets; Jon and Ali; 1 round.
    // EUR Feb 1 (C at 00:02 Paris, D at 01:01 Paris): turnover 1 000 + 333 = 1 333; payouts 2 000 (refused, still counted); GGR -667; 2 rounds.
    const open = await reportDays(db, { ...period, cursor: null, limit: 100 });
    expect(open.nextCursor).toBeNull();
    expect(open.items.map((day) => [day.operatorId, day.day, day.state, day.currency, day.turnover, day.payouts, day.ggr, day.refunds, day.betCount, day.roundCount, day.activePlayers])).toEqual([
      [XOF, '2026-01-31', 'OPEN', 'XOF', 19_000, 19_800, -800, 1_000, 4, 3, 1],
      [EUR, '2026-01-31', 'OPEN', 'EUR', 1_239, 1_690, -451, 250, 2, 2, 1],
      [XOF, '2026-02-01', 'OPEN', 'XOF', 5_700, 7_600, -1_900, 0, 2, 1, 2],
      [EUR, '2026-02-01', 'OPEN', 'EUR', 1_333, 2_000, -667, 0, 2, 2, 1],
    ].sort((x, y) => String(x[1]).localeCompare(String(y[1])) || String(x[0]).localeCompare(String(y[0]))));
    const page = await reportDays(db, { ...period, cursor: null, limit: 3 });
    expect([page.items.length, page.nextCursor]).toEqual([3, '3']);
    expect((await reportDays(db, { ...period, cursor: '3', limit: 3 })).items).toHaveLength(1);

    // ------------------------------------------------------------ C1, one group per currency, never summed
    // XOF: turnover 24 700; payouts 27 400; GGR -2 700; hold ⌊-2 700 x 10 000 / 24 700⌋ = ⌊-1 093.1⌋ = -1 094;
    //   RTP ⌊27 400 x 10 000 / 24 700⌋ = 11 093; theoretical ⌊(19 000 x 300 + 5 700 x 200) / 24 700⌋ = ⌊276.9⌋ = 276;
    //   refunds 1 000; rounds A, B, C, D (4), voided 1; players Jon, Ali (2); 6 bets; largest 15 000.
    // EUR: turnover 2 572; payouts 3 690; GGR -1 118; hold ⌊-11 180 000 / 2 572⌋ = ⌊-4 346.8⌋ = -4 347;
    //   RTP ⌊36 900 000 / 2 572⌋ = 14 346; theoretical ⌊(2 239 x 300 + 333 x 200) / 2 572⌋ = ⌊287.0⌋ = 287;
    //   refunds 250; 4 rounds, 1 voided; 1 player; 4 bets; largest 2 000.
    const summary = await reportSummary(db, period);
    expect(summary.groups).toEqual([
      { currency: 'EUR', operatorIds: [EUR], from: period.from, to: period.to, provisional: true, turnover: 2_572, betCount: 4, payouts: 3_690, ggr: -1_118, holdBps: -4_347, rtpBps: 14_346, theoreticalHoldBps: 287, refunds: 250, roundCount: 4, voidedRoundCount: 1, activePlayers: 1, largestPayout: 2_000 },
      { currency: 'XOF', operatorIds: [XOF], from: period.from, to: period.to, provisional: true, turnover: 24_700, betCount: 6, payouts: 27_400, ggr: -2_700, holdBps: -1_094, rtpBps: 11_093, theoreticalHoldBps: 276, refunds: 1_000, roundCount: 4, voidedRoundCount: 1, activePlayers: 2, largestPayout: 15_000 },
    ]);
    // One day, one operator: EUR Feb 1 — hold ⌊-6 670 000 / 1 333⌋ = ⌊-5 003.7⌋ = -5 004; theoretical ⌊(300 000 + 66 600) / 1 333⌋ = 275.
    expect((await reportSummary(db, { operatorIds: [EUR], from: '2026-02-01', to: '2026-02-01' })).groups).toMatchObject([{ ggr: -667, holdBps: -5_004, rtpBps: 15_003, theoreticalHoldBps: 275 }]);

    // ------------------------------------------------------------ §6.6 closing, 2 hours after the end of the day
    expect(await closeThroughFebruaryFirst()).toHaveLength(4);
    expect(await closeThroughFebruaryFirst()).toEqual([]);
    const closed = await reportDays(db, { ...period, cursor: null, limit: 100 });
    expect(closed.items.map((day) => [day.operatorId, day.day, day.state, day.ggr])).toEqual(open.items.map((day) => [day.operatorId, day.day, 'CLOSED', day.ggr]));
    for (const day of closed.items) expect(day.closeFingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect((await bench.h.pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE action = 'accounting_day.closed'`)).rows).toEqual([{ n: 4 }]);
    expect((await reportSummary(db, period)).groups.map((group) => group.provisional)).toEqual([false, false]);
    // A closed day recomputed from the bets gives the same figures.
    expect(await verifyClosedDays(db, [XOF, EUR], period.from, period.to)).toEqual([]);

    // The refused gain is paid by hand AFTER the close: the GGR does not change (§6.2, §6.6).
    expect(await recordOperatorRefusedCreditPayout(db, { operatorId: EUR, betId: janeRefused, paymentReference: 'PAY-0001', recordedBy: 'u-cs-1' })).toMatchObject({ outcome: 'RECORDED' });
    expect(await verifyClosedDays(db, [XOF, EUR], period.from, period.to)).toEqual([]);
    expect((await reportDays(db, { operatorIds: [EUR], from: '2026-02-01', to: '2026-02-01', cursor: null, limit: 1 })).items).toMatchObject([{ state: 'CLOSED', payouts: 2_000, ggr: -667 }]);
    // A correction is a dated adjustment attached to the day, never a rewrite.
    await recordDayAdjustment(db, { operatorId: XOF, day: '2026-01-31', ggrDelta: -100, reason: 'test J6-M4: correction', recordedBy: 'u-fin-1', changeRequestId: null });
    expect((await reportDays(db, { operatorIds: [XOF], from: '2026-01-31', to: '2026-01-31', cursor: null, limit: 1 })).items).toMatchObject([{ state: 'CLOSED_WITH_ADJUSTMENT', ggr: -800 }]);
    await expect(bench.h.pool.query(`UPDATE accounting_days SET ggr = 0 WHERE operator_id = $1`, [XOF])).rejects.toThrow();

    // Monthly statement of January for demo-xof: one closed day out of 31, provisional; GGR -800 - 100 = -900, nothing to the platform.
    expect((await reportMonthly(db, { operatorIds: [XOF], month: '2026-01' })).statements).toEqual([
      { operatorId: XOF, month: '2026-01', currency: 'XOF', provisional: true, ggr: -900, carriedLossIn: 0, net: -900, base: 0, carriedLossOut: 900, feeRateBps: 0, platformShare: 0 },
    ]);

    // ------------------------------------------------------------ D-115, indicative consolidation
    await bench.h.pool.query(
      `INSERT INTO fx_rates (from_currency, to_currency, rate, effective_date, recorded_by) VALUES ('EUR', 'XOF', '655.957', '2026-01-01', 'u-fin-1'), ('EUR', 'XOF', '650', '2026-02-01', 'u-fin-1')`,
    );
    // EUR Jan 31: -451 cents x 6.55957 = -2 958.4 -> -2 959 F (rounded down); Feb 1: -667 x 6.50 = -4 335.5 -> -4 336 F, at the rate of THAT day.
    expect((await reportConsolidated(db, { ...period, referenceCurrency: 'XOF' })).ggr).toEqual([
      { indicative: true, source: { currency: 'EUR', amount: -451 }, converted: { currency: 'XOF', amount: -2_959, rate: '655.957', rateDate: '2026-01-01' } },
      { indicative: true, source: { currency: 'XOF', amount: -800 }, converted: { currency: 'XOF', amount: -800, rate: '1', rateDate: '2026-01-31' } },
      { indicative: true, source: { currency: 'EUR', amount: -667 }, converted: { currency: 'XOF', amount: -4_336, rate: '650', rateDate: '2026-02-01' } },
      { indicative: true, source: { currency: 'XOF', amount: -1_900 }, converted: { currency: 'XOF', amount: -1_900, rate: '1', rateDate: '2026-02-01' } },
    ]);
    // No rate XOF -> EUR typed: the francs have no converted figure, never a guessed one.
    expect((await reportConsolidated(db, { ...period, referenceCurrency: 'EUR' })).ggr.filter((line) => line.source.currency === 'XOF').map((line) => line.converted)).toEqual([null, null]);

    // ------------------------------------------------------------ C5, exports
    const days = (await buildExport(db, { kind: 'DAYS', ...period, referenceCurrency: null })).content.toString('utf8').split('\n');
    expect(days[0]).toBe('operator_id;day;time_zone;currency;state;turnover_minor;turnover;payouts_minor;payouts;ggr_minor;ggr;refunds_minor;refunds;adjustments_ggr_minor;adjustments_ggr;bet_count;round_count;active_players;close_fingerprint;audit_chain_head');
    expect(days.slice(1, -1).map((row) => row.split(';').slice(0, 18).join(';'))).toEqual([
      'demo-eur;2026-01-31;Europe/Paris;EUR;CLOSED;1239;12.39;1690;16.90;-451;-4.51;250;2.50;0;0.00;2;2;1',
      'demo-eur;2026-02-01;Europe/Paris;EUR;CLOSED;1333;13.33;2000;20.00;-667;-6.67;0;0.00;0;0.00;2;2;1',
      'demo-xof;2026-01-31;Africa/Abidjan;XOF;CLOSED_WITH_ADJUSTMENT;19000;19000;19800;19800;-800;-800;1000;1000;-100;-100;4;3;1',
      'demo-xof;2026-02-01;Africa/Abidjan;XOF;CLOSED;5700;5700;7600;7600;-1900;-1900;0;0;0;0;2;1;2',
    ]);
    expect(days.at(-1)).toBe('');
    const bets = (await buildExport(db, { kind: 'BET_DETAILS', ...period, referenceCurrency: null })).content.toString('utf8').trim().split('\n').slice(1);
    // Ten counted bets (Ali's and Jane's refunds are not counted); Jane's refused gain paid by hand shows its payment.
    expect(bets).toHaveLength(10);
    expect(bets.filter((row) => row.includes(';EUR;'))).toHaveLength(4);
    expect(bets.find((row) => row.includes(';1000;10.00;') && row.includes(';2000;20.00;'))).toMatch(/;CASHED;.*;SUCCEEDED;REFUSED;;20\d\d-/);
    const consolidatedCsv = (await buildExport(db, { kind: 'CONSOLIDATED', ...period, referenceCurrency: 'XOF' })).content.toString('utf8').trim().split('\n');
    expect(consolidatedCsv.slice(1)).toEqual([
      'demo-eur;2026-01-31;EUR;-451;-4.51;XOF;-2959;-2959;655.957;2026-01-01;indicative',
      'demo-eur;2026-02-01;EUR;-667;-6.67;XOF;-4336;-4336;650;2026-02-01;indicative',
      'demo-xof;2026-01-31;XOF;-800;-800;XOF;-800;-800;1;2026-01-31;indicative',
      'demo-xof;2026-02-01;XOF;-1900;-1900;XOF;-1900;-1900;1;2026-02-01;indicative',
    ]);

    // An export replayed gives the same file and the same fingerprint; the database checks the fingerprint.
    const request = { kind: 'DAYS' as const, ...period, referenceCurrency: null, requestedBy: 'u-fin-1' };
    const first = await createExport(db, { ...request, exportId: 'exp-0001' });
    const again = await createExport(db, { ...request, exportId: 'exp-0002' });
    expect(first).toMatchObject({ exportId: 'exp-0001', kind: 'DAYS', state: 'READY', downloadPath: '/bo/v1/exports/exp-0001/file' });
    expect(again.sha256).toBe(first.sha256);
    expect(await createExport(db, { ...request, exportId: 'exp-0001' })).toEqual(first);
    const file = await readExportFile(db, 'exp-0001');
    expect(createHash('sha256').update(file?.content ?? Buffer.alloc(0)).digest('hex')).toBe(first.sha256);
    expect(file?.content.toString('utf8')).toBe(days.join('\n'));
    const { rows } = await bench.h.pool.query<{ ttl: string }>(`SELECT extract(epoch FROM link_expires_at - ready_at)::int::text AS ttl FROM exports WHERE id = 'exp-0001'`);
    expect(rows).toEqual([{ ttl: '86400' }]);
    await expect(bench.h.pool.query(`INSERT INTO exports (id, kind, parameters, requested_by) VALUES ('exp-bad', 'DAYS', '{}', 'u-fin-1')`)).resolves.toBeDefined();
    await expect(bench.h.pool.query(`INSERT INTO export_files (export_id, operator_id, content, sha256, byte_length) VALUES ('exp-bad', NULL, '\\x41', repeat('0', 64), 1)`)).rejects.toThrow(/export_files_sha256/);
    await expect(bench.h.pool.query(`UPDATE export_files SET content = '\\x41' WHERE export_id = 'exp-0001'`)).rejects.toThrow();
  });

  it('the wall between operators: under the role of the back-office scoped to demo-eur, demo-xof does not exist for the reports', async () => {
    await playTheSet();
    const client = await bench.h.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE shivala_backoffice');
      await client.query(SET_BACKOFFICE_SCOPE_SQL, [EUR]);
      expect((await reportSummary(client, { operatorIds: [EUR], from: '2026-01-31', to: '2026-02-01' })).groups).toMatchObject([{ currency: 'EUR', ggr: -1_118 }]);
      await expect(reportSummary(client, { operatorIds: [XOF], from: '2026-01-31', to: '2026-02-01' })).rejects.toBeInstanceOf(ReportScopeError);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  });
});

describe('J6-M4 — monthly statement with the loss carried over three months (D-117)', () => {
  let bench: TwoOperatorBench;
  afterEach(async () => {
    await bench.close();
  });

  it('positive, negative, positive: the report and the share of the platform computed by hand', async () => {
    bench = await startTwoOperatorBench();
    const { pool } = bench.h;
    const USD = 'demo-usd';
    await pool.query(`INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id, status, demonstration) VALUES ($1, 'Démonstration USD', 'DEMONSTRATION - FICTITIOUS', 'US', 'USD', 'UTC', 'main', 'TEST', true)`, [USD]);
    // The closed days of October to December 2025, written by hand (cents): every day closed, four with figures.
    const figures: Record<string, [number, number]> = { '2025-10-01': [160_000, 100_000], '2025-10-02': [40_000, 0], '2025-11-10': [50_000, 300_000], '2025-12-05': [500_000, 100_000] };
    for (let time = Date.parse('2025-10-01T00:00:00Z'); time <= Date.parse('2025-12-31T00:00:00Z'); time += 86_400_000) {
      const day = new Date(time).toISOString().slice(0, 10);
      const [turnover, payouts] = figures[day] ?? [0, 0];
      await pool.query(
        `INSERT INTO accounting_days (operator_id, day, time_zone, currency, turnover, payouts, ggr, refunds, bet_count, round_count, active_players, close_fingerprint, audit_chain_head)
         VALUES ($1, $2, 'UTC', 'USD', $3, $4, $5, 0, 0, 0, 0, repeat('a', 64), repeat('b', 64))`,
        [USD, day, turnover, payouts, turnover - payouts],
      );
    }
    // 15 % of the platform from October, 20 % from December (D-117).
    await pool.query(`INSERT INTO operator_fee_rates (operator_id, from_month, fee_rate_bps, recorded_by) VALUES ($1, '2025-10', 1500, 'u-fin-1'), ($1, '2025-12', 2000, 'u-fin-1')`, [USD]);

    // October: GGR 60 000 + 40 000 = 100 000; nothing carried; base 100 000; share ⌊100 000 x 1 500 / 10 000⌋ = 15 000.
    // November: GGR 50 000 - 300 000 = -250 000; net -250 000; base 0; carried out 250 000; share 0.
    // December: GGR 400 000; carried in 250 000; net 150 000; base 150 000; share ⌊150 000 x 2 000 / 10 000⌋ = 30 000.
    const expected = [
      { operatorId: USD, month: '2025-10', currency: 'USD', provisional: false, ggr: 100_000, carriedLossIn: 0, net: 100_000, base: 100_000, carriedLossOut: 0, feeRateBps: 1_500, platformShare: 15_000 },
      { operatorId: USD, month: '2025-11', currency: 'USD', provisional: false, ggr: -250_000, carriedLossIn: 0, net: -250_000, base: 0, carriedLossOut: 250_000, feeRateBps: 1_500, platformShare: 0 },
      { operatorId: USD, month: '2025-12', currency: 'USD', provisional: false, ggr: 400_000, carriedLossIn: 250_000, net: 150_000, base: 150_000, carriedLossOut: 0, feeRateBps: 2_000, platformShare: 30_000 },
    ];
    const db = bench.h.newServicePool();
    expect(await issueMonthlyStatements(db, { operatorIds: [USD] })).toEqual(expected);
    expect(await issueMonthlyStatements(db, { operatorIds: [USD] })).toEqual([]);
    for (const statement of expected) expect((await reportMonthly(db, { operatorIds: [USD], month: statement.month })).statements).toEqual([statement]);
    // Written once, the database refuses any other arithmetic and any rewrite.
    await expect(pool.query(`UPDATE monthly_statements SET platform_share = 0 WHERE operator_id = $1`, [USD])).rejects.toThrow();
    const csv = (await buildExport(db, { kind: 'MONTHLY_STATEMENTS', operatorIds: [USD], from: '2025-10-01', to: '2025-12-31', referenceCurrency: null })).content.toString('utf8').trim().split('\n');
    expect(csv).toEqual([
      'operator_id;month;currency;provisional;ggr_minor;ggr;carried_loss_in_minor;carried_loss_in;net_minor;net;base_minor;base;carried_loss_out_minor;carried_loss_out;fee_rate_bps;platform_share_minor;platform_share',
      'demo-usd;2025-10;USD;false;100000;1000.00;0;0.00;100000;1000.00;100000;1000.00;0;0.00;1500;15000;150.00',
      'demo-usd;2025-11;USD;false;-250000;-2500.00;0;0.00;-250000;-2500.00;0;0.00;250000;2500.00;1500;0;0.00',
      'demo-usd;2025-12;USD;false;400000;4000.00;250000;2500.00;150000;1500.00;150000;1500.00;0;0.00;2000;30000;300.00',
    ]);

    // The closer of the process: one turn closes every day due since the last closed one and issues the complete months.
    const issued: string[] = [];
    const mismatches: unknown[] = [];
    const errors: unknown[] = [];
    const stop = startReportsCloser({ db, intervalMs: 3_600_000, onIssued: ({ operatorId, month }) => operatorId === USD && issued.push(month), onMismatch: (mismatch) => mismatches.push(mismatch), onError: (error) => errors.push(error) });
    await stop();
    expect(errors).toEqual([]);
    expect(issued[0]).toBe('2026-01');
    expect(issued).not.toContain('2025-12');
    expect((await reportMonthly(db, { operatorIds: [USD], month: '2026-01' })).statements).toMatchObject([{ provisional: false, ggr: 0, carriedLossIn: 0, platformShare: 0 }]);
    expect(mismatches).toEqual([]);
  });
});
