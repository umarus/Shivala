/** Human-readable and JSON renderings of a simulation result. */
import type { SimulationResult } from './simulate.js';
import type { CrossCheckSummary } from './sources.js';
import type { Interval } from './stats.js';

export interface RunMetadata {
  /** Public label the throwaway chain was derived from, or null for a random (non-reproducible) chain. */
  readonly chainLabel: string | null;
  readonly publicSalt: string;
  readonly elapsedMs: number;
  /** Round-by-round comparison with another source, or null when it was not requested. */
  readonly crossCheck: CrossCheckSummary | null;
}

const percent = (value: number, digits = 3): string => `${(value * 100).toFixed(digits)} %`;
const interval = (range: Interval, digits = 3): string => `[${percent(range.low, digits)} ; ${percent(range.high, digits)}]`;
const multiplier = (cents: number): string => `${(cents / 100).toFixed(2)}x`;
const verdict = (inside: boolean): string => (inside ? 'yes' : 'NO');

function table(rows: readonly (readonly string[])[]): string[] {
  const widths = (rows[0] ?? []).map((_, column) => Math.max(...rows.map((row) => (row[column] ?? '').length)));
  return rows.map((row) => row.map((cell, column) => (column === 0 ? cell.padEnd(widths[column] ?? 0) : cell.padStart(widths[column] ?? 0))).join('  ').trimEnd());
}

function crossCheckLines(crossCheck: CrossCheckSummary | null): string[] {
  if (crossCheck === null) {
    return [];
  }
  return [
    '',
    `Round-by-round cross-check: ${crossCheck.primary} against ${crossCheck.other}`,
    `rounds compared   : ${crossCheck.rounds}`,
    `disagreements     : ${crossCheck.mismatches}${crossCheck.mismatches === 0 ? ' (identical round for round)' : ' <-- THE TWO SOURCES DIFFER'}`,
    ...crossCheck.firstMismatches.map(
      (mismatch) =>
        `  round ${mismatch.roundIndex} seed ${mismatch.seed}: ${crossCheck.primary}=${mismatch.primaryCents} ${crossCheck.other}=${mismatch.otherCents} (cents)`,
    ),
  ];
}

export function formatTextReport(result: SimulationResult, metadata: RunMetadata): string {
  const { parameters, floorShare, distribution } = result;
  const lines: string[] = [
    'Shivala crash game - RTP simulation',
    `source            : ${result.source}`,
    `rounds            : ${result.rounds}`,
    `house edge        : ${parameters.houseEdge} (theoretical RTP ${percent(1 - Number(parameters.houseEdge), 2)})`,
    `max multiplier    : ${multiplier(parameters.maxMultiplierCents)} (test value, not a product decision)`,
    `tie rule          : crash point equal to the target ${parameters.tieRule === 'win' ? 'WINS (GAME-RULES R-2, decision D-020)' : 'LOSES (counter-hypothesis: decision D-020 says it wins)'}`,
    `public salt       : ${JSON.stringify(metadata.publicSalt)} (test value)`,
    `seed chain        : throwaway, in memory only, ${metadata.chainLabel === null ? 'random (not reproducible)' : `derived from label ${JSON.stringify(metadata.chainLabel)}`}`,
    `elapsed           : ${(metadata.elapsedMs / 1000).toFixed(1)} s`,
    '',
    'RTP per fixed auto-cashout target (bet 1 every round; 99 % Wilson confidence interval)',
    ...table([
      ['target', 'wins', 'RTP measured', '99 % CI', '+/-', 'RTP expected', 'expected in CI'],
      ...result.targets.map((target) => [
        multiplier(target.targetCents),
        String(target.wins),
        percent(target.rtp.observed),
        interval(target.rtp.ci99),
        `${(target.rtp.ci99HalfWidth * 100).toFixed(3)} pt`,
        percent(target.rtp.expected),
        verdict(target.expectedInsideCi99),
      ]),
    ]),
    '',
    'Share of rounds stopped at 1.00x',
    `measured          : ${percent(floorShare.observed)} (${floorShare.count} rounds), 99 % CI ${interval(floorShare.ci99)}`,
    `formula (SPEC §4) : ${percent(floorShare.expected)} -> inside the CI: ${verdict(floorShare.expectedInsideCi99)}`,
    `formerly announced: ${percent(floorShare.formerlyAnnounced)} ("about 3 %", R-5) -> inside the CI: ${verdict(floorShare.formerlyAnnouncedInsideCi99)}`,
    '',
    'Distribution of crash points',
    ...table([
      ['crash point', 'rounds', 'measured', 'expected'],
      ...distribution.buckets.map((bucket) => [bucket.label, String(bucket.count), percent(bucket.observed), percent(bucket.expected)]),
    ]),
    `lowest / highest  : ${multiplier(distribution.minObservedCents)} / ${multiplier(distribution.maxObservedCents)}`,
    `chi-square fit    : ${distribution.chiSquare.statistic.toFixed(2)} with ${distribution.chiSquare.degreesOfFreedom} degrees of freedom, p ~ ${distribution.chiSquare.pValueApprox.toFixed(3)}${distribution.chiSquare.reliable ? '' : ' (unreliable: some expected counts are below 5)'}`,
    ...crossCheckLines(metadata.crossCheck),
    '',
    'Note: each interval has a 1 % chance of missing the true value; with several targets, one miss in a run is not proof of a defect. Rerun with another chain before concluding.',
  ];
  return `${lines.join('\n')}\n`;
}

export function formatJsonReport(result: SimulationResult, metadata: RunMetadata): string {
  return `${JSON.stringify({ tool: '@shivala/simulation', formatVersion: 1, ...metadata, ...result }, null, 2)}\n`;
}
