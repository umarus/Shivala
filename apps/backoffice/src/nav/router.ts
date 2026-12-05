import { HOME_SCREEN_ID, findScreen } from './modules.js';
import type { Screen } from './modules.js';

/**
 * Address of a screen: `#/<screen>` (hash routing: the page is one file, served as is; no
 * server rule needed, and nothing of the scope or the user goes into the address).
 */
export type Route = { readonly kind: 'SCREEN'; readonly screen: Screen } | { readonly kind: 'NOT_FOUND'; readonly path: string };

export function parseHash(hash: string): Route {
  const path = hash.replace(/^#\/?/, '').replace(/\/+$/, '');
  const id = path === '' ? HOME_SCREEN_ID : path;
  const found = findScreen(id);
  return found === undefined ? { kind: 'NOT_FOUND', path } : { kind: 'SCREEN', screen: found };
}

export function hashOf(screenId: string): string {
  return `#/${screenId}`;
}
