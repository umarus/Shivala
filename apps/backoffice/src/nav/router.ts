import { HOME_SCREEN_ID, findScreen } from './modules.js';
import type { Screen } from './modules.js';

/**
 * Address of a screen: `#/<screen>`, with its arguments after a `?` (`#/joueur?operateur=demo-xof&joueur=p-1`).
 * Hash routing: the page is one file, served as is; no server rule needed. Only identifiers of
 * objects go into the address (never the scope, a user, a secret).
 */
export type Route = { readonly kind: 'SCREEN'; readonly screen: Screen; readonly args: URLSearchParams } | { readonly kind: 'NOT_FOUND'; readonly path: string };

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#\/?/, '');
  const mark = raw.indexOf('?');
  const path = (mark < 0 ? raw : raw.slice(0, mark)).replace(/\/+$/, '');
  const args = new URLSearchParams(mark < 0 ? '' : raw.slice(mark + 1));
  const id = path === '' ? HOME_SCREEN_ID : path;
  const found = findScreen(id);
  return found === undefined ? { kind: 'NOT_FOUND', path } : { kind: 'SCREEN', screen: found, args };
}

export function hashOf(screenId: string, args: Readonly<Record<string, string>> = {}): string {
  const search = new URLSearchParams(args).toString();
  return `#/${screenId}${search === '' ? '' : `?${search}`}`;
}
