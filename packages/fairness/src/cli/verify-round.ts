import { formatMultiplierCents } from '../crash-point.js';
import { FairnessInputError } from '../errors.js';
import type { RoundVerdict, RoundVerificationInput } from '../verify-round.js';
import { verifyRound } from '../verify-round.js';

/**
 * Command-line verification of one round (J1-K2, verdict and exit codes: J2-K4, D-052).
 * "Manche vérifiée" and exit code 0 are reserved for the `VERIFIED` verdict.
 * This module is pure: it turns arguments into text and an exit code.
 * `verify-round-main.ts` does the actual printing.
 * Messages are in French: the tool is meant for players.
 */

export const EXIT_VERIFIED = 0;
export const EXIT_VERIFICATION_FAILED = 1;
export const EXIT_USAGE = 2;
/** Chain link checked, crash point recomputed but compared with nothing (D-052). */
export const EXIT_CHAIN_ONLY = 3;

export const LABEL_VERIFIED = 'Résultat : manche vérifiée';
export const LABEL_CHAIN_ONLY = 'Résultat : chaînage vérifié ; point d’arrêt recalculé, non comparé';
export const LABEL_FAILED = 'Résultat : ÉCHEC DE LA VÉRIFICATION';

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
  '  --crash-point           point d’arrêt publié, à comparer (exemple : 2.37) ; nécessaire',
  '                          pour conclure « manche vérifiée »',
  '',
  'Code de sortie : 0 manche vérifiée (chaînage ET point d’arrêt comparé) ; 1 vérification en échec ;',
  '                 2 arguments invalides ; 3 chaînage vérifié, point d’arrêt recalculé mais non comparé',
  '                 (--crash-point absent).',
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

const OUTCOMES: Readonly<Record<RoundVerdict, { readonly label: string; readonly exitCode: number }>> = {
  VERIFIED: { label: LABEL_VERIFIED, exitCode: EXIT_VERIFIED },
  CHAIN_ONLY: { label: LABEL_CHAIN_ONLY, exitCode: EXIT_CHAIN_ONLY },
  FAILED: { label: LABEL_FAILED, exitCode: EXIT_VERIFICATION_FAILED },
};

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
          ? `Point d’arrêt publié    : ${display(input.claimedCrashPointCents)} — conforme`
          : `Point d’arrêt publié    : ${display(input.claimedCrashPointCents)} — NON CONFORME`,
      );
    }
    lines.push(
      'Paramètres utilisés (à comparer à ceux publiés pour cette manche) :',
      `  sel public             : ${input.publicSalt}`,
      `  marge                  : ${input.houseEdgeBps} points de base`,
      `  multiplicateur maximal : ${display(input.maxMultiplierCents)} (${input.maxMultiplierCents} centièmes)`,
    );
    if (result.verdict === 'CHAIN_ONLY') {
      lines.push(
        'Point d’arrêt publié    : non fourni (--crash-point) — aucune comparaison faite.',
        'Un sel, une marge ou un multiplicateur maximal faux ne sont pas détectés sans cette comparaison.',
      );
    }
    lines.push(OUTCOMES[result.verdict].label, '');
    return {
      exitCode: OUTCOMES[result.verdict].exitCode,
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
