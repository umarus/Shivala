import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { BACKOFFICE_EXAMPLES } from '@shivala/protocol/backoffice';
import type { ChangeRequest } from '@shivala/protocol/backoffice';

import { typedResponseSchema } from '../api/client.js';
import type { ResponseOf, TypedRouteName } from '../api/client.js';
import { DOUBLE_PERSONAS } from '../api/personas.js';
import { findScreen } from '../nav/modules.js';
import { hashOf, parseHash } from '../nav/router.js';
import type { Me } from '../state/session.js';
import { auditCells, chainView, creationConfig, nextStatuses, operatorFacts, userCells, walletFacts } from './admin-model.js';
import { reauthenticationFresh } from './kit.js';
import { betStatusTone, drawParameters, perOperatorLines, roomActionSentence, roomStateView, roundBetCells, roundOutcome, shortHex, sortBets } from './live-model.js';
import type { RoundBetRow } from './live-model.js';
import { VERDICT_VIEWS, blockView, movementText, playerBetCells, refusedCreditState, searchQuery, sheetFacts, verificationFacts } from './players-model.js';
import { consolidatedCells, dayCells, dayOf, defaultPeriod, monthlyFacts, parseRateInput, summaryFacts } from './reports-model.js';
import {
  SETTING_LABELS,
  changeTarget,
  describeChange,
  earliestEffectSentence,
  formatSettingValue,
  inputText,
  parseFixed,
  parseRanges,
  parseSettingInput,
  proposalError,
  requestButtons,
} from './settings-model.js';

/** Screens of J6-I2 to J6-I6: what they write, computed from the contract's examples only. */
const plain = (text: string): string => text.replace(/[\u00A0\u202F]/g, ' ').replace(/−/g, '-');
function example<TName extends TypedRouteName>(name: TName): ResponseOf<TName> {
  return v.parse(typedResponseSchema(name), (BACKOFFICE_EXAMPLES[name] as { response: unknown }).response) as ResponseOf<TName>;
}
const text = (cell: unknown): string => plain(typeof cell === 'string' ? cell : typeof cell === 'object' && cell !== null && 'content' in cell ? String((cell as { content: unknown }).content) : '');
const TZ = 'Africa/Abidjan';

function meOf(email: string, reauthenticatedUntilMs: number | null = null): Me {
  const user = DOUBLE_PERSONAS.find((persona) => persona.email === email);
  if (user === undefined) throw new Error(email);
  return { ...BACKOFFICE_EXAMPLES.me.response, user, reauthenticatedUntilMs } as Me;
}
const PLATFORM = meOf('plateforme@plateforme.example');
const EUR_ADMIN = meOf('admin@operateur.example');

describe('router: screens with arguments (detail screens)', () => {
  it('reads the arguments after « ? », and writes them', () => {
    const route = parseHash('#/joueur?operateur=demo-xof&joueur=sim-jon-do');
    expect(route).toMatchObject({ kind: 'SCREEN', screen: { id: 'joueur' } });
    expect(route.kind === 'SCREEN' ? route.args.get('joueur') : null).toBe('sim-jon-do');
    expect(hashOf('verification', { manche: 'r-1' })).toBe('#/verification?manche=r-1');
    expect(hashOf('direct')).toBe('#/direct');
    expect(findScreen('operateur')?.ref).toBe('E2');
  });
});

describe('A2, A3, A4 (J6-I2)', () => {
  const rows: RoundBetRow[] = [
    { ...example('currentRoundBets').items[0], betId: 'b-1', amount: 500, exposure: 9_000 } as RoundBetRow,
    { ...example('currentRoundBets').items[0], betId: 'b-2', amount: 9_000, exposure: 100 } as RoundBetRow,
    { ...example('currentRoundBets').items[0], betId: 'b-3', currency: 'XOF', amount: 1_000_000, exposure: 5 } as RoundBetRow,
  ];

  it('sorts the bets of the round by amount or exposure, never comparing two currencies', () => {
    expect(sortBets(rows, 'AMOUNT').map((row) => row.betId)).toEqual(['b-2', 'b-1', 'b-3']);
    expect(sortBets(rows, 'EXPOSURE').map((row) => row.betId)).toEqual(['b-1', 'b-2', 'b-3']);
  });

  it('writes a bet in its currency, with the public figures only', () => {
    const cells = roundBetCells(example('currentRoundBets').items[0] as RoundBetRow, 'Awa K.').map(text);
    expect(cells).toEqual(['Awa K.', 'demo-eur', '1', '12,34 €', '—', 'En jeu', '—', '—', '7 500,00 €']);
    expect(betStatusTone('CASHED')).toBe('ok');
    expect(betStatusTone('LOST')).toBe('danger');
  });

  it('writes a finished round: crash point, draw parameters, figures per operator in their currency', () => {
    const round = example('rounds').items[0];
    if (round === undefined) throw new Error('example');
    expect(roundOutcome(round)).toEqual({ text: '2,50x', tone: 'neutral' });
    expect(plain(drawParameters(round))).toBe('marge 3,00 % · max. 1000,00x');
    expect(perOperatorLines(round).map(plain)).toEqual([
      'demo-xof : 3 mises, 15 000 F CFA misés, 12 000 F CFA gagnés, GGR 3 000 F CFA',
      'demo-eur : 1 mise, 12,34 € misés, 16,90 € gagnés, GGR -4,56 €',
    ]);
    expect(roundOutcome({ ...round, voided: true, voidReason: 'ENGINE_FAILOVER' }).text).toBe('Invalidée (panne du moteur (reprise par le secours))');
    expect(shortHex('ab'.repeat(32))).toBe('ababababab…abababab');
  });

  it('offers the right button for each state of the room: pause, cancel the pause, resume', () => {
    expect(roomStateView('OPEN')).toMatchObject({ action: 'PAUSE', tone: 'ok', label: 'Salle ouverte' });
    expect(roomStateView('PAUSE_REQUESTED')).toMatchObject({ action: 'RESUME', actionLabel: 'Annuler la pause', tone: 'warn' });
    expect(roomStateView('PAUSED')).toMatchObject({ action: 'RESUME', actionLabel: 'Reprendre le jeu', label: 'Salle en pause' });
    expect(roomActionSentence('PAUSE', 'main')).toContain('à la fin de la manche en cours');
  });
});

describe('B (J6-I3): values, checks before sending, requests at two people', () => {
  it('writes each kind of value in its unit', () => {
    expect(plain(formatSettingValue('maxBet', 20_000, 'EUR'))).toBe('200,00 €');
    expect(plain(formatSettingValue('maxBet', 100_000, 'XOF'))).toBe('100 000 F CFA');
    expect(plain(formatSettingValue('houseEdgeBps', 300, null))).toBe('3,00 %');
    expect(plain(formatSettingValue('maxMultiplierCents', 100_000, null))).toBe('1000,00x');
    expect(plain(formatSettingValue('bettingDurationMs', 7_000, null))).toBe('7 000 ms');
    expect(formatSettingValue('currency', 'XOF', null)).toBe('franc CFA (XOF)');
    expect(Object.keys(SETTING_LABELS)).toHaveLength(16);
  });

  it('reads typed values exactly, and refuses a franc with centimes before sending', () => {
    expect(parseSettingInput('maxBet', '150 000', 'XOF')).toEqual({ ok: true, value: 150_000 });
    expect(parseSettingInput('maxBet', '100,50', 'XOF').ok).toBe(false);
    expect(parseSettingInput('maxBet', '200,5', 'EUR')).toEqual({ ok: true, value: 20_050 });
    expect(parseSettingInput('houseEdgeBps', '2,5', null)).toEqual({ ok: true, value: 250 });
    expect(parseSettingInput('houseEdgeBps', '101', null).ok).toBe(false);
    expect(parseSettingInput('maxMultiplierCents', '0,5', null).ok).toBe(false);
    expect(parseSettingInput('slotsPerPlayer', '3', null).ok).toBe(false);
    expect(parseSettingInput('currency', 'EUR', 'XOF').ok).toBe(false);
    expect(parseFixed('1,234', 2)).toBeNull();
    expect(inputText('maxBet', 1_000_000, 'XOF')).toBe('1 000 000');
    expect(inputText('maxBet', 20_050, 'EUR')).toBe('200,50');
  });

  it('checks the allowed range and the coherence of the limits with the values in force', () => {
    const view = example('operatorSettings');
    const current = Object.fromEntries(view.values.map((row) => [row.entry.key, row.entry.value]));
    const ranges = view.allowedRanges;
    expect(proposalError('maxBet', (ranges?.maxBet.max ?? 0) + 1, current, ranges, 'EUR')).toMatch(/^Hors de la plage autorisée/);
    const limits = { minBet: 100, maxBet: 20_000, maxPayoutPerBet: 1_000_000 };
    expect(proposalError('minBet', 20_001, limits, null, 'EUR')).toMatch(/^Limites incohérentes/);
    expect(proposalError('maxBet', 1_000_001, limits, null, 'EUR')).toMatch(/^Limites incohérentes/);
    expect(proposalError('maxBet', 1_000_000, limits, null, 'EUR')).toBeNull();
    expect(proposalError('maxBet', ranges?.maxBet.min ?? 0, {}, ranges, 'EUR')).toBeNull();
  });

  it('says the earliest entry into force: 30 days for the draw of the room, 24 h for a bound limit, else at once', () => {
    expect(earliestEffectSentence('ROOM', 'houseEdgeBps')).toContain('30 jours');
    expect(earliestEffectSentence('OPERATOR', 'maxBet')).toContain('24 heures');
    expect(earliestEffectSentence('OPERATOR', 'minBet')).toContain('manche qui suit');
  });

  it('describes a request in plain French, with the value in force when known', () => {
    const request = example('changeRequests').items[0] as ChangeRequest;
    const names = { operatorName: (id: string) => (id === 'demo-eur' ? 'Démo EUR' : id), currencyOf: () => 'EUR' as const };
    expect(describeChange(request.payload, names).map(plain)).toEqual(['Mise maximale de Démo EUR : passe à 200,00 €.']);
    expect(describeChange(request.payload, { ...names, current: () => 10_000 }).map(plain)).toEqual(['Mise maximale de Démo EUR : de 100,00 € à 200,00 €.']);
    expect(describeChange({ kind: 'FX_RATE', from: 'EUR', to: 'XOF', rate: '655.957', effectiveDate: '2026-12-01' }, names)[0]).toContain('655,957');
  });

  it('the author never sees « valider » on their request (the API refuses it too); another person may', () => {
    const request = example('changeRequests').items[0] as ChangeRequest;
    const author = { ...EUR_ADMIN, user: { ...EUR_ADMIN.user, userId: request.proposedBy } };
    expect(requestButtons(request, author)).toEqual({ approve: false, reject: false, withdraw: true, own: true });
    expect(requestButtons(request, EUR_ADMIN)).toEqual({ approve: true, reject: true, withdraw: false, own: false });
    expect(requestButtons(request, PLATFORM)).toMatchObject({ approve: true });
    expect(requestButtons({ ...request, state: 'APPROVED', decidedBy: 'u-x', decidedAtMs: 1 }, EUR_ADMIN)).toMatchObject({ approve: false, withdraw: false });
    expect(changeTarget(request.payload, PLATFORM)).toEqual({ kind: 'OPERATOR', operatorId: 'demo-eur' });
    // Customer service cannot approve a setting.
    expect(requestButtons(request, meOf(DOUBLE_PERSONAS[3]?.email ?? '')).approve).toBe(false);
  });

  it('reads the allowed ranges typed in the currency of the operator', () => {
    const ranges = example('operatorSettings').allowedRanges;
    if (ranges === null) throw new Error('example');
    const values = Object.fromEntries(Object.entries(ranges).flatMap(([key, range]) => [[`${key}.min`, inputText(key as never, range.min, 'EUR')], [`${key}.max`, inputText(key as never, range.max, 'EUR')]]));
    expect(parseRanges(values, 'EUR')).toEqual({ ok: true, ranges });
    expect(parseRanges({ ...values, 'maxBet.min': '999999' }, 'EUR').ok).toBe(false);
  });

  it('knows when the second factor must be asked again (5 minutes, with a margin)', () => {
    expect(reauthenticationFresh(meOf('admin@operateur.example', null), 0)).toBe(false);
    expect(reauthenticationFresh(meOf('admin@operateur.example', 100_000), 0)).toBe(true);
    expect(reauthenticationFresh(meOf('admin@operateur.example', 100_000), 96_000)).toBe(false);
  });
});

describe('D (J6-I5): search, sheet, refused credits, verification', () => {
  it('builds the search query of one criterion, refused before sending when unreadable', () => {
    expect(searchQuery('joueur', ' p-1 ', 'demo-eur')).toEqual({ ok: true, query: { operatorId: 'demo-eur', playerId: 'p-1', betId: null, roundId: null, displayNamePrefix: null } });
    expect(searchQuery('pseudo', 'A', null).ok).toBe(false);
    expect(searchQuery('manche', 'r 1', null).ok).toBe(false);
    expect(searchQuery('mise', 'b-1', null)).toMatchObject({ ok: true, query: { betId: 'b-1' } });
  });

  it('writes the sheet of a player in its currency, and its state at the game', () => {
    const sheet = example('playerSheet');
    const facts = Object.fromEntries(sheetFacts(sheet, TZ).map(([key, value]) => [key, plain(value)]));
    expect(facts['Gains']).toMatch(/€$/);
    expect(blockView(sheet, TZ).label).toBe(sheet.block.blocked ? 'Bloqué au jeu' : 'Actif');
    expect(blockView({ ...sheet, block: { ...sheet.block, blocked: true, changedBy: 'u-cs', reason: 'Fraude' } }, TZ)).toMatchObject({ label: 'Bloqué au jeu', tone: 'danger' });
  });

  it('writes each bet with its wallet movements', () => {
    const bet = example('playerBets').items[0];
    if (bet === undefined) throw new Error('example');
    const cells = playerBetCells(bet, TZ, bet.roundId).map(text);
    expect(cells[0]).toBe(bet.roundId);
    expect(cells[3]).toMatch(/€$/);
    expect(movementText({ type: 'CREDIT', status: 'REFUSED', attempts: 3, walletCode: 'ACCOUNT_CLOSED' })).toBe('Crédit refusé, 3 essais (ACCOUNT_CLOSED)');
  });

  it('says when a refused credit is overdue (24 hours, D-066)', () => {
    const credit = example('refusedCredits').items[0];
    if (credit === undefined) throw new Error('example');
    expect(refusedCreditState(credit, credit.payoutDueAtMs - 1)).toMatchObject({ overdue: false, label: 'À verser' });
    expect(refusedCreditState(credit, credit.payoutDueAtMs + 1)).toMatchObject({ overdue: true, tone: 'danger' });
    expect(refusedCreditState({ ...credit, status: 'PAID', paidAtMs: credit.refusedAtMs, paymentReference: 'VIR-1' }, 0).label).toBe('Versé');
  });

  it('writes the verdict of a verification and its facts', () => {
    const result = example('verifyRound');
    expect(VERDICT_VIEWS[result.verdict].label).toBe('Vérifiée');
    expect(VERDICT_VIEWS.FAILED.tone).toBe('danger');
    const facts = Object.fromEntries(verificationFacts(result).map(([key, value]) => [key, plain(value)]));
    expect(facts['Point d’arrêt recalculé']).toBe('2,50x');
    expect(facts['Marge, multiplicateur maximal']).toBe('3,00 % · 1000,00x');
  });
});

describe('C (J6-I4): figures per currency, the consolidated report marked « indicatif »', () => {
  it('writes a summary group in its own currency, with the margin gap', () => {
    const [xof, eur] = example('reportSummary').groups;
    if (xof === undefined || eur === undefined) throw new Error('example');
    const facts = Object.fromEntries(summaryFacts(xof).map(([key, value]) => [key, plain(value)]));
    expect(facts['GGR']).toBe('300 000 F CFA');
    expect(facts['Marge réelle']).toBe('3,33 %');
    expect(facts['Écart de marge']).toBe('0,33 %');
    expect(plain(summaryFacts(eur).find(([key]) => key === 'GGR')?.[1] ?? '')).toBe('307,23 €');
  });

  it('writes a day, its state and its closing fingerprint', () => {
    const day = example('reportDays').items[0];
    if (day === undefined) throw new Error('example');
    const cells = dayCells(day).map(text);
    expect(cells[2]).toBe('Close');
    expect(cells[5]).toBe('307,23 €');
    expect(cells[8]).toMatch(/^2e2e2e2e2e2e2e2e…$/);
  });

  it('shows the loss carried over in the monthly statement', () => {
    const statement = example('reportMonthly').statements[0];
    if (statement === undefined) throw new Error('example');
    const facts = Object.fromEntries(monthlyFacts(statement).map(([key, value]) => [key, plain(value)]));
    expect(facts['Perte reportée du mois précédent']).toBe('400,00 €');
    expect(facts['Part de la plateforme']).toBe('315,00 € (15,00 % de la base)');
  });

  it('every consolidated line says « Indicatif », its rate and its date, or that there is no rate', () => {
    for (const entry of example('reportConsolidated').ggr) {
      const cells = consolidatedCells(entry).map(text);
      expect(cells[4]).toBe('Indicatif');
      if (entry.converted === null) expect(cells[1]).toMatch(/^Pas de taux/);
      else expect(cells[3]).toBe(entry.converted.rateDate);
    }
  });

  it('reads a rate as decimal text, and the accounting day in the operator’s time zone', () => {
    expect(parseRateInput('655,957')).toBe('655.957');
    expect(parseRateInput('0')).toBeNull();
    expect(parseRateInput('1,1234567891')).toBeNull();
    const ms = Date.UTC(2026, 11, 5, 23, 30);
    expect(dayOf(ms, 'Africa/Abidjan')).toBe('2026-12-05');
    expect(dayOf(ms, 'Europe/Paris')).toBe('2026-12-06');
    expect(defaultPeriod(ms, 'Africa/Abidjan')).toEqual({ from: '2026-12-01', to: '2026-12-05' });
  });
});

describe('E (J6-I6): operators, users, audit', () => {
  it('writes an operator, its wallet without any secret, and its next statuses', () => {
    const sheet = example('operator');
    expect(Object.fromEntries(operatorFacts(sheet, TZ))['Devise (fixée à la création)']).toBe('euro (EUR)');
    const wallet = example('operatorWallet').environments[0];
    if (wallet === undefined) throw new Error('example');
    const facts = Object.fromEntries(walletFacts(wallet, TZ));
    expect(facts['Clés (jamais le secret)']).toContain(wallet.keys[0]?.fingerprint ?? '?');
    expect(nextStatuses('TEST')).toEqual(['LIVE', 'CLOSED']);
    expect(nextStatuses('CLOSED')).toEqual([]);
  });

  it('builds the initial configuration of a new operator in its currency, ranges from a tenth to ten times', () => {
    const typed = { minBet: '1', maxBet: '200', maxPayoutPerBet: '10 000', maxRoundExposure: '750 000', creditAlertAfterMs: '180000', requestsPerSecondLimit: '10' };
    const result = creationConfig(typed, 'EUR');
    expect(result).toMatchObject({ ok: true, config: { currency: 'EUR', minBet: 100, maxBet: 20_000, maxPayoutPerBet: 1_000_000 } });
    if (result.ok) expect(result.ranges.maxBet).toEqual({ min: 2_000, max: 200_000 });
    expect(creationConfig({ ...typed, minBet: '1,5' }, 'XOF').ok).toBe(false);
    expect(creationConfig({ ...typed, maxBet: '20 000' }, 'EUR')).toMatchObject({ ok: false, error: expect.stringMatching(/^Limites incohérentes/) });
  });

  it('writes a user and an audit line; the chain check says intact or broken', () => {
    const user = example('users').items[0];
    if (user === undefined) throw new Error('example');
    expect(text(userCells(user, TZ)[3])).toMatch(/Enrôlé|Non enrôlé/);
    const line = example('auditLog').items[0];
    if (line === undefined) throw new Error('example');
    expect(auditCells(line, TZ).map(text)[0]).toBe(String(line.sequence));
    expect(chainView({ fromSequence: 1, toSequence: 34, intact: true, firstBrokenSequence: null })).toMatchObject({ label: 'Chaîne intacte', tone: 'ok' });
    expect(chainView({ fromSequence: 1, toSequence: 34, intact: false, firstBrokenSequence: 12 })).toMatchObject({ label: 'Chaîne rompue', tone: 'danger' });
  });
});
