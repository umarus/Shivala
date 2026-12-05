import { DEFAULT_ROOM_ID } from '@shivala/protocol';
import { mayPerform } from '@shivala/protocol/backoffice';
import type { ActionTarget, BackofficeAction, RoleAssignment } from '@shivala/protocol/backoffice';

/**
 * The four modules and the administration (BACKOFFICE.md §5), screen by screen, with the right
 * each screen needs (`BACKOFFICE_ACTIONS` of the contract). The menu shows a screen only when
 * `mayPerform` says yes for the scope chosen: a user sees the menus of its rights and nothing
 * else (J6-I1). This is presentation: the API checks every request anyway (a hidden button is
 * not a control, BACKOFFICE.md §9).
 */

/** Where the right of a screen is checked: the scope chosen (an operator, or the whole platform), the room, or the platform. */
export type ScreenTarget = 'SCOPE' | 'ROOM' | 'PLATFORM';

export interface Screen {
  readonly id: string;
  /** Reference of the screen in BACKOFFICE.md §5 (empty for a screen without a number there). */
  readonly ref: string;
  readonly title: string;
  /** One sentence: what the screen is for. */
  readonly summary: string;
  /** The screen is shown when ANY of these actions is allowed. */
  readonly anyOf: readonly BackofficeAction[];
  readonly target: ScreenTarget;
  /** Task of the plan that builds it (J6-I1 builds the frame and two screens). */
  readonly task: 'J6-I1' | 'J6-I2' | 'J6-I3' | 'J6-I4' | 'J6-I5' | 'J6-I6';
}

export interface Module {
  readonly id: string;
  readonly letter: 'A' | 'B' | 'C' | 'D' | 'E';
  readonly title: string;
  readonly screens: readonly Screen[];
}

const screen = (id: string, ref: string, title: string, summary: string, anyOf: readonly BackofficeAction[], task: Screen['task'], target: ScreenTarget = 'SCOPE'): Screen => ({ id, ref, title, summary, anyOf, target, task });

export const MODULES: readonly Module[] = [
  {
    id: 'direct',
    letter: 'A',
    title: 'Suivi en direct',
    screens: [
      screen('direct', 'A1', 'Tableau de bord', 'La manche en cours, les mises, l’exposition et le résultat de la maison, par opérateur, en direct.', ['VIEW_LIVE'], 'J6-I2'),
      screen('manche', 'A2', 'Manche en cours', 'Les mises de la manche en cours pour l’opérateur choisi, triées par montant ou par exposition.', ['VIEW_LIVE'], 'J6-I2'),
      screen('manches', 'A3', 'Historique des manches', 'Les manches terminées : point d’arrêt, graine révélée, chiffres par opérateur, lien de vérification.', ['VIEW_ROUNDS'], 'J6-I2'),
      screen('etat-du-jeu', 'A4', 'Pause et suspension', 'Suspendre le jeu d’un opérateur, mettre la salle en pause, et reprendre.', ['SUSPEND_OPERATOR', 'PAUSE_ROOM'], 'J6-I2'),
    ],
  },
  {
    id: 'reglages',
    letter: 'B',
    title: 'Réglages et limites',
    screens: [
      screen('reglages', 'B1', 'Réglages en vigueur', 'Chaque réglage, sa valeur, depuis quand, et les changements annoncés.', ['VIEW_SETTINGS'], 'J6-I3'),
      screen('validations', 'B3', 'Changements à valider', 'Les demandes qu’une seconde personne doit valider (jamais les vôtres).', ['CHANGE_OPERATOR_SETTING', 'CHANGE_ROOM_SETTING', 'SET_ALLOWED_RANGES'], 'J6-I3'),
      screen('reglages-historique', 'B4', 'Historique des réglages', 'Toutes les demandes et toutes les lignes de configuration.', ['VIEW_SETTINGS'], 'J6-I3'),
    ],
  },
  {
    id: 'rapports',
    letter: 'C',
    title: 'Rapports et finance',
    screens: [
      screen('synthese', 'C1', 'Synthèse', 'Mises, gains, GGR et marges d’une période, par devise.', ['VIEW_REPORTS'], 'J6-I4'),
      screen('journees', 'C2', 'Journées', 'Une ligne par opérateur et par journée comptable, ouverte ou close.', ['VIEW_REPORTS'], 'J6-I4'),
      screen('rapport-manche', 'C3', 'Par manche', 'Mises, gains et GGR d’une manche, par opérateur.', ['VIEW_REPORTS'], 'J6-I4'),
      screen('paiements', 'C4', 'Paiements et rapprochement', 'Crédits aboutis, en attente, refusés ; rapprochement avec le portefeuille.', ['VIEW_REPORTS'], 'J6-I4'),
      screen('exports', 'C5', 'Exports', 'Fichiers CSV génériques, avec leur empreinte.', ['EXPORT_REPORTS'], 'J6-I4'),
      screen('consolide', '', 'Consolidé (indicatif)', 'Tous les opérateurs, convertis au taux saisi et daté : indicatif seulement.', ['VIEW_CONSOLIDATED'], 'J6-I4', 'PLATFORM'),
      screen('taux', 'C6', 'Taux de consolidation', 'Un taux par couple de devises et par date, saisi à deux personnes.', ['VIEW_CONSOLIDATED'], 'J6-I4', 'PLATFORM'),
    ],
  },
  {
    id: 'joueurs',
    letter: 'D',
    title: 'Joueurs et service client',
    screens: [
      screen('joueurs', 'D1', 'Recherche de joueurs', 'Par identifiant, mise, manche ou début de pseudo.', ['VIEW_PLAYER'], 'J6-I5'),
      screen('gains-a-verser', 'D4', 'Gains à verser', 'Les gains dont le crédit a été refusé, à verser sous 24 heures.', ['VIEW_PLAYER'], 'J6-I5'),
      screen('verification', 'D5', 'Vérifier une manche', 'Empreinte, graine révélée, point d’arrêt recalculé et verdict.', ['VERIFY_ROUND'], 'J6-I5'),
    ],
  },
  {
    id: 'administration',
    letter: 'E',
    title: 'Administration',
    screens: [
      screen('operateurs', 'E1', 'Opérateurs', 'Fiche de chaque opérateur : devise, fuseau, statut, état du jeu.', ['VIEW_OPERATORS'], 'J6-I1'),
      screen('utilisateurs', 'E3', 'Utilisateurs et rôles', 'Comptes du back-office, rôles et portée, second facteur.', ['VIEW_USERS'], 'J6-I6'),
      screen('audit', 'E4', 'Journal d’audit', 'Toute action et toute consultation sensible, chaînées.', ['READ_AUDIT_LOG'], 'J6-I6'),
    ],
  },
];

/** Screens of the menu. */
export const ALL_SCREENS: readonly Screen[] = MODULES.flatMap((module) => module.screens);

/**
 * Detail screens, reached by a link from a list (never in the menu): the sheet of a player (D2,
 * from a search or a bet) and the sheet of an operator with its wallet (E1, E2).
 */
export const DETAIL_SCREENS: readonly Screen[] = [
  screen('joueur', 'D2', 'Fiche joueur', 'Le joueur, son état au jeu, ses mises et leurs mouvements, ses notes.', ['VIEW_PLAYER'], 'J6-I5'),
  screen('operateur', 'E2', 'Fiche opérateur', 'La fiche de l’opérateur, son portefeuille et les demandes qui le concernent.', ['VIEW_OPERATORS'], 'J6-I6'),
];

/** The module a screen belongs to (a detail screen: the module of its list). */
export function moduleOf(target: Screen): Module | undefined {
  const parent = target.id === 'joueur' ? 'joueurs' : target.id === 'operateur' ? 'operateurs' : target.id;
  return MODULES.find((candidate) => candidate.screens.some((entry) => entry.id === parent));
}
export const HOME_SCREEN_ID = 'direct';

export function findScreen(id: string): Screen | undefined {
  return ALL_SCREENS.find((candidate) => candidate.id === id) ?? DETAIL_SCREENS.find((candidate) => candidate.id === id);
}

/** The target a screen's right is checked against, for the scope chosen (`null` = every operator). */
export function screenTarget(screenTargetKind: ScreenTarget, operatorId: string | null): ActionTarget {
  if (screenTargetKind === 'ROOM') return { kind: 'ROOM', roomId: DEFAULT_ROOM_ID };
  if (screenTargetKind === 'PLATFORM' || operatorId === null) return { kind: 'PLATFORM' };
  return { kind: 'OPERATOR', operatorId };
}

/** May this user open this screen, with this scope chosen? */
export function mayOpen(assignments: readonly RoleAssignment[], screenToOpen: Screen, operatorId: string | null): boolean {
  return screenToOpen.anyOf.some(
    (action) =>
      mayPerform(assignments, action, screenTarget(screenToOpen.target, operatorId)) ||
      // An action on the room (pause) is reachable from the scope screens too.
      (screenToOpen.target === 'SCOPE' && mayPerform(assignments, action, { kind: 'ROOM', roomId: DEFAULT_ROOM_ID })),
  );
}

/** The menu of a user: the modules that keep at least one screen, with those screens only. */
export function visibleModules(assignments: readonly RoleAssignment[], operatorId: string | null): Module[] {
  return MODULES.map((module) => ({ ...module, screens: module.screens.filter((candidate) => mayOpen(assignments, candidate, operatorId)) })).filter((module) => module.screens.length > 0);
}
