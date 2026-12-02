import * as v from 'valibot';

import { betStatusSchema } from '../shared/enums.js';
import { publicGameConfigSchema, roundDrawParametersSchema } from '../shared/game-config.js';
import {
  amountXofSchema,
  autoCashoutCentsSchema,
  betIdSchema,
  multiplierCentsSchema,
  roundIdSchema,
  seedHashSchema,
  slotSchema,
  wallClockMsSchema,
} from '../shared/primitives.js';

/**
 * Building blocks shared by the client <-> server messages (SPEC §5, docs/PROTOCOL.md).
 *
 * Field names are the ones of SPEC §5 (`autoCashout`, `multiplier`, `crashPoint`, `closesAt`,
 * `startedAt`). Units, fixed by docs/PROTOCOL.md §2:
 * - every multiplier is an integer number of hundredths (2.37x -> 237), never a float;
 * - every amount is an integer number of XOF;
 * - every time is a wall-clock time in milliseconds since the Unix epoch.
 * The values are therefore the same as in the internal contracts: no conversion anywhere.
 */

/**
 * Version of the client <-> server protocol. Bumped by one for ANY change of a message
 * (objects are strict: an added field is already a breaking change). See PROTOCOL.md §3.
 *
 * Version 2 (J1-CY1): `publicConfig` in `round.betting` and in `state.sync` (D-046);
 * `requestId` in `bet.cancel` and its two answers; `previousRoundBets` in `state.sync`;
 * `openRoundId` in `history.rounds`; a `CASHED` bet always carries its multiplier and payout.
 *
 * Version 3 (J1-CY2): `requestId` removed from `bet.cancel` and its two answers (D-062: the bet
 * is the key, deliberate exception to SPEC §1); `bets` and `previousRoundBets` of `state.sync`
 * list only bets that hold a slot, at most one per round and slot (D-054, D-062).
 *
 * Version 4 (J2-Y1, validated by D-071): `balance.updated`, `parameters.announced`, `parameters.schedule`,
 * `voided.rounds` and the requests `state.request`, `parameters.request`, `voided.request`;
 * `reason` in `round.voided`; `openedAtMs` in `round.betting` and in the round of `state.sync`;
 * `publicConfig` must be coherent; `state.sync` refuses impossible states (EC-38) and also
 * answers `state.request`; four WebSocket close codes next to 4001. See PROTOCOL.md §3.3.
 *
 * Version 5 (J2-Y1b, validated by D-077): `currentLimits` in `parameters.schedule` (D-063: the
 * notice binds five keys, and the values in force of the three limits are published). No other
 * message changes. See PROTOCOL.md §3.4.
 *
 * Version 6 (J2-Y2, asked by D-071 and D-077): `chainIndex` and `openedAtMs` in every round of
 * `history.rounds`, listed by strictly decreasing `chainIndex`, so that the notice period can be
 * checked on an archived round; `pending` of `parameters.schedule` capped by what the database
 * admits (`NOTICE_BOUND_PENDING_CHANGES_MAX`, and per key). See PROTOCOL.md §3.5.
 *
 * Version 7 (J3-Y1, D-096): the client message `session.open`, first frame of every connection,
 * which carries the session token and the protocol version of the client. No other message
 * changes. See PROTOCOL.md §3.6.
 */
export const PROTOCOL_VERSION = 7;

export const protocolVersionSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(1));

/**
 * What identifies a round and lets a player verify it, public as soon as betting opens: its
 * identifier, the fingerprint of its seed and its two draw parameters (`houseEdgeBps`,
 * `maxMultiplierCents`, product decision D-039). The draw parameters are the single definition
 * of `src/shared/` (`roundDrawParametersSchema`), in the units of `@shivala/fairness`.
 */
export const publicRoundEntries = {
  roundId: roundIdSchema,
  seedHash: seedHashSchema,
  ...roundDrawParametersSchema.entries,
} as const;

/**
 * `publicConfig` as a client receives it: the schema of `src/shared/` (strict: an internal key
 * such as `maxRoundExposure` is refused) plus the two coherence rules that the complete
 * configuration of a round already obeys (`gameConfigSchema`) and that the extract had lost
 * (EC-48): a published configuration cannot contradict itself.
 */
export const roundPublicConfigSchema = v.pipe(
  publicGameConfigSchema,
  v.check((config) => config.minBet <= config.maxBet, 'minBet must not exceed maxBet'),
  v.check((config) => config.maxBet <= config.maxPayoutPerBet, 'maxBet must not exceed maxPayoutPerBet'),
);

/**
 * Entries of a round that is announced or in progress (`round.betting`, `round` of
 * `state.sync`): the public round, the public part of its configuration (`publicConfig`,
 * D-046: growth rate of the curve, stake limits, maximum payout per bet) and the instant it was
 * opened.
 *
 * `openedAtMs` has ONE definition (D-071, point 2): the wall-clock time of the engine, in whole
 * Unix milliseconds, at the instant of its monotonic clock when the round enters `BETTING`, its
 * configuration being frozen at that same instant. The engine computes it once per round and
 * writes the same number in `engine.round_opened`, in `PublicRoundSnapshot` and here; the bets
 * service archives it as is, and `history.rounds` returns it. Never the clock of the database,
 * never the time an event was read. It is what lets anyone check the notice period from outside
 * (D-055, EC-46): a round may carry the value of an announced change only if its `openedAtMs` is
 * at or after the `effectiveAtMs` of that change (`mayRoundUseNoticeBoundChange`).
 */
export const liveRoundEntries = {
  ...publicRoundEntries,
  publicConfig: roundPublicConfigSchema,
  openedAtMs: wallClockMsSchema,
} as const;

/**
 * Masked nickname shown in the public feed. Its format and its source are an open product
 * question (GAME-RULES R-8): the schema only bounds its length. Never a `playerId`.
 */
export const maskedNameSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(32));
export type MaskedName = v.InferOutput<typeof maskedNameSchema>;

/**
 * A bet as its owner sees it in `state.sync` and in `balance.updated`. Client-side form of the
 * internal `BetView`. The lists of `state.sync` never hold a `CANCELLED` bet (D-054).
 *
 * `multiplier` and `payout` are set if and only if `status` is `CASHED`: a confirmed cashout
 * can never be shown without its payout, and no other status can carry one (EC-27, EC-38).
 */
export const playerBetSchema = v.pipe(
  v.strictObject({
    betId: betIdSchema,
    roundId: roundIdSchema,
    slot: slotSchema,
    amount: amountXofSchema,
    /** Auto-cashout target in hundredths (at least 101), or `null` when there is none. */
    autoCashout: v.nullable(autoCashoutCentsSchema),
    status: betStatusSchema,
    /** Cashout multiplier in hundredths when `status` is `CASHED`, otherwise `null`. */
    multiplier: v.nullable(multiplierCentsSchema),
    /** Payout in XOF when `status` is `CASHED`, otherwise `null`. */
    payout: v.nullable(amountXofSchema),
  }),
  v.check(
    (bet) => (bet.status === 'CASHED') === (bet.multiplier !== null) && (bet.status === 'CASHED') === (bet.payout !== null),
    'multiplier and payout are set if and only if status is CASHED',
  ),
);
export type PlayerBet = v.InferOutput<typeof playerBetSchema>;
