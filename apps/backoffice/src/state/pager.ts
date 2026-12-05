/**
 * Pages by cursor (BACKOFFICE.md §7.3: no list without bound). The API gives the cursor of the
 * NEXT page only; going back means remembering the cursors already used.
 */
export interface PagerState {
  /** Cursors of the pages already shown, the first page being `null`. */
  readonly trail: readonly (string | null)[];
  /** Cursor of the next page, as the last answer gave it. */
  readonly nextCursor: string | null;
}

export const FIRST_PAGE: PagerState = { trail: [null], nextCursor: null };

export function currentCursor(pager: PagerState): string | null {
  return pager.trail[pager.trail.length - 1] ?? null;
}

export function pageNumber(pager: PagerState): number {
  return pager.trail.length;
}

export function withAnswer(pager: PagerState, nextCursor: string | null): PagerState {
  return { ...pager, nextCursor };
}

export function canGoNext(pager: PagerState): boolean {
  return pager.nextCursor !== null;
}

export function canGoBack(pager: PagerState): boolean {
  return pager.trail.length > 1;
}

export function goNext(pager: PagerState): PagerState {
  return pager.nextCursor === null ? pager : { trail: [...pager.trail, pager.nextCursor], nextCursor: null };
}

export function goBack(pager: PagerState): PagerState {
  return pager.trail.length <= 1 ? pager : { trail: pager.trail.slice(0, -1), nextCursor: null };
}
