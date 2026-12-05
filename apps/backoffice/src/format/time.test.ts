import { describe, expect, it } from 'vitest';

import { DEFAULT_TIME_ZONE, formatDateTime, formatMinutes } from './time.js';

describe('formatDateTime', () => {
  const instant = Date.UTC(2026, 11, 5, 23, 30);

  it('writes day/month/year hour:minute in the zone named, Abidjan by default (UTC+0)', () => {
    expect(DEFAULT_TIME_ZONE).toBe('Africa/Abidjan');
    expect(formatDateTime(instant)).toBe('05/12/2026 23:30');
  });

  it('follows the accounting time zone of the operator (a day may change)', () => {
    expect(formatDateTime(instant, 'Europe/Paris')).toBe('06/12/2026 00:30');
    expect(formatDateTime(instant, 'Africa/Douala')).toBe('06/12/2026 00:30');
  });
});

describe('formatMinutes', () => {
  it('rounds down and never goes negative', () => {
    expect(formatMinutes(1_800_000)).toBe('30\u00A0min');
    expect(formatMinutes(119_999)).toBe('1\u00A0min');
    expect(formatMinutes(-5)).toBe('0\u00A0min');
  });
});
