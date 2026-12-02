import type { PlayerNameMasker } from './ports.js';

/**
 * The masked nickname of the public feed (`feed.bet`, `feed.cashout`).
 *
 * R-8 IS NOT DECIDED BY THE PRODUCT: both the FORMAT of the mask and the SOURCE of the nickname
 * below are PROVISIONAL choices of the team, to be replaced by the product decision.
 * - Format: the first `visibleChars` characters of the nickname (three by default), then
 *   `***` — "Jon Do" gives "Jon***". A shorter nickname shows what it has.
 * - Source: a table of nicknames by `playerId` given to the process. The internal API of the
 *   bets service carries no nickname today; in simulated mode the table holds the
 *   demonstration account of the simulated contract (D-098). A player without a nickname gets
 *   NO public feed message: a `playerId` is never published.
 */
export const FEED_NAME_MASK = '***';

export function maskDisplayName(displayName: string, visibleChars: number): string | null {
  if (!Number.isSafeInteger(visibleChars) || visibleChars < 1) throw new RangeError('feed: at least one character of the nickname is shown');
  // By code point: a character outside the basic plane is never cut in two.
  const shown = [...displayName.trim()].slice(0, visibleChars).join('');
  return shown === '' ? null : `${shown}${FEED_NAME_MASK}`;
}

export function createFeedNameMasker(displayNames: Readonly<Record<string, string>>, visibleChars: number): PlayerNameMasker {
  const masked = new Map<string, string>();
  for (const [playerId, displayName] of Object.entries(displayNames)) {
    const name = maskDisplayName(displayName, visibleChars);
    if (name !== null) masked.set(playerId, name);
  }
  return (playerId) => masked.get(playerId) ?? null;
}
