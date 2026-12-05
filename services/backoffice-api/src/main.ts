import { startBackofficeApi } from './app.js';
import { BackofficeConfigError, readBackofficeConfig } from './config.js';
import { Database } from './database.js';
import { DEMO_ACCOUNTS, createDemoAccounts, demoCode } from './demo.js';
import { LOG_LEVELS, createJsonLogger, errorName } from './logger.js';
import type { LogLevel } from './logger.js';

/**
 * `node dist/main.js serve` (default): the back-office API.
 * `node dist/main.js demo`: the demonstration accounts (development only).
 * `node dist/main.js totp`: the current code of the demonstration accounts (development only).
 */
async function main(): Promise<void> {
  const command = process.argv[2] ?? 'serve';
  const level = (LOG_LEVELS as readonly string[]).includes(process.env['LOG_LEVEL'] ?? '') ? (process.env['LOG_LEVEL'] as LogLevel) : 'info';
  const logger = createJsonLogger({ level });
  let config;
  try {
    config = readBackofficeConfig();
  } catch (error) {
    if (error instanceof BackofficeConfigError) {
      logger.error('configuration_refused', { variable: error.variable, reason: error.message });
      process.exitCode = 1;
      return;
    }
    throw error;
  }
  const say = (line: string): void => void process.stdout.write(`${line}\n`);

  if (command === 'totp') {
    if (!config.development) {
      logger.error('demo_refused', { reason: 'development only' });
      process.exitCode = 1;
      return;
    }
    say(demoCode());
    return;
  }

  if (command === 'demo') {
    const db = new Database(config.databaseUrl, 2);
    try {
      const result = await createDemoAccounts(config, db);
      say(`Comptes de démonstration (développement seulement) : ${String(result.created.length)} créés, ${String(result.existing.length)} déjà là, ${String(result.skipped.length)} sans leur opérateur.`);
      for (const account of DEMO_ACCOUNTS) say(`  ${account.email}  ${account.role}${account.operatorId === null ? '' : ` ${account.operatorId}`}`);
      say('Mot de passe et secret du second facteur : services/backoffice-api/README.md (valeurs publiques de développement).');
    } catch (error) {
      logger.error('demo_failed', { error: errorName(error) });
      process.exitCode = 1;
    } finally {
      await db.close();
    }
    return;
  }

  if (command !== 'serve') {
    logger.error('unknown_command', { command });
    process.exitCode = 2;
    return;
  }
  const api = await startBackofficeApi({ config, logger });
  let stopping = false;
  const stop = (): void => {
    if (stopping) return;
    stopping = true;
    logger.info('backoffice_api_stopping', {});
    api.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((error: unknown) => {
  createJsonLogger().error('backoffice_api_crashed', { error: errorName(error) });
  process.exitCode = 1;
});
