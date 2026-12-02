import { describe, expect, it } from 'vitest';

import { createJsonLogger } from './json-logger.js';

/** PLAN J3-K2 — the log of the process: one JSON object per line. */
describe('createJsonLogger', () => {
  const at = Date.UTC(2026, 11, 2, 12, 0, 0, 5);

  it('writes one JSON object per line: time, level, service, event, then the context', () => {
    const lines: string[] = [];
    const logger = createJsonLogger({ write: (line) => lines.push(line), nowMs: () => at, level: 'info' });
    logger.info('round_opened', { roundId: 'r-1', chainIndex: 4, voided: false, haltCode: null });
    logger.warn('round_voided', {});
    logger.error('engine_halted', { code: 'SEED_CHAIN_EXHAUSTED' });
    expect(lines).toEqual([
      '{"ts":"2026-12-02T12:00:00.005Z","level":"info","service":"engine","event":"round_opened","roundId":"r-1","chainIndex":4,"voided":false,"haltCode":null}',
      '{"ts":"2026-12-02T12:00:00.005Z","level":"warn","service":"engine","event":"round_voided"}',
      '{"ts":"2026-12-02T12:00:00.005Z","level":"error","service":"engine","event":"engine_halted","code":"SEED_CHAIN_EXHAUSTED"}',
    ]);
    expect(lines.every((line) => !line.includes('\n'))).toBe(true);
  });

  it('a context key cannot overwrite the four head fields', () => {
    const lines: string[] = [];
    const logger = createJsonLogger({ write: (line) => lines.push(line), nowMs: () => at, level: 'info' });
    logger.info('real_event', { event: 'forged', level: 'error', service: 'bets', ts: 'never', other: 1 });
    expect(JSON.parse(lines[0] ?? '')).toEqual({ ts: '2026-12-02T12:00:00.005Z', level: 'info', service: 'engine', event: 'real_event', other: 1 });
  });

  it.each([
    ['debug', ['info', 'warn', 'error']],
    ['info', ['info', 'warn', 'error']],
    ['warn', ['warn', 'error']],
    ['error', ['error']],
  ] as const)('level %s lets through %j', (level, expected) => {
    const lines: string[] = [];
    const logger = createJsonLogger({ write: (line) => lines.push(line), nowMs: () => at, level });
    logger.info('a', {});
    logger.warn('b', {});
    logger.error('c', {});
    expect(lines.map((line) => (JSON.parse(line) as { level: string }).level)).toEqual(expected);
  });
});
