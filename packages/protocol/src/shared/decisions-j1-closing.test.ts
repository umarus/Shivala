import { describe, expect, it } from 'vitest';

import { OPERATIONAL_ALERTS, OPERATIONAL_ALERT_CODES, operationalAlertCodeSchema } from './alerts.js';
import {
  DRAW_PARAMETER_NOTICE_MS,
  NOTICE_BOUND_GAME_CONFIG_KEYS,
  drawParameterChangeSchema,
  earliestEffectiveAtMs,
  isNoticeBoundGameConfigKey,
  satisfiesDrawParameterNotice,
} from './draw-parameter-notice.js';
import { BET_STATUSES } from './enums.js';
import { GAME_CONFIG_KEYS, roundDrawParametersSchema } from './game-config.js';
import {
  BET_STATUS_TRANSITIONS,
  SLOT_HOLDING_BET_STATUSES,
  SLOT_RELEASING_BET_STATUSES,
  holdsSlot,
} from './transitions.js';
import { validate } from './validation.js';

describe('slot of a refused or cancelled bet (D-054)', () => {
  it('every status either holds or releases the slot, never both', () => {
    expect([...SLOT_HOLDING_BET_STATUSES, ...SLOT_RELEASING_BET_STATUSES].sort()).toEqual([...BET_STATUSES].sort());
    for (const status of BET_STATUSES) {
      expect(holdsSlot(status)).toBe(status !== 'CANCELLED');
    }
  });

  it('CANCELLED is the only status that releases the slot, whatever led to it', () => {
    expect(SLOT_RELEASING_BET_STATUSES).toEqual(['CANCELLED']);
    const releasing = BET_STATUS_TRANSITIONS.filter((transition) => !holdsSlot(transition.to));
    expect(releasing.map((transition) => transition.trigger).sort()).toEqual([
      'DEBIT_REFUSED',
      'DEBIT_UNRESOLVED_AT_CLOSE',
      'ENGINE_REFUSED',
      'PLAYER_CANCELLED',
    ]);
  });

  it('a slot is released for good: no transition takes a bet out of CANCELLED', () => {
    expect(BET_STATUS_TRANSITIONS.filter((transition) => !holdsSlot(transition.from))).toEqual([]);
  });

  it('a bet refunded because its round was voided keeps its slot', () => {
    expect(holdsSlot('REFUNDED')).toBe(true);
  });
});

describe('notice period for a change of the draw parameters (D-055)', () => {
  const announcedAtMs = 1_795_000_000_000;

  it('is 24 hours, and binds exactly the two published draw parameters', () => {
    expect(DRAW_PARAMETER_NOTICE_MS).toBe(86_400_000);
    expect([...NOTICE_BOUND_GAME_CONFIG_KEYS].sort()).toEqual(Object.keys(roundDrawParametersSchema.entries).sort());
    expect(GAME_CONFIG_KEYS.filter(isNoticeBoundGameConfigKey)).toEqual(['houseEdgeBps', 'maxMultiplierCents']);
  });

  it('is not a key of game_config: the configuration cannot shorten it', () => {
    expect(GAME_CONFIG_KEYS.filter((key) => /notice/i.test(key))).toEqual([]);
  });

  it('accepts a change exactly 24 h after its announcement and refuses it 1 ms earlier', () => {
    const effectiveAtMs = earliestEffectiveAtMs(announcedAtMs);
    expect(effectiveAtMs - announcedAtMs).toBe(DRAW_PARAMETER_NOTICE_MS);
    expect(satisfiesDrawParameterNotice({ announcedAtMs, effectiveAtMs })).toBe(true);
    expect(satisfiesDrawParameterNotice({ announcedAtMs, effectiveAtMs: effectiveAtMs - 1 })).toBe(false);
    expect(satisfiesDrawParameterNotice({ announcedAtMs, effectiveAtMs: announcedAtMs })).toBe(false);
    expect(satisfiesDrawParameterNotice({ announcedAtMs, effectiveAtMs: announcedAtMs - 1 })).toBe(false);
  });

  it('a change without the full notice does not match the schema, for either parameter', () => {
    const onTime = earliestEffectiveAtMs(announcedAtMs);
    for (const [key, value] of [
      ['houseEdgeBps', 500],
      ['maxMultiplierCents', 50_000],
    ] as const) {
      expect(validate(drawParameterChangeSchema, { key, value, announcedAtMs, effectiveAtMs: onTime }).ok).toBe(true);
      expect(validate(drawParameterChangeSchema, { key, value, announcedAtMs, effectiveAtMs: onTime - 1 }).ok).toBe(false);
    }
  });

  it('refuses another key, a value out of the domain of the draw, and unknown fields', () => {
    const effectiveAtMs = earliestEffectiveAtMs(announcedAtMs);
    const change = { key: 'houseEdgeBps', value: 300, announcedAtMs, effectiveAtMs };
    expect(validate(drawParameterChangeSchema, { ...change, key: 'minBet' }).ok).toBe(false);
    expect(validate(drawParameterChangeSchema, { ...change, value: 0.03 }).ok).toBe(false);
    expect(validate(drawParameterChangeSchema, { ...change, value: 10_000 }).ok).toBe(false);
    expect(validate(drawParameterChangeSchema, { ...change, key: 'maxMultiplierCents', value: 100 }).ok).toBe(false);
    expect(validate(drawParameterChangeSchema, { ...change, changedBy: 'someone' }).ok).toBe(false);
  });
});

describe('operational alert codes', () => {
  it('are unique, stable identifiers accepted by their schema', () => {
    expect(new Set(OPERATIONAL_ALERT_CODES).size).toBe(OPERATIONAL_ALERT_CODES.length);
    for (const code of OPERATIONAL_ALERT_CODES) {
      expect(code).toMatch(/^[A-Z][A-Z_]+$/);
      expect(validate(operationalAlertCodeSchema, code).ok).toBe(true);
    }
    expect(validate(operationalAlertCodeSchema, 'SOMETHING_ELSE').ok).toBe(false);
  });

  it('everything that may mean money moved wrongly is raised at the first occurrence', () => {
    for (const code of [
      'DEBIT_CANCELLED_UNRESOLVED',
      'LATE_DEBIT_REPORTED',
      'WALLET_MOVEMENT_REFUSED',
      'ENGINE_DECISION_REJECTED',
      'ENGINE_EVENT_ANOMALY',
      'ROUND_VOIDED',
      'DRAW_PARAMETER_NOTICE_VIOLATED',
    ] as const) {
      expect(OPERATIONAL_ALERTS[code]).toBe('IMMEDIATE');
    }
  });
});
