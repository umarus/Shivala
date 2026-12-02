/**
 * Origin check of the WebSocket handshake (SPEC §8, J3-Y3). An entry of the list is an exact
 * origin (`https://jeu.example`) or an origin whose port is a wildcard (`http://localhost:*`,
 * for a development client served on a port of its own). Nothing else is a pattern: no
 * wildcard host, no wildcard scheme.
 */
const ENTRY_PATTERN = /^(https?):\/\/([A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::(\*|[0-9]{1,5}))?$/;

export interface OriginRule {
  readonly scheme: string;
  readonly host: string;
  /** `null`: the default port of the scheme; `*`: any port. */
  readonly port: string | null;
}

/** Parses the configured list. Throws a `RangeError` naming the faulty entry: a configuration defect. */
export function parseOriginRules(entries: readonly string[]): readonly OriginRule[] {
  return entries.map((entry) => {
    const match = ENTRY_PATTERN.exec(entry);
    if (match === null) throw new RangeError(`allowed origins: "${entry}" is not an origin (scheme://host[:port|:*])`);
    return { scheme: match[1] ?? '', host: (match[2] ?? '').toLowerCase(), port: match[3] ?? null };
  });
}

export function isOriginAllowed(origin: string | undefined, rules: readonly OriginRule[], allowMissing: boolean): boolean {
  if (origin === undefined) return allowMissing;
  const match = ENTRY_PATTERN.exec(origin);
  if (match === null || match[3] === '*') return false;
  const scheme = match[1] ?? '';
  const host = (match[2] ?? '').toLowerCase();
  const port = match[3] ?? null;
  return rules.some((rule) => rule.scheme === scheme && rule.host === host && (rule.port === '*' || rule.port === port));
}
