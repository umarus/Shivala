import { createHash, createHmac, randomBytes } from 'node:crypto';

import { INTERNAL_AUTH_HEADERS, INTERNAL_AUTH_SIGNATURE_PREFIX, buildInternalSigningText } from '@shivala/protocol';
import {
  BETS_OPS_API,
  BETS_OPS_API_ADDITIONS,
  applyConfigChangeRequestSchema,
  applyConfigChangeResponseSchema,
  initializeOperatorConfigRequestSchema,
  initializeOperatorConfigResponseSchema,
  playerBalanceRequestSchema,
  playerBalanceResponseSchema,
  recordRefusedCreditPayoutRequestSchema,
  recordRefusedCreditPayoutResponseSchema,
  testOperatorWalletRequestSchema,
  testOperatorWalletResponseSchema,
} from '@shivala/protocol/multi-operator';
import type {
  ApplyConfigChangeRequest,
  ApplyConfigChangeResponse,
  InitializeOperatorConfigRequest,
  InitializeOperatorConfigResponse,
  PlayerBalanceRequest,
  PlayerBalanceResponse,
  TestOperatorWalletRequest,
  TestOperatorWalletResponse,
} from '@shivala/protocol/multi-operator';
import * as v from 'valibot';

/**
 * Signed calls of the back-office API to the operation routes of the bets service
 * (`BETS_OPS_API`, D-093, D-110): what touches a money rule stays in the bets service. The
 * signature is the one of `internal-auth.ts`, under the key of the back-office API.
 *
 * `null` means "the bets service cannot do it now": not configured, not reachable, the route
 * not served (J6-M3 not integrated: `404`), or an answer outside the contract. The caller turns
 * it into `503 SERVICE_UNAVAILABLE` and changes nothing.
 */
export interface BetsOps {
  applyConfigChange(request: ApplyConfigChangeRequest): Promise<ApplyConfigChangeResponse | null>;
  recordRefusedCreditPayout(request: v.InferOutput<typeof recordRefusedCreditPayoutRequestSchema>): Promise<v.InferOutput<typeof recordRefusedCreditPayoutResponseSchema> | null>;
  /** D-126 (`BETS_OPS_API_ADDITIONS`): the first configuration of a created operator. */
  initializeOperatorConfig(request: InitializeOperatorConfigRequest): Promise<InitializeOperatorConfigResponse | null>;
  /** D-126: the balance of a player, read by the bets service from his operator's wallet. */
  playerBalance(request: PlayerBalanceRequest): Promise<PlayerBalanceResponse | null>;
  /** D-126: one signed call of the bets service to an operator's wallet; no money moves. */
  testOperatorWallet(request: TestOperatorWalletRequest): Promise<TestOperatorWalletResponse | null>;
}

export interface BetsOpsOptions {
  readonly baseUrl: string;
  readonly keyId: string;
  readonly secret: Uint8Array;
  readonly timeoutMs?: number;
  readonly nowMs?: () => number;
}

export const unavailableBetsOps: BetsOps = {
  applyConfigChange: () => Promise.resolve(null),
  recordRefusedCreditPayout: () => Promise.resolve(null),
  initializeOperatorConfig: () => Promise.resolve(null),
  playerBalance: () => Promise.resolve(null),
  testOperatorWallet: () => Promise.resolve(null),
};

export function createBetsOps(options: BetsOpsOptions): BetsOps {
  const nowMs = options.nowMs ?? Date.now;
  async function call<TResponse extends v.GenericSchema>(path: string, body: unknown, responseSchema: TResponse): Promise<v.InferOutput<TResponse> | null> {
    const bytes = Buffer.from(JSON.stringify(body), 'utf8');
    const timestampMs = nowMs();
    const nonce = randomBytes(16).toString('base64url');
    const text = buildInternalSigningText({ keyId: options.keyId, timestampMs, nonce, method: 'POST', target: path, bodySha256Hex: createHash('sha256').update(bytes).digest('hex') });
    const signature = createHmac('sha256', options.secret).update(text, 'utf8').digest('hex');
    try {
      const response = await fetch(`${options.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [INTERNAL_AUTH_HEADERS.keyId]: options.keyId,
          [INTERNAL_AUTH_HEADERS.timestamp]: String(timestampMs),
          [INTERNAL_AUTH_HEADERS.nonce]: nonce,
          [INTERNAL_AUTH_HEADERS.signature]: `${INTERNAL_AUTH_SIGNATURE_PREFIX}${signature}`,
        },
        body: bytes,
        redirect: 'error',
        signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
      });
      if (response.status !== 200) return null;
      const parsed = v.safeParse(responseSchema, await response.json());
      return parsed.success ? parsed.output : null;
    } catch {
      return null;
    }
  }
  return {
    applyConfigChange: (request) => call(BETS_OPS_API.applyConfigChange.path, v.parse(applyConfigChangeRequestSchema, request), applyConfigChangeResponseSchema),
    recordRefusedCreditPayout: (request) => call(BETS_OPS_API.recordRefusedCreditPayout.path, v.parse(recordRefusedCreditPayoutRequestSchema, request), recordRefusedCreditPayoutResponseSchema),
    initializeOperatorConfig: (request) =>
      call(BETS_OPS_API_ADDITIONS.initializeOperatorConfig.path, v.parse(initializeOperatorConfigRequestSchema, request), initializeOperatorConfigResponseSchema),
    playerBalance: (request) => call(BETS_OPS_API_ADDITIONS.playerBalance.path, v.parse(playerBalanceRequestSchema, request), playerBalanceResponseSchema),
    testOperatorWallet: (request) => call(BETS_OPS_API_ADDITIONS.testOperatorWallet.path, v.parse(testOperatorWalletRequestSchema, request), testOperatorWalletResponseSchema),
  };
}
