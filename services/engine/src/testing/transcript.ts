import type { EngineLogger, LogContext } from '../logger.js';
import type { EngineOutput, OutputSink } from '../output.js';
import { MemoryOutput } from './memory.js';

/**
 * Everything that leaves a state machine, in the order it left: outputs and log lines, and
 * whatever an observer adds (renderings of the machine). Used by the secrecy tests, which
 * look at ALL of it.
 */
export type TranscriptEntry =
  | { readonly kind: 'OUTPUT'; readonly output: EngineOutput }
  | { readonly kind: 'LOG'; readonly level: string; readonly event: string; readonly context: LogContext }
  | { readonly kind: 'PROBE'; readonly text: string };

export class Transcript {
  readonly entries: TranscriptEntry[] = [];
  /** The outputs alone, for the round driver. */
  readonly output = new MemoryOutput();

  readonly sink: OutputSink = {
    write: (output: EngineOutput): void => {
      this.entries.push({ kind: 'OUTPUT', output });
      this.output.write(output);
    },
  };

  readonly logger: EngineLogger = {
    info: (event, context) => this.#log('info', event, context),
    warn: (event, context) => this.#log('warn', event, context),
    error: (event, context) => this.#log('error', event, context),
  };

  probe(text: string): void {
    this.entries.push({ kind: 'PROBE', text });
  }

  #log(level: string, event: string, context: LogContext): void {
    this.entries.push({ kind: 'LOG', level, event, context });
  }
}

const HEX_256 = /[0-9a-f]{64}/gi;
const OUTCOME_FIELD = /"(seed|crashPoint|crashPointCents|crashElapsedMs)"\s*:|\b(seed|crashPoint|crashPointCents|crashElapsedMs):/;

export interface SecrecyViolation {
  readonly index: number;
  readonly rule: 'SEED_BEFORE_REVEAL' | 'OUTCOME_FIELD_WHILE_SEALED';
  readonly detail: string;
}

export interface SecrecyScan {
  readonly violations: readonly SecrecyViolation[];
  /** Occurrences of a chain seed found in the transcript (all after their reveal, if no violation). */
  readonly seedOccurrences: number;
  /** Entries observed while a round was sealed. */
  readonly sealedEntries: number;
  readonly reveals: number;
}

/**
 * Scans a transcript for a leak of the outcome of a round (SPEC §3), knowing the seeds of the
 * chain from outside the machine.
 *
 * - `SEED_BEFORE_REVEAL`: the seed of a round appears, anywhere, in any entry that precedes
 *   the event that reveals it (`engine.round_crashed` or `engine.round_voided`). Because the
 *   fingerprint of round N+1 IS the seed of round N, this also proves that nothing of round
 *   N+1 exists before round N has revealed its seed (D-062).
 * - `OUTCOME_FIELD_WHILE_SEALED`: between the opening of a round and its reveal, an entry has
 *   a field named like the outcome (`seed`, `crashPoint`, `crashPointCents`, `crashElapsedMs`).
 *
 * @param seedIndex seed (lowercase hex) -> chain index, for every seed the machine may use.
 */
export function scanTranscript(entries: readonly TranscriptEntry[], seedIndex: ReadonlyMap<string, number>): SecrecyScan {
  const violations: SecrecyViolation[] = [];
  const chainIndexOfRound = new Map<string, number>();
  const revealed = new Set<number>();
  let sealedRoundId: string | null = null;
  let seedOccurrences = 0;
  let sealedEntries = 0;
  let reveals = 0;

  entries.forEach((entry, index) => {
    if (entry.kind === 'OUTPUT') {
      const { output } = entry;
      if (output.kind === 'CHAIN_CURSOR') {
        // First output of a round: from here on, and until the reveal, the round is sealed.
        chainIndexOfRound.set(output.cursor.roundId, output.cursor.chainIndex);
        sealedRoundId = output.cursor.roundId;
      } else if (output.kind === 'EVENT' && (output.event.type === 'engine.round_crashed' || output.event.type === 'engine.round_voided')) {
        const chainIndex = chainIndexOfRound.get(output.event.roundId);
        if (chainIndex !== undefined) revealed.add(chainIndex);
        if (sealedRoundId === output.event.roundId) sealedRoundId = null;
        reveals += 1;
      }
    }
    const text = entry.kind === 'PROBE' ? entry.text : JSON.stringify(entry);
    for (const match of text.matchAll(HEX_256)) {
      const chainIndex = seedIndex.get(match[0].toLowerCase());
      if (chainIndex === undefined) continue;
      seedOccurrences += 1;
      if (!revealed.has(chainIndex)) {
        violations.push({ index, rule: 'SEED_BEFORE_REVEAL', detail: `seed of chain index ${String(chainIndex)} in a ${entry.kind} entry` });
      }
    }
    if (sealedRoundId !== null) {
      sealedEntries += 1;
      if (OUTCOME_FIELD.test(text)) {
        violations.push({ index, rule: 'OUTCOME_FIELD_WHILE_SEALED', detail: `round ${sealedRoundId}, ${entry.kind} entry` });
      }
    }
  });
  return { violations, seedOccurrences, sealedEntries, reveals };
}
