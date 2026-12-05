import { HttpWalletClient, OperatorWalletClient } from '@shivala/wallet-connector';
import type { WalletCallReport } from '@shivala/wallet-connector';
import { Redis } from 'ioredis';

import { HttpBetsClient, HttpLegacyBetsClient, legacyBetsApi } from './bets-client.js';
import type { BetsApi } from './bets-client.js';
import { GatewayConfigError, readGatewayConfig } from './config.js';
import type { GatewayConfig, OperatorConfig } from './config.js';
import { Gateway } from './gateway.js';
import type { GatewayLogger } from './logger.js';
import { createJsonLogger, errorName } from './logger.js';
import { createOperatorRegistry } from './operators.js';
import type { GatewayOperator } from './operators.js';
import { startPresence } from './presence.js';
import { createRedisGatewayPorts } from './redis-adapters.js';
import { createSessionVerifier, listSessionVerifierStartRefusals } from './session-verifier.js';

/**
 * The gateway PROCESS: `npm run start -w @shivala/gateway` (README.md of this workspace).
 * Configured by the environment, JSON journal on the standard output, clean stop on SIGTERM
 * and SIGINT. Exit codes: 0 after a clean stop, 1 when it refuses to start or fails.
 */
export interface RunningGateway {
  readonly gateway: Gateway;
  readonly port: number;
  stop(): Promise<void>;
}

export class GatewayStartRefusedError extends Error {
  override readonly name = 'GatewayStartRefusedError';
  readonly code: string;
  constructor(code: string, detail: string) {
    super(`${code}${detail === '' ? '' : `: ${detail}`}`);
    this.code = code;
  }
}

/**
 * The wallet client of one operator. The default operator speaks contract 1.0 (XOF, the
 * simulated Bet360 of Jon Do); every other one contract 1.1, which answers in the operator's
 * currency: a 1.0 client reads an answer in EUR as unreadable, and Jane Doe of `demo-eur`
 * could not be validated (`play:full`, J6).
 */
export function createGatewayWallet(operator: OperatorConfig, options: { readonly isDefault: boolean; readonly development: boolean; readonly logger: GatewayLogger }): HttpWalletClient | OperatorWalletClient {
  const observer = {
    onCall(report: WalletCallReport) {
      if (report.outcome !== 'OK') options.logger.warn('wallet_call', { operatorId: operator.operatorId, call: report.call, outcome: report.outcome, code: report.code, reason: report.unknownReason, status: report.httpStatus });
    },
  };
  const connection = { baseUrl: operator.walletBaseUrl, keyId: operator.walletKeyId, secret: operator.walletSecret, allowInsecureHttp: options.development };
  return options.isDefault
    ? new HttpWalletClient({ ...connection, observer })
    : new OperatorWalletClient({ ...connection, operatorId: operator.operatorId, currency: operator.currency, active: operator.live }, observer);
}

/** Builds and starts a gateway from a configuration. Exported so that a test starts the very assembly the process runs. */
export async function startGateway(config: GatewayConfig, env: Readonly<Record<string, string | undefined>>, logger: GatewayLogger): Promise<RunningGateway> {
  const simulatedKeys = config.simulatedSessionKey === null ? undefined : [config.simulatedSessionKey];
  // D-097 point 7: no verifier of real tokens exists; in mode `real` the gateway does not start.
  const refusals = listSessionVerifierStartRefusals({ mode: config.mode, env, ...(simulatedKeys === undefined ? {} : { simulatedKeys }) });
  const first = refusals[0];
  if (first !== undefined) throw new GatewayStartRefusedError(first.code, first.details.join(','));

  const connect = async (name: string): Promise<Redis> => {
    const redis = new Redis(config.redisUrl, { connectionName: name, lazyConnect: true, maxRetriesPerRequest: 2 });
    redis.on('error', (error) => {
      logger.warn('redis_error', { connection: name, error: errorName(error) });
    });
    await redis.connect();
    return redis;
  };
  const redis = await connect('shivala-gateway');
  const subscriber = await connect('shivala-gateway-sub');
  // One wallet client per operator: a player is validated by the wallet of HIS operator (D-111).
  const wallets = config.operators.map((operator) => createGatewayWallet(operator, { isDefault: operator.operatorId === config.defaultOperatorId, development: config.development, logger }));
  const closeWallets = (): void => {
    for (const wallet of wallets) wallet.close();
  };
  const operators: GatewayOperator[] = config.operators.map((operator, index) => {
    const wallet = wallets[index] as HttpWalletClient | OperatorWalletClient;
    return {
      operatorId: operator.operatorId,
      currency: operator.currency,
      live: operator.live,
      wallet,
      fallbackPublicConfig: operator.fallbackPublicConfig,
      verifier: createSessionVerifier({
        mode: config.mode,
        wallet,
        ...(simulatedKeys === undefined ? {} : { simulatedKeys }),
        alerts: {
          raise(alert) {
            logger.error('alert', { code: alert.code, operatorId: operator.operatorId, ...alert.context });
          },
        },
      }),
    };
  });
  const betsOptions = { baseUrl: config.betsBaseUrl, keyId: config.internalKeyId, secret: config.internalSecret, timeoutMs: config.betsTimeoutMs, logger };
  const bets: BetsApi = config.betsApiVersion === 'v2' ? new HttpBetsClient(betsOptions) : legacyBetsApi(new HttpLegacyBetsClient(betsOptions), { operatorId: config.defaultOperatorId, currency: 'XOF' });
  const gateway = new Gateway({
    ...createRedisGatewayPorts({ redis, subscriber, ...(config.gatewayId === null ? {} : { gatewayId: config.gatewayId }) }),
    bets,
    operators: createOperatorRegistry(operators, config.defaultOperatorId),
    launcher: config.launchKeys.length === 0 || config.gameUrl === null ? null : { keys: config.launchKeys, gameUrl: config.gameUrl },
    logger,
    settings: config.settings,
  });
  let port: number;
  let stopPresence: () => void = () => undefined;
  try {
    port = await gateway.listen(config.port, config.host);
    // Connected players per operator, for the live screen of the back-office (J6-Y2).
    stopPresence = startPresence(redis, gateway.gatewayId, () => gateway.measures().sessionsByOperator, logger);
  } catch (error) {
    closeWallets();
    redis.disconnect();
    subscriber.disconnect();
    throw error;
  }
  let stopping: Promise<void> | null = null;
  return {
    gateway,
    port,
    stop() {
      stopping ??= (async () => {
        stopPresence();
        await gateway.close();
        closeWallets();
        await Promise.all([redis.quit().catch(() => undefined), subscriber.quit().catch(() => undefined)]);
      })();
      return stopping;
    },
  };
}

/** Entry of the process. Returns the exit code. */
export async function main(env: Readonly<Record<string, string | undefined>>): Promise<number> {
  let logger = createJsonLogger();
  try {
    const config = readGatewayConfig(env);
    logger = createJsonLogger({ level: config.logLevel });
    logger.info('gateway_starting', { mode: config.mode, development: config.development, betsApiVersion: config.betsApiVersion, defaultOperatorId: config.defaultOperatorId });
    const running = await startGateway(config, env, logger);
    return await new Promise<number>((resolve) => {
      const stop = (signal: string): void => {
        logger.info('gateway_stopping', { signal });
        // A stop that hangs must not keep the process: the orchestrator would kill it anyway.
        const forced = setTimeout(() => {
          logger.error('gateway_stop_forced');
          resolve(1);
        }, 10_000);
        forced.unref();
        void running.stop().then(
          () => {
            resolve(0);
          },
          (error: unknown) => {
            logger.error('gateway_stop_failed', { error: errorName(error) });
            resolve(1);
          },
        );
      };
      process.once('SIGTERM', () => {
        stop('SIGTERM');
      });
      process.once('SIGINT', () => {
        stop('SIGINT');
      });
    });
  } catch (error) {
    if (error instanceof GatewayConfigError || error instanceof GatewayStartRefusedError) {
      // The message of these two errors is built here and quotes no secret.
      logger.error('gateway_start_refused', { code: error.code, detail: error.message });
    } else {
      logger.error('gateway_start_failed', { error: errorName(error) });
    }
    return 1;
  }
}

// Run only when this file is the entry of the process (`node dist/main.js`), not when imported.
if (process.argv[1] !== undefined && import.meta.filename === process.argv[1]) {
  process.exitCode = await main(process.env);
  // Nothing is left open after a clean stop; a refusal to start may leave a connection attempt behind.
  if (process.exitCode !== 0) process.exit(process.exitCode);
}
