import type { EngineEvent } from '@shivala/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { createTestPrng } from '../fairness/prng.js';
import { QUIET_SERVER_WAIT_MS, FAST_CONFIG, startBench } from './bench.js';
import type { Bench } from './bench.js';
import { Player } from './play.js';
import { checkBooks } from './verify.js';

/**
 * J2-S1 (g) — the ordering rule of the engine events (D-058, O-1 to O-9) on the REAL bets
 * service. In J1 the tester checked the rule on a model (`contracts/event-order.test.ts`);
 * here the real engine plays random rounds and the test is the only carrier of its events:
 * the two bets services never read the stream. Each batch of events is handed over SHUFFLED,
 * with DUPLICATES, events AHEAD of the cursor and events long applied, in PARALLEL, to two
 * instances that share the database.
 *
 * Expected: exactly the result the engine order gives — the same books as the conservation
 * test, to the franc: no gain lost, no bet the engine played refunded, nothing applied twice.
 */

const ROUNDS = Number(process.env['SHIVALA_S1_ORDER_ROUNDS'] ?? '30');
const SEED = Number(process.env['SHIVALA_S1_SEED'] ?? '20261130');
const PLAYERS = ['s1-awa', 's1-binta', 's1-cheikh', 's1-dior'] as const;
const START_BALANCE = 1_000_000_000;
const CONFIG = Object.freeze({ ...FAST_CONFIG, maxBet: 20_000, maxPayoutPerBet: 50_000, maxMultiplierCents: 2_000, maxRoundExposure: 300_000 });

describe('J2-S1 (g) — engine events delivered out of order, in double and in parallel to two real bets services (D-058)', () => {
  let bench: Bench | null = null;

  afterEach(async () => {
    await bench?.close();
    bench = null;
  });

  it(`${String(ROUNDS)} random rounds whose events reach the bets services shuffled and duplicated: same books as in the engine order`, async () => {
    const start = Object.fromEntries(PLAYERS.map((player) => [player, START_BALANCE]));
    bench = await startBench({ config: CONFIG, players: start, chainLabel: `order-${String(SEED)}`, chainLength: ROUNDS + 8, betsNodes: 2, readers: false });
    const b = bench;
    const prng = createTestPrng(SEED ^ 0x0d58);
    const draw = (): number => prng.nextUint32() / 0x1_0000_0000;
    const dispositions: Record<string, number> = {};
    const failures: string[] = [];
    let deliveries = 0;
    let appliedSeq = 0;
    let delivering: Promise<void> | null = null;

    const deliverOnce = async (): Promise<void> => {
      const events: EngineEvent[] = b.tap.engineEvents.map((entry) => entry.value);
      for (let pass = 0; pass < 60 && appliedSeq < events.length; pass += 1) {
        // From a few positions already applied (duplicates) to the newest (ahead of the cursor).
        const from = Math.max(0, appliedSeq - 6);
        const batch = events.slice(from);
        // One event in three is handed over twice.
        const copies = [...batch, ...batch.filter(() => draw() < 0.33)];
        // Shuffled (Fisher-Yates on the deterministic generator).
        for (let at = copies.length - 1; at > 0; at -= 1) {
          const other = Math.floor(draw() * (at + 1));
          const held = copies[at];
          const swapped = copies[other];
          if (held !== undefined && swapped !== undefined) {
            copies[at] = swapped;
            copies[other] = held;
          }
        }
        await Promise.all(
          copies.map(async (event) => {
            const node = b.nodes[Math.floor(draw() * b.nodes.length)];
            if (node === undefined) {
              return;
            }
            deliveries += 1;
            try {
              const application = await node.service.applyEngineEvent(event);
              dispositions[application.disposition] = (dispositions[application.disposition] ?? 0) + 1;
              if (application.anomaly) {
                failures.push(`anomaly on ${event.type} seq ${String(event.seq)}`);
              }
            } catch (error) {
              // A serialization conflict between the two instances is retried by the next pass.
              dispositions['THROWN'] = (dispositions['THROWN'] ?? 0) + 1;
              if (!(error instanceof Error)) {
                failures.push('a non-error was thrown');
              }
            }
          }),
        );
        const cursor = await b.pool.query<{ last_seq: string }>(`SELECT last_seq FROM engine_event_cursor`);
        appliedSeq = Number(cursor.rows[0]?.last_seq ?? 0);
      }
    };
    b.courier = async () => {
      // One delivery at a time; a call that arrives meanwhile waits for it and runs its own.
      while (delivering !== null) {
        await delivering;
      }
      delivering = deliverOnce().finally(() => {
        delivering = null;
      });
      await delivering;
    };

    const player = new Player(b, { players: PLAYERS, prng: createTestPrng(SEED), voidProbability: 0.1 });
    for (let round = 0; round < ROUNDS; round += 1) {
      await player.playRound();
    }
    await b.noPendingMovement(60_000);
    await b.pump();

    const check = await checkBooks(b, player, start, CONFIG);
    process.stderr.write(`[J2-S1 event order] ${JSON.stringify({ seed: SEED, ...player.stats, engineEvents: b.tap.engineEvents.length, deliveries, dispositions, appliedSeq, alerts: check.alerts })}\n`);
    expect(check.problems).toEqual([]);
    expect(failures).toEqual([]);
    // Every position was applied once, in order, whatever the order of arrival.
    expect(appliedSeq).toBe(b.tap.engineEvents.length);
    const positions = await b.pool.query<{ n: number; lo: string; hi: string }>(`SELECT count(*)::int AS n, min(seq) AS lo, max(seq) AS hi FROM engine_events_applied`);
    expect(positions.rows[0]).toMatchObject({ n: b.tap.engineEvents.length, lo: '1', hi: String(b.tap.engineEvents.length) });
    // The disorder was real: events arrived early, and events arrived again.
    expect(deliveries).toBeGreaterThan(b.tap.engineEvents.length * 2);
    expect(Object.keys(dispositions).length).toBeGreaterThanOrEqual(3);
    // No alert says a round was lost or an event conflicted: duplicates are duplicates.
    expect(Object.keys(check.alerts).filter((code) => code !== 'ROUND_VOIDED')).toEqual([]);
  }, QUIET_SERVER_WAIT_MS + 120_000 + ROUNDS * 6_000);
});
