import type { ApiClient, ApiFailure, ApiResult } from '../api/client.js';
import type { Screen } from '../nav/modules.js';
import type { OperatorOption } from '../state/scope.js';
import type { Me } from '../state/session.js';
import { failureMessage } from '../state/failure.js';
import { RequestIdKeeper } from '../state/request-id.js';
import { openDialog } from '../ui/dialog.js';
import type { DialogField, DialogOutcome } from '../ui/dialog.js';
import { FIRST_PAGE, canGoBack, canGoNext, currentCursor, goBack, goNext, pageNumber, withAnswer } from '../state/pager.js';
import type { PagerState } from '../state/pager.js';
import { h, replaceChildren } from '../ui/dom.js';
import { dataTable } from '../ui/table.js';
import type { TableCell, TableColumn } from '../ui/table.js';
import { loadingBlock, stateBlock } from './common.js';

/** What every screen receives from the frame. */
export interface ScreenContext {
  readonly client: ApiClient;
  readonly screen: Screen;
  readonly moduleTitle: string;
  /** Operator chosen; `null` = every operator of the user's scope. */
  readonly operatorId: string | null;
  readonly scopeLabel: string;
  readonly operatorNames: ReadonlyMap<string, string>;
  /** The operators of the user's scope (name, currency, accounting time zone). */
  readonly operators: readonly OperatorOption[];
  /** Arguments of the address (`#/joueur?operateur=…&joueur=…`). */
  readonly args: URLSearchParams;
  /** Time zone the instants are written in: the operator's, or `Africa/Abidjan` for every operator. */
  readonly timeZone: string;
  /** Who is connected, as last told by the API (roles, end of the last second-factor check). */
  readonly me: () => Me;
  /** Asks the second factor again (`POST /bo/v1/auth/reauth`); the frame keeps the new `me`. */
  readonly reauthenticate: (code: string) => Promise<ApiResult<Me>>;
  /** `false` once the user has left the screen: late answers are dropped. */
  readonly isCurrent: () => boolean;
  /** Runs `cleanup` when the user leaves the screen (stream, timers). */
  readonly onLeave: (cleanup: () => void) => void;
  /** Called on any failure, so that a 401 ends the session. */
  readonly onFailure: (failure: ApiFailure) => void;
}

export function eyebrowOf(context: ScreenContext): string {
  return context.screen.ref === '' ? context.moduleTitle : `${context.moduleTitle} · ${context.screen.ref}`;
}

/** The route answered `503 SERVICE_UNAVAILABLE`: what the API cannot serve yet (J6-M3, J6-M4, contract). */
export function isUnavailable(failure: ApiFailure): boolean {
  return failure.kind === 'API' && failure.code === 'SERVICE_UNAVAILABLE';
}

/** A clean « bientôt disponible » state: no error, no figure, what is coming and why. */
export function soonBlock(title: string, text: string): HTMLElement {
  return h('section', { class: 'state state-soon', role: 'status' }, h('p', { class: 'soon-tag' }, 'Bientôt disponible'), h('h2', {}, title), h('p', {}, text));
}

export function failureBlock(context: ScreenContext, failure: ApiFailure, retry: () => void): HTMLElement {
  context.onFailure(failure);
  return stateBlock('error', 'Impossible d’afficher ces données', failureMessage(failure), { label: 'Réessayer', run: retry });
}

/** A failure, or the « bientôt disponible » state when the route is not served yet. */
export function failureOrSoon(context: ScreenContext, failure: ApiFailure, retry: () => void, soon: { readonly title: string; readonly text: string }): HTMLElement {
  return isUnavailable(failure) ? soonBlock(soon.title, soon.text) : failureBlock(context, failure, retry);
}

/** Is the last second-factor check recent enough for an action that asks for it (5 minutes, API)? */
export function reauthenticationFresh(me: Me, nowMs: number): boolean {
  return me.reauthenticatedUntilMs !== null && me.reauthenticatedUntilMs > nowMs + 5_000;
}

export interface ActionOptions<T> {
  readonly title: string;
  readonly lines: readonly string[];
  readonly fields: readonly DialogField[];
  readonly confirmLabel: string;
  readonly danger?: boolean;
  /** The action asks for the second factor again (approval, user management, export). */
  readonly reauthentication: boolean;
  /** Checks made before sending (the API checks again): an error sentence, or `null`. */
  readonly check?: (values: Readonly<Record<string, string>>) => string | null;
  /** Sends the request; `requestId` stays the same while the values stay the same. */
  readonly send: (values: Readonly<Record<string, string>>, requestId: string) => Promise<ApiResult<T>>;
  /** Called once the API said yes. */
  readonly done: (value: T) => void;
  /** Sentence shown when the API answers `503` (the route is not served yet). */
  readonly unavailable?: string;
  /** A sentence of the action's own for a refusal (`null`: the general one). */
  readonly explain?: (failure: ApiFailure) => string | null;
}

/**
 * One action of the staff: the confirmation window, the second factor asked again when needed
 * (before sending, or when the API asks for it), one `requestId` per content, the error in
 * French without closing the window.
 */
export function openAction<T>(context: ScreenContext, options: ActionOptions<T>): void {
  const ids = new RequestIdKeeper();
  openDialog({
    title: options.title,
    lines: options.lines,
    fields: options.fields,
    confirmLabel: options.confirmLabel,
    ...(options.danger === undefined ? {} : { danger: options.danger }),
    askCode: options.reauthentication && !reauthenticationFresh(context.me(), Date.now()),
    run: async (values, code): Promise<DialogOutcome> => {
      const refused = options.check?.(values) ?? null;
      if (refused !== null) return { error: refused };
      if (code !== '') {
        const again = await context.reauthenticate(code);
        if (!again.ok) {
          context.onFailure(again.error);
          const wrong = again.error.kind === 'API' && again.error.code === 'UNAUTHENTICATED';
          return { error: wrong ? 'Code incorrect ou déjà employé. Saisissez le code affiché maintenant par votre application.' : failureMessage(again.error), askCode: true };
        }
      }
      const result = await options.send(values, ids.idFor(JSON.stringify(values)));
      if (result.ok) {
        options.done(result.value);
        return { error: null };
      }
      context.onFailure(result.error);
      if (result.error.kind === 'API' && result.error.code === 'REAUTHENTICATION_REQUIRED') return { error: failureMessage(result.error), askCode: true };
      if (isUnavailable(result.error) && options.unavailable !== undefined) return { error: `Bientôt disponible : ${options.unavailable}`, tone: 'info' };
      return { error: options.explain?.(result.error) ?? failureMessage(result.error) };
    },
  });
}

export const REASON_FIELD: DialogField = { name: 'reason', label: 'Motif', kind: 'reason', hint: '500 caractères au plus ; inscrit au journal d’audit. Aucune donnée personnelle.' };

/** A small definition list. */
export function facts(entries: readonly (readonly [string, string | Node])[]): HTMLElement {
  return h('dl', { class: 'facts' }, entries.map(([term, value]) => h('div', {}, h('dt', {}, term), h('dd', {}, value))));
}

/** A link to another screen of the application. */
export function screenLink(text: string, hash: string): HTMLElement {
  return h('a', { href: hash }, text);
}

export interface PagedListOptions<T> {
  readonly caption: (page: number) => string;
  readonly label: string;
  readonly columns: readonly TableColumn[];
  readonly load: (cursor: string | null) => Promise<ApiResult<{ readonly items: readonly T[]; readonly nextCursor: string | null }>>;
  readonly row: (item: T) => readonly TableCell[];
  readonly empty: { readonly title: string; readonly text: string };
  /** Shown instead of an error when the route answers `503` (not served yet). */
  readonly soon?: { readonly title: string; readonly text: string };
  /** Seen after each page is shown (for a summary above the table). */
  readonly onPage?: (items: readonly T[]) => void;
  /** Reload the page shown every so often, without a loading state (live lists). */
  readonly refreshEveryMs?: number;
}

/**
 * A paginated list (cursor pages, BACKOFFICE.md §7.3) in `container`: loading, empty and error
 * states, previous and next. Returns `reload` (first page again).
 */
export function pagedList<T>(context: ScreenContext, container: HTMLElement, options: PagedListOptions<T>): () => void {
  let pager: PagerState = FIRST_PAGE;
  let generation = 0;
  const load = (quiet = false): void => {
    const mine = ++generation;
    if (!quiet) replaceChildren(container, loadingBlock());
    void options.load(currentCursor(pager)).then((result) => {
      if (!context.isCurrent() || mine !== generation) return;
      if (!result.ok) {
        const retry = (): void => load();
        return replaceChildren(container, options.soon === undefined ? failureBlock(context, result.error, retry) : failureOrSoon(context, result.error, retry, options.soon));
      }
      pager = withAnswer(pager, result.value.nextCursor);
      options.onPage?.(result.value.items);
      if (result.value.items.length === 0 && pageNumber(pager) === 1) return replaceChildren(container, stateBlock('empty', options.empty.title, options.empty.text));
      replaceChildren(
        container,
        dataTable(options.caption(pageNumber(pager)), options.label, options.columns, result.value.items.map(options.row)),
        canGoBack(pager) || canGoNext(pager)
          ? h(
              'nav',
              { class: 'pager', 'aria-label': 'Pages' },
              h('button', { class: 'button', type: 'button', disabled: !canGoBack(pager), onclick: () => ((pager = goBack(pager)), load()) }, 'Page précédente'),
              h('span', {}, `Page ${pageNumber(pager)}`),
              h('button', { class: 'button', type: 'button', disabled: !canGoNext(pager), onclick: () => ((pager = goNext(pager)), load()) }, 'Page suivante'),
            )
          : null,
      );
    });
  };
  load();
  if (options.refreshEveryMs !== undefined) {
    const timer = setInterval(() => {
      // Not while the person is on a link or a button of the list: the focus would be lost.
      if (context.isCurrent() && !container.contains(document.activeElement)) load(true);
    }, options.refreshEveryMs);
    context.onLeave(() => clearInterval(timer));
  }
  return () => {
    pager = FIRST_PAGE;
    load();
  };
}
