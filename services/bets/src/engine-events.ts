import type { AppliedEngineEvent, BetOrderingState, EngineEvent, EngineEventCursor, EngineEventDisposition } from '@shivala/protocol';
import { ENGINE_EVENT_BET_EFFECTS, deriveEventId, resolveEngineEvent } from '@shivala/protocol';
import type pg from 'pg';

import type { BetNotifier } from './notifier.js';
import type { AlertSink, BetActivationListener, BetsAlert, BetsLogger } from './ports.js';
import type { BetRow } from './store.js';
import {
  appendAuditLog,
  countBetsOfRound,
  findBet,
  findRound,
  findWalletTx,
  insertWalletTx,
  lockBetsOfRound,
  recordWalletTxAnswer,
  transitionBet,
  violatedConstraint,
} from './store.js';
import { DEBIT_UNRESOLVED_AT_CLOSE_RULE } from './wallet-outcomes.js';

/**
 * Application of the durable engine events (D-058, D-059, D-065; ARCHITECTURE §8.9).
 *
 * One event at a time, in ONE database transaction that holds the cursor row: classification
 * by `resolveEngineEvent` with the record of the position read under that lock, effect on the
 * bets by the table `ENGINE_EVENT_BET_EFFECTS` and by nothing else, record of the position
 * (which advances the cursor). What must happen outside the database — waking the waiting
 * requests, alerts, sending a rollback — happens after the commit.
 *
 * SCOPE OF J2-M3. The events of the placement and of the cancellation are applied here:
 * `engine.round_opened`, `engine.bet_registered`, `engine.bet_refused`,
 * `engine.bet_unregistered`, `engine.cancel_refused`, `engine.round_started`. The events of
 * the outcome of a round (`engine.cashout_decided`, `engine.round_crashed`,
 * `engine.round_voided`, `engine.round_settled`) belong to J2-M4: until their handlers exist
 * this applier STOPS at them (`DEFERRED`): nothing is applied, nothing is acknowledged, the
 * cursor does not move, no event is skipped (O-9).
 */

/** Engine events this task applies. */
export const PLACEMENT_ENGINE_EVENT_TYPES = [
  'engine.round_opened',
  'engine.bet_registered',
  'engine.bet_refused',
  'engine.bet_unregistered',
  'engine.cancel_refused',
  'engine.round_started',
] as const satisfies readonly EngineEvent['type'][];
type PlacementEngineEvent = Extract<EngineEvent, { type: (typeof PLACEMENT_ENGINE_EVENT_TYPES)[number] }>;

const isPlacementEvent = (event: EngineEvent): event is PlacementEngineEvent =>
  (PLACEMENT_ENGINE_EVENT_TYPES as readonly string[]).includes(event.type);

export interface EngineEventApplication {
  /**
   * `DEFERRED`: the next event in order, of a type this version does not apply yet (J2-M4).
   * Otherwise the disposition of `resolveEngineEvent`.
   */
  readonly disposition: EngineEventDisposition | 'DEFERRED';
  /** `true` when the event may be acknowledged in the stream: `APPLY` (committed), `DUPLICATE`, `STALE`. Never on position alone. */
  readonly acknowledge: boolean;
  /** `true` when the event was applied but met a state the table does not allow (O-8): kept in full, alert raised. */
  readonly anomaly: boolean;
}

/** What an applied event asks for once its transaction committed. */
interface AfterCommit {
  readonly notify: string[];
  readonly alerts: BetsAlert[];
  readonly activated: BetRow[];
  rollbackRecorded: boolean;
}

interface Effect {
  anomaly: boolean;
}

export interface EngineEventApplierDependencies {
  readonly pool: pg.Pool;
  readonly notifier: BetNotifier;
  readonly alerts: AlertSink;
  readonly logger: BetsLogger;
  readonly activation?: BetActivationListener;
  /** Called after a commit that recorded a rollback to send. */
  readonly onRollbackRecorded: () => void;
}

/** Ordering state of a bet (`PENDING` split by the mark "submitted", D-064). */
export function orderingStateOf(bet: Pick<BetRow, 'status' | 'submitted'>): BetOrderingState {
  if (bet.status !== 'PENDING') return bet.status;
  return bet.submitted ? 'PENDING_SUBMITTED' : 'PENDING_UNSUBMITTED';
}

export class EngineEventApplier {
  readonly #deps: EngineEventApplierDependencies;
  /** One application at a time in this process; the cursor row serialises the replicas (O-2). */
  #queue: Promise<unknown> = Promise.resolve();

  constructor(deps: EngineEventApplierDependencies) {
    this.#deps = deps;
  }

  /** Applies one engine event, already validated against `engineEventSchema`. Rejects only on an infrastructure failure: the event is then to be read again. */
  apply(event: EngineEvent): Promise<EngineEventApplication> {
    const run = this.#queue.then(() => this.#apply(event));
    this.#queue = run.catch(() => undefined);
    return run;
  }

  /** Cursor of the events applied so far (database row). */
  async cursor(): Promise<EngineEventCursor> {
    const { rows } = await this.#deps.pool.query<{ engine_epoch: string; last_seq: string }>(`SELECT engine_epoch, last_seq FROM engine_event_cursor`);
    return { engineEpoch: Number(rows[0]?.engine_epoch ?? 0), lastSeq: Number(rows[0]?.last_seq ?? 0) };
  }

  async #apply(event: EngineEvent): Promise<EngineEventApplication> {
    const after: AfterCommit = { notify: [], alerts: [], activated: [], rollbackRecorded: false };
    const client = await this.#deps.pool.connect();
    let application: EngineEventApplication;
    try {
      await client.query('BEGIN');
      // The lock shared by the replicas (O-2), held until the effect is committed.
      const cursorRows = await client.query<{ engine_epoch: string; last_seq: string }>(`SELECT engine_epoch, last_seq FROM engine_event_cursor WHERE singleton FOR UPDATE`);
      const cursor: EngineEventCursor = { engineEpoch: Number(cursorRows.rows[0]?.engine_epoch ?? 0), lastSeq: Number(cursorRows.rows[0]?.last_seq ?? 0) };
      const disposition = resolveEngineEvent(cursor, event, event.seq <= cursor.lastSeq ? await this.#recordAt(client, event.seq) : null);

      if (disposition === 'APPLY' && !isPlacementEvent(event)) {
        application = { disposition: 'DEFERRED', acknowledge: false, anomaly: false };
      } else if (disposition === 'APPLY' && isPlacementEvent(event)) {
        const effect = await this.#effect(client, event, after);
        await client.query(
          `INSERT INTO engine_events_applied (seq, event_id, engine_epoch, event_type, anomaly, event) VALUES ($1, $2, $3, $4, $5, $6)`,
          [event.seq, event.eventId, event.engineEpoch, event.type, effect.anomaly ? 'ENGINE_EVENT_ANOMALY' : null, JSON.stringify(event)],
        );
        if (effect.anomaly) {
          after.alerts.push({ code: 'ENGINE_EVENT_ANOMALY', context: { seq: event.seq, eventId: event.eventId, engineEpoch: event.engineEpoch } });
        }
        application = { disposition, acknowledge: true, anomaly: effect.anomaly };
      } else if (disposition === 'CONFLICT') {
        // Kept in full, never applied, never acknowledged; one alert per (seq, epoch, eventId) (D-065).
        const kept = await client.query(
          `INSERT INTO engine_event_conflicts (seq, engine_epoch, event_id, event_type, event) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
          [event.seq, event.engineEpoch, event.eventId, event.type, JSON.stringify(event)],
        );
        if (kept.rowCount === 1) {
          after.alerts.push({ code: 'ENGINE_SEQUENCE_CONFLICT', context: { seq: event.seq, eventId: event.eventId, engineEpoch: event.engineEpoch } });
        }
        application = { disposition, acknowledge: false, anomaly: false };
      } else {
        if (disposition === 'STALE') {
          after.alerts.push({ code: 'STALE_ENGINE_EPOCH', context: { seq: event.seq, eventId: event.eventId, engineEpoch: event.engineEpoch, cursorEpoch: cursor.engineEpoch } });
        }
        application = { disposition, acknowledge: disposition === 'DUPLICATE' || disposition === 'STALE', anomaly: false };
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }

    for (const alert of after.alerts) this.#deps.alerts.raise(alert);
    for (const bet of after.activated) {
      this.#deps.activation?.onBetActive({ betId: bet.id, roundId: bet.roundId, playerId: bet.playerId, amount: bet.amount });
    }
    for (const betId of after.notify) this.#deps.notifier.notify(betId);
    if (after.rollbackRecorded) this.#deps.onRollbackRecorded();
    this.#deps.logger.info('engine_event', { seq: event.seq, type: event.type, disposition: application.disposition, anomaly: application.anomaly });
    return application;
  }

  async #recordAt(client: pg.PoolClient, seq: number): Promise<AppliedEngineEvent | null> {
    const { rows } = await client.query<{ seq: string; engine_epoch: string; event_id: string }>(`SELECT seq, engine_epoch, event_id FROM engine_events_applied WHERE seq = $1`, [seq]);
    const row = rows[0];
    return row === undefined ? null : { seq: Number(row.seq), engineEpoch: Number(row.engine_epoch), eventId: row.event_id };
  }

  async #effect(client: pg.PoolClient, event: PlacementEngineEvent, after: AfterCommit): Promise<Effect> {
    switch (event.type) {
      case 'engine.round_opened':
        return this.#roundOpened(client, event);
      case 'engine.round_started':
        return this.#roundStarted(client, event, after);
      case 'engine.cancel_refused':
      case 'engine.bet_registered':
      case 'engine.bet_refused':
      case 'engine.bet_unregistered':
        return this.#betEvent(client, event, after);
    }
  }

  /** Records the round with the configuration it runs with (D-030, D-039). Bets may now be placed on it. */
  async #roundOpened(client: pg.PoolClient, event: Extract<EngineEvent, { type: 'engine.round_opened' }>): Promise<Effect> {
    await client.query('SAVEPOINT round_opened');
    try {
      await client.query(
        `INSERT INTO rounds (id, chain_index, seed_hash, house_edge_bps, max_multiplier_cents, config_version, config, opened_at, closes_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, to_timestamp($8::double precision / 1000), to_timestamp($9::double precision / 1000))`,
        [
          event.roundId,
          event.chainIndex,
          event.seedHash,
          event.config.houseEdgeBps,
          event.config.maxMultiplierCents,
          event.configVersion,
          JSON.stringify(event.config),
          event.openedAtMs,
          event.closesAtMs,
        ],
      );
      await client.query('RELEASE SAVEPOINT round_opened');
      return { anomaly: false };
    } catch (error) {
      // A round the database refuses (identifier, chain index or fingerprint already recorded):
      // nothing is recorded, the event is kept in full, the cursor advances (O-8).
      if (violatedConstraint(error) === null) throw error;
      await client.query('ROLLBACK TO SAVEPOINT round_opened');
      return { anomaly: true };
    }
  }

  /** An answer of the engine about one bet: the table decides (O-8). */
  async #betEvent(
    client: pg.PoolClient,
    event: Extract<EngineEvent, { type: 'engine.bet_registered' | 'engine.bet_refused' | 'engine.bet_unregistered' | 'engine.cancel_refused' }>,
    after: AfterCommit,
  ): Promise<Effect> {
    // Lock order: the round is not written here, the bet alone is locked.
    const bet = await findBet(client, event.betId, 'UPDATE');
    if (bet === null || bet.roundId !== event.roundId) {
      return { anomaly: true };
    }
    after.notify.push(bet.id);
    const effect = ENGINE_EVENT_BET_EFFECTS[event.type][orderingStateOf(bet)];
    if (effect.effect === 'ANOMALY') return { anomaly: true };
    if (effect.effect === 'NO_EFFECT') return { anomaly: false };

    switch (effect.trigger) {
      case 'ENGINE_REGISTERED':
        await transitionBet(client, bet.id, 'ACTIVE', effect.trigger);
        after.activated.push(bet);
        return { anomaly: false };
      case 'ENGINE_REFUSED':
      case 'PLAYER_CANCELLED':
        // The debit of a submitted or active bet succeeded (S-1): it is rolled back.
        await transitionBet(client, bet.id, 'CANCELLED', effect.trigger);
        await insertWalletTx(client, bet.id, 'ROLLBACK', bet.amount);
        after.rollbackRecorded = true;
        return { anomaly: false };
      default:
        return { anomaly: true };
    }
  }

  /**
   * Betting is closed (D-035, D-057). Under the lock of the round, which no placement can hold
   * at the same time: the round becomes `RUNNING`, and every bet never handed to the engine
   * is refused — its debit is rolled back if it succeeded or if its outcome is unknown. A
   * submitted bet is left alone: the answer of the engine decides (O-6).
   */
  async #roundStarted(client: pg.PoolClient, event: Extract<EngineEvent, { type: 'engine.round_started' }>, after: AfterCommit): Promise<Effect> {
    const round = await findRound(client, event.roundId, 'UPDATE');
    if (round === null || round.state !== 'BETTING' || round.voided) {
      return { anomaly: true };
    }
    await client.query(`UPDATE rounds SET state = 'RUNNING', started_at = to_timestamp($2::double precision / 1000) WHERE id = $1`, [event.roundId, event.startedAtMs]);

    for (const bet of await lockBetsOfRound(client, event.roundId, 'PENDING')) {
      const effect = ENGINE_EVENT_BET_EFFECTS['engine.round_started'][orderingStateOf(bet)];
      if (effect.effect !== 'TRANSITION') continue;
      const debit = await findWalletTx(client, bet.id, 'DEBIT', 'UPDATE');
      await transitionBet(client, bet.id, 'CANCELLED', effect.trigger);
      after.notify.push(bet.id);
      if (debit?.status === 'SUCCEEDED') {
        // Debited, never handed to the engine: the stake goes back.
        await insertWalletTx(client, bet.id, 'ROLLBACK', bet.amount);
        after.rollbackRecorded = true;
      } else if (debit?.status === 'PENDING') {
        // W-1, W-4, W-5: no further debit, outcome never known, rollback replayed, traced, alerted.
        await recordWalletTxAnswer(client, debit.txId, DEBIT_UNRESOLVED_AT_CLOSE_RULE.debitStatus, null);
        await insertWalletTx(client, bet.id, 'ROLLBACK', bet.amount);
        await appendAuditLog(client, 'debit.cancelled_unresolved', { betId: bet.id, playerId: bet.playerId, roundId: bet.roundId, txId: debit.txId, amount: bet.amount, cause: 'NO_ANSWER_AT_CLOSE' });
        after.alerts.push({ code: DEBIT_UNRESOLVED_AT_CLOSE_RULE.alert, context: { betId: bet.id, roundId: bet.roundId, txId: debit.txId, amount: bet.amount, cause: 'NO_ANSWER_AT_CLOSE' } });
        after.rollbackRecorded = true;
      }
    }

    // The engine's registry holds the bets that play: ours are the ACTIVE ones at this position.
    const counts = await countBetsOfRound(client, event.roundId);
    const active = counts.ACTIVE ?? 0;
    if (active !== event.registeredBetCount) {
      after.alerts.push({ code: 'REGISTERED_BET_COUNT_MISMATCH', context: { roundId: event.roundId, engine: event.registeredBetCount, bets: active } });
    }
    return { anomaly: false };
  }
}

/** `eventId` of the refusal the engine answers to the cancellation of a bet. */
export function cancelRefusedEventId(roundId: string, betId: string): string {
  return deriveEventId('engine.cancel_refused', roundId, betId);
}
