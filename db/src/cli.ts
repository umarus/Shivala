import { readDatabaseUrl } from './database-url.js';
import { seedDemonstrationGameConfig, seedDemonstrationOperators, seedDevelopmentGameConfig } from './dev-seed.js';
import { findDrift, formatStatus } from './migration-status.js';
import { applyMigrations, readMigrationStatus } from './migrator.js';

const USAGE = 'Usage: node dist/cli.js <up|status|seed-dev|seed-demo|seed-demo-operators>   (see db/README.md)';

function print(line: string): void {
  process.stdout.write(`${line}\n`);
}

function printError(line: string): void {
  process.stderr.write(`${line}\n`);
}

async function run(command: string | undefined): Promise<number> {
  if (command !== 'up' && command !== 'status' && command !== 'seed-dev' && command !== 'seed-demo' && command !== 'seed-demo-operators') {
    printError(USAGE);
    return 2;
  }

  const config = readDatabaseUrl(process.env);
  if (!config.ok) {
    printError(`${config.code}: ${config.message}`);
    return 2;
  }
  const { connectionString } = config;

  if (command === 'up') {
    const applied = await applyMigrations({ connectionString });
    if (applied.length === 0) {
      print('Nothing to do: the database is up to date.');
    } else {
      for (const migration of applied) {
        print(`Applied ${migration.fileName}`);
      }
      print(`${applied.length} migration(s) applied.`);
    }
    return 0;
  }

  if (command === 'seed-dev') {
    const inserted = await seedDevelopmentGameConfig({ connectionString, env: process.env });
    print(`${inserted} game_config row(s) inserted (TEST VALUES - FICTITIOUS, development only).`);
    return 0;
  }

  if (command === 'seed-demo') {
    const inserted = await seedDemonstrationGameConfig({ connectionString, env: process.env });
    print(`${inserted} game_config row(s) inserted (DEMONSTRATION VALUES - NOT PRODUCT DECISIONS, development with the simulated Bet360 only).`);
    return 0;
  }

  if (command === 'seed-demo-operators') {
    const inserted = await seedDemonstrationOperators({ connectionString, env: process.env });
    print(`${inserted} row(s) inserted: the demonstration operator demo-eur and its limits in euro cents (development with the simulated platform only).`);
    return 0;
  }

  const entries = await readMigrationStatus({ connectionString });
  print(formatStatus(entries));
  if (findDrift(entries).length > 0) {
    printError('Conflict: an applied migration was modified or deleted. An applied migration is never modified.');
    return 1;
  }
  return 0;
}

try {
  process.exitCode = await run(process.argv[2]);
} catch (error) {
  // Message only: no stack, and the connection string is never part of it.
  printError(`Database command failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
