import type { AppliedEngineEvent, BetOrderingState, EngineEvent, EngineEventCursor, EngineEventDisposition } from '@shivala/protocol';
import { ENGINE_EVENT_BET_EFFECTS, mayRoundUseNoticeBoundChange, resolveEngineEvent } from '@shivala/protocol';
import { DB_LEGACY_OPERATOR_ID } from '@shivala/db';
import type pg from 'pg';

import type { BetNotifier } from './notifier.js';
import type { AlertSink, BetActivationListener, BetsAlert, BetsLogger } from './ports.js';
import type { DecisionRejectionReason } from './payout.js';
import { cashoutPayout, crossCheckCashoutDecision } from './payout.js';
import type { BetRow } from './store.js';
import {
  findOperatorLimitsAt,
  appendAuditLog,
  cashBet,
  countBetsOfRound,
  findBet,
  findNoticeBoundValuesAt,
  findRound,
  findWalletTx,
  insertWalletTx,
  lockAllBetsOfRound,
  lockBetsOfRound,
  recordRoundCrash,
  recordRoundSettled,
  recordRoundVoiding,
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
 * requests, alerts, sending a rollback or a credit, publishing to a player, closing the round
 * towards the engine — happens after the commit.
 *
 * The ten events of the engine are applied: those of the placement and of the cancellation
 * (J2-M3) and those of the outcome of a round (J2-M4): `engine.cashout_decided`,
 * `engine.round_crashed`, `engine.round_voided`, `engine.round_settled`.
 *
 * MONEY. A cashout decision is cross-checked (D-060) before anything is written; the payout
 * is computed in one place (`cashoutPayout`); the bet becomes `CASHED` and its credit is
 * recorded in `wallet_tx` in this very transaction (D-070): neither exists without the other,
 * and neither exists without the cursor having advanced past the decision. The credit itself
 * is sent afterwards, outside any transaction, and replayed until the wallet answers.
 */

/** Engine events of the placement and of the cancellation (J2-M3). */
export const PLACEMENT_ENGINE_EVENT_TYPES = [
  'engine.round_opened',
  'engine.bet_registered',
  'engine.bet_refused',
  'engine.bet_unregistered',
  'engine.cancel_refused',
  'engine.round_started',
] as const satisfies readonly EngineEvent['type'][];

/** Engine events of the outcome of a round (J2-M4). */
export const OUTCOME_ENGINE_EVENT_TYPES = [
  'engine.cashout_decided',
  'engine.round_crashed',
  'engine.round_voided',
  'engine.round_settled',
] as const satisfies readonly EngineEvent['type'][];

type EventOf<TType extends EngineEvent['type']> = Extract<EngineEvent, { type: TType }>;

/**
 * A cashout decision as the engine of a ROOM writes it (J6-M3, `room-mode.ts`): the decision of
 * the single-operator contract plus the operator of the player, cross-checked with the bet's
 * (D-060 on (operator, player)). In the single-operator contract `operatorId` is absent.
 */
export type RoomCashoutDecision = EventOf<'engine.cashout_decided'> & { readonly operatorId?: string };

/** Alert an applied event is recorded with when it met a situation the contracts exclude (O-8, D-060). */
type AnomalyCode = 'ENGINE_EVENT_ANOMALY' | 'ENGINE_DECISION_REJECTED';

export interface EngineEventApplication {
  /** The disposition of `resolveEngineEvent`. */
  readonly disposition: EngineEventDisposition;
  /** `true` when the event may be acknowledged in the stream: `APPLY` (committed), `DUPLICATE`, `STALE`. Never on position alone. */
  readonly acknowledge: boolean;
  /**
   * `true` when the event was applied but met a state the table does not allow (O-8), or was a
   * cashout decision that failed its cross-check (D-060): kept in full, alert raised, no money moved.
   */
  readonly anomaly: boolean;
}

/** A cashout confirmed by this replica: what `bet.cashed` and `feed.cashout` are built from (D-053). */
export interface AppliedCashout {
  readonly bet: BetRow;
  readonly kind: EventOf<'engine.cashout_decided'>['kind'];
  readonly requestId: string | null;
  readonly multiplierCents: number;
  readonly payout: number;
}

/** Points of the application transaction at which a test may simulate a stop of the service. Never set in production. */
export type ApplicationStep = 'BET_CASHED_BEFORE_CREDIT_RECORD' | 'EFFECT_BEFORE_POSITION_RECORD';

/** What an applied event asks for once its transaction committed. */
interface AfterCommit {
  readonly notify: string[];
  readonly alerts: BetsAlert[];
  readonly activated: BetRow[];
  readonly cashed: AppliedCashout[];
  /** Rounds whose closure towards the engine may now be owed (`bets.round_closed`, D-025). */
  readonly roundsToClose: Set<string>;
  rollbackRecorded: boolean;
}

interface Effect {
  readonly anomaly: AnomalyCode | null;
}

const APPLIED: Effect = { anomaly: null };
const ANOMALY: Effect = { anomaly: 'ENGINE_EVENT_ANOMALY' };

export interface EngineEventApplierDependencies {
  readonly pool: pg.Pool;
  readonly notifier: BetNotifier;
  readonly alerts: AlertSink;
  readonly logger: BetsLogger;
  readonly activation?: BetActivationListener;
  /** Called after a commit that recorded a rollback to send. */
  readonly onRollbackRecorded: () => void;
  /** Called after the commit that made a bet `CASHED` and recorded its credit. */
  readonly onBetCashed: (cashout: AppliedCashout) => void;
  /** Called after a commit that may leave a round to close towards the engine. */
  readonly onRoundOutcome: (roundId: string) => void;
  /** Test hook: called inside the transaction at the named step; throwing there simulates a stop. */
  readonly beforeStep?: (step: ApplicationStep, event: EngineEvent) => Promise<void> | void;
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
  /** Rounds already reported by `ROUND_LEFT_OPEN`. */
  readonly #leftOpenReported = new Set<string>();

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
    const after: AfterCommit = { notify: [], alerts: [], activated: [], cashed: [], roundsToClose: new Set(), rollbackRecorded: false };
    const client = await this.#deps.pool.connect();
    let application: EngineEventApplication;
    try {
      await client.query('BEGIN');
      // The lock shared by the replicas (O-2), held until the effect is committed.
      const cursorRows = await client.query<{ engine_epoch: string; last_seq: string }>(`SELECT engine_epoch, last_seq FROM engine_event_cursor WHERE singleton FOR UPDATE`);
      const cursor: EngineEventCursor = { engineEpoch: Number(cursorRows.rows[0]?.engine_epoch ?? 0), lastSeq: Number(cursorRows.rows[0]?.last_seq ?? 0) };
      const disposition = resolveEngineEvent(cursor, event, event.seq <= cursor.lastSeq ? await this.#recordAt(client, event.seq) : null);

      if (disposition === 'APPLY') {
        const effect = await this.#effect(client, event, after);
        await this.#deps.beforeStep?.('EFFECT_BEFORE_POSITION_RECORD', event);
        await client.query(
          `INSERT INTO engine_events_applied (seq, event_id, engine_epoch, event_type, anomaly, event) VALUES ($1, $2, $3, $4, $5, $6)`,
          [event.seq, event.eventId, event.engineEpoch, event.type, effect.anomaly, JSON.stringify(event)],
        );
        if (effect.anomaly === 'ENGINE_EVENT_ANOMALY') {
          after.alerts.push({ code: 'ENGINE_EVENT_ANOMALY', context: { seq: event.seq, eventId: event.eventId, engineEpoch: event.engineEpoch } });
        }
        application = { disposition, acknowledge: true, anomaly: effect.anomaly !== null };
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
      this.#deps.activation?.onBetActive({ betId: bet.id, roundId: bet.roundId, playerId: bet.playerId, amount: bet.amount, operatorId: bet.operatorId, currency: bet.currency });
    }
    for (const cashout of after.cashed) this.#deps.onBetCashed(cashout);
    for (const betId of after.notify) this.#deps.notifier.notify(betId);
    if (after.rollbackRecorded) this.#deps.onRollbackRecorded();
    for (const roundId of after.roundsToClose) this.#deps.onRoundOutcome(roundId);
    this.#deps.logger.info('engine_event', { seq: event.seq, type: event.type, disposition: application.disposition, anomaly: application.anomaly });
    return application;
  }

  async #recordAt(client: pg.PoolClient, seq: number): Promise<AppliedEngineEvent | null> {
    const { rows } = await client.query<{ seq: string; engine_epoch: string; event_id: string }>(`SELECT seq, engine_epoch, event_id FROM engine_events_applied WHERE seq = $1`, [seq]);
    const row = rows[0];
    return row === undefined ? null : { seq: Number(row.seq), engineEpoch: Number(row.engine_epoch), eventId: row.event_id };
  }

  async #effect(client: pg.PoolClient, event: EngineEvent, after: AfterCommit): Promise<Effect> {
    switch (event.type) {
      case 'engine.round_opened':
        return this.#roundOpened(client, event, after);
      case 'engine.round_started':
        return this.#roundStarted(client, event, after);
      case 'engine.cancel_refused':
      case 'engine.bet_registered':
      case 'engine.bet_refused':
      case 'engine.bet_unregistered':
        return this.#betEvent(client, event, after);
      case 'engine.cashout_decided':
        return this.#cashoutDecided(client, event, after);
      case 'engine.round_crashed':
        return this.#roundCrashed(client, event, after);
      case 'engine.round_voided':
        return this.#roundVoided(client, event, after);
      case 'engine.round_settled':
        return this.#roundSettled(client, event);
    }
  }

  /** Records the round with the configuration it runs with (D-030, D-039). Bets may now be placed on it. */
  async #roundOpened(client: pg.PoolClient, event: EventOf<'engine.round_opened'>, after: AfterCommit): Promise<Effect> {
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
    } catch (error) {
      // A round the database refuses (identifier, chain index or fingerprint already recorded):
      // nothing is recorded, the event is kept in full, the cursor advances (O-8).
      if (violatedConstraint(error) === null) throw error;
      await client.query('ROLLBACK TO SAVEPOINT round_opened');
      return ANOMALY;
    }

    // D-080, EC-52: a round opens while an earlier one is neither settled nor voided — the
    // takeover of D-086 did not happen or did not finish, and stakes may be held on it.
    // Reported once per round left open and per process; the new round is not stopped.
    const left = await client.query<{ id: string; state: string; chain_index: string }>(`SELECT id, state, chain_index FROM rounds WHERE id <> $1 AND NOT voided AND state <> 'SETTLED' ORDER BY chain_index`, [event.roundId]);
    for (const row of left.rows) {
      if (this.#leftOpenReported.has(row.id)) continue;
      this.#leftOpenReported.add(row.id);
      after.alerts.push({ code: 'ROUND_LEFT_OPEN', context: { roundId: row.id, state: row.state, chainIndex: Number(row.chain_index), openedRoundId: event.roundId, seq: event.seq } });
    }
    if (this.#leftOpenReported.size > 10_000) this.#leftOpenReported.clear();

    // D-071: the round is archived as the engine opened it; the five keys bound by the notice
    // are cross-checked with `game_config` at `openedAtMs`. A value ahead of its entry into
    // force is reported; the round is not stopped.
    const config: Readonly<Record<string, unknown>> = event.config;
    for (const bound of await findNoticeBoundValuesAt(client, event.openedAtMs)) {
      const used = config[bound.key];
      if (bound.inForce === undefined || used === bound.inForce) continue;
      const ahead = bound.pending.find((change) => change.value === used && !mayRoundUseNoticeBoundChange({ openedAtMs: event.openedAtMs }, change));
      if (ahead !== undefined) {
        after.alerts.push({ code: 'DRAW_PARAMETER_NOTICE_VIOLATED', context: { roundId: event.roundId, key: bound.key, openedAtMs: event.openedAtMs, effectiveAtMs: ahead.effectiveAtMs } });
      }
    }
    return APPLIED;
  }

  /** An answer of the engine about one bet: the table decides (O-8). */
  async #betEvent(
    client: pg.PoolClient,
    event: EventOf<'engine.bet_registered' | 'engine.bet_refused' | 'engine.bet_unregistered' | 'engine.cancel_refused'>,
    after: AfterCommit,
  ): Promise<Effect> {
    // Lock order: the round is not written here, the bet alone is locked.
    const bet = await findBet(client, event.betId, 'UPDATE');
    if (bet === null || bet.roundId !== event.roundId) {
      return ANOMALY;
    }
    after.notify.push(bet.id);
    const effect = ENGINE_EVENT_BET_EFFECTS[event.type][orderingStateOf(bet)];
    if (effect.effect === 'ANOMALY') return ANOMALY;
    if (effect.effect === 'NO_EFFECT') return APPLIED;

    switch (effect.trigger) {
      case 'ENGINE_REGISTERED':
        await transitionBet(client, bet.id, 'ACTIVE', effect.trigger);
        after.activated.push(bet);
        return APPLIED;
      case 'ENGINE_REFUSED':
      case 'PLAYER_CANCELLED':
        // The debit of a submitted or active bet succeeded (S-1): it is rolled back.
        await transitionBet(client, bet.id, 'CANCELLED', effect.trigger);
        await insertWalletTx(client, bet.id, 'ROLLBACK', bet.amount);
        after.rollbackRecorded = true;
        // The last pending bet of a round that already ended: the round may now be closed.
        after.roundsToClose.add(bet.roundId);
        return APPLIED;
      default:
        return ANOMALY;
    }
  }

  /**
   * Betting is closed (D-035, D-057). Under the lock of the round, which no placement can hold
   * at the same time: the round becomes `RUNNING`, and every bet never handed to the engine
   * is refused — its debit is rolled back if it succeeded or if its outcome is unknown. A
   * submitted bet is left alone: the answer of the engine decides (O-6).
   */
  async #roundStarted(client: pg.PoolClient, event: EventOf<'engine.round_started'>, after: AfterCommit): Promise<Effect> {
    const round = await findRound(client, event.roundId, 'UPDATE');
    if (round === null || round.state !== 'BETTING' || round.voided) {
      return ANOMALY;
    }
    await client.query(`UPDATE rounds SET state = 'RUNNING', started_at = to_timestamp($2::double precision / 1000) WHERE id = $1`, [event.roundId, event.startedAtMs]);

    for (const bet of await lockBetsOfRound(client, event.roundId, 'PENDING')) {
      const effect = ENGINE_EVENT_BET_EFFECTS['engine.round_started'][orderingStateOf(bet)];
      if (effect.effect !== 'TRANSITION' || effect.trigger !== 'DEBIT_UNRESOLVED_AT_CLOSE') continue;
      await this.#endUnplayedBet(client, bet, 'CANCELLED', effect.trigger, 'NO_ANSWER_AT_CLOSE', after);
    }

    // The engine's registry holds the bets that play: ours are the ACTIVE ones at this position.
    const counts = await countBetsOfRound(client, event.roundId);
    const active = counts.ACTIVE ?? 0;
    if (active !== event.registeredBetCount) {
      after.alerts.push({ code: 'REGISTERED_BET_COUNT_MISMATCH', context: { roundId: event.roundId, engine: event.registeredBetCount, bets: active } });
    }
    return APPLIED;
  }

  /**
   * A bet that will not play ends `CANCELLED` (betting closed) or `REFUNDED` (round voided),
   * and its stake goes back whenever it may have left the wallet: the debit succeeded, or its
   * outcome is unknown — then no further debit is sent, the rollback is replayed until the
   * wallet answers, the case is traced and reported (D-057, W-1, W-4, W-5).
   */
  async #endUnplayedBet(
    client: pg.PoolClient,
    bet: BetRow,
    to: 'CANCELLED' | 'REFUNDED',
    trigger: 'DEBIT_UNRESOLVED_AT_CLOSE' | 'ROUND_VOIDED',
    cause: 'NO_ANSWER_AT_CLOSE' | 'NO_ANSWER_AT_VOIDING',
    after: AfterCommit,
  ): Promise<void> {
    const debit = await findWalletTx(client, bet.id, 'DEBIT', 'UPDATE');
    await transitionBet(client, bet.id, to, trigger);
    after.notify.push(bet.id);
    if (debit?.status === 'SUCCEEDED') {
      await insertWalletTx(client, bet.id, 'ROLLBACK', bet.amount);
      after.rollbackRecorded = true;
    } else if (debit?.status === 'PENDING') {
      await recordWalletTxAnswer(client, debit.txId, DEBIT_UNRESOLVED_AT_CLOSE_RULE.debitStatus, null);
      await insertWalletTx(client, bet.id, 'ROLLBACK', bet.amount);
      await appendAuditLog(client, 'debit.cancelled_unresolved', { betId: bet.id, playerId: bet.playerId, roundId: bet.roundId, txId: debit.txId, amount: bet.amount, cause });
      after.alerts.push({ code: DEBIT_UNRESOLVED_AT_CLOSE_RULE.alert, context: { betId: bet.id, roundId: bet.roundId, txId: debit.txId, amount: bet.amount, cause } });
      after.rollbackRecorded = true;
    }
  }

  // ---------------------------------------------------------------------------
  // Outcome of a round (J2-M4)
  // ---------------------------------------------------------------------------

  /**
   * A cashout decided by the engine (D-013). The table says what the state of the bet allows
   * (O-8); the decision is then cross-checked with everything this service knows (D-060).
   * Either failure moves no money: the event is kept in full as a disputed gain, an alert is
   * raised, the cursor advances and the bet follows the fate of its round.
   */
  async #cashoutDecided(client: pg.PoolClient, event: RoomCashoutDecision, after: AfterCommit): Promise<Effect> {
    const found = await findBet(client, event.betId);
    if (found === null) return ANOMALY;
    // Lock order: the round (read only: its state changes under the cursor lock, which is held), then the bet.
    const round = await findRound(client, found.roundId);
    const bet = await findBet(client, event.betId, 'UPDATE');
    if (bet === null || round === null) return ANOMALY;
    after.notify.push(bet.id);

    const effect = ENGINE_EVENT_BET_EFFECTS['engine.cashout_decided'][orderingStateOf(bet)];
    if (effect.effect !== 'TRANSITION' || effect.trigger !== 'CASHOUT_DECIDED') return ANOMALY;

    const rejection: DecisionRejectionReason | null = crossCheckCashoutDecision(event, {
      bet,
      round: { id: round.id, running: round.state === 'RUNNING' && !round.voided, maxMultiplierCents: round.config.maxMultiplierCents },
    });
    if (rejection !== null) {
      after.alerts.push({
        code: 'ENGINE_DECISION_REJECTED',
        context: { seq: event.seq, eventId: event.eventId, engineEpoch: event.engineEpoch, betId: bet.id, roundId: bet.roundId, kind: event.kind, multiplierCents: event.multiplierCents, reason: rejection },
      });
      return { anomaly: 'ENGINE_DECISION_REJECTED' };
    }

    // The only place a payout is computed (D-021, D-032). Bet `CASHED` and credit recorded
    // together, in the transaction that advances the cursor (D-070).
    // J6-M3: the cap of the bet's OPERATOR, in force when the round opened, in its minor units
    // (the legacy operator plays the configuration of its round, as before).
    const cap = bet.operatorId === DB_LEGACY_OPERATOR_ID ? round.config.maxPayoutPerBet : (await findOperatorLimitsAt(client, bet.operatorId, round.id))?.maxPayoutPerBet;
    if (cap === undefined) return ANOMALY;
    const payout = cashoutPayout(bet.amount, event.multiplierCents, cap);
    await cashBet(client, bet.id, event.multiplierCents, payout);
    await this.#deps.beforeStep?.('BET_CASHED_BEFORE_CREDIT_RECORD', event);
    await insertWalletTx(client, bet.id, 'CREDIT', payout);
    after.cashed.push({
      bet: { ...bet, status: 'CASHED', statusTrigger: 'CASHOUT_DECIDED', cashoutMultiplierCents: event.multiplierCents, payout },
      kind: event.kind,
      requestId: event.requestId,
      multiplierCents: event.multiplierCents,
      payout,
    });
    return APPLIED;
  }

  /**
   * The round crashed: its outcome is archived (the database checks the revealed seed against
   * the published fingerprint and the crash point against the maximum of the round), and every
   * bet still `ACTIVE` is `LOST`. Every decision of the round has a lower `seq` and is already
   * applied (O-5): no gain can be lost here.
   */
  async #roundCrashed(client: pg.PoolClient, event: EventOf<'engine.round_crashed'>, after: AfterCommit): Promise<Effect> {
    const round = await findRound(client, event.roundId, 'UPDATE');
    if (round === null || round.state !== 'RUNNING' || round.voided) return ANOMALY;
    if (!(await this.#guarded(client, 'round_crashed', () => recordRoundCrash(client, event.roundId, event.crashPointCents, event.seed, event.crashedAtMs)))) return ANOMALY;

    let anomaly = false;
    for (const bet of await lockAllBetsOfRound(client, event.roundId)) {
      const effect = ENGINE_EVENT_BET_EFFECTS['engine.round_crashed'][orderingStateOf(bet)];
      if (effect.effect === 'ANOMALY') anomaly = true;
      if (effect.effect !== 'TRANSITION' || effect.trigger !== 'ROUND_CRASHED') continue;
      await transitionBet(client, bet.id, 'LOST', effect.trigger);
      after.notify.push(bet.id);
    }
    after.roundsToClose.add(event.roundId);
    return anomaly ? ANOMALY : APPLIED;
  }

  /**
   * The round is voided (SPEC §8, D-037): confirmed cashouts stand, every bet still pending or
   * active is refunded. Each voiding is traced and reported (D-056). Under the lock of the
   * round: no bet is marked "submitted" and no debit attempt is counted afterwards (O-7, W-1).
   */
  async #roundVoided(client: pg.PoolClient, event: EventOf<'engine.round_voided'>, after: AfterCommit): Promise<Effect> {
    const round = await findRound(client, event.roundId, 'UPDATE');
    if (round === null || round.voided || round.state !== event.voidedInState) return ANOMALY;
    const recorded = await this.#guarded(client, 'round_voided', () =>
      recordRoundVoiding(client, event.roundId, { reason: event.reason, voidedInState: event.voidedInState, crashPointCents: event.crashPointCents, seed: event.seed, voidedAtMs: event.voidedAtMs }),
    );
    if (!recorded) return ANOMALY;

    let anomaly = false;
    let refunded = 0;
    for (const bet of await lockAllBetsOfRound(client, event.roundId)) {
      const effect = ENGINE_EVENT_BET_EFFECTS['engine.round_voided'][orderingStateOf(bet)];
      if (effect.effect === 'ANOMALY') anomaly = true;
      if (effect.effect !== 'TRANSITION' || effect.trigger !== 'ROUND_VOIDED') continue;
      await this.#endUnplayedBet(client, bet, 'REFUNDED', effect.trigger, 'NO_ANSWER_AT_VOIDING', after);
      refunded += 1;
    }
    const context = { roundId: event.roundId, chainIndex: round.chainIndex, reason: event.reason, voidedInState: event.voidedInState, refundedBets: refunded };
    await appendAuditLog(client, 'round.voided', context);
    after.alerts.push({ code: 'ROUND_VOIDED', context });
    after.roundsToClose.add(event.roundId);
    return anomaly ? ANOMALY : APPLIED;
  }

  /** The engine archived the round (`SETTLED`), after `bets.round_closed`. No bet changes. */
  async #roundSettled(client: pg.PoolClient, event: EventOf<'engine.round_settled'>): Promise<Effect> {
    const round = await findRound(client, event.roundId, 'UPDATE');
    if (round === null || round.voided !== event.voided) return ANOMALY;
    const settleable = round.voided ? round.state === 'BETTING' || round.state === 'RUNNING' : round.state === 'CRASHED';
    if (!settleable) return ANOMALY;
    return (await this.#guarded(client, 'round_settled', () => recordRoundSettled(client, event.roundId, event.settledAtMs))) ? APPLIED : ANOMALY;
  }

  /**
   * Runs a write the database may refuse by a constraint (a seed that is not the one of the
   * published fingerprint, a crash point above the maximum of the round...). `false`: refused;
   * nothing of it is kept, the caller records the event as an anomaly (O-8).
   */
  async #guarded(client: pg.PoolClient, name: string, write: () => Promise<void>): Promise<boolean> {
    await client.query(`SAVEPOINT ${name}`);
    try {
      await write();
      await client.query(`RELEASE SAVEPOINT ${name}`);
      return true;
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || typeof error.code !== 'string' || !/^23/.test(error.code)) throw error;
      await client.query(`ROLLBACK TO SAVEPOINT ${name}`);
      return false;
    }
  }
}
