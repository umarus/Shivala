import { TEST_OPERATOR_GAME_CONFIGS } from '../shared/config-scopes.js';
import { AUDIT_CHAIN_GENESIS } from './actions.js';
import type { BackofficeAdditionRouteName, BackofficeRouteName } from './routes.js';

/**
 * One valid example of every part of every route of `BACKOFFICE_API` (fictitious values): the
 * contract tests validate them, the application builds its doubles of the API from them (J6-I1).
 * Two operators, `demo-xof` and `demo-eur`; amounts in minor units.
 */

const T0 = 1_795_000_000_000;
const XOF = 'demo-xof';
const EUR = 'demo-eur';
const PLAYER = 'player-1001';
const ROUND = 'r-000042';
const BET = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';
const RID = (n: number) => `0b7e2c4a-1d3f-4e5a-9b6c-${String(n).padStart(12, '0')}`;
const USER_RISK = 'u-risk-0002';
const USER_ADMIN = 'u-admin-0001';
const SEED = 'cd'.repeat(32);
const SEED_HASH = 'ab'.repeat(32);
const HASH_1 = '1f'.repeat(32);

const RANGES = {
  creditAlertAfterMs: { min: 60_000, max: 600_000 },
  minBet: { min: 10, max: 1_000 },
  maxBet: { min: 1_000, max: 50_000 },
  maxPayoutPerBet: { min: 100_000, max: 1_000_000 },
  maxRoundExposure: { min: 1_000_000, max: 10_000_000 },
  requestsPerSecondLimit: { min: 5, max: 20 },
};

const ADMIN_USER = {
  userId: USER_ADMIN,
  email: 'admin@operateur.example',
  displayName: 'Admin démo EUR',
  belongsTo: { kind: 'OPERATOR', operatorId: EUR },
  roles: [{ role: 'OPERATOR_ADMIN', scope: { kind: 'OPERATOR', operatorId: EUR }, exportsAllowed: false }],
  secondFactorEnrolled: true,
  disabled: false,
  lastLoginAtMs: T0 - 3_600_000,
};

const ME = { user: ADMIN_USER, csrf: 'A'.repeat(43), sessionExpiresAtMs: T0 + 1_800_000, reauthenticatedUntilMs: null };

const PLAY_STATE = { operatorId: EUR, state: 'ACTIVE', sinceMs: T0 - 86_400_000, changedBy: null, reason: null };
const SUSPENDED = { operatorId: EUR, state: 'SUSPENDED', sinceMs: T0, changedBy: USER_ADMIN, reason: 'Incident du portefeuille' };

const BET_ROW = {
  betId: BET,
  operatorId: EUR,
  playerId: PLAYER,
  displayName: 'Awa K.',
  slot: 1,
  currency: 'EUR',
  amount: 1_234,
  autoCashoutCents: null,
  status: 'CASHED',
  cashoutMultiplierCents: 137,
  payout: 1_690,
  exposure: 0,
};

const FINISHED_ROUND = {
  roundId: ROUND,
  roomId: 'main',
  chainIndex: 42,
  openedAtMs: T0,
  endedAtMs: T0 + 21_270,
  houseEdgeBps: 300,
  maxMultiplierCents: 100_000,
  crashPointCents: 250,
  seed: SEED,
  voided: false,
  voidReason: null,
  perOperator: [
    { operatorId: XOF, currency: 'XOF', betCount: 3, turnover: 15_000, payouts: 12_000, ggr: 3_000 },
    { operatorId: EUR, currency: 'EUR', betCount: 1, turnover: 1_234, payouts: 1_690, ggr: -456 },
  ],
};

const SETTING_REQUEST = {
  changeRequestId: 'cr-000017',
  payload: {
    kind: 'SETTING',
    scope: { kind: 'OPERATOR', operatorId: EUR },
    entries: [{ key: 'maxBet', scope: { kind: 'OPERATOR', operatorId: EUR }, value: 20_000 }],
    requestedEffectiveAtMs: null,
  },
  state: 'PROPOSED',
  reason: 'Relever la mise maximale à 200 €',
  proposedBy: USER_RISK,
  proposedAtMs: T0,
  expiresAtMs: T0 + 72 * 3_600_000,
  decidedBy: null,
  decidedAtMs: null,
  refusalReason: null,
  announcedAtMs: null,
  effectiveAtMs: null,
};

const EUR_DAY = {
  operatorId: EUR,
  day: '2026-12-03',
  timeZone: 'Europe/Paris',
  currency: 'EUR',
  state: 'CLOSED',
  turnover: 482_100,
  payouts: 451_377,
  ggr: 30_723,
  refunds: 0,
  betCount: 391,
  roundCount: 2_880,
  activePlayers: 57,
  closeFingerprint: '2e'.repeat(32),
  auditChainHead: HASH_1,
};

const EXPORT_READY = {
  exportId: 'exp-000003',
  kind: 'DAYS',
  state: 'READY',
  sha256: '3c'.repeat(32),
  downloadPath: '/bo/v1/exports/exp-000003/file',
  linkExpiresAtMs: T0 + 86_400_000,
};

const OPERATOR_SHEET = {
  operatorId: EUR,
  name: 'Démo EUR',
  legalEntity: 'Opérateur de démonstration SAS',
  country: 'FR',
  currency: 'EUR',
  timeZone: 'Europe/Paris',
  roomId: 'main',
  status: 'TEST',
  playState: PLAY_STATE,
  feeRateBps: 1_500,
  allowedRanges: RANGES,
  createdAtMs: T0 - 30 * 86_400_000,
};

const WALLET = {
  operatorId: EUR,
  environment: 'TEST',
  baseUrl: 'https://wallet.operateur.example/game/v1',
  keys: [{ keyId: 'demo-eur-test-1', createdAtMs: T0 - 86_400_000, fingerprint: '0f1e2d3c4b5a6978' }],
  lastConnectionTest: { atMs: T0 - 600_000, ok: true },
};

const REFUSED = {
  betId: BET,
  roundId: ROUND,
  operatorId: EUR,
  playerId: PLAYER,
  txId: `${BET}:credit`,
  currency: 'EUR',
  amount: 1_690,
  walletRefusalCode: 'PLAYER_NOT_FOUND',
  refusedAtMs: T0,
  payoutDueAtMs: T0 + 86_400_000,
  status: 'DUE',
  paidAtMs: null,
  paymentReference: null,
};

const AUDIT_LINE = {
  sequence: 1,
  atMs: T0,
  userId: USER_ADMIN,
  userScope: { kind: 'OPERATOR', operatorId: EUR },
  operatorId: EUR,
  event: 'SUSPEND_OPERATOR',
  objectType: 'operator',
  objectId: EUR,
  before: '{"state":"ACTIVE"}',
  after: '{"state":"SUSPENDED"}',
  reason: 'Incident du portefeuille',
  requestId: RID(1),
  clientAddress: '203.0.113.7',
  previousHash: AUDIT_CHAIN_GENESIS,
  hash: HASH_1,
};

const page = <T>(items: readonly T[]) => ({ items, nextCursor: null });
const PAGE = { cursor: null, limit: 50 };

export interface RouteExample {
  readonly params?: unknown;
  readonly query?: unknown;
  readonly body?: unknown;
  readonly response: unknown;
}

export const BACKOFFICE_EXAMPLES = {
  login: { body: { email: 'admin@operateur.example', password: 'correct horse battery' }, response: { outcome: 'SECOND_FACTOR_REQUIRED' } },
  secondFactor: { body: { code: '492817' }, response: ME },
  reauthenticate: { body: { code: 'K7Q2-9XPA' }, response: { ...ME, reauthenticatedUntilMs: T0 + 300_000 } },
  logout: { body: {}, response: {} },
  me: { response: ME },

  live: {
    query: { operatorId: EUR },
    response: {
      asOfMs: T0 + 10_000,
      roomId: 'main',
      roomPlayState: 'OPEN',
      round: { roundId: ROUND, state: 'RUNNING', openedAtMs: T0, multiplierCents: 132, closesAtMs: T0 + 6_000 },
      operators: [
        {
          operatorId: EUR,
          currency: 'EUR',
          playState: PLAY_STATE,
          connectedPlayers: 41,
          betCount: 12,
          staked: 48_210,
          exposure: 2_103_450,
          exposureCap: TEST_OPERATOR_GAME_CONFIGS[EUR].maxRoundExposure,
          currentResult: 31_000,
          worstCaseResult: -2_072_450,
          dayGgrProvisional: 12_400,
          creditsPending: 0,
          refusedCreditsDue: 1,
          refusedCreditsOverdue: 0,
          walletLatencyP95Ms: 84,
        },
      ],
      connectedPlayersTotal: null,
    },
  },
  liveStream: { query: { operatorId: null }, response: { asOfMs: T0, roomId: 'main', roomPlayState: 'PAUSED', round: null, operators: [], connectedPlayersTotal: 0 } },
  currentRoundBets: { query: { operatorId: EUR, ...PAGE }, response: page([{ ...BET_ROW, status: 'ACTIVE', cashoutMultiplierCents: null, payout: null, exposure: 750_000 }]) },
  rounds: { query: { operatorId: null, voidedOnly: false, ...PAGE }, response: page([FINISHED_ROUND]) },
  pauseRoom: {
    params: { roomId: 'main' },
    body: { requestId: RID(2), reason: 'Maintenance du serveur de base de données' },
    response: { roomId: 'main', state: 'PAUSE_REQUESTED', sinceMs: T0, requestId: RID(2), requestedBy: 'u-plat-0001' },
  },
  resumeRoom: {
    params: { roomId: 'main' },
    body: { requestId: RID(3), reason: 'Maintenance terminée' },
    response: { roomId: 'main', state: 'OPEN', sinceMs: T0 + 900_000, requestId: RID(3), requestedBy: 'u-plat-0001' },
  },
  suspendOperator: { params: { operatorId: EUR }, body: { requestId: RID(4), reason: 'Incident du portefeuille' }, response: SUSPENDED },
  resumeOperator: { params: { operatorId: EUR }, body: { requestId: RID(5), reason: 'Portefeuille rétabli' }, response: { ...SUSPENDED, state: 'ACTIVE', reason: 'Portefeuille rétabli' } },

  roomSettings: {
    params: { roomId: 'main' },
    response: {
      scope: { kind: 'ROOM', roomId: 'main' },
      asOfMs: T0,
      values: [{ entry: { key: 'houseEdgeBps', scope: { kind: 'ROOM', roomId: 'main' }, value: 300 }, inForceSinceMs: T0 - 86_400_000, proposedBy: null, approvedBy: null }],
      announced: [],
      allowedRanges: null,
    },
  },
  operatorSettings: {
    params: { operatorId: EUR },
    response: {
      scope: { kind: 'OPERATOR', operatorId: EUR },
      asOfMs: T0,
      values: [{ entry: { key: 'maxBet', scope: { kind: 'OPERATOR', operatorId: EUR }, value: 15_000 }, inForceSinceMs: T0 - 86_400_000, proposedBy: USER_RISK, approvedBy: USER_ADMIN }],
      announced: [{ key: 'maxBet', value: 20_000, announcedAtMs: T0, effectiveAtMs: T0 + 86_400_000 }],
      allowedRanges: RANGES,
    },
  },
  changeRequests: { query: { operatorId: EUR, pendingOnly: true, ...PAGE }, response: page([SETTING_REQUEST]) },
  proposeChangeRequest: { body: { requestId: RID(6), reason: SETTING_REQUEST.reason, payload: SETTING_REQUEST.payload }, response: SETTING_REQUEST },
  approveChangeRequest: {
    params: { changeRequestId: 'cr-000017' },
    body: { requestId: RID(7) },
    response: { ...SETTING_REQUEST, state: 'APPROVED', decidedBy: USER_ADMIN, decidedAtMs: T0 + 600_000, announcedAtMs: T0 + 600_040, effectiveAtMs: T0 + 600_000 + 86_400_000 + 60_000 },
  },
  rejectChangeRequest: {
    params: { changeRequestId: 'cr-000017' },
    body: { requestId: RID(8), reason: 'Plafond de la plage contractuelle' },
    response: { ...SETTING_REQUEST, state: 'REJECTED', decidedBy: USER_ADMIN, decidedAtMs: T0 + 600_000, refusalReason: 'Plafond de la plage contractuelle' },
  },
  withdrawChangeRequest: { params: { changeRequestId: 'cr-000017' }, body: { requestId: RID(9) }, response: { ...SETTING_REQUEST, state: 'WITHDRAWN' } },

  reportSummary: {
    query: { operatorIds: [XOF, EUR], from: '2026-12-01', to: '2026-12-03' },
    response: {
      groups: [
        { currency: 'XOF', operatorIds: [XOF], from: '2026-12-01', to: '2026-12-03', provisional: false, turnover: 9_000_000, betCount: 1_210, payouts: 8_700_000, ggr: 300_000, holdBps: 333, rtpBps: 9_666, theoreticalHoldBps: 300, refunds: 5_000, roundCount: 8_640, voidedRoundCount: 1, activePlayers: 140, largestPayout: 410_000 },
        { currency: 'EUR', operatorIds: [EUR], from: '2026-12-01', to: '2026-12-03', provisional: false, turnover: 482_100, betCount: 391, payouts: 451_377, ggr: 30_723, holdBps: 637, rtpBps: 9_362, theoreticalHoldBps: 300, refunds: 0, roundCount: 8_640, voidedRoundCount: 1, activePlayers: 57, largestPayout: 25_000 },
      ],
    },
  },
  reportDays: { query: { operatorIds: [EUR], from: '2026-12-03', to: '2026-12-03', ...PAGE }, response: page([EUR_DAY]) },
  reportRound: { params: { roundId: ROUND }, response: FINISHED_ROUND },
  reportMonthly: {
    query: { operatorIds: [EUR], month: '2026-11' },
    response: { statements: [{ operatorId: EUR, month: '2026-11', currency: 'EUR', provisional: false, ggr: 250_000, carriedLossIn: 40_000, net: 210_000, base: 210_000, carriedLossOut: 0, feeRateBps: 1_500, platformShare: 31_500 }] },
  },
  reportConsolidated: {
    query: { operatorIds: [XOF, EUR], from: '2026-12-03', to: '2026-12-03', referenceCurrency: 'XOF' },
    response: {
      referenceCurrency: 'XOF',
      ggr: [
        { indicative: true, source: { currency: 'EUR', amount: 30_723 }, converted: { currency: 'XOF', amount: 201_529, rate: '655.957', rateDate: '2026-12-01' } },
        { indicative: true, source: { currency: 'XOF', amount: 100_000 }, converted: { currency: 'XOF', amount: 100_000, rate: '1', rateDate: '2026-12-01' } },
      ],
    },
  },
  createExport: {
    body: { requestId: RID(10), kind: 'DAYS', operatorIds: [EUR], from: '2026-12-01', to: '2026-12-03', referenceCurrency: null },
    response: { exportId: 'exp-000003', kind: 'DAYS', state: 'PENDING', sha256: null, downloadPath: null, linkExpiresAtMs: null },
  },
  exportStatus: { params: { exportId: 'exp-000003' }, response: EXPORT_READY },
  fxRates: {
    query: PAGE,
    response: page([{ from: 'EUR', to: 'XOF', rate: '655.957', effectiveDate: '2026-12-01', enteredBy: 'u-fin-0003', approvedBy: 'u-plat-0001', enteredAtMs: T0 - 86_400_000 }]),
  },

  searchPlayers: {
    query: { operatorId: EUR, playerId: PLAYER, betId: null, roundId: null, displayNamePrefix: null, ...PAGE },
    response: page([{ operatorId: EUR, playerId: PLAYER, displayName: 'Awa K.', lastSeenAtMs: T0, blocked: false }]),
  },
  playerSheet: {
    params: { operatorId: EUR, playerId: PLAYER },
    response: {
      operatorId: EUR,
      playerId: PLAYER,
      displayName: 'Awa K.',
      currency: 'EUR',
      firstSeenAtMs: T0 - 30 * 86_400_000,
      lastSeenAtMs: T0,
      connected: true,
      totals: { from: '2026-11-04', to: '2026-12-03', turnover: 12_340, payouts: 10_120, ggr: 2_220, betCount: 18 },
      block: { operatorId: EUR, playerId: PLAYER, blocked: false, sinceMs: T0 - 30 * 86_400_000, changedBy: null, reason: null },
      suspicionReports: 0,
      noteCount: 1,
    },
  },
  playerBets: {
    params: { operatorId: EUR, playerId: PLAYER },
    query: PAGE,
    response: page([{ ...BET_ROW, roundId: ROUND, placedAtMs: T0 + 1_200, movements: [{ type: 'DEBIT', status: 'SUCCEEDED', attempts: 1, walletCode: null }, { type: 'CREDIT', status: 'SUCCEEDED', attempts: 1, walletCode: null }] }]),
  },
  playerBalance: { params: { operatorId: EUR, playerId: PLAYER }, response: { operatorId: EUR, playerId: PLAYER, currency: 'EUR', balance: 500_456, readAtMs: T0 } },
  blockPlayer: {
    params: { operatorId: EUR, playerId: PLAYER },
    body: { requestId: RID(11), reason: 'Demande du service client' },
    response: { operatorId: EUR, playerId: PLAYER, blocked: true, sinceMs: T0, changedBy: 'u-cs-0004', reason: 'Demande du service client' },
  },
  playerNotes: { params: { operatorId: EUR, playerId: PLAYER }, query: PAGE, response: page([{ noteId: 'note-0001', authorId: 'u-cs-0004', atMs: T0, text: 'Contestation de la manche r-000042 : manche vérifiée avec le joueur.' }]) },
  addPlayerNote: {
    params: { operatorId: EUR, playerId: PLAYER },
    body: { requestId: RID(12), text: 'Contestation de la manche r-000042 : manche vérifiée avec le joueur.' },
    response: { noteId: 'note-0001', authorId: 'u-cs-0004', atMs: T0, text: 'Contestation de la manche r-000042 : manche vérifiée avec le joueur.' },
  },
  refusedCredits: { query: { operatorId: EUR, ...PAGE }, response: page([REFUSED]) },
  recordRefusedCreditPayout: {
    params: { operatorId: EUR, betId: BET },
    body: { requestId: RID(13), paymentReference: 'VIR-2026-12-04-0042' },
    response: { ...REFUSED, status: 'PAID', paidAtMs: T0 + 3_600_000, paymentReference: 'VIR-2026-12-04-0042' },
  },
  verifyRound: {
    params: { roundId: ROUND },
    response: {
      roundId: ROUND,
      roomId: 'main',
      chainIndex: 42,
      seedHash: SEED_HASH,
      seed: SEED,
      houseEdgeBps: 300,
      maxMultiplierCents: 100_000,
      archivedCrashPointCents: 250,
      recomputedCrashPointCents: 250,
      voided: false,
      verdict: 'VERIFIED',
      publicVerificationUrl: 'https://jeu.example/verification?round=r-000042',
    },
  },

  operators: { query: PAGE, response: page([OPERATOR_SHEET]) },
  operator: { params: { operatorId: EUR }, response: OPERATOR_SHEET },
  operatorWallet: { params: { operatorId: EUR }, response: { environments: [WALLET] } },
  testOperatorWallet: { params: { operatorId: EUR }, body: { requestId: RID(14), environment: 'TEST' }, response: WALLET },
  users: { query: { operatorId: EUR, ...PAGE }, response: page([ADMIN_USER]) },
  createUser: {
    body: {
      requestId: RID(15),
      email: 'support@operateur.example',
      displayName: 'Support démo EUR',
      belongsTo: { kind: 'OPERATOR', operatorId: EUR },
      roles: [{ role: 'CUSTOMER_SERVICE', scope: { kind: 'OPERATOR', operatorId: EUR }, exportsAllowed: false }],
    },
    response: { userId: 'u-cs-0004', invitationExpiresAtMs: T0 + 86_400_000 },
  },
  disableUser: { params: { userId: USER_ADMIN }, body: { requestId: RID(16), reason: 'Départ de la personne' }, response: { ...ADMIN_USER, disabled: true } },
  auditLog: { query: { operatorId: EUR, userId: null, fromMs: T0 - 86_400_000, toMs: T0, ...PAGE }, response: page([AUDIT_LINE]) },
  auditChainCheck: { query: { fromMs: T0 - 86_400_000, toMs: T0 }, response: { fromSequence: 1, toSequence: 1, intact: true, firstBrokenSequence: null } },
} as const satisfies Record<BackofficeRouteName, RouteExample>;

/** Examples of the routes added by J6-A3 (`BACKOFFICE_API_ADDITIONS`, D-120): same shape as `BACKOFFICE_EXAMPLES`. */
export const BACKOFFICE_ADDITION_EXAMPLES = {
  issueInvitation: {
    params: { userId: 'u-cs-0009' },
    body: { requestId: RID(90) },
    response: { userId: 'u-cs-0009', invitationToken: 'aW52aXRhdGlvbi10b2tlbi1leGFtcGxlLTAxMjM0NTY', expiresAtMs: T0 + 86_400_000 },
  },
  startEnrollment: {
    body: { invitationToken: 'aW52aXRhdGlvbi10b2tlbi1leGFtcGxlLTAxMjM0NTY', password: 'une phrase de passe longue' },
    response: {
      userId: 'u-cs-0009',
      email: 'service.client@operateur.example',
      totpSecret: 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP',
      otpauthUri: 'otpauth://totp/Shivala:service.client%40operateur.example?secret=JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP&issuer=Shivala&algorithm=SHA1&digits=6&period=30',
      algorithm: 'SHA1',
      digits: 6,
      periodSeconds: 30,
      pendingExpiresAtMs: T0 + 900_000,
    },
  },
  confirmEnrollment: {
    body: { invitationToken: 'aW52aXRhdGlvbi10b2tlbi1leGFtcGxlLTAxMjM0NTY', code: '492039' },
    response: {
      userId: 'u-cs-0009',
      backupCodes: ['7K2Q-M9XD', 'P4TR-2HWN', 'Q8ZL-5CJV', 'B3NF-W7KE', 'H6YA-R2PU', 'D9MS-4GTX', 'L5VC-8QBZ', 'T2JW-6NFR', 'X7EH-3KAM', 'C4PD-9YLS'],
    },
  },
} as const satisfies Record<BackofficeAdditionRouteName, RouteExample>;
