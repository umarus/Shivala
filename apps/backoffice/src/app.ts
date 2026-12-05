import type { ApiClient, ApiFailure } from './api/client.js';
import type { DoubleScenario } from './api/double.js';
import { ROLE_LABELS } from './i18n/labels.js';
import { HOME_SCREEN_ID, mayOpen, moduleOf, visibleModules } from './nav/modules.js';
import type { Module, Screen } from './nav/modules.js';
import { hashOf, parseHash } from './nav/router.js';
import { brandBlock, loadingBlock } from './screens/common.js';
import { renderLogin } from './screens/login.js';
import type { DemoAccounts } from './screens/login.js';
import type { ScreenContext } from './screens/kit.js';
import { renderOperators, renderPlanned, renderUnavailable } from './screens/screens.js';
import { DEFAULT_TIME_ZONE } from './format/time.js';
import { ALL_OPERATORS_LABEL, chooseOperator, initialScope, scopeLabel, scopeTimeZone } from './state/scope.js';
import type { OperatorOption, ScopeState } from './state/scope.js';
import { SessionController } from './state/session.js';
import type { Me, SessionState } from './state/session.js';
import { h, replaceChildren } from './ui/dom.js';
import { quote } from './ui/text.js';

/**
 * The frame of the back-office (J6-I1): sign-in, then a top bar (scope, user), the menu of the
 * user's rights, and the screen. Everything shown comes from the API (or its double): the frame
 * holds no figure of its own.
 */
export interface AppOptions {
  readonly root: HTMLElement;
  readonly client: ApiClient;
  /** Present when the application runs against the double of the API (asked for, or no API answering). */
  readonly demo: (DemoAccounts & { readonly scenario: DoubleScenario; readonly reason: 'ASKED' | 'NO_API' }) | null;
}

const SCENARIO_LINKS: readonly { readonly scenario: DoubleScenario; readonly label: string; readonly search: string }[] = [
  { scenario: 'NORMAL', label: 'normale', search: '?doublure' },
  { scenario: 'EMPTY', label: 'vide', search: '?doublure=vide' },
  { scenario: 'FAILURE', label: 'panne', search: '?doublure=panne' },
];

type Renderer = (container: HTMLElement, context: ScreenContext) => void;

/**
 * The screens of each module, loaded when first opened (one chunk per module): the first load
 * of the page stays within its budget (`scripts/size.mjs`).
 */
const SCREEN_RENDERERS: Readonly<Record<string, () => Promise<Renderer>>> = {
  direct: async () => (await import('./screens/live.js')).renderDashboard,
  manche: async () => (await import('./screens/live.js')).renderCurrentRound,
  manches: async () => (await import('./screens/live.js')).renderRounds,
  'etat-du-jeu': async () => (await import('./screens/live.js')).renderGameState,
  reglages: async () => (await import('./screens/settings.js')).renderSettings,
  validations: async () => (await import('./screens/settings.js')).renderChangeQueue,
  'reglages-historique': async () => (await import('./screens/settings.js')).renderSettingsHistory,
  synthese: async () => (await import('./screens/reports.js')).renderSummary,
  journees: async () => (await import('./screens/reports.js')).renderDays,
  'rapport-manche': async () => (await import('./screens/reports.js')).renderRoundReport,
  paiements: async () => (await import('./screens/reports.js')).renderPayments,
  exports: async () => (await import('./screens/reports.js')).renderExports,
  consolide: async () => (await import('./screens/reports.js')).renderConsolidated,
  taux: async () => (await import('./screens/reports.js')).renderFxRates,
  joueurs: async () => (await import('./screens/players.js')).renderPlayerSearch,
  joueur: async () => (await import('./screens/players.js')).renderPlayerSheet,
  'gains-a-verser': async () => (await import('./screens/players.js')).renderRefusedCredits,
  verification: async () => (await import('./screens/players.js')).renderVerification,
  operateurs: async () => renderOperators,
  operateur: async () => (await import('./screens/admin.js')).renderOperatorSheet,
  utilisateurs: async () => (await import('./screens/admin.js')).renderUsers,
  audit: async () => (await import('./screens/admin.js')).renderAuditLog,
};

export class BackofficeApp {
  readonly #options: AppOptions;
  readonly #session: SessionController;
  #scope: ScopeState | null = null;
  #menuOpen = false;
  /** Increases at every screen shown: answers for an older screen are dropped. */
  #screenToken = 0;
  #lastPhase: SessionState['phase'] | null = null;
  /** What the screen shown asked to run when it is left (live stream, timers). */
  #cleanups: (() => void)[] = [];

  constructor(options: AppOptions) {
    this.#options = options;
    this.#session = new SessionController(options.client, (state) => this.#onSession(state));
    window.addEventListener('hashchange', () => this.#renderSignedIn(true));
  }

  start(): void {
    replaceChildren(this.#options.root, h('main', { class: 'login' }, loadingBlock('Ouverture du back-office…')));
    void this.#session.restore();
  }

  #leaveScreen(): void {
    const cleanups = this.#cleanups;
    this.#cleanups = [];
    for (const cleanup of cleanups) cleanup();
  }

  #onSession(state: SessionState): void {
    if (state.phase !== 'IN') {
      this.#screenToken += 1;
      this.#leaveScreen();
    }
    const phaseChanged = state.phase !== this.#lastPhase;
    this.#lastPhase = state.phase;
    if (state.phase === 'CHECKING') return;
    if (state.phase === 'IN') {
      this.#scope = null;
      void this.#loadScope(state.me);
      return;
    }
    this.#scope = null;
    this.#menuOpen = false;
    const { root, focus } = renderLogin(state, this.#session, this.#options.demo);
    replaceChildren(this.#options.root, root);
    document.title = 'Connexion — Back-office';
    // Keep the focus where the person is typing; after an error, the field to fix.
    if (phaseChanged || !state.busy) focus.focus();
  }

  async #loadScope(me: Me): Promise<void> {
    replaceChildren(this.#options.root, h('main', { class: 'login' }, loadingBlock('Chargement de votre portée…')));
    const result = await this.#options.client.call('operators', { query: { cursor: null, limit: 100 } });
    if (!result.ok) this.#onFailure(result.error);
    const options: OperatorOption[] = result.ok ? result.value.items.map((sheet) => ({ operatorId: sheet.operatorId, name: sheet.name, currency: sheet.currency, timeZone: sheet.timeZone })) : [];
    if (this.#session.state.phase !== 'IN') return;
    this.#scope = initialScope(me.user, options);
    this.#renderSignedIn(false);
  }

  #onFailure(failure: ApiFailure): void {
    if (failure.kind === 'API' && (failure.code === 'UNAUTHENTICATED' || failure.code === 'SECOND_FACTOR_REQUIRED')) this.#session.expired();
  }

  #me(): Me | null {
    const state = this.#session.state;
    return state.phase === 'IN' ? state.me : null;
  }

  #renderSignedIn(moveFocus: boolean): void {
    const me = this.#me();
    const scope = this.#scope;
    if (me === null || scope === null) return;
    this.#menuOpen = false;
    const route = parseHash(window.location.hash);
    const modules = visibleModules(me.user.roles, scope.operatorId);
    const currentId = route.kind === 'SCREEN' ? route.screen.id : null;

    const main = h('main', { class: 'main', id: 'contenu', tabindex: -1 });
    const shell = h(
      'div',
      { class: 'shell' },
      this.#topBar(me, scope),
      this.#sidebar(me, modules, currentId),
      main,
    );
    replaceChildren(this.#options.root, h('a', { class: 'skip-link', href: '#contenu', onclick: (event: Event) => (event.preventDefault(), main.focus()) }, 'Aller au contenu'), shell, this.#demoBanner());
    this.#renderScreen(main, me, scope, route.kind === 'SCREEN' ? route.screen : null, route.kind === 'SCREEN' ? route.args : new URLSearchParams(), route.kind === 'NOT_FOUND' ? route.path : '');
    if (moveFocus) main.querySelector<HTMLElement>('[data-role="page-title"]')?.focus();
  }

  #renderScreen(main: HTMLElement, me: Me, scope: ScopeState, screen: Screen | null, args: URLSearchParams, unknownPath: string): void {
    this.#leaveScreen();
    const token = ++this.#screenToken;
    const goHome = (): void => {
      window.location.hash = hashOf(HOME_SCREEN_ID);
    };
    if (screen === null) {
      document.title = 'Page introuvable — Back-office';
      return renderUnavailable(main, 'Page introuvable', 'Aucun écran à cette adresse', `L’adresse ${quote(unknownPath)} ne correspond à aucun écran du back-office.`, goHome);
    }
    if (!mayOpen(me.user.roles, screen, scope.operatorId)) {
      document.title = 'Accès refusé — Back-office';
      return renderUnavailable(main, 'Accès refusé', 'Cet écran n’est pas dans vos droits', `Vos rôles ne donnent pas accès à ${quote(screen.title)} pour la portée ${quote(scopeLabel(scope))}. Le menu ne montre que les écrans de vos droits.`, goHome);
    }
    const module = moduleOf(screen);
    document.title = `${screen.title} — Back-office`;
    const context: ScreenContext = {
      client: this.#options.client,
      screen,
      moduleTitle: module?.title ?? '',
      operatorId: scope.operatorId,
      scopeLabel: scopeLabel(scope),
      operatorNames: new Map(scope.options.map((option) => [option.operatorId, option.name])),
      operators: scope.options,
      args,
      timeZone: scopeTimeZone(scope) ?? DEFAULT_TIME_ZONE,
      me: () => this.#me() ?? me,
      reauthenticate: async (code) => {
        const result = await this.#options.client.call('reauthenticate', { body: { code } });
        if (result.ok) this.#session.updateMe(result.value);
        return result;
      },
      isCurrent: () => token === this.#screenToken,
      onLeave: (cleanup) => {
        if (token === this.#screenToken) this.#cleanups.push(cleanup);
        else cleanup();
      },
      onFailure: (failure) => this.#onFailure(failure),
    };
    const load = SCREEN_RENDERERS[screen.id];
    if (load === undefined) return renderPlanned(main, context);
    replaceChildren(main, loadingBlock());
    void load().then(
      (render) => {
        if (context.isCurrent()) render(main, context);
      },
      () => {
        if (context.isCurrent()) renderUnavailable(main, 'Écran indisponible', 'Cet écran n’a pas pu être chargé', 'Le fichier de cet écran n’a pas été reçu. Vérifiez la connexion, puis rechargez la page.', goHome);
      },
    );
  }

  #topBar(me: Me, scope: ScopeState): HTMLElement {
    const toggle = h('button', { class: 'button menu-toggle', type: 'button', 'aria-expanded': 'false', 'aria-controls': 'menu' }, 'Menu');
    toggle.addEventListener('click', () => this.#setMenu(!this.#menuOpen));
    return h(
      'header',
      { class: 'topbar' },
      toggle,
      brandBlock(),
      h('div', { class: 'spacer' }),
      this.#scopeControl(scope),
      h('div', { class: 'user' }, h('span', { class: 'user-name' }, me.user.displayName), h('span', { class: 'user-roles' }, rolesText(me))),
      h('button', { class: 'button button-quiet logout', type: 'button', onclick: () => void this.#session.logout() }, 'Se déconnecter'),
    );
  }

  #scopeControl(scope: ScopeState): HTMLElement {
    if (scope.fixed) {
      return h('div', { class: 'scope' }, h('span', { class: 'scope-caption' }, 'Portée'), h('span', { class: 'scope-fixed', 'data-role': 'scope' }, scopeLabel(scope)));
    }
    const select = h(
      'select',
      { class: 'select', id: 'scope', 'data-role': 'scope' },
      h('option', { value: '' }, ALL_OPERATORS_LABEL),
      scope.options.map((option) => h('option', { value: option.operatorId, selected: option.operatorId === scope.operatorId }, `${option.name} (${option.currency})`)),
    );
    select.addEventListener('change', () => {
      if (this.#scope === null) return;
      this.#scope = chooseOperator(this.#scope, select.value === '' ? null : select.value);
      this.#renderSignedIn(false);
      document.getElementById('scope')?.focus();
    });
    return h('div', { class: 'scope' }, h('label', { for: 'scope' }, 'Portée'), select);
  }

  #sidebar(me: Me, modules: readonly Module[], currentId: string | null): HTMLElement {
    const nav = h(
      'nav',
      { class: 'sidebar', id: 'menu', 'aria-label': 'Modules', hidden: true },
      h('div', { class: 'sidebar-user' }, h('span', { class: 'user-name' }, me.user.displayName), h('span', { class: 'user-roles' }, rolesText(me)), h('button', { class: 'button', type: 'button', onclick: () => void this.#session.logout() }, 'Se déconnecter')),
      modules.map((module) =>
        h(
          'section',
          { class: 'nav-module', 'aria-labelledby': `module-${module.id}` },
          h('h2', { id: `module-${module.id}` }, h('span', { 'aria-hidden': 'true' }, module.letter), module.title),
          h(
            'ul',
            {},
            module.screens.map((screen) =>
              h('li', {}, h('a', { class: 'nav-link', href: hashOf(screen.id), 'aria-current': screen.id === currentId ? 'page' : null }, h('span', { class: 'nav-ref', 'aria-hidden': 'true' }, screen.ref === '' ? '·' : screen.ref), screen.title)),
            ),
          ),
        ),
      ),
      h('button', { class: 'button sidebar-close', type: 'button', onclick: () => this.#setMenu(false) }, 'Fermer le menu'),
    );
    nav.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && this.#menuOpen) {
        this.#setMenu(false);
        this.#options.root.querySelector<HTMLElement>('.menu-toggle')?.focus();
      }
    });
    return nav;
  }

  #setMenu(open: boolean): void {
    this.#menuOpen = open;
    const nav = document.getElementById('menu');
    const toggle = this.#options.root.querySelector<HTMLElement>('.menu-toggle');
    if (nav === null || toggle === null) return;
    nav.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    if (open) nav.querySelector<HTMLElement>('a[aria-current="page"], a')?.focus();
  }

  #demoBanner(): HTMLElement | null {
    const demo = this.#options.demo;
    if (demo === null) return null;
    return h(
      'footer',
      { class: 'double-banner' },
      h('span', {}, demo.reason === 'NO_API' ? 'L’API du back-office ne répond pas : doublure de l’API — aucune donnée réelle.' : 'Doublure de l’API (mode de développement demandé) — aucune donnée réelle, aucun appel réseau.'),
      h(
        'nav',
        { 'aria-label': 'Scénario de la doublure' },
        'Scénario :',
        SCENARIO_LINKS.map((link) => h('a', { href: `${window.location.pathname}${link.search}`, 'aria-current': link.scenario === demo.scenario ? 'true' : null }, link.label)),
      ),
    );
  }
}

function rolesText(me: Me): string {
  const where = me.user.belongsTo.kind === 'PLATFORM' ? 'plateforme' : me.user.belongsTo.operatorId;
  return `${me.user.roles.map((role) => ROLE_LABELS[role.role]).join(', ')} · ${where}`;
}
