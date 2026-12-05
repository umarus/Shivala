import type { RoundState } from '@shivala/protocol';

import type { AnyPublicRoundSnapshot, RoundConfig } from './room.js';
import type { PublishedRoundParameters } from './round-draw.js';
import type { RevealedOutcome, RoundSecret } from './round-secret.js';

/** What identifies a round when it is created. All of it is public as soon as betting opens. */
export interface RoundInit {
  readonly roundId: string;
  readonly chainIndex: number;
  readonly configVersion: number;
  /** Configuration the round runs with from start to end, frozen (D-030). */
  readonly config: RoundConfig;
  readonly published: PublishedRoundParameters;
  readonly openedAtMs: number;
  readonly closesAtMs: number;
  /** The room of the round (J6-K1), in its public state; absent in the single-operator contract. */
  readonly roomId?: string | null;
}

/**
 * One round: its public facts, and its sealed outcome.
 *
 * Every enumerable property is public information. The outcome is held in a private field and
 * is reachable through `hasCrashedBy`, `cashoutCentsAt` and `reachesThreshold` (questions on
 * the real elapsed time of the run, see `RoundSecret`) and `reveal` only. Serialising or
 * inspecting a round before it has crashed or has been voided
 * can therefore show neither the seed nor the crash point; `toJSON` returns the public round
 * snapshot, in which both fields exist from `CRASHED` only (`publicRoundSnapshotSchema`).
 */
export class Round {
  readonly roundId: string;
  readonly chainIndex: number;
  readonly configVersion: number;
  readonly config: RoundConfig;
  readonly published: PublishedRoundParameters;
  readonly openedAtMs: number;
  readonly closesAtMs: number;
  readonly roomId: string | null;

  readonly #secret: RoundSecret;
  #state: RoundState = 'BETTING';
  #startedAtMs: number | null = null;
  #crashedAtMs: number | null = null;
  #settledAtMs: number | null = null;
  #voided = false;
  #outcome: RevealedOutcome | null = null;

  constructor(init: RoundInit, secret: RoundSecret) {
    this.roundId = init.roundId;
    this.chainIndex = init.chainIndex;
    this.configVersion = init.configVersion;
    this.config = init.config;
    this.published = init.published;
    this.openedAtMs = init.openedAtMs;
    this.closesAtMs = init.closesAtMs;
    this.roomId = init.roomId ?? null;
    this.#secret = secret;
  }

  get state(): RoundState {
    return this.#state;
  }

  get voided(): boolean {
    return this.#voided;
  }

  /** Whether the crash instant is reached `elapsedMs` after the start of the run. */
  hasCrashedBy(elapsedMs: number): boolean {
    return this.#secret.hasCrashedBy(elapsedMs);
  }

  /** Multiplier of a manual cashout received `elapsedMs` after the start, or `null`: too late. */
  cashoutCentsAt(elapsedMs: number): number | null {
    return this.#state === 'RUNNING' ? this.#secret.cashoutCentsAt(elapsedMs) : null;
  }

  /** Whether a cashout at `thresholdCents` is won, the run being `elapsedMs` old. */
  reachesThreshold(thresholdCents: number, elapsedMs: number): boolean {
    return this.#state === 'RUNNING' && this.#secret.reachesThreshold(thresholdCents, elapsedMs);
  }

  /** `BETTING` -> `RUNNING`. */
  markStarted(startedAtMs: number): void {
    this.#expect('BETTING');
    this.#state = 'RUNNING';
    this.#startedAtMs = startedAtMs;
  }

  /** `RUNNING` -> `CRASHED`: opens the seal and returns the outcome. */
  markCrashed(crashedAtMsOf: (outcome: RevealedOutcome) => number): RevealedOutcome {
    this.#expect('RUNNING');
    const outcome = this.#secret.reveal();
    this.#outcome = outcome;
    this.#state = 'CRASHED';
    this.#crashedAtMs = crashedAtMsOf(outcome);
    return outcome;
  }

  /**
   * `BETTING` or `RUNNING` -> `SETTLED` with the void marker (D-037): opens the seal, the seed
   * of a voided round is revealed anyway (SPEC §8).
   */
  markVoided(voidedAtMs: number): RevealedOutcome {
    if (this.#state !== 'BETTING' && this.#state !== 'RUNNING') {
      throw new Error(`round ${this.roundId}: cannot be voided in state ${this.#state}`);
    }
    const outcome = this.#secret.reveal();
    this.#outcome = outcome;
    this.#state = 'SETTLED';
    this.#voided = true;
    this.#settledAtMs = voidedAtMs;
    return outcome;
  }

  /** `CRASHED` -> `SETTLED`, or the final settlement time of a voided round. */
  markSettled(settledAtMs: number): void {
    if (!this.#voided) {
      this.#expect('CRASHED');
      this.#state = 'SETTLED';
    }
    this.#settledAtMs = settledAtMs;
  }

  /**
   * Public state of the round, in the shape of `REDIS_KEYS.roundSnapshot` — or of
   * `roomRedisKeys(roomId).roundSnapshot` for a round of a room, which adds `roomId` and
   * publishes the public configuration of the room only. Checked against the schema of its
   * contract before it leaves the machine (`assertValidOutput`).
   */
  snapshot(): AnyPublicRoundSnapshot {
    return this.#snapshot() as AnyPublicRoundSnapshot;
  }

  #snapshot(): object {
    const common = {
      ...(this.roomId === null ? {} : { roomId: this.roomId }),
      roundId: this.roundId,
      seedHash: this.published.seedHash,
      openedAtMs: this.openedAtMs,
      closesAtMs: this.closesAtMs,
      configVersion: this.configVersion,
      houseEdgeBps: this.published.houseEdgeBps,
      maxMultiplierCents: this.published.maxMultiplierCents,
      publicConfig: this.published.publicConfig,
    };
    const outcome = this.#outcome;
    switch (this.#state) {
      case 'BETTING':
        return { state: 'BETTING', ...common };
      case 'RUNNING':
        return { state: 'RUNNING', ...common, startedAtMs: this.#need(this.#startedAtMs) };
      case 'CRASHED':
        return {
          state: 'CRASHED',
          ...common,
          startedAtMs: this.#need(this.#startedAtMs),
          crashedAtMs: this.#need(this.#crashedAtMs),
          crashPointCents: this.#need(outcome).crashPointCents,
          seed: this.#need(outcome).seed,
        };
      case 'SETTLED':
        return {
          state: 'SETTLED',
          ...common,
          startedAtMs: this.#startedAtMs,
          voided: this.#voided,
          crashPointCents: this.#need(outcome).crashPointCents,
          seed: this.#need(outcome).seed,
          settledAtMs: this.#need(this.#settledAtMs),
        };
      default: {
        const unreachable: never = this.#state;
        throw new Error(`unknown round state: ${String(unreachable)}`);
      }
    }
  }

  toJSON(): AnyPublicRoundSnapshot {
    return this.snapshot();
  }

  #expect(state: RoundState): void {
    if (this.#state !== state) {
      throw new Error(`round ${this.roundId}: expected state ${state}, found ${this.#state}`);
    }
  }

  #need<T>(value: T | null): T {
    if (value === null) {
      throw new Error(`round ${this.roundId}: missing public fact in state ${this.#state}`);
    }
    return value;
  }
}
