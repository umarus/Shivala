import { createHash, createHmac, randomBytes } from 'node:crypto';

import { validate } from '@shivala/protocol';
import type { OperatorCurrency, OperatorId } from '@shivala/protocol';
import {
  OPERATOR_AUTH_HEADERS,
  OPERATOR_LAUNCH_API,
  buildOperatorSigningText,
  launchRequestSchema,
  launchResponseSchema,
} from '@shivala/protocol/multi-operator';
import type { LaunchRequest, LaunchResponse } from '@shivala/protocol/multi-operator';
import { DEMO_PLAYER_ID_PATTERN, JON_DO_DEMO_ACCOUNT, SIMULATED_PLATFORM_DEV_KEY, listSimulationStartRefusals } from '@shivala/protocol/simulated';
import type { SimulatedIntegrationSettings } from '@shivala/protocol/simulated';

import { SIMULATOR_DEV_OPERATOR_WALLET_KEYS } from '../dev-wallet-key.js';
import { SimulatedWalletForbiddenError } from './guards.js';
import { buildSimulatedWallet } from './simulated-wallet.js';
import { statementOfSimulatedMovements } from '../statement.js';
import type { SimulatedAnswer, SimulatedWallet } from './simulated-wallet.js';

/**
 * THE SIMULATED OPERATORS (J6-M2; BACKOFFICE.md §8.3; D-098, D-111, D-114): what stands for
 * "an operator, its site and its wallet" on a developer's machine, so that the multi-operator
 * platform is built without any real operator. Each simulated operator is ONE local server:
 *
 * - its WALLET, contract 1.1, in its currency: balances in MINOR units (the franc for XOF, the
 *   cent for EUR), its own signing key, its own failures to inject;
 * - `POST /sim/session` `{ playerId }`: the operator's site gives a session token to one of its
 *   demonstration players. An opaque token, known to this wallet only (D-111: the format of an
 *   operator's token is the operator's business);
 * - `POST /sim/launch` `{ playerId, language, returnUrl }`: the operator's SERVER launches the
 *   game (D-111): it issues a token, then calls the platform's `POST /operator/v1/launch`,
 *   signed with ITS launcher key, and answers what the platform answered (the launch URL and
 *   its ticket, or the refusal).
 *
 * The two demonstration operators: `demo-xof` with Jon Do (5 000 000 F) and `demo-eur` with
 * Jane Doe (5 000,00 € = `500000` cents).
 *
 * FOR TESTS AND DEVELOPMENT ONLY (D-097, unchanged): nothing is built unless `NODE_ENV` is
 * `development` or `test` AND `BET360_INTEGRATION_MODE` is `simulated`, with development keys
 * (`dev-only-not-a-secret…`) and demonstration players (`sim-…`) only; it listens on the loopback
 * interface only; tokens and secrets are never logged (this file logs nothing).
 */

/** A demonstration player of an operator. `openingBalance` in MINOR units of the operator's currency. */
export interface SimulatedOperatorAccount {
  readonly playerId: string;
  readonly displayName: string;
  readonly openingBalance: number;
}

/** A key of the simulation: a development key, whose secret starts with the development marker. */
export interface SimulatedOperatorKey {
  readonly keyId: string;
  readonly secret: string;
}

export interface SimulatedOperatorSpec {
  readonly operatorId: OperatorId;
  readonly currency: OperatorCurrency;
  readonly accounts: readonly SimulatedOperatorAccount[];
  /** The key our calls to this operator's wallet are signed with. */
  readonly walletKey: SimulatedOperatorKey;
  /** The key this operator's server signs its calls to our launcher with. */
  readonly launcherKey: SimulatedOperatorKey;
}

/** Jane Doe, the demonstration player of `demo-eur`: 5 000,00 € on her account. Play money. */
export const JANE_DOE_EUR_DEMO_ACCOUNT = {
  playerId: 'sim-jane-doe',
  displayName: 'Jane Doe',
  /** 5 000.00 EUR, in cents. */
  openingBalance: 500_000,
} as const satisfies SimulatedOperatorAccount;

/** Published DEVELOPMENT keys of the launchers of the demonstration operators. Not secrets (D-097). */
export const SIMULATOR_DEV_OPERATOR_LAUNCHER_KEYS = {
  'demo-xof': { keyId: 'dev-launch-demo-xof', secret: 'dev-only-not-a-secret:shivala-simulated-launcher:demo-xof:v1' },
  'demo-eur': { keyId: 'dev-launch-demo-eur', secret: 'dev-only-not-a-secret:shivala-simulated-launcher:demo-eur:v1' },
} as const;

/** The two demonstration operators of the platform of development (BACKOFFICE.md §8.3). */
export const DEMO_OPERATORS: readonly SimulatedOperatorSpec[] = Object.freeze([
  {
    operatorId: 'demo-xof',
    currency: 'XOF',
    accounts: [{ playerId: JON_DO_DEMO_ACCOUNT.playerId, displayName: JON_DO_DEMO_ACCOUNT.displayName, openingBalance: JON_DO_DEMO_ACCOUNT.openingBalance }],
    walletKey: SIMULATOR_DEV_OPERATOR_WALLET_KEYS['demo-xof'],
    launcherKey: SIMULATOR_DEV_OPERATOR_LAUNCHER_KEYS['demo-xof'],
  },
  {
    operatorId: 'demo-eur',
    currency: 'EUR',
    accounts: [JANE_DOE_EUR_DEMO_ACCOUNT],
    walletKey: SIMULATOR_DEV_OPERATOR_WALLET_KEYS['demo-eur'],
    launcherKey: SIMULATOR_DEV_OPERATOR_LAUNCHER_KEYS['demo-eur'],
  },
]);

/** Paths of the routes of the operator's site, beside its wallet. */
export const SIMULATED_OPERATOR_ROUTES = {
  session: '/sim/session',
  launch: '/sim/launch',
  /** J3-M2: `{ fromMs, toMs }` -> the statement of the wallet over `[fromMs, toMs)` (what P-9 asks of a real one). */
  statement: '/sim/statement',
} as const;

/** Base path of the wallet of a simulated operator, on its own server. */
export const SIMULATED_OPERATOR_WALLET_BASE_PATH = '/wallet/v1';

export interface SimulatedOperatorOptions {
  readonly spec: SimulatedOperatorSpec;
  /** Environment checked for the two keys of D-097; defaults to the environment of the process. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** URL of the platform's launcher (`https://…/operator/v1/launch`, or `http://127.0.0.1:…` in development). */
  readonly launcherUrl?: string;
  /** Life of a token, ms. Default 5 minutes. */
  readonly tokenLifeMs?: number;
  readonly nowMs?: () => number;
  readonly settings?: Readonly<Partial<SimulatedIntegrationSettings>>;
  /** HTTP client of the launch call; `fetch` by default. Injected in tests. */
  readonly fetch?: typeof fetch;
}

/** What `POST /sim/session` answers. */
export interface SimulatedOperatorSession {
  readonly operatorId: OperatorId;
  readonly playerId: string;
  readonly displayName: string;
  readonly currency: OperatorCurrency;
  readonly token: string;
  readonly expiresAtMs: number;
}

/** What `POST /sim/launch` gets back from the platform. */
export type SimulatedLaunchOutcome =
  | { readonly kind: 'ANSWERED'; readonly status: number; readonly response: LaunchResponse }
  | { readonly kind: 'FAILED'; readonly reason: 'NO_LAUNCHER' | 'UNKNOWN_PLAYER' | 'NETWORK_ERROR' | 'UNREADABLE_ANSWER'; readonly status: number | null };

export interface SimulatedOperator {
  readonly operatorId: OperatorId;
  readonly currency: OperatorCurrency;
  readonly wallet: SimulatedWallet;
  /** Starts listening on 127.0.0.1. `walletBaseUrl` is what the wallet client of this operator is given. */
  listen(port?: number): Promise<{ readonly origin: string; readonly walletBaseUrl: string }>;
  close(): Promise<void>;
  /** The route `POST /sim/session`, as a function. */
  issueSession(playerId: string): SimulatedOperatorSession | null;
  /** The route `POST /sim/launch`, as a function: a token, then the signed call to the platform's launcher. */
  launch(input: { readonly playerId: string; readonly language?: LaunchRequest['language']; readonly returnUrl?: string }): Promise<SimulatedLaunchOutcome>;
  /** Balance of a player, in minor units, or `null`. */
  balanceOf(playerId: string): number | null;
  /** The account returns to its opening balance; the memory of the `txId` is kept. */
  resetAccount(playerId: string): void;
}

const DEFAULT_TOKEN_LIFE_MS = 300_000;
const JSON_BODY_LIMIT_BYTES = 4_096;
const DEFAULT_RETURN_URL = 'https://operator.invalid/lobby';

const sha256Hex = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');
const base64Url = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');

const json = (status: number, body: unknown): SimulatedAnswer => ({ status, body: JSON.stringify(body) });

const parseBody = (body: Uint8Array): Record<string, unknown> | null => {
  if (body.byteLength > JSON_BODY_LIMIT_BYTES) return null;
  try {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/** The guards of D-097 for an operator: environment, development keys, demonstration players. */
function assertOperatorMayStart(spec: SimulatedOperatorSpec, env: Readonly<Record<string, string | undefined>>): void {
  const refusals = new Set(
    [spec.walletKey, spec.launcherKey].flatMap((key) =>
      // The rule of the contract, with a `dev-sim-` identifier: only the secret is checked here.
      listSimulationStartRefusals({ env, key: { keyId: SIMULATED_PLATFORM_DEV_KEY.keyId, secret: key.secret }, accounts: spec.accounts }),
    ),
  );
  if (refusals.size > 0) throw new SimulatedWalletForbiddenError([...refusals]);
  const seen = new Set<string>();
  for (const account of spec.accounts) {
    if (!DEMO_PLAYER_ID_PATTERN.test(account.playerId) || seen.has(account.playerId)) {
      throw new RangeError('simulated operator: demonstration players are sim-… and named once');
    }
    if (!Number.isSafeInteger(account.openingBalance) || account.openingBalance < 0) {
      throw new RangeError('simulated operator: an opening balance is a non-negative integer of minor units');
    }
    seen.add(account.playerId);
  }
}

/**
 * Signs and sends the launch of the operator's server (D-111): the text of
 * `buildOperatorSigningText`, HMAC-SHA256 under the launcher key, headers `x-operator-*`.
 */
export async function callOperatorLauncher(input: {
  readonly launcherUrl: string;
  readonly key: SimulatedOperatorKey;
  readonly request: LaunchRequest;
  readonly nowMs: number;
  readonly fetch: typeof fetch;
}): Promise<SimulatedLaunchOutcome> {
  const checked = validate(launchRequestSchema, input.request);
  if (!checked.ok) throw new RangeError(`simulated launcher: invalid request (${checked.error.map((issue) => issue.path).join(', ')})`);
  const url = new URL(input.launcherUrl);
  const body = new TextEncoder().encode(JSON.stringify(checked.value));
  const nonce = base64Url(randomBytes(18));
  const target = `${url.pathname}${url.search}`;
  const text = buildOperatorSigningText({ keyId: input.key.keyId, timestampMs: input.nowMs, nonce, method: OPERATOR_LAUNCH_API.launch.method, target, bodySha256Hex: sha256Hex(body) });
  const signature = createHmac('sha256', Buffer.from(input.key.secret, 'utf8')).update(text, 'utf8').digest('hex');
  let response: Response;
  try {
    response = await input.fetch(url, {
      method: OPERATOR_LAUNCH_API.launch.method,
      headers: {
        'content-type': 'application/json',
        [OPERATOR_AUTH_HEADERS.keyId]: input.key.keyId,
        [OPERATOR_AUTH_HEADERS.timestamp]: String(input.nowMs),
        [OPERATOR_AUTH_HEADERS.nonce]: nonce,
        [OPERATOR_AUTH_HEADERS.signature]: `v1=${signature}`,
      },
      body,
    });
  } catch {
    return { kind: 'FAILED', reason: 'NETWORK_ERROR', status: null };
  }
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return { kind: 'FAILED', reason: 'UNREADABLE_ANSWER', status: response.status };
  }
  const answer = validate(launchResponseSchema, parsed);
  return answer.ok ? { kind: 'ANSWERED', status: response.status, response: answer.value } : { kind: 'FAILED', reason: 'UNREADABLE_ANSWER', status: response.status };
}

export function createSimulatedOperator(options: SimulatedOperatorOptions): SimulatedOperator {
  const { spec } = options;
  const env = options.env ?? process.env;
  // D-097: the guards speak before anything exists.
  assertOperatorMayStart(spec, env);
  const nowMs = options.nowMs ?? ((): number => Date.now());
  const tokenLifeMs = options.tokenLifeMs ?? DEFAULT_TOKEN_LIFE_MS;
  if (!Number.isSafeInteger(tokenLifeMs) || tokenLifeMs < 1_000 || tokenLifeMs > 3_600_000) {
    throw new RangeError('simulated operator: tokenLifeMs between 1 second and 1 hour');
  }
  const fetchLaunch = options.fetch ?? fetch;
  const accounts = new Map(spec.accounts.map((account) => [account.playerId, account]));

  const issueSession = (playerId: string): SimulatedOperatorSession | null => {
    const account = accounts.get(playerId);
    if (account === undefined) return null;
    // Opaque to the platform (D-111): it names the operator so that a log of THIS simulation can tell them apart.
    const token = `shop1.${spec.operatorId}.${base64Url(randomBytes(32))}`;
    const expiresAtMs = nowMs() + tokenLifeMs;
    wallet.ledger.setSession(token, playerId, expiresAtMs);
    return { operatorId: spec.operatorId, playerId, displayName: account.displayName, currency: spec.currency, token, expiresAtMs };
  };

  const launch: SimulatedOperator['launch'] = async (input) => {
    if (options.launcherUrl === undefined) return { kind: 'FAILED', reason: 'NO_LAUNCHER', status: null };
    const session = issueSession(input.playerId);
    if (session === null) return { kind: 'FAILED', reason: 'UNKNOWN_PLAYER', status: null };
    return callOperatorLauncher({
      launcherUrl: options.launcherUrl,
      key: spec.launcherKey,
      nowMs: nowMs(),
      fetch: fetchLaunch,
      request: {
        requestId: `sim-launch-${randomBytes(12).toString('hex')}`,
        operatorId: spec.operatorId,
        operatorPlayerToken: session.token,
        language: input.language ?? 'fr',
        returnUrl: input.returnUrl ?? DEFAULT_RETURN_URL,
      },
    });
  };

  // Created after the routes it serves: they reach it only once a request arrives.
  const wallet = buildSimulatedWallet(
    {
      env,
      keys: { [spec.walletKey.keyId]: new TextEncoder().encode(spec.walletKey.secret) },
      basePath: SIMULATED_OPERATOR_WALLET_BASE_PATH,
      // The demonstration players of an operator are not those of contract 1.0 (XOF only): opened below.
      accounts: [],
      contract: { version: '1.1', currency: spec.currency },
      displayNames: Object.fromEntries(spec.accounts.map((account) => [account.playerId, account.displayName])),
      ...(options.nowMs === undefined ? {} : { nowMs: options.nowMs }),
      ...(options.settings === undefined ? {} : { settings: options.settings }),
    },
    [
      {
        method: 'POST',
        path: SIMULATED_OPERATOR_ROUTES.session,
        handle: (body) => {
          const playerId = parseBody(body)?.['playerId'];
          const session = typeof playerId === 'string' ? issueSession(playerId) : null;
          return session === null ? json(404, { code: 'UNKNOWN_DEMO_PLAYER' }) : json(200, session);
        },
      },
      {
        method: 'POST',
        path: SIMULATED_OPERATOR_ROUTES.launch,
        handle: async (body) => {
          const parsed = parseBody(body);
          const playerId = parsed?.['playerId'];
          if (typeof playerId !== 'string') return json(400, { code: 'INVALID_REQUEST' });
          const language = parsed?.['language'] === 'en' ? 'en' : 'fr';
          const returnUrl = typeof parsed?.['returnUrl'] === 'string' ? parsed['returnUrl'] : DEFAULT_RETURN_URL;
          const outcome = await launch({ playerId, language, returnUrl });
          if (outcome.kind === 'ANSWERED') return json(outcome.status, outcome.response);
          return json(outcome.reason === 'UNKNOWN_PLAYER' ? 404 : 502, { code: outcome.reason });
        },
      },
      {
        method: 'POST',
        path: SIMULATED_OPERATOR_ROUTES.statement,
        handle: (body) => {
          const parsed = parseBody(body);
          const fromMs = parsed?.['fromMs'];
          const toMs = parsed?.['toMs'];
          if (typeof fromMs !== 'number' || typeof toMs !== 'number' || !Number.isSafeInteger(fromMs) || !Number.isSafeInteger(toMs) || fromMs < 0 || fromMs >= toMs) {
            return json(400, { code: 'INVALID_REQUEST' });
          }
          return json(200, statementOfSimulatedMovements(wallet.ledger.movements(), { operatorId: spec.operatorId, currency: spec.currency, fromMs, toMs }));
        },
      },
    ],
  );
  for (const account of spec.accounts) wallet.ledger.setBalance(account.playerId, account.openingBalance);

  const built = wallet;
  return {
    operatorId: spec.operatorId,
    currency: spec.currency,
    wallet: built,
    async listen(port = 0) {
      const walletBaseUrl = await built.listen(port);
      return { origin: new URL(walletBaseUrl).origin, walletBaseUrl };
    },
    close: () => built.close(),
    issueSession,
    launch,
    balanceOf: (playerId) => built.ledger.balanceOf(playerId),
    resetAccount(playerId) {
      const account = accounts.get(playerId);
      if (account === undefined) throw new RangeError('simulated operator: not a demonstration player of this operator');
      built.ledger.setBalance(playerId, account.openingBalance);
    },
  };
}

export interface SimulatedOperators {
  readonly operators: ReadonlyMap<string, SimulatedOperator>;
  /** Starts every operator on its own ephemeral port; returns, per operator, what its wallet client is given. */
  listen(): Promise<ReadonlyMap<string, { readonly origin: string; readonly walletBaseUrl: string }>>;
  close(): Promise<void>;
}

/** The platform of development: the demonstration operators (`DEMO_OPERATORS` by default), each on its own server. */
export function createSimulatedOperators(options: Omit<SimulatedOperatorOptions, 'spec'> & { readonly specs?: readonly SimulatedOperatorSpec[] } = {}): SimulatedOperators {
  const specs = options.specs ?? DEMO_OPERATORS;
  const ids = new Set(specs.map((spec) => spec.operatorId));
  if (ids.size !== specs.length) throw new RangeError('simulated operators: an operator is configured twice');
  const operators = new Map<string, SimulatedOperator>();
  for (const spec of specs) operators.set(spec.operatorId, createSimulatedOperator({ ...options, spec }));
  return {
    operators,
    async listen() {
      const addresses = new Map<string, { origin: string; walletBaseUrl: string }>();
      for (const [operatorId, operator] of operators) addresses.set(operatorId, await operator.listen());
      return addresses;
    },
    async close() {
      await Promise.all([...operators.values()].map((operator) => operator.close()));
    },
  };
}

// ---------------------------------------------------------------------------
// Starting the two demonstration operators from the environment (development)
// ---------------------------------------------------------------------------

/** Default ports of the two demonstration operators on a developer's machine. */
export const SIMULATED_OPERATOR_DEFAULT_PORTS = { 'demo-xof': 8090, 'demo-eur': 8091 } as const;

/**
 * The demonstration operators of a developer's machine: `NODE_ENV` and
 * `BET360_INTEGRATION_MODE` (the two keys of D-097), `OPERATOR_LAUNCHER_URL` (the platform's
 * `POST /operator/v1/launch`; without it `/sim/launch` answers `NO_LAUNCHER`),
 * `SIM_OPERATOR_DEMO_XOF_PORT` and `SIM_OPERATOR_DEMO_EUR_PORT` (default 8090, 8091; 0 for any).
 * The variables `WALLET_<OP>_*` that the wallet clients read (`readOperatorWalletConfigs`) are
 * printed by the command; they carry no secret but the published development keys.
 */
export async function startSimulatedOperatorsFromEnv(env: Readonly<Record<string, string | undefined>>): Promise<{ readonly simulated: SimulatedOperators; readonly addresses: ReadonlyMap<string, { readonly origin: string; readonly walletBaseUrl: string }> }> {
  const present = (name: string): string | undefined => (env[name] === undefined || env[name] === '' ? undefined : env[name]);
  const launcherUrl = present('OPERATOR_LAUNCHER_URL');
  const simulated = createSimulatedOperators({ env, ...(launcherUrl === undefined ? {} : { launcherUrl }) });
  const addresses = new Map<string, { origin: string; walletBaseUrl: string }>();
  try {
    for (const [operatorId, operator] of simulated.operators) {
      const variable = `SIM_OPERATOR_${operatorId.toUpperCase().replace(/-/g, '_')}_PORT`;
      const raw = present(variable);
      const port = raw === undefined ? (SIMULATED_OPERATOR_DEFAULT_PORTS[operatorId as keyof typeof SIMULATED_OPERATOR_DEFAULT_PORTS] ?? 0) : Number(raw);
      if (!Number.isSafeInteger(port) || port < 0 || port > 65_535 || (raw !== undefined && !/^[0-9]{1,5}$/.test(raw))) {
        throw new RangeError(`${variable} must be a port number`);
      }
      addresses.set(operatorId, await operator.listen(port));
    }
  } catch (error) {
    await simulated.close();
    throw error;
  }
  return { simulated, addresses };
}
