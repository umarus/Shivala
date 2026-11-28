/** Command-line options of the RTP simulator. Parsing only: no I/O. */
import { parseArgs } from 'node:util';

import { parseMultiplierToCents, toHouseEdge } from '@shivala/tests';

import type { TieRule } from './simulate.js';
import { SOURCE_NAMES, type SourceName } from './sources.js';

export interface CliOptions {
  readonly help: boolean;
  readonly rounds: number;
  readonly houseEdge: string;
  readonly maxMultiplierCents: number;
  readonly targetsCents: readonly number[];
  readonly tieRule: TieRule;
  readonly source: SourceName;
  /** Also compute every round with the other source and count the disagreements. */
  readonly crossCheck: boolean;
  readonly publicSalt: string;
  readonly chainLabel: string | null;
  readonly json: boolean;
}

/** Test value of GAME-RULES §5.2 (maxMultiplier is still to be decided by the product owner). */
export const DEFAULT_MAX_MULTIPLIER = '1000';
export const DEFAULT_PUBLIC_SALT = 'shivala-simulation-salt-not-a-real-block-hash';

export const USAGE = `Usage: npm run simulate -w @shivala/simulation -- [options]

  --rounds <n>           number of rounds to play (default 1000000)
  --house-edge <d>       house edge as a decimal (default 0.03)
  --max-multiplier <x>   maximum multiplier (default ${DEFAULT_MAX_MULTIPLIER}, a test value)
  --targets <list>       auto-cashout targets, comma separated (default 1.01,2,10,100)
  --tie-rule <win|lose>  outcome when the crash point equals the target (default win: GAME-RULES R-2, D-020)
  --source <name>        crash point source: reference (default, independent oracle) or fairness (@shivala/fairness)
  --cross-check          also compute every round with the other source; any disagreement is listed
                         with its seed and the exit code is 1
  --salt <text>          public salt (default: a test value)
  --chain-label <text>   derive the throwaway seed chain from a public label, for reproducible runs
                         (default: random chain, never written anywhere)
  --json                 print the result as JSON instead of text
  --help                 show this help
`;

function isSourceName(value: string): value is SourceName {
  return SOURCE_NAMES.some((name) => name === value);
}

export function parseCliOptions(argv: readonly string[]): CliOptions {
  const { values } = parseArgs({
    args: [...argv],
    strict: true,
    allowPositionals: false,
    options: {
      rounds: { type: 'string', default: '1000000' },
      'house-edge': { type: 'string', default: '0.03' },
      'max-multiplier': { type: 'string', default: DEFAULT_MAX_MULTIPLIER },
      targets: { type: 'string', default: '1.01,2,10,100' },
      'tie-rule': { type: 'string', default: 'win' },
      source: { type: 'string', default: 'reference' },
      'cross-check': { type: 'boolean', default: false },
      salt: { type: 'string', default: DEFAULT_PUBLIC_SALT },
      'chain-label': { type: 'string' },
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (!/^[1-9]\d*$/.test(values.rounds) || !Number.isSafeInteger(Number(values.rounds))) {
    throw new RangeError(`--rounds must be a positive integer, got "${values.rounds}"`);
  }
  toHouseEdge(values['house-edge']);
  const tieRule = values['tie-rule'];
  if (tieRule !== 'win' && tieRule !== 'lose') {
    throw new RangeError(`--tie-rule must be "win" or "lose", got "${tieRule}"`);
  }
  if (!isSourceName(values.source)) {
    throw new RangeError(`--source must be one of ${SOURCE_NAMES.join(', ')}, got "${values.source}"`);
  }
  return {
    help: values.help,
    rounds: Number(values.rounds),
    houseEdge: values['house-edge'],
    maxMultiplierCents: parseMultiplierToCents(values['max-multiplier']),
    targetsCents: values.targets.split(',').map((target) => parseMultiplierToCents(target.trim())),
    tieRule,
    source: values.source,
    crossCheck: values['cross-check'],
    publicSalt: values.salt,
    chainLabel: values['chain-label'] ?? null,
    json: values.json,
  };
}
