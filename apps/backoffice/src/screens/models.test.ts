import * as v from 'valibot';
import { describe, expect, it } from 'vitest';

import { BACKOFFICE_EXAMPLES, liveDashboardSchema, operatorSheetSchema } from '@shivala/protocol/backoffice';

import { dashboardModel, exposureShareBps, formatMultiplier } from './dashboard-model.js';
import type { LiveDashboard } from './dashboard-model.js';
import { OPERATOR_COLUMNS, OPERATOR_STATUS_LABELS, operatorRow } from './operators-model.js';
import type { OperatorSheet } from './operators-model.js';

const plain = (text: string): string => text.replace(/[\u00A0\u202F]/g, ' ').replace(/\u2212/g, '-');
const LIVE = v.parse(liveDashboardSchema, BACKOFFICE_EXAMPLES.live.response);
const EMPTY = v.parse(liveDashboardSchema, BACKOFFICE_EXAMPLES.liveStream.response);
const NAMES = new Map([['demo-eur', 'Démo EUR']]);

describe('dashboard model (A1, from GET /bo/v1/live only)', () => {
  it('writes each figure in the currency of its operator', () => {
    const model = dashboardModel(LIVE, NAMES);
    expect(model.room).toEqual({ label: 'Salle ouverte', tone: 'ok' });
    expect(model.round).toEqual({ id: 'r-000042', state: 'Course en cours', multiplier: '1,32x' });
    expect(model.connectedTotal).toBeNull();
    const [card] = model.cards;
    expect(card?.title).toBe('Démo EUR');
    expect(card?.playState).toEqual({ label: 'Jeu actif', tone: 'ok', detail: null });
    const figures = Object.fromEntries((card?.figures ?? []).map((figure) => [figure.label, plain(figure.value)]));
    expect(figures).toMatchObject({
      'Joueurs connectés': '41',
      'Mises de la manche': '482,10 €',
      'Résultat de la manche': '310,00 €',
      'Pire cas de la manche': '-20 724,50 €',
      'GGR du jour': '124,00 €',
      'Gains à verser': '1',
      'Portefeuille (p95)': '84 ms',
    });
    expect(plain(card?.exposureText ?? '')).toBe('21 034,50 € sur 75 000,00 €');
    expect(card?.figures.find((figure) => figure.label === 'Mises de la manche')?.note).toBe('12 mises');
    expect(card?.exposureShareBps).toBe(2_804);
    expect(card?.figures.find((figure) => figure.label === 'Pire cas de la manche')?.tone).toBe('danger');
  });

  it('names a suspended operator with its reason, and an operator absent from the names by its identifier', () => {
    const suspended: LiveDashboard = {
      ...LIVE,
      operators: LIVE.operators.map((entry) => ({ ...entry, playState: { ...entry.playState, state: 'SUSPENDED' as const, changedBy: 'u-admin-0001', reason: 'Incident du portefeuille' } })),
    };
    const [card] = dashboardModel(suspended, new Map()).cards;
    expect(card?.title).toBe('demo-eur');
    expect(card?.playState).toEqual({ label: 'Jeu suspendu', tone: 'danger', detail: 'Incident du portefeuille' });
  });

  it('shows the empty state: no round, no operator', () => {
    const model = dashboardModel(EMPTY, NAMES);
    expect(model.round).toBeNull();
    expect(model.noOperator).toBe(true);
    expect(model.room.label).toBe('Salle en pause');
    expect(model.connectedTotal).toBe('0');
  });

  it('computes the share of the cap exactly, without overflow, and nothing for a zero cap', () => {
    expect(exposureShareBps(2_103_450, 7_500_000)).toBe(2_804);
    expect(exposureShareBps(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER)).toBe(10_000);
    expect(exposureShareBps(1, 3)).toBe(3_333);
    expect(exposureShareBps(5, 0)).toBeNull();
  });

  it('writes a public multiplier in hundredths', () => {
    expect(formatMultiplier(100)).toBe('1,00x');
    expect(formatMultiplier(132)).toBe('1,32x');
    expect(formatMultiplier(100_000)).toBe('1000,00x');
  });
});

describe('operators table (E1)', () => {
  const sheet: OperatorSheet = v.parse(operatorSheetSchema, BACKOFFICE_EXAMPLES.operator.response);

  it('has a cell for every column, in French', () => {
    const row = operatorRow(sheet);
    expect(Object.keys(row)).toEqual(OPERATOR_COLUMNS.map((column) => column.key));
    expect(row['name']?.text).toBe('Démo EUR — demo-eur');
    expect(row['currency']?.text).toBe('euro (EUR)');
    expect(row['status']).toEqual({ text: 'Recette', tone: 'warn' });
    expect(row['playState']).toEqual({ text: 'Actif', tone: 'ok' });
    expect(plain(row['fee']?.text ?? '')).toBe('15,00 %');
    expect(row['created']?.text).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}$/);
  });

  it('labels every status of the contract', () => {
    expect(Object.keys(OPERATOR_STATUS_LABELS)).toEqual(['DRAFT', 'TEST', 'LIVE', 'CLOSED']);
    expect(operatorRow({ ...sheet, feeRateBps: null })['fee']?.text).toBe('—');
  });
});
