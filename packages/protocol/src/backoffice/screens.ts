import * as v from 'valibot';

import { gameConfigScopeSchema, operatorAllowedRangesSchema, scopedGameConfigEntrySchema } from '../shared/config-scopes.js';
import { noticeBoundChangeSchema } from '../shared/draw-parameter-notice.js';
import { betStatusSchema, operatorCurrencySchema, roundStateSchema, walletTxStatusSchema, walletTxTypeSchema } from '../shared/enums.js';
import { minorUnitsSchema, nonNegativeMinorUnitsSchema, signedMinorUnitsSchema } from '../shared/money.js';
import { operatorIdSchema, roomIdSchema } from '../shared/operators.js';
import {
  autoCashoutCentsSchema,
  betIdSchema,
  chainIndexSchema,
  houseEdgeBpsSchema,
  maxMultiplierCentsSchema,
  multiplierCentsSchema,
  playerIdSchema,
  requestIdSchema,
  roundIdSchema,
  seedHashSchema,
  seedSchema,
  slotSchema,
  wallClockMsSchema,
} from '../shared/primitives.js';
import { roundVoidReasonSchema } from '../shared/enums.js';
import { reasonSchema, userIdSchema } from '../internal/multi-operator/identifiers.js';
import { operatorPlayStateSchema, playerBlockStateSchema } from '../internal/multi-operator/game-state.js';
import { roomPlayStateValueSchema } from '../internal/multi-operator/rooms.js';
import { displayNameSchema } from '../internal/session-admission.js';
import { EXPORT_KINDS, EXPORT_STATES, accountingDateSchema, timeZoneSchema } from './finance.js';
import { backofficeUserSchema, roleAssignmentSchema, userScopeSchema } from './roles.js';

/**
 * Schemas of the main screens of the back-office (BACKOFFICE.md §5). Amounts: integers of minor
 * units with their `currency` (D-114). NO screen carries the crash point or the seed of a round
 * that is not over (SPEC §3): the live screen shows the public multiplier only; the crash point
 * and the seed appear in the history of FINISHED rounds and in their verification.
 */

const count = v.pipe(v.number(), v.safeInteger(), v.minValue(0));

/** Opaque cursor of a page. */
export const cursorSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{1,256}$/, 'cursor'));
export const PAGE_MAX = 100;
export const pageQuerySchema = v.strictObject({
  cursor: v.nullable(cursorSchema),
  limit: v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(PAGE_MAX)),
});

/** A page of items: never a list without bound (BACKOFFICE.md §7.3). */
export function pageOf<const TItem extends v.GenericSchema>(item: TItem) {
  return v.strictObject({ items: v.pipe(v.array(item), v.maxLength(PAGE_MAX)), nextCursor: v.nullable(cursorSchema) });
}

// --- Session ---

export const loginBodySchema = v.strictObject({
  email: v.pipe(v.string(), v.maxLength(254), v.email()),
  password: v.pipe(v.string(), v.minLength(12), v.maxLength(256)),
});
/** Six digits of an authenticator application, or one of the ten backup codes. */
export const secondFactorCodeSchema = v.pipe(v.string(), v.regex(/^(\d{6}|[A-Z0-9]{4}-[A-Z0-9]{4})$/, 'a 6-digit code or a backup code'));
export const secondFactorBodySchema = v.strictObject({ code: secondFactorCodeSchema });
export const loginResponseSchema = v.strictObject({ outcome: v.literal('SECOND_FACTOR_REQUIRED') });
/** Who is connected; `csrf` is the anti-forgery value to repeat in a header on every write. */
export const meSchema = v.strictObject({
  user: backofficeUserSchema,
  csrf: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{43}$/, 'anti-forgery value')),
  sessionExpiresAtMs: wallClockMsSchema,
  /** Until when the last second-factor check allows an action that asks for it. */
  reauthenticatedUntilMs: v.nullable(wallClockMsSchema),
});
export const emptyResponseSchema = v.strictObject({});

// --- A. Live and exposure ---

/** The round in progress, as public as the player's screen: never the crash point before the crash. */
export const liveRoundSchema = v.strictObject({
  roundId: roundIdSchema,
  state: roundStateSchema,
  openedAtMs: wallClockMsSchema,
  /** Public multiplier while `RUNNING`; `null` otherwise. */
  multiplierCents: v.nullable(multiplierCentsSchema),
  closesAtMs: wallClockMsSchema,
});

export const liveOperatorSchema = v.strictObject({
  operatorId: operatorIdSchema,
  currency: operatorCurrencySchema,
  playState: operatorPlayStateSchema,
  connectedPlayers: count,
  betCount: count,
  staked: nonNegativeMinorUnitsSchema,
  /** Exposure of the round for this operator and its cap (`maxRoundExposure` at the opening). */
  exposure: nonNegativeMinorUnitsSchema,
  exposureCap: nonNegativeMinorUnitsSchema,
  /** Result of the house if the round stopped now, and in the worst case (BACKOFFICE.md §6.4). */
  currentResult: signedMinorUnitsSchema,
  worstCaseResult: signedMinorUnitsSchema,
  /** GGR of the accounting day in progress, provisional. */
  dayGgrProvisional: signedMinorUnitsSchema,
  creditsPending: count,
  refusedCreditsDue: count,
  refusedCreditsOverdue: count,
  walletLatencyP95Ms: v.nullable(count),
});

/** A1: what one user may see, filtered by its scope; a user of an operator gets ONE entry in `operators`. */
export const liveDashboardSchema = v.pipe(
  v.strictObject({
    asOfMs: wallClockMsSchema,
    roomId: roomIdSchema,
    roomPlayState: roomPlayStateValueSchema,
    round: v.nullable(liveRoundSchema),
    operators: v.array(liveOperatorSchema),
    /** Every connected player of the room: for a user of the platform only, otherwise `null`. */
    connectedPlayersTotal: v.nullable(count),
  }),
  v.check(({ operators }) => new Set(operators.map((entry) => entry.operatorId)).size === operators.length, 'an operator once'),
);
export type LiveDashboard = v.InferOutput<typeof liveDashboardSchema>;

/** A2: one bet of the round in progress, for the operator chosen. */
export const roundBetRowSchema = v.strictObject({
  betId: betIdSchema,
  operatorId: operatorIdSchema,
  playerId: playerIdSchema,
  displayName: displayNameSchema,
  slot: slotSchema,
  currency: operatorCurrencySchema,
  amount: minorUnitsSchema,
  autoCashoutCents: v.nullable(autoCashoutCentsSchema),
  status: betStatusSchema,
  cashoutMultiplierCents: v.nullable(multiplierCentsSchema),
  payout: v.nullable(minorUnitsSchema),
  exposure: nonNegativeMinorUnitsSchema,
});

/** A3: a FINISHED round (its outcome is public), with its figures per operator in the user's scope. */
export const finishedRoundRowSchema = v.strictObject({
  roundId: roundIdSchema,
  roomId: roomIdSchema,
  chainIndex: chainIndexSchema,
  openedAtMs: wallClockMsSchema,
  endedAtMs: wallClockMsSchema,
  houseEdgeBps: houseEdgeBpsSchema,
  maxMultiplierCents: maxMultiplierCentsSchema,
  crashPointCents: multiplierCentsSchema,
  seed: seedSchema,
  voided: v.boolean(),
  voidReason: v.nullable(roundVoidReasonSchema),
  perOperator: v.array(
    v.pipe(
      v.strictObject({
        operatorId: operatorIdSchema,
        currency: operatorCurrencySchema,
        betCount: count,
        turnover: nonNegativeMinorUnitsSchema,
        payouts: nonNegativeMinorUnitsSchema,
        ggr: signedMinorUnitsSchema,
      }),
      v.check((row) => row.ggr === row.turnover - row.payouts, 'GGR = turnover - payouts'),
    ),
  ),
});

/** A4: suspend or resume an operator, pause or resume the room: one person, a reason (D-107). */
export const gameStateActionBodySchema = v.strictObject({ requestId: requestIdSchema, reason: reasonSchema });

// --- B. Settings ---

/** B1: the settings in force for a scope, the announced changes, the allowed ranges of an operator. */
export const settingsViewSchema = v.strictObject({
  scope: gameConfigScopeSchema,
  asOfMs: wallClockMsSchema,
  values: v.array(
    v.strictObject({
      entry: scopedGameConfigEntrySchema,
      inForceSinceMs: wallClockMsSchema,
      proposedBy: v.nullable(userIdSchema),
      approvedBy: v.nullable(userIdSchema),
    }),
  ),
  announced: v.array(noticeBoundChangeSchema),
  /** `null` for a room. */
  allowedRanges: v.nullable(operatorAllowedRangesSchema),
});

// --- D. Players ---

export const playerSearchQuerySchema = v.pipe(
  v.strictObject({
    operatorId: v.nullable(operatorIdSchema),
    playerId: v.nullable(playerIdSchema),
    betId: v.nullable(betIdSchema),
    roundId: v.nullable(roundIdSchema),
    displayNamePrefix: v.nullable(v.pipe(v.string(), v.minLength(2), v.maxLength(32))),
    ...pageQuerySchema.entries,
  }),
  v.check((query) => [query.playerId, query.betId, query.roundId, query.displayNamePrefix].some((criterion) => criterion !== null), 'at least one criterion'),
);

export const playerSummarySchema = v.strictObject({
  operatorId: operatorIdSchema,
  playerId: playerIdSchema,
  displayName: displayNameSchema,
  lastSeenAtMs: wallClockMsSchema,
  blocked: v.boolean(),
});

/** D2: the sheet of a player. No balance: the game holds none (SPEC §6); see the balance route. */
export const playerSheetSchema = v.strictObject({
  operatorId: operatorIdSchema,
  playerId: playerIdSchema,
  displayName: displayNameSchema,
  currency: operatorCurrencySchema,
  firstSeenAtMs: wallClockMsSchema,
  lastSeenAtMs: wallClockMsSchema,
  connected: v.boolean(),
  totals: v.strictObject({ from: accountingDateSchema, to: accountingDateSchema, turnover: nonNegativeMinorUnitsSchema, payouts: nonNegativeMinorUnitsSchema, ggr: signedMinorUnitsSchema, betCount: count }),
  block: playerBlockStateSchema,
  /** Reports of suspicious cashouts (D-028, signal only); 0 until J3-M3 exists. */
  suspicionReports: count,
  noteCount: count,
});

export const playerBetRowSchema = v.strictObject({
  ...roundBetRowSchema.entries,
  roundId: roundIdSchema,
  placedAtMs: wallClockMsSchema,
  movements: v.array(
    v.strictObject({
      type: walletTxTypeSchema,
      status: walletTxStatusSchema,
      attempts: count,
      walletCode: v.nullable(v.pipe(v.string(), v.regex(/^[A-Z][A-Z0-9_]{0,63}$/))),
    }),
  ),
});

export const playerBalanceSchema = v.strictObject({
  operatorId: operatorIdSchema,
  playerId: playerIdSchema,
  currency: operatorCurrencySchema,
  balance: nonNegativeMinorUnitsSchema,
  readAtMs: wallClockMsSchema,
});

/** D6: a note of the file, 500 characters, no personal data (the screen says so). */
export const PLAYER_NOTE_MAX_LENGTH = 500;
export const addPlayerNoteBodySchema = v.strictObject({ requestId: requestIdSchema, text: v.pipe(v.string(), v.minLength(1), v.maxLength(PLAYER_NOTE_MAX_LENGTH)) });
export const playerNoteSchema = v.strictObject({
  noteId: requestIdSchema,
  authorId: userIdSchema,
  atMs: wallClockMsSchema,
  text: v.pipe(v.string(), v.minLength(1), v.maxLength(PLAYER_NOTE_MAX_LENGTH)),
});

export const recordPayoutBodySchema = v.strictObject({ requestId: requestIdSchema, paymentReference: v.pipe(v.string(), v.minLength(1), v.maxLength(128)) });

/** D5: verification of a round, the verdict of `verifyRound` (D-052). */
export const ROUND_VERIFICATION_VERDICTS = ['VERIFIED', 'CHAIN_ONLY', 'FAILED'] as const;
export const roundVerificationSchema = v.strictObject({
  roundId: roundIdSchema,
  roomId: roomIdSchema,
  chainIndex: chainIndexSchema,
  seedHash: seedHashSchema,
  seed: seedSchema,
  houseEdgeBps: houseEdgeBpsSchema,
  maxMultiplierCents: maxMultiplierCentsSchema,
  archivedCrashPointCents: multiplierCentsSchema,
  recomputedCrashPointCents: v.nullable(multiplierCentsSchema),
  voided: v.boolean(),
  verdict: v.picklist(ROUND_VERIFICATION_VERDICTS),
  publicVerificationUrl: v.pipe(v.string(), v.maxLength(2_048), v.regex(/^https:\/\/[\x21-\x7E]+$/)),
});

// --- C. Exports ---

export const exportRequestBodySchema = v.pipe(
  v.strictObject({
    requestId: requestIdSchema,
    kind: v.picklist(EXPORT_KINDS),
    operatorIds: v.pipe(v.array(operatorIdSchema), v.minLength(1), v.maxLength(100)),
    from: accountingDateSchema,
    to: accountingDateSchema,
    /** For `CONSOLIDATED` only: the reference currency (D-115). */
    referenceCurrency: v.nullable(operatorCurrencySchema),
  }),
  v.check((body) => body.from <= body.to, 'from <= to'),
  v.check((body) => (body.kind === 'CONSOLIDATED') === (body.referenceCurrency !== null), 'a reference currency for a consolidated export, and only for it'),
);

export const exportStatusSchema = v.pipe(
  v.strictObject({
    exportId: requestIdSchema,
    kind: v.picklist(EXPORT_KINDS),
    state: v.picklist(EXPORT_STATES),
    /** SHA-256 of the file, written in the audit log. */
    sha256: v.nullable(v.pipe(v.string(), v.regex(/^[0-9a-f]{64}$/))),
    downloadPath: v.nullable(v.pipe(v.string(), v.regex(/^\/bo\/v1\/exports\/[A-Za-z0-9_-]{1,64}\/file$/))),
    linkExpiresAtMs: v.nullable(wallClockMsSchema),
  }),
  v.check((status) => (status.state === 'READY') === (status.sha256 !== null && status.downloadPath !== null && status.linkExpiresAtMs !== null), 'a ready export has its fingerprint and its link'),
);

// --- E. Administration ---

export const OPERATOR_STATUSES = ['DRAFT', 'TEST', 'LIVE', 'CLOSED'] as const;

export const operatorSheetSchema = v.strictObject({
  operatorId: operatorIdSchema,
  name: v.pipe(v.string(), v.minLength(1), v.maxLength(80)),
  legalEntity: v.pipe(v.string(), v.minLength(1), v.maxLength(160)),
  country: v.pipe(v.string(), v.regex(/^[A-Z]{2}$/)),
  currency: operatorCurrencySchema,
  timeZone: timeZoneSchema,
  roomId: roomIdSchema,
  status: v.picklist(OPERATOR_STATUSES),
  playState: operatorPlayStateSchema,
  feeRateBps: v.nullable(v.pipe(v.number(), v.safeInteger(), v.minValue(0), v.maxValue(10_000))),
  allowedRanges: operatorAllowedRangesSchema,
  createdAtMs: wallClockMsSchema,
});

/** E2: the wallet of an operator. Never a secret: key identifiers and a short fingerprint only. */
export const operatorWalletSchema = v.strictObject({
  operatorId: operatorIdSchema,
  environment: v.picklist(['TEST', 'PRODUCTION']),
  baseUrl: v.pipe(v.string(), v.maxLength(2_048), v.regex(/^https:\/\/[\x21-\x7E]+$/)),
  keys: v.pipe(
    v.array(v.strictObject({ keyId: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{1,64}$/)), createdAtMs: wallClockMsSchema, fingerprint: v.pipe(v.string(), v.regex(/^[0-9a-f]{16}$/)) })),
    v.maxLength(2),
  ),
  lastConnectionTest: v.nullable(v.strictObject({ atMs: wallClockMsSchema, ok: v.boolean() })),
});

export const createUserBodySchema = v.pipe(
  v.strictObject({
    requestId: requestIdSchema,
    email: v.pipe(v.string(), v.maxLength(254), v.email()),
    displayName: v.pipe(v.string(), v.minLength(1), v.maxLength(80)),
    belongsTo: userScopeSchema,
    /** Roles given at once: those that need two people are proposed as requests instead (D-108). */
    roles: v.array(roleAssignmentSchema),
  }),
  v.check((body) => body.roles.every((assignment) => assignment.role === 'CUSTOMER_SERVICE' || assignment.role === 'READ_ONLY'), 'admin, risk and finance roles are given by a request at two people'),
);
export const createUserResponseSchema = v.strictObject({ userId: userIdSchema, invitationExpiresAtMs: wallClockMsSchema });
export const disableUserBodySchema = v.strictObject({ requestId: requestIdSchema, reason: reasonSchema });

export const auditQuerySchema = v.strictObject({
  operatorId: v.nullable(operatorIdSchema),
  userId: v.nullable(userIdSchema),
  fromMs: wallClockMsSchema,
  toMs: wallClockMsSchema,
  ...pageQuerySchema.entries,
});
export const auditChainCheckSchema = v.strictObject({ fromSequence: count, toSequence: count, intact: v.boolean(), firstBrokenSequence: v.nullable(count) });
