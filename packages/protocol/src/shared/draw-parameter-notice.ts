import * as v from 'valibot';

import type { GameConfigKey } from './game-config.js';
import { amountXofSchema, houseEdgeBpsSchema, maxMultiplierCentsSchema, wallClockMsSchema } from './primitives.js';

/**
 * Notice period for a change of the draw parameters and of the limits that have the same
 * effect (product decisions D-055 and D-063).
 *
 * The operator knows the seeds to come. A change of the house edge or of the maximum
 * multiplier is therefore announced publicly and cannot take effect earlier than 24 hours
 * after its announcement. D-063 extends the rule to the three limits whose change would
 * produce the effect of a change of the maximum multiplier for a chosen round: the maximum
 * payout per bet (forces the cashout), the maximum stake and the exposure cap of a round
 * (keep the players out). The period is a constant of the code, not a key of `game_config`:
 * whoever may change the configuration may not shorten the notice.
 *
 * Times are those of the database clock (`game_config.created_at`, `game_config.valid_from`):
 * this is a calendar rule, not a race decision (CONVENTIONS §5 does not apply).
 */
export const DRAW_PARAMETER_NOTICE_MS = 24 * 60 * 60 * 1_000;

/** The two parameters of the draw, published with every round (D-039). Bound since D-055. */
export const DRAW_PARAMETER_GAME_CONFIG_KEYS = [
  'houseEdgeBps',
  'maxMultiplierCents',
] as const satisfies readonly GameConfigKey[];
export type DrawParameterGameConfigKey = (typeof DRAW_PARAMETER_GAME_CONFIG_KEYS)[number];

/**
 * The three limits bound by the notice since D-063 (EC-45). Lowering one of them for a chosen
 * round has the effect of lowering the maximum multiplier for that round.
 */
export const NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS = [
  'maxPayoutPerBet',
  'maxBet',
  'maxRoundExposure',
] as const satisfies readonly GameConfigKey[];
export type NoticeBoundLimitGameConfigKey = (typeof NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS)[number];

/**
 * Every key of `game_config` bound by the notice period (D-055, D-063). The database trigger
 * (J2-M1) and the re-check of the bets service (J2-M5) are generated from this list and from
 * nothing else. Every other key keeps the rule of D-015: applicable to the next round.
 */
export const NOTICE_BOUND_GAME_CONFIG_KEYS = [
  ...DRAW_PARAMETER_GAME_CONFIG_KEYS,
  ...NOTICE_BOUND_LIMIT_GAME_CONFIG_KEYS,
] as const satisfies readonly GameConfigKey[];
export type NoticeBoundGameConfigKey = (typeof NOTICE_BOUND_GAME_CONFIG_KEYS)[number];

export function isNoticeBoundGameConfigKey(key: GameConfigKey): key is NoticeBoundGameConfigKey {
  return (NOTICE_BOUND_GAME_CONFIG_KEYS as readonly GameConfigKey[]).includes(key);
}

/** Earliest instant at which a change announced at `announcedAtMs` may take effect. */
export function earliestEffectiveAtMs(announcedAtMs: number): number {
  return announcedAtMs + DRAW_PARAMETER_NOTICE_MS;
}

/** `true` when the change leaves the players the full notice period. */
export function satisfiesDrawParameterNotice(change: {
  readonly announcedAtMs: number;
  readonly effectiveAtMs: number;
}): boolean {
  return change.effectiveAtMs >= earliestEffectiveAtMs(change.announcedAtMs);
}

const changeTimes = {
  /** Instant the change was recorded and made public (`game_config.created_at`, database clock). */
  announcedAtMs: wallClockMsSchema,
  /** Instant from which a newly created round uses the value (`game_config.valid_from`). */
  effectiveAtMs: wallClockMsSchema,
};

/**
 * One announced change of a key bound by the notice, as published to the players: the new
 * value, when it was announced and when it takes effect. A change that does not respect the
 * notice period does not match the schema: it can be neither published nor applied.
 *
 * The very first value of a key (no previous row in `game_config`) is not a change and is not
 * described by this schema.
 */
export const noticeBoundChangeSchema = v.pipe(
  v.variant('key', [
    v.strictObject({ key: v.literal('houseEdgeBps'), value: houseEdgeBpsSchema, ...changeTimes }),
    v.strictObject({ key: v.literal('maxMultiplierCents'), value: maxMultiplierCentsSchema, ...changeTimes }),
    v.strictObject({ key: v.literal('maxPayoutPerBet'), value: amountXofSchema, ...changeTimes }),
    v.strictObject({ key: v.literal('maxBet'), value: amountXofSchema, ...changeTimes }),
    v.strictObject({ key: v.literal('maxRoundExposure'), value: amountXofSchema, ...changeTimes }),
  ]),
  v.check(
    (change) => satisfiesDrawParameterNotice(change),
    'a change of a notice-bound key takes effect at least 24 h after its announcement (D-055, D-063)',
  ),
);
export type NoticeBoundChange = v.InferOutput<typeof noticeBoundChangeSchema>;

/**
 * Name kept from D-055, when the notice bound the two draw parameters only. Since D-063 it is
 * the same schema as `noticeBoundChangeSchema` and accepts the five bound keys.
 */
export const drawParameterChangeSchema = noticeBoundChangeSchema;
export type DrawParameterChange = NoticeBoundChange;

/**
 * The values in force of the three limits bound by the notice (D-063). Published next to the
 * draw parameters by the `drawParameterSchedule` route: a notice nobody can read protects
 * nobody. `maxRoundExposure` is published here and nowhere else.
 */
export const noticeBoundLimitsSchema = v.strictObject({
  maxPayoutPerBet: amountXofSchema,
  maxBet: amountXofSchema,
  maxRoundExposure: amountXofSchema,
});
export type NoticeBoundLimits = v.InferOutput<typeof noticeBoundLimitsSchema>;

// ---------------------------------------------------------------------------
// D-071, D-072: what makes the notice checkable round by round
// ---------------------------------------------------------------------------

/**
 * Most changes of ONE bound key that may be pending (announced, not yet in force) at the same
 * time (D-071). Enforced by the database when a row is inserted, re-checked by the bets
 * service. With it, one `drawParameterSchedule` answer always holds every pending change: the
 * completeness of the published calendar no longer depends on a cursor (EC-46 a).
 */
export const NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY = 4;

/** Most pending changes over the bound keys together: what one schedule answer must hold. */
export const NOTICE_BOUND_PENDING_CHANGES_MAX = NOTICE_BOUND_PENDING_CHANGES_MAX_PER_KEY * NOTICE_BOUND_GAME_CONFIG_KEYS.length;

/**
 * Longest time between the insertion of an announcement (`game_config.created_at`) and the
 * commit that makes it readable (D-072). Beyond, the row is never applied: its `announcedAtMs`
 * would promise a notice the players did not have. Same value as the deferred check of the
 * database (J2-M1).
 */
export const NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS = 5_000;

/** `true` when an announcement inserted at `createdAtMs` became readable soon enough (D-072). */
export function isAnnouncementCommittedPromptly(createdAtMs: number, committedAtMs: number): boolean {
  return committedAtMs - createdAtMs <= NOTICE_ANNOUNCEMENT_COMMIT_TOLERANCE_MS;
}

/**
 * Margin the bets service leaves after `effectiveAtMs` (database clock) before it hands a new
 * value of a bound key to the engine (D-071). `openedAtMs` of a round is read on the engine's
 * wall clock: the margin absorbs the difference between the two clocks, so that a round never
 * carries a value whose `effectiveAtMs` is later than its own `openedAtMs`. The two clocks must
 * therefore agree within this margin (operations: NTP, monitored).
 */
export const NOTICE_PUBLICATION_GUARD_MS = 5_000;

/** Earliest instant of the DATABASE clock at which the new value may be published to the engine. */
export function earliestPublicationToEngineAtMs(effectiveAtMs: number): number {
  return effectiveAtMs + NOTICE_PUBLICATION_GUARD_MS;
}

/**
 * The public rule of the notice for one round (D-071, EC-46 b): a round may carry the value of
 * a change only if it was opened at or after the instant the change takes effect. `openedAtMs`
 * is the one of `engine.round_opened`, archived as is. A round opened after `effectiveAtMs` that
 * still carries the previous value is not a violation: the new one applies to the next round
 * created after its publication.
 */
export function mayRoundUseNoticeBoundChange(
  round: { readonly openedAtMs: number },
  change: { readonly effectiveAtMs: number },
): boolean {
  return round.openedAtMs >= change.effectiveAtMs;
}
