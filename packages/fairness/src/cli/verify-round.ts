import { formatMultiplierCents } from '../crash-point.js';
import { FairnessInputError } from '../errors.js';
import type { RoundVerificationInput } from '../verify-round.js';
import { verifyRound } from '../verify-round.js';

/**
 * Command-line verification of one round (J1-K2). This module is pure: it turns arguments
 * into text and an exit code. `verify-round-main.ts` does the actual printing.
 * Messages are in French: the tool is meant for players.
 */

export const EXIT_VERIFIED = 0;
export const EXIT_VERIFICATION_FAILED = 1;
export const EXIT_USAGE = 2;

export interface CliResult {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;
}

export const USAGE = [
  'Vérification d’une manche (docs/FAIRNESS.md).',
  '',
  'Usage : verify-round --seed <hex64> --previous-seed <hex64> --salt <texte>',
  '                     --house-edge-bps <entier> --max-multiplier-cents <entier>',
  '                     [--crash-point <x,xx>]',
  '',
  '  --seed                  graine révélée à la fin de la manche (64 caractères hexadécimaux)',
  '  --previous-seed         empreinte publiée avant la manche = graine révélée par la manche précédente',
  '  --salt                  sel public, exactement tel que publié',
  '  --house-edge-bps        marge en points de base (3 % = 300)',
  '  --max-multiplier-cents  multiplicateur maximal en centièmes (1000,00x = 100000)',
  '  --crash-point           point d’arrêt affiché, à comparer (exemple : 2.37) ; facultatif',
  '',
  'Code de sortie : 0 manche vérifiée ; 1 vérification en échec ; 2 arguments invalides.',
  '',
].join('\n');

const OPTION_NAMES = [
  '--seed',
  '--previous-seed',
  '--salt',
  '--house-edge-bps',
  '--max-multiplier-cents',
  '--crash-point',
] as const;
type OptionName = (typeof OPTION_NAMES)[number];

function isOptionName(value: string): value is OptionName {
  return OPTION_NAMES.some((name) => name === value);
}

function parseOptions(argv: readonly string[]): Map<OptionName, string> {
  const options = new Map<OptionName, string>();
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i];
    const value = argv[i + 1];
    if (name === undefined || !isOptionName(name)) {
      throw new FairnessInputError(`option inconnue : ${name ?? ''}`);
    }
    if (value === undefined) {
      throw new FairnessInputError(`valeur manquante pour ${name}`);
    }
    if (options.has(name)) {
      throw new FairnessInputError(`option répétée : ${name}`);
    }
    options.set(name, value);
  }
  return options;
}

function required(options: Map<OptionName, string>, name: OptionName): string {
  const value = options.get(name);
  if (value === undefined) {
    throw new FairnessInputError(`option obligatoire absente : ${name}`);
  }
  return value;
}

function parseInteger(text: string, name: OptionName): number {
  if (!/^\d{1,15}$/.test(text)) {
    throw new FairnessInputError(`${name} : entier attendu`);
  }
  return Number.parseInt(text, 10);
}

/** "2.37", "2,37", "2.3", "2" or "2.37x" -> 237, with integer arithmetic only. */
export function parseMultiplierToCents(text: string): number {
  const match = /^(\d{1,13})(?:[.,](\d{1,2}))?x?$/i.exec(text.trim());
  if (match === null) {
    throw new FairnessInputError('--crash-point : multiplicateur attendu, avec au plus 2 décimales (exemple : 2.37)');
  }
  const units = Number.parseInt(match[1] ?? '0', 10);
  const decimals = (match[2] ?? '').padEnd(2, '0');
  return units * 100 + Number.parseInt(decimals, 10);
}

function display(multiplierCents: number): string {
  return `${formatMultiplierCents(multiplierCents).replace('.', ',')}x`;
}

/** Runs the verification for the given arguments (without the node binary and script path). */
export function runVerifyRoundCli(argv: readonly string[]): CliResult {
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    return { exitCode: argv.length === 0 ? EXIT_USAGE : EXIT_VERIFIED, stdout: USAGE, stderr: '' };
  }
  try {
    const options = parseOptions(argv);
    const claimedText = options.get('--crash-point');
    const base = {
      seed: required(options, '--seed').trim().toLowerCase(),
      previousSeed: required(options, '--previous-seed').trim().toLowerCase(),
      publicSalt: required(options, '--salt'),
      houseEdgeBps: parseInteger(required(options, '--house-edge-bps'), '--house-edge-bps'),
      maxMultiplierCents: parseInteger(required(options, '--max-multiplier-cents'), '--max-multiplier-cents'),
    };
    const input: RoundVerificationInput =
      claimedText === undefined ? base : { ...base, claimedCrashPointCents: parseMultiplierToCents(claimedText) };

    const result = verifyRound(input);
    const lines = [
      `Empreinte de la graine révélée (SHA-256) : ${result.seedHash}`,
      `Empreinte publiée avant la manche        : ${input.previousSeed}`,
      result.chainValid
        ? 'Chaînage : chaîne valide (les deux empreintes sont identiques)'
        : 'Chaînage : CHAÎNE INVALIDE (les deux empreintes diffèrent)',
      `Point d’arrêt recalculé : ${display(result.crashPointCents)} (${result.crashPointCents} centièmes)`,
    ];
    if (input.claimedCrashPointCents !== undefined) {
      lines.push(
        result.crashPointMatches === true
          ? `Point d’arrêt affiché   : ${display(input.claimedCrashPointCents)} — conforme`
          : `Point d’arrêt affiché   : ${display(input.claimedCrashPointCents)} — NON CONFORME`,
      );
    }
    lines.push(result.valid ? 'Résultat : manche vérifiée' : 'Résultat : ÉCHEC DE LA VÉRIFICATION', '');
    return {
      exitCode: result.valid ? EXIT_VERIFIED : EXIT_VERIFICATION_FAILED,
      stdout: lines.join('\n'),
      stderr: '',
    };
  } catch (error: unknown) {
    if (error instanceof FairnessInputError) {
      return { exitCode: EXIT_USAGE, stdout: '', stderr: `Arguments invalides : ${error.message}\n\n${USAGE}` };
    }
    throw error;
  }
}
