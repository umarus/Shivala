import { issueInvitation } from '../enrollment.js';
import type { HandlerTable } from '../server.js';
import { auditChainCheck, auditLog, createUser, disableUser, fxRates, operator, operatorWallet, operators, testOperatorWallet, users } from './admin.js';
import { approveChangeRequest, listChangeRequests, proposeChangeRequest, rejectChangeRequest, withdrawChangeRequest } from './change-requests.js';
import { currentRoundBets, liveDashboard, pauseRoom, reportRound, resumeOperator, resumeRoom, rounds, suspendOperator, verifyRoundHandler } from './live.js';
import { addPlayerNote, blockPlayer, playerBalance, playerBets, playerNotes, playerSheet, recordRefusedCreditPayout, refusedCredits, searchPlayers } from './players.js';
import { createExportHandler, exportStatusHandler, reportConsolidatedHandler, reportDaysHandler, reportMonthlyHandler, reportSummaryHandler } from './reports.js';
import { operatorSettings, roomSettings } from './settings.js';


/**
 * Every route of the contract but the session and the live stream (answered by the server).
 * The routes answered `503 SERVICE_UNAVAILABLE` are listed in `UNAVAILABLE_ROUTES`.
 */
export const HANDLERS: HandlerTable = {
  live: liveDashboard,
  currentRoundBets,
  rounds,
  pauseRoom,
  resumeRoom,
  suspendOperator,
  resumeOperator,
  roomSettings,
  operatorSettings,
  changeRequests: listChangeRequests,
  proposeChangeRequest,
  approveChangeRequest,
  rejectChangeRequest,
  withdrawChangeRequest,
  reportSummary: reportSummaryHandler,
  reportDays: reportDaysHandler,
  reportRound,
  reportMonthly: reportMonthlyHandler,
  reportConsolidated: reportConsolidatedHandler,
  createExport: createExportHandler,
  exportStatus: exportStatusHandler,
  fxRates,
  searchPlayers,
  playerSheet,
  playerBets,
  playerBalance,
  blockPlayer,
  playerNotes,
  addPlayerNote,
  refusedCredits,
  recordRefusedCreditPayout,
  verifyRound: verifyRoundHandler,
  operators,
  operator,
  operatorWallet,
  testOperatorWallet,
  users,
  createUser,
  disableUser,
  issueInvitation,
  auditLog,
  auditChainCheck,
};

/** Routes that answer `503` whatever the data, and why (README of the service): none since J6-M4. */
export const UNAVAILABLE_ROUTES = {} as const satisfies Record<string, string>;

/**
 * Routes served that answer `503` only while the bets service does not answer the operation
 * route they need (`/ops/v2`, D-126): nothing is written then.
 */
export const PARTLY_AVAILABLE_ROUTES = {
  approveChangeRequest: 'SETTING: /ops/v2/config/apply; OPERATOR_CREATION: /ops/v2/operators/config/initialize (resumable)',
  recordRefusedCreditPayout: '/ops/v2/refused-credits/payouts',
  playerBalance: '/ops/v2/players/balance (WALLET_UNAVAILABLE too)',
  testOperatorWallet: '/ops/v2/wallet/test',
} as const;
