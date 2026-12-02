import { ConfigStartupError } from './config-service.js';
import { ProcessConfigError } from './process-config.js';
import { MigrationsNotAppliedError, startBetsProcess } from './process.js';

/**
 * Entry point of the bets service: `npm run start -w @shivala/bets` (README, "Lancer le
 * service"). Configured by environment variables only; stops properly on SIGTERM and SIGINT.
 *
 * Exit codes: 0 after a graceful stop; 2 when the process refused to start on its
 * configuration (the message names the variable or the condition, never a value); 1 for any
 * other failure.
 */
const STOP_TIMEOUT_MS = 20_000;

try {
  const running = await startBetsProcess(process.env);
  let stopping = false;
  const stop = (signal: string): void => {
    if (stopping) return;
    stopping = true;
    process.stderr.write(`bets: ${signal} received, stopping\n`);
    // A stop that hangs must not keep the process alive for ever: every duty is in the database.
    const forced = setTimeout(() => process.exit(1), STOP_TIMEOUT_MS);
    forced.unref();
    void running.stop().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  };
  process.once('SIGTERM', () => {
    stop('SIGTERM');
  });
  process.once('SIGINT', () => {
    stop('SIGINT');
  });
} catch (error) {
  const refusal = error instanceof ProcessConfigError || error instanceof ConfigStartupError || error instanceof MigrationsNotAppliedError;
  // Message only: no stack, and neither a connection string nor a secret is ever part of it.
  process.stderr.write(`bets: ${refusal ? 'refused to start' : 'failed to start'}: ${error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error'}\n`);
  process.exit(refusal ? 2 : 1);
}
