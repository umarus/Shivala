import * as v from 'valibot';

import type { GameConfigKey } from './game-config.js';
import { houseEdgeBpsSchema, maxMultiplierCentsSchema, wallClockMsSchema } from './primitives.js';

/**
 * Notice period for a change of the draw parameters (product decision D-055).
 *
 * The operator knows the seeds to come. A change of the house edge or of the maximum
 * multiplier is therefore announced publicly and cannot take effect earlier than 24 hours
 * after its announcement. The period is a constant of the code, not a key of `game_config`:
 * whoever may change the configuration may not shorten the notice.
 *
 * Times are those of the database clock (`game_config.created_at`, `game_config.valid_from`):
 * this is a calendar rule, not a race decision (CONVENTIONS §5 does not apply).
 */
export const DRAW_PARAMETER_NOTICE_MS = 24 * 60 * 60 * 1_000;

/** Keys of `game_config` bound by the notice period: the two parameters of the draw (D-039). */
export const NOTICE_BOUND_GAME_CONFIG_KEYS = [
  'houseEdgeBps',
  'maxMultiplierCents',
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
 * One announced change of a draw parameter, as published to the players: the new value, when
 * it was announced and when it takes effect. A change that does not respect the notice period
 * does not match the schema: it can be neither published nor applied.
 *
 * The very first value of a key (no previous row in `game_config`) is not a change and is not
 * described by this schema.
 */
export const drawParameterChangeSchema = v.pipe(
  v.variant('key', [
    v.strictObject({ key: v.literal('houseEdgeBps'), value: houseEdgeBpsSchema, ...changeTimes }),
    v.strictObject({ key: v.literal('maxMultiplierCents'), value: maxMultiplierCentsSchema, ...changeTimes }),
  ]),
  v.check(
    (change) => satisfiesDrawParameterNotice(change),
    'a draw parameter change takes effect at least 24 h after its announcement (D-055)',
  ),
);
export type DrawParameterChange = v.InferOutput<typeof drawParameterChangeSchema>;
