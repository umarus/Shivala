import { issueInvitation } from '../enrollment.js';
import { unavailable } from '../errors.js';
import type { HandlerTable } from '../server.js';
import { auditChainCheck, auditLog, createUser, disableUser, fxRates, operator, operatorWallet, operators, testOperatorWallet, users } from './admin.js';
import { approveChangeRequest, listChangeRequests, proposeChangeRequest, rejectChangeRequest, withdrawChangeRequest } from './change-requests.js';
import { currentRoundBets, liveDashboard, pauseRoom, reportRound, resumeOperator, resumeRoom, rounds, suspendOperator, verifyRoundHandler } from './live.js';
import { addPlayerNote, blockPlayer, playerBalance, playerBets, playerNotes, playerSheet, recordRefusedCreditPayout, refusedCredits, searchPlayers } from './players.js';
import { operatorSettings, roomSettings } from './settings.js';

/** Reports, closed days, statements, consolidation and exports: J6-M4 (bets service) not integrated. */
const reportsNotYet = (): Promise<never> => Promise.resolve(unavailable());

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
  reportSummary: reportsNotYet,
  reportDays: reportsNotYet,
  reportRound,
  reportMonthly: reportsNotYet,
  reportConsolidated: reportsNotYet,
  createExport: reportsNotYet,
  exportStatus: reportsNotYet,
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

/** Routes that answer `503` whatever the data, and why (README of the service). */
export const UNAVAILABLE_ROUTES = {
  reportSummary: 'J6-M4',
  reportDays: 'J6-M4',
  reportMonthly: 'J6-M4',
  reportConsolidated: 'J6-M4',
  createExport: 'J6-M4',
  exportStatus: 'J6-M4',
} as const;

/** Routes served, that answer `503` for some requests only, while a neighbour is missing. */
export const PARTLY_AVAILABLE_ROUTES = {
  approveChangeRequest: 'SETTING needs applyConfigChange (J6-M3); OPERATOR_CREATION needs initializeOperatorConfig (D-126, not served by the bets service yet)',
  recordRefusedCreditPayout: 'recordRefusedCreditPayout of BETS_OPS_API (J6-M3)',
  playerBalance: 'playerBalance of BETS_OPS_API_ADDITIONS (D-126): 503 until the bets service serves it',
  testOperatorWallet: 'testOperatorWallet of BETS_OPS_API_ADDITIONS (D-126): 503 until the bets service serves it',
} as const;
