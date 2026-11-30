import { createHash } from 'node:crypto';

import { openRoundIdOf } from '@shivala/protocol';
import type { ServerMessage } from '@shivala/protocol';

/**
 * Run-time oracle for the secrecy of the crash point (SPEC §3, §9).
 *
 * The schemas prove what a message CAN carry. They cannot prove that a server never puts the
 * seed of the running round into a field that legitimately holds 64 hexadecimal characters,
 * never lists the running round in the history, and never announces a cashout before the curve
 * has reached its multiplier. This oracle checks those things on what a client actually
 * received, in order. It is meant for the integration tests of J2-S1, J3-S1, J3-S2 and J4-S1;
 * J1-S2 only proves, on hand-written sequences, that it catches each kind of leak.
 *
 * It knows nothing of the engine: it takes the messages one client saw and the time it saw
 * them, on the same wall clock as `startedAt`.
 */

export interface ObservedMessage {
  /** Wall-clock time at which the message was observed, Unix milliseconds. */
  readonly atMs: number;
  readonly message: ServerMessage;
}

export type SecrecyRule =
  /** A string equal to the seed of a round appeared while that round was still open. */
  | 'SEED_SEEN_BEFORE_REVEAL'
  /** The outcome of a round was given by a message, and the round was still open afterwards. */
  | 'OUTCOME_BEFORE_END'
  /** A cashout at multiplier m was announced before the curve could have reached m. */
  | 'CASHOUT_AHEAD_OF_CURVE'
  /** `CASHOUT_TOO_LATE` reached the player well before the round of the bet was seen ending. */
  | 'TOO_LATE_BEFORE_END'
  /** The revealed seed does not hash to the announced `seedHash`, or two reveals disagree. */
  | 'REVEAL_MISMATCH'
  /**
   * `history.rounds.openRoundId` is not the open round of the `state.sync` received just before
   * on the same connection (protocol version 2, EC-25): the guard of the schema was fed a lie.
   */
  | 'OPEN_ROUND_MISSTATED'
  /**
   * Two messages give different public parameters for the same round: fingerprint of the seed,
   * house edge, maximum multiplier (D-039), public configuration (D-046) or opening instant
   * (`openedAtMs`, D-071, J2-S1). They are fixed
   * before betting opens; a value that moves is either a covert channel or a draw made with
   * something else than what was published (EC-34).
   */
  | 'ROUND_PARAMETERS_CHANGED';

export interface SecrecyViolation {
  readonly rule: SecrecyRule;
  readonly roundId: string;
  /** Index, in the observed sequence, of the message that proves the violation. */
  readonly index: number;
  readonly detail: string;
}

export interface SecrecyAuditOptions {
  /** Growth rate k of m(t) = exp(k x t), t in milliseconds (`growthRatePerMs`). */
  readonly growthRatePerMs: number;
  /**
   * Tolerance in milliseconds: clock error for `CASHOUT_AHEAD_OF_CURVE`, and how far apart two
   * messages built around the same instant may cross. A leak shorter than this is not seen.
   */
  readonly toleranceMs: number;
}

interface Reveal {
  readonly index: number;
  readonly seed: string;
  readonly crashPoint: number;
  /** `true` when the reveal is itself the end of the round (`round.crashed`, `round.voided`). */
  readonly endsRound: boolean;
}

interface RoundFacts {
  seedHash: string | null;
  startedAt: number | null;
  reveals: Reveal[];
  /** Indexes of the messages that show the round still in `BETTING` or `RUNNING`. */
  openAt: number[];
  /**
   * Indexes of the messages that say the round is over without revealing anything: a bet of the
   * round shown `LOST` or `REFUNDED` in a `state.sync` (EC-38).
   */
  endedAt: number[];
  /** Public parameters as first announced, and the index of the message that announced them. */
  parameters: { readonly index: number; readonly text: string } | null;
}

interface PublicParameters {
  readonly seedHash: string;
  readonly houseEdgeBps: number;
  readonly maxMultiplierCents: number;
  /** Absent from `history.rounds`, which carries the draw parameters only. */
  readonly publicConfig?: Readonly<Record<string, number>>;
  /**
   * Protocol 4 (D-071): wall clock at which the round entered BETTING, computed once. Carried by
   * the live messages and, since protocol 6, by the archived rounds; absent from `voided.rounds`.
   */
  readonly openedAtMs?: number;
}

/** Canonical text of the parameters of a round, so that two announcements can be compared. */
const parametersText = (parameters: PublicParameters, withConfig: boolean): string => {
  const config = parameters.publicConfig;
  const configText =
    withConfig && config !== undefined
      ? Object.keys(config)
          .sort()
          .map((key) => `${key}=${String(config[key])}`)
          .join(',')
      : '';
  return `${parameters.seedHash}|${String(parameters.houseEdgeBps)}|${String(parameters.maxMultiplierCents)}|${configText}`;
};

const sha256Hex = (hex: string): string => createHash('sha256').update(Buffer.from(hex, 'hex')).digest('hex');

/** Every string value of a JSON-like value, at any depth. */
function stringsIn(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) {
      stringsIn(item, out);
    }
  } else if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) {
      stringsIn(item, out);
    }
  }
  return out;
}

/** Audits what one client received. Returns every violation found; an empty list is a pass. */
export function auditServerMessages(
  observed: readonly ObservedMessage[],
  options: SecrecyAuditOptions,
): readonly SecrecyViolation[] {
  const rounds = new Map<string, RoundFacts>();
  const roundOfBet = new Map<string, string>();
  const violations: SecrecyViolation[] = [];

  const factsOf = (roundId: string): RoundFacts => {
    let facts = rounds.get(roundId);
    if (facts === undefined) {
      facts = { seedHash: null, startedAt: null, reveals: [], openAt: [], endedAt: [], parameters: null };
      rounds.set(roundId, facts);
    }
    return facts;
  };
  /** Announcements without `publicConfig` (history) are compared on the draw parameters only. */
  const drawOnly = new Map<string, string>();
  const openedAt = new Map<string, number>();
  const announce = (roundId: string, index: number, parameters: PublicParameters): void => {
    const facts = factsOf(roundId);
    facts.seedHash ??= parameters.seedHash;
    const draw = parametersText(parameters, false);
    const known = drawOnly.get(roundId);
    if (known === undefined) {
      drawOnly.set(roundId, draw);
    } else if (known !== draw) {
      violations.push({
        rule: 'ROUND_PARAMETERS_CHANGED',
        roundId,
        index,
        detail: 'the fingerprint or the draw parameters of the round differ from an earlier message',
      });
      return;
    }
    if (parameters.openedAtMs !== undefined) {
      const opened = openedAt.get(roundId);
      if (opened === undefined) {
        openedAt.set(roundId, parameters.openedAtMs);
      } else if (opened !== parameters.openedAtMs) {
        violations.push({
          rule: 'ROUND_PARAMETERS_CHANGED',
          roundId,
          index,
          detail: `openedAtMs of the round is ${String(parameters.openedAtMs)}; an earlier message said ${String(opened)}`,
        });
        return;
      }
    }
    if (parameters.publicConfig !== undefined) {
      const full = parametersText(parameters, true);
      if (facts.parameters === null) {
        facts.parameters = { index, text: full };
      } else if (facts.parameters.text !== full) {
        violations.push({
          rule: 'ROUND_PARAMETERS_CHANGED',
          roundId,
          index,
          detail: `the public configuration of the round differs from the one of message ${String(facts.parameters.index)}`,
        });
      }
    }
  };
  let lastSync: Extract<ServerMessage, { type: 'state.sync' }> | null = null;
  const reveal = (roundId: string, index: number, seed: string, crashPoint: number, endsRound: boolean): void => {
    factsOf(roundId).reveals.push({ index, seed, crashPoint, endsRound });
  };

  /** What this client knew of the open round, in order: `null` when the last round was seen ending. */
  const openTimeline: { atMs: number; roundId: string | null }[] = [];
  const seenOpen = (atMs: number, roundId: string | null): void => {
    if (openTimeline[openTimeline.length - 1]?.roundId !== roundId) {
      openTimeline.push({ atMs, roundId });
    }
  };
  /** Open rounds the client knew of at `atMs` or within the tolerance before; `null` when it knew nothing yet. */
  const openRoundsBefore = (atMs: number): (string | null)[] | null => {
    if (openTimeline.length === 0) {
      return null;
    }
    const current = openTimeline[openTimeline.length - 1];
    const recent = openTimeline.filter((entry) => entry.atMs >= atMs - options.toleranceMs).map((entry) => entry.roundId);
    const before = [...openTimeline].reverse().find((entry) => entry.atMs < atMs - options.toleranceMs);
    return [...(before === undefined ? [] : [before.roundId]), ...recent, ...(current === undefined ? [] : [current.roundId])];
  };

  // Pass 1: collect the facts.
  observed.forEach(({ atMs, message }, index) => {
    switch (message.type) {
      case 'round.betting':
      case 'round.started':
        seenOpen(atMs, message.roundId);
        break;
      case 'round.crashed':
      case 'round.voided':
        seenOpen(atMs, null);
        break;
      case 'state.sync':
        seenOpen(atMs, openRoundIdOf(message));
        break;
      case 'sync.heartbeat':
        seenOpen(atMs, message.roundId !== null && (message.state === 'BETTING' || message.state === 'RUNNING') ? message.roundId : null);
        break;
      default:
        break;
    }
    switch (message.type) {
      case 'round.betting':
        announce(message.roundId, index, message);
        factsOf(message.roundId).openAt.push(index);
        break;
      case 'round.started': {
        const facts = factsOf(message.roundId);
        facts.startedAt ??= message.startedAt;
        facts.openAt.push(index);
        break;
      }
      case 'round.crashed':
      case 'round.voided':
        reveal(message.roundId, index, message.seed, message.crashPoint, true);
        break;
      case 'state.sync': {
        lastSync = message;
        const round = message.round;
        if (round !== null) {
          announce(round.roundId, index, round);
          const facts = factsOf(round.roundId);
          if (round.state === 'BETTING' || round.state === 'RUNNING') {
            facts.openAt.push(index);
          }
          if (round.state === 'RUNNING') {
            facts.startedAt ??= round.startedAt;
          }
          if (round.state === 'CRASHED' || round.state === 'SETTLED') {
            reveal(round.roundId, index, round.seed, round.crashPoint, false);
          }
        }
        for (const bet of [...message.bets, ...message.previousRoundBets]) {
          roundOfBet.set(bet.betId, bet.roundId);
          // `LOST` exists only after the crash, `REFUNDED` only after the voiding.
          if (bet.status === 'LOST' || bet.status === 'REFUNDED') {
            factsOf(bet.roundId).endedAt.push(index);
          }
        }
        break;
      }
      case 'history.rounds': {
        if (lastSync !== null) {
          const expected = openRoundIdOf(lastSync);
          if (message.openRoundId !== expected) {
            violations.push({
              rule: 'OPEN_ROUND_MISSTATED',
              roundId: expected ?? message.openRoundId ?? '',
              index,
              detail: `openRoundId is ${JSON.stringify(message.openRoundId)}; the state.sync received just before says ${JSON.stringify(expected)}`,
            });
          }
        }
        for (const round of message.rounds) {
          announce(round.roundId, index, round);
          reveal(round.roundId, index, round.seed, round.crashPoint, false);
        }
        break;
      }
      case 'voided.rounds': {
        // Protocol 4: same guard and same nature as `history.rounds` (rounds that are over).
        // It answers a request made at any time, not a `state.sync`: `openRoundId` is compared
        // with the round this client has seen open, now or within the tolerance.
        const recentlyOpen = openRoundsBefore(atMs);
        if (recentlyOpen !== null && !recentlyOpen.includes(message.openRoundId)) {
          violations.push({
            rule: 'OPEN_ROUND_MISSTATED',
            roundId: recentlyOpen[recentlyOpen.length - 1] ?? message.openRoundId ?? '',
            index,
            detail: `openRoundId is ${JSON.stringify(message.openRoundId)}; the client has seen ${JSON.stringify(recentlyOpen)} as the open round`,
          });
        }
        for (const round of message.rounds) {
          announce(round.roundId, index, round);
          reveal(round.roundId, index, round.seed, round.crashPoint, false);
        }
        break;
      }
      case 'balance.updated':
        // Protocol 4: the bet of a credit or of a rollback. `REFUNDED` exists only once the
        // round was voided (a `CANCELLED` bet says nothing of its round).
        roundOfBet.set(message.bet.betId, message.bet.roundId);
        if (message.bet.status === 'REFUNDED') {
          factsOf(message.bet.roundId).endedAt.push(index);
        }
        break;
      case 'sync.heartbeat':
        if (message.roundId !== null && (message.state === 'BETTING' || message.state === 'RUNNING')) {
          factsOf(message.roundId).openAt.push(index);
        }
        break;
      case 'bet.accepted':
      case 'bet.cashed':
      case 'bet.cancelled':
        roundOfBet.set(message.betId, message.roundId);
        break;
      default:
        break;
    }
  });

  const timeAt = (index: number): number => observed[index]?.atMs ?? Number.NaN;
  /**
   * How long after the message at `index` the round was still seen open or was seen ending, in
   * milliseconds; a negative number when nothing of the kind was seen afterwards. Messages built
   * a few milliseconds apart can legitimately cross (snapshot read by a gateway, broadcast).
   */
  const stillOpenAfter = (facts: RoundFacts, index: number): number => {
    const later = [
      ...facts.openAt,
      ...facts.reveals.filter((candidate) => candidate.endsRound).map((candidate) => candidate.index),
    ].filter((other) => other > index);
    return later.length === 0 ? -1 : Math.max(...later.map((other) => timeAt(other) - timeAt(index)));
  };

  // Pass 2: judge.
  for (const [roundId, facts] of rounds) {
    // A status that only exists once the round is over must not be followed, more than the
    // tolerance later, by a sign that the round is still being played.
    for (const index of facts.endedAt) {
      const lateBy = stillOpenAfter(facts, index);
      if (lateBy > options.toleranceMs) {
        violations.push({
          rule: 'OUTCOME_BEFORE_END',
          roundId,
          index,
          detail: `a bet of the round is shown LOST or REFUNDED while the round is still open ${String(lateBy)} ms later`,
        });
      }
    }
    const first = facts.reveals[0];
    if (first === undefined) {
      continue;
    }
    for (const other of facts.reveals) {
      if (other.seed !== first.seed || other.crashPoint !== first.crashPoint) {
        violations.push({ rule: 'REVEAL_MISMATCH', roundId, index: other.index, detail: 'two reveals of the same round disagree' });
      }
    }
    if (facts.seedHash !== null && sha256Hex(first.seed) !== facts.seedHash) {
      violations.push({
        rule: 'REVEAL_MISMATCH',
        roundId,
        index: first.index,
        detail: 'SHA-256 of the revealed seed is not the announced seedHash',
      });
    }
    // The seed must not have appeared anywhere, under any field name, while the round was still
    // open. (It legitimately appears later, as the `seedHash` of the next round; a client that
    // joins during that next round sees it there before the history lists the finished round.)
    observed.slice(0, first.index).forEach(({ message }, index) => {
      if (stringsIn(message).includes(first.seed)) {
        const lateBy = stillOpenAfter(facts, index);
        if (lateBy > options.toleranceMs) {
          violations.push({
            rule: 'SEED_SEEN_BEFORE_REVEAL',
            roundId,
            index,
            detail: `the seed appears in a "${message.type}" message ${String(lateBy)} ms before the round was seen ending`,
          });
        }
      }
    });
    // A reveal that is not the end of the round itself (state.sync, history) must not be
    // followed, more than the tolerance later, by a sign that the round is still being played.
    for (const candidate of facts.reveals) {
      if (candidate.endsRound) {
        continue;
      }
      const lateBy = stillOpenAfter(facts, candidate.index);
      if (lateBy > options.toleranceMs) {
        violations.push({
          rule: 'OUTCOME_BEFORE_END',
          roundId,
          index: candidate.index,
          detail: `"${observed[candidate.index]?.message.type ?? '?'}" gives the outcome of a round still open ${String(lateBy)} ms later`,
        });
      }
    }
  }

  /** A cashout a message shows as decided: `bet.cashed`, `feed.cashout`, or the bet of `balance.updated`. */
  const cashoutShownBy = (message: ServerMessage): { roundId: string; multiplier: number } | null => {
    if (message.type === 'bet.cashed' || message.type === 'feed.cashout') {
      return { roundId: message.roundId, multiplier: message.multiplier };
    }
    if (message.type === 'balance.updated' && message.bet.multiplier !== null) {
      return { roundId: message.bet.roundId, multiplier: message.bet.multiplier };
    }
    return null;
  };

  observed.forEach(({ atMs, message }, index) => {
    const cashout = cashoutShownBy(message);
    if (cashout !== null) {
      const startedAt = rounds.get(cashout.roundId)?.startedAt ?? null;
      if (startedAt !== null) {
        const reachedAtMs = startedAt + Math.log(cashout.multiplier / 100) / options.growthRatePerMs;
        if (atMs < reachedAtMs - options.toleranceMs) {
          violations.push({
            rule: 'CASHOUT_AHEAD_OF_CURVE',
            roundId: cashout.roundId,
            index,
            detail: `cashout at ${String(cashout.multiplier)} seen ${String(Math.round(reachedAtMs - atMs))} ms before the curve reaches it: the round is known to go at least that far`,
          });
        }
      }
    }
    if (message.type === 'bet.cashout_rejected' && message.code === 'CASHOUT_TOO_LATE') {
      const roundId = roundOfBet.get(message.betId);
      const facts = roundId === undefined ? undefined : rounds.get(roundId);
      if (roundId !== undefined && facts !== undefined) {
        const lateBy = stillOpenAfter(facts, index);
        if (lateBy > options.toleranceMs) {
          violations.push({
            rule: 'TOO_LATE_BEFORE_END',
            roundId,
            index,
            detail: `CASHOUT_TOO_LATE reached the player ${String(lateBy)} ms before the round was seen ending`,
          });
        }
      }
    }
  });

  return violations.sort((a, b) => a.index - b.index);
}
