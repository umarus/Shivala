import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import { DEMO_OPERATORS_SEED_FILE } from '@shivala/db';
import type { PlaceBetRequest as MultiOperatorPlaceBetRequest, PlaceBetResponse as MultiOperatorPlaceBetResponse } from '@shivala/protocol/multi-operator';
import { createOperatorWalletCallRecorder, createOperatorWallets } from '@shivala/wallet-connector';
import type { OperatorWalletConfig, OperatorWallets } from '@shivala/wallet-connector';
import { DEMO_OPERATORS, JANE_DOE_EUR_DEMO_ACCOUNT, createSimulatedOperators } from '@shivala/wallet-connector/simulated';
import type { SimulatedOperators } from '@shivala/wallet-connector/simulated';
import pg from 'pg';

import type { BetsHarness, BetsHarnessOptions } from './harness.js';
import { startBetsHarness } from './harness.js';

/**
 * Bench of two operators (J6-M3, J6-M4): the harness of the service with the two simulated
 * operators of contract 1.1 on their own servers — `demo-xof` (XOF, Jon Do, 5 000 000 F) and
 * `demo-eur` (EUR in cents, Jane Doe, 5 000,00 €) — reached by the real signed client of each
 * operator, the second operator seeded (`demo-operators.sql`), and the minimum stake of
 * `demo-eur` lowered to one cent. Not exported by the package.
 */

export const XOF = 'demo-xof';
export const EUR = 'demo-eur';
export const JON = 'sim-jon-do';
export const JANE = JANE_DOE_EUR_DEMO_ACCOUNT.playerId;
const SIMULATION_ENV = Object.freeze({ NODE_ENV: 'test', BET360_INTEGRATION_MODE: 'simulated' });

export interface TwoOperatorBench {
  readonly h: BetsHarness;
  readonly simulated: SimulatedOperators;
  readonly wallets: OperatorWallets;
  balanceOf(operatorId: string, playerId: string): number | null;
  /** A `/internal/v2` placement request with a fresh `requestId`, in the operator's currency. */
  request(operatorId: string, playerId: string, roundId: string, amount: number, extra?: Partial<MultiOperatorPlaceBetRequest>): MultiOperatorPlaceBetRequest;
  /** The id of an accepted bet; throws otherwise. */
  accepted(answer: MultiOperatorPlaceBetResponse): string;
  /** A login member of `shivala_config` only, on the database of the bench (dropped by `close`). */
  configPool(): Promise<pg.Pool>;
  close(): Promise<void>;
}

/**
 * `limitsValidFrom`: when given (an ISO instant in the past), demo-eur and its limits are written
 * with that entry into force instead of the seed file (rounds dated in the past, J6-M4); its
 * minimum stake is one cent either way.
 */
export async function startTwoOperatorBench(options: BetsHarnessOptions & { readonly limitsValidFrom?: string } = {}): Promise<TwoOperatorBench> {
  const simulated = createSimulatedOperators({ env: SIMULATION_ENV });
  const addresses = await simulated.listen();
  const configs = DEMO_OPERATORS.map(
    (spec): OperatorWalletConfig => ({
      operatorId: spec.operatorId,
      currency: spec.currency,
      active: true,
      baseUrl: addresses.get(spec.operatorId)?.walletBaseUrl ?? '',
      keyId: spec.walletKey.keyId,
      secret: new TextEncoder().encode(spec.walletKey.secret),
      allowInsecureHttp: true,
      timeoutsMs: { sessionValidate: 5_000, balance: 5_000, debit: 1_000, credit: 2_000, rollback: 1_000 },
    }),
  );
  const wallets = createOperatorWallets({ operators: configs, observer: createOperatorWalletCallRecorder(), env: SIMULATION_ENV });
  const h = await startBetsHarness({ ...options, service: { operatorWallets: wallets, ...options.service } });
  if (options.limitsValidFrom === undefined) {
    await h.pool.query(await readFile(DEMO_OPERATORS_SEED_FILE, 'utf8'));
    await h.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ('minBet', '1', clock_timestamp(), 'test bench', $1)`, [EUR]);
  } else {
    await h.pool.query(`INSERT INTO operators (id, name, legal_entity, country, currency, time_zone, room_id, status, demonstration) VALUES ($1, 'Démonstration EUR', 'DEMONSTRATION - FICTITIOUS', 'FR', 'EUR', 'Europe/Paris', 'main', 'TEST', true)`, [EUR]);
    const limits = { currency: '"EUR"', creditAlertAfterMs: '180000', minBet: '1', maxBet: '15000', maxPayoutPerBet: '750000', maxRoundExposure: '7500000', requestsPerSecondLimit: '10' };
    for (const [key, value] of Object.entries(limits)) {
      await h.pool.query(`INSERT INTO game_config (key, value, valid_from, changed_by, operator_id) VALUES ($1, $2, $3, 'test bench', $4)`, [key, value, options.limitsValidFrom, EUR]);
    }
  }

  let count = 0;
  const configLogins: { name: string; pool: pg.Pool }[] = [];
  return {
    h,
    simulated,
    wallets,
    balanceOf: (operatorId, playerId) => simulated.operators.get(operatorId)?.balanceOf(playerId) ?? null,
    request: (operatorId, playerId, roundId, amount, extra = {}) => ({
      requestId: `req-${operatorId}-${String(++count)}-${randomBytes(3).toString('hex')}`,
      operatorId,
      playerId,
      roundId,
      slot: 1,
      currency: operatorId === EUR ? 'EUR' : 'XOF',
      amount,
      autoCashoutCents: null,
      ...extra,
    }),
    accepted: (answer) => {
      if (answer.outcome !== 'ACCEPTED') throw new Error(`the bet should have been accepted, got ${answer.code}`);
      return answer.bet.betId;
    },
    configPool: async () => {
      const name = `shivala_it_config_${randomBytes(6).toString('hex')}`;
      const password = randomBytes(16).toString('hex');
      await h.pool.query(`CREATE ROLE "${name}" LOGIN PASSWORD '${password}' IN ROLE shivala_config`);
      const url = new URL(h.databaseUrl);
      url.username = name;
      url.password = password;
      const pool = new pg.Pool({ connectionString: url.toString(), max: 3 });
      pool.on('error', () => undefined);
      configLogins.push({ name, pool });
      return pool;
    },
    close: async () => {
      for (const login of configLogins) await login.pool.end();
      await h.close();
      if (configLogins.length > 0) {
        const admin = new pg.Client({ connectionString: process.env['INTEGRATION_ADMIN_DATABASE_URL'] ?? process.env['DATABASE_URL'] });
        admin.on('error', () => undefined);
        await admin.connect();
        for (const login of configLogins) await admin.query(`DROP ROLE IF EXISTS "${login.name}"`).catch(() => undefined);
        await admin.end();
      }
      wallets.close();
      await simulated.close();
    },
  };
}
